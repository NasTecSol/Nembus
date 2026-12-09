package mobileengine

import (
	"crypto/subtle"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
)

const (
	pgSSLRequestCode    = 80877103
	pgCancelRequestCode = 80877102
	pgProtocolV3        = 196608
	wsRoundTripTimeout  = 60 * time.Second
)

// pgliteWireBridge bridges local PostgreSQL v3 TCP connections (from pgxpool
// and goose) to an @electric-sql/pglite instance running inside the Capacitor
// WebView over a loopback binary WebSocket (/ws/pglite).
//
// Binary WebSocket frame format:
//   - Go -> WebView: [reqID: 4 bytes uint32 BE][raw Postgres v3 message]
//   - WebView -> Go: [reqID: 4 bytes uint32 BE][raw Postgres v3 response]
type pgliteWireBridge struct {
	localToken string
	ln         net.Listener
	pgPort     int

	mu      sync.Mutex
	wsConn  *websocket.Conn
	wsWrite sync.Mutex
	closed  bool

	// Serialize Postgres wire round-trips to match PGlite's single-backend model.
	rpcMu   sync.Mutex
	nextReq atomic.Uint32
	pending sync.Map // map[uint32]chan []byte

	connectedCh chan struct{}
	connOnce    sync.Once
}

func newPGliteWireBridge(localToken string) (*pgliteWireBridge, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, fmt.Errorf("pglite bridge: listen tcp: %w", err)
	}
	tcpAddr, ok := ln.Addr().(*net.TCPAddr)
	if !ok || tcpAddr.Port <= 0 {
		_ = ln.Close()
		return nil, errors.New("pglite bridge: invalid loopback tcp port")
	}

	b := &pgliteWireBridge{
		localToken:  localToken,
		ln:          ln,
		pgPort:      tcpAddr.Port,
		connectedCh: make(chan struct{}),
	}

	go b.acceptLoop()
	return b, nil
}

func (b *pgliteWireBridge) DSN() string {
	return fmt.Sprintf("postgres://postgres:postgres@127.0.0.1:%d/template1?sslmode=disable", b.pgPort)
}

func (b *pgliteWireBridge) PGPort() int {
	return b.pgPort
}

func (b *pgliteWireBridge) IsConnected() bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.wsConn != nil && !b.closed
}

func (b *pgliteWireBridge) Close() {
	b.mu.Lock()
	b.closed = true
	ws := b.wsConn
	b.wsConn = nil
	b.mu.Unlock()

	if ws != nil {
		_ = ws.Close()
	}
	if b.ln != nil {
		_ = b.ln.Close()
	}
	b.failAllPending()
}

func (b *pgliteWireBridge) failAllPending() {
	b.pending.Range(func(k, v any) bool {
		if ch, ok := v.(chan []byte); ok {
			close(ch)
		}
		b.pending.Delete(k)
		return true
	})
}

var pgliteWSUpgrader = websocket.Upgrader{
	ReadBufferSize:  64 * 1024,
	WriteBufferSize: 64 * 1024,
	CheckOrigin: func(r *http.Request) bool {
		origin := strings.TrimSpace(r.Header.Get("Origin"))
		return origin == "" || isAllowedCapacitorOrigin(origin)
	},
}

// HandleWebSocket upgrades the WebView connection and starts reading binary
// response frames from @electric-sql/pglite.
func (b *pgliteWireBridge) HandleWebSocket(c *gin.Context) {
	provided := strings.TrimSpace(c.GetHeader("X-Local-Engine-Token"))
	if provided == "" {
		provided = strings.TrimSpace(c.Query("token"))
	}
	if subtle.ConstantTimeCompare([]byte(provided), []byte(b.localToken)) != 1 {
		c.AbortWithStatusJSON(http.StatusUnauthorized, apiResponse{
			Code:    http.StatusUnauthorized,
			Message: "UNAUTHORIZED_LOCAL_ENGINE",
			Data:    nil,
		})
		return
	}

	ws, err := pgliteWSUpgrader.Upgrade(c.Writer, c.Request, nil)
	if err != nil {
		return
	}
	ws.SetReadLimit(64 * 1024 * 1024) // 64 MB for large query / restore payloads

	b.mu.Lock()
	if b.closed {
		b.mu.Unlock()
		_ = ws.Close()
		return
	}
	old := b.wsConn
	b.wsConn = ws
	b.mu.Unlock()

	if old != nil {
		_ = old.Close()
	}
	b.connOnce.Do(func() {
		close(b.connectedCh)
	})

	defer func() {
		b.mu.Lock()
		if b.wsConn == ws {
			b.wsConn = nil
		}
		b.mu.Unlock()
		_ = ws.Close()
		b.failAllPending()
	}()

	for {
		msgType, data, err := ws.ReadMessage()
		if err != nil {
			return
		}
		if msgType != websocket.BinaryMessage || len(data) < 4 {
			continue
		}
		reqID := binary.BigEndian.Uint32(data[:4])
		payload := make([]byte, len(data)-4)
		copy(payload, data[4:])

		if v, ok := b.pending.LoadAndDelete(reqID); ok {
			if ch, ok := v.(chan []byte); ok {
				ch <- payload
				close(ch)
			}
		}
	}
}

func (b *pgliteWireBridge) roundTrip(pgMsg []byte) ([]byte, error) {
	b.rpcMu.Lock()
	defer b.rpcMu.Unlock()

	b.mu.Lock()
	ws := b.wsConn
	closed := b.closed
	b.mu.Unlock()

	if closed || ws == nil {
		return nil, errors.New("pglite bridge: WebView PGlite WebSocket is not connected")
	}

	reqID := b.nextReq.Add(1)
	respCh := make(chan []byte, 1)
	b.pending.Store(reqID, respCh)

	frame := make([]byte, 4+len(pgMsg))
	binary.BigEndian.PutUint32(frame[:4], reqID)
	copy(frame[4:], pgMsg)

	b.wsWrite.Lock()
	_ = ws.SetWriteDeadline(time.Now().Add(wsRoundTripTimeout))
	writeErr := ws.WriteMessage(websocket.BinaryMessage, frame)
	b.wsWrite.Unlock()
	if writeErr != nil {
		b.pending.Delete(reqID)
		return nil, fmt.Errorf("pglite bridge: ws write: %w", writeErr)
	}

	select {
	case resp, ok := <-respCh:
		if !ok && resp == nil {
			return nil, errors.New("pglite bridge: WebView WebSocket closed during query")
		}
		return resp, nil
	case <-time.After(wsRoundTripTimeout):
		b.pending.Delete(reqID)
		return nil, errors.New("pglite bridge: timed out waiting for WebView PGlite response")
	}
}

func (b *pgliteWireBridge) acceptLoop() {
	for {
		conn, err := b.ln.Accept()
		if err != nil {
			return
		}
		go b.handlePGConn(conn)
	}
}

// handlePGConn reads complete PostgreSQL v3 frontend messages from a local TCP
// client (pgxpool / goose) and relays them to WebView PGlite.
func (b *pgliteWireBridge) handlePGConn(conn net.Conn) {
	defer conn.Close()
	if tc, ok := conn.(*net.TCPConn); ok {
		_ = tc.SetNoDelay(true)
	}

	// 1. Startup phase: handle optional SSLRequest / CancelRequest + StartupMessage.
	for {
		var hdr [8]byte
		if _, err := io.ReadFull(conn, hdr[:]); err != nil {
			return
		}
		msgLen := int(binary.BigEndian.Uint32(hdr[0:4]))
		code := int(binary.BigEndian.Uint32(hdr[4:8]))

		if msgLen == 8 && code == pgSSLRequestCode {
			if _, err := conn.Write([]byte{'N'}); err != nil {
				return
			}
			continue
		}
		if msgLen == 16 && code == pgCancelRequestCode {
			var discard [8]byte
			_, _ = io.ReadFull(conn, discard[:])
			return
		}
		if msgLen < 8 || msgLen > 64*1024*1024 {
			return
		}

		startupMsg := make([]byte, msgLen)
		copy(startupMsg[:8], hdr[:])
		if msgLen > 8 {
			if _, err := io.ReadFull(conn, startupMsg[8:]); err != nil {
				return
			}
		}

		resp, err := b.roundTrip(startupMsg)
		if err != nil {
			return
		}
		if len(resp) > 0 {
			if _, err := conn.Write(resp); err != nil {
				return
			}
		}
		if code == pgProtocolV3 {
			break
		}
		break
	}

	// 2. Steady-state message loop: [type:1][len:4][payload:len-4]
	// Batch extended-protocol pipeline messages (Parse/Bind/Describe/Execute/Close)
	// and flush them in a single WebSocket round-trip on Sync ('S') or Flush ('H').
	var pipeBuf []byte
	flushPipe := func() error {
		if len(pipeBuf) == 0 {
			return nil
		}
		resp, err := b.roundTrip(pipeBuf)
		pipeBuf = pipeBuf[:0]
		if err != nil {
			return err
		}
		if len(resp) > 0 {
			if _, err := conn.Write(resp); err != nil {
				return err
			}
		}
		return nil
	}

	for {
		var hdr [5]byte
		if _, err := io.ReadFull(conn, hdr[:]); err != nil {
			return
		}
		msgType := hdr[0]
		bodyLen := int(binary.BigEndian.Uint32(hdr[1:5]))
		if bodyLen < 4 || bodyLen > 64*1024*1024 {
			return
		}

		fullMsg := make([]byte, 1+bodyLen)
		copy(fullMsg[:5], hdr[:])
		if bodyLen > 4 {
			if _, err := io.ReadFull(conn, fullMsg[5:]); err != nil {
				return
			}
		}

		// Close only this client TCP connection on Terminate ('X') without
		// forwarding to PGlite's shared single-user backend.
		if msgType == 'X' {
			_ = flushPipe()
			return
		}

		switch msgType {
		case 'P', 'B', 'D', 'E', 'C':
			// Buffer extended-protocol pipeline frame until Sync ('S') or Flush ('H').
			pipeBuf = append(pipeBuf, fullMsg...)
			continue
		case 'S', 'H':
			pipeBuf = append(pipeBuf, fullMsg...)
			if err := flushPipe(); err != nil {
				return
			}
			continue
		default:
			if err := flushPipe(); err != nil {
				return
			}
			resp, err := b.roundTrip(fullMsg)
			if err != nil {
				return
			}
			if len(resp) > 0 {
				if _, err := conn.Write(resp); err != nil {
					return
				}
			}
		}
	}
}
