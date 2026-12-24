package geidea

import (
	"bytes"
	"context"
	"encoding/hex"
	"fmt"
	"io"
	"strings"
	"sync"
	"time"
)

// Client handles high-level communication with a Geidea payment terminal
type Client struct {
	config TerminalConfig
	mu     sync.Mutex
}

// NewClient creates a new Geidea payment client with the specified configuration
func NewClient(config TerminalConfig) *Client {
	if config.Mode == "" {
		config.Mode = "network"
	}
	if config.Port == "" {
		config.Port = "80"
	}
	if config.BaudRate <= 0 {
		config.BaudRate = 38400
	}
	if config.TimeoutSeconds <= 0 {
		config.TimeoutSeconds = 120 // 2 minutes default timeout for customer card interaction
	}
	return &Client{
		config: config,
	}
}

// UpdateConfig updates the client's connection configuration
func (c *Client) UpdateConfig(cfg TerminalConfig) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.config = cfg
}

// Config returns a copy of the current terminal configuration
func (c *Client) Config() *TerminalConfig {
	c.mu.Lock()
	defer c.mu.Unlock()
	cfg := c.config
	return &cfg
}

// openTransport opens the appropriate transport (TCP or Serial) based on configuration
func (c *Client) openTransport(ctx context.Context) (Transport, error) {
	c.mu.Lock()
	cfg := c.config
	c.mu.Unlock()

	timeout := time.Duration(cfg.TimeoutSeconds) * time.Second

	switch strings.ToLower(cfg.Mode) {
	case "serial":
		return NewSerialTransport(cfg.SerialPort, cfg.BaudRate)
	case "network", "tcp":
		if cfg.IP == "" {
			return nil, fmt.Errorf("terminal IP address is required for network mode")
		}
		return NewTCPTransport(ctx, cfg.IP, cfg.Port, timeout)
	default:
		return nil, fmt.Errorf("unsupported transport mode %q; use 'network' or 'serial'", cfg.Mode)
	}
}

// executeExchange manages the complete send-wait-read lifecycle of a terminal command
func (c *Client) executeExchange(ctx context.Context, reqBytes []byte, onStatus StatusCallback) ([]byte, error) {
	c.mu.Lock()
	timeoutSec := c.config.TimeoutSeconds
	c.mu.Unlock()

	ctx, cancel := context.WithTimeout(ctx, time.Duration(timeoutSec)*time.Second)
	defer cancel()

	transport, err := c.openTransport(ctx)
	if err != nil {
		return nil, err
	}
	defer transport.Close()

	// 1. Send the request buffer
	if err := transport.Write(reqBytes); err != nil {
		return nil, fmt.Errorf("failed to send request to terminal: %w", err)
	}

	readChunk := make([]byte, 1024)
	var accumulated []byte
	ackReceived := false
	responseStarted := false
	var lastStatusByte byte

	// Read loop with timeout and progress detection
	for {
		select {
		case <-ctx.Done():
			return nil, fmt.Errorf("transaction timed out or cancelled: %w", ctx.Err())
		default:
		}

		_ = transport.SetReadDeadline(time.Now().Add(500 * time.Millisecond))
		n, err := transport.Read(readChunk)
		if n > 0 {
			chunk := readChunk[:n]

			// Check ACK / NAK
			if !ackReceived {
				for i, b := range chunk {
					if b == ByteACK {
						ackReceived = true
						chunk = chunk[i+1:]
						break
					} else if b == ByteNAK {
						return nil, fmt.Errorf("terminal rejected message with NAK (0x15)")
					}
				}
			}

			if len(chunk) == 0 {
				continue
			}

			// Check for intermediate status updates (6-byte packets: 01 00 02 FF <Code> <LRC>)
			if statusCode, ok := ParseIntermediateStatus(chunk); ok {
				if statusCode != lastStatusByte {
					lastStatusByte = statusCode
					if onStatus != nil {
						onStatus(GetStatusEvent(statusCode))
					}
				}
			}

			// Check for Terminal Busy
			if IsTerminalBusyResponse(chunk) {
				return nil, fmt.Errorf("terminal is busy with another transaction")
			}

			// Check for response start (contains tag 'DF')
			if bytes.Contains(chunk, []byte{0xDF}) {
				responseStarted = true
			}

			if responseStarted {
				accumulated = append(accumulated, chunk...)

				// If we have received a substantial TLV response and either see Idle Screen (0x39)
				// or the tags contain response code DF27, we can check completion
				if len(accumulated) >= 30 && bytes.Contains(accumulated, []byte{0xDF, 0x27}) {
					// Check if tags can be extracted successfully
					tags := ExtractTLVs(accumulated)
					if _, hasRespCode := tags["DF27"]; hasRespCode {
						// Give a tiny window (50ms) to ensure remaining buffer bytes arrive
						time.Sleep(50 * time.Millisecond)
						return accumulated, nil
					}
				}
			}
		}

		if err != nil {
			if err == io.EOF {
				if responseStarted && len(accumulated) > 0 {
					return accumulated, nil
				}
				break
			}
			// On read timeout, continue checking context deadline
			continue
		}
	}

	if len(accumulated) > 0 {
		return accumulated, nil
	}
	return nil, fmt.Errorf("connection closed by terminal without complete response")
}

// Purchase initiates a card payment on the terminal and streams progress updates
func (c *Client) Purchase(ctx context.Context, req PurchaseRequest, onStatus StatusCallback) (*TransactionResult, error) {
	if req.Amount <= 0 {
		return nil, fmt.Errorf("purchase amount must be greater than zero")
	}

	reqBuf, err := BuildPurchaseBuffer(req.Amount, req.InvoiceNumber, req.CashbackAmount)
	if err != nil {
		return nil, fmt.Errorf("failed to build purchase request: %w", err)
	}

	rawResp, err := c.executeExchange(ctx, reqBuf, onStatus)
	if err != nil {
		return nil, err
	}

	return ParseTransactionResponse(rawResp)
}

// Refund performs a refund to the cardholder using the original transaction RRN
func (c *Client) Refund(ctx context.Context, req RefundRequest, onStatus StatusCallback) (*TransactionResult, error) {
	if req.Amount <= 0 {
		return nil, fmt.Errorf("refund amount must be greater than zero")
	}
	if strings.TrimSpace(req.RRN) == "" {
		return nil, fmt.Errorf("RRN (Retrieval Reference Number) is required for refund")
	}

	reqBuf, err := BuildRefundBuffer(req.Amount, req.InvoiceNumber, req.RRN)
	if err != nil {
		return nil, fmt.Errorf("failed to build refund request: %w", err)
	}

	rawResp, err := c.executeExchange(ctx, reqBuf, onStatus)
	if err != nil {
		return nil, err
	}

	return ParseTransactionResponse(rawResp)
}

// Reconcile triggers End of Day batch settlement and reconciliation with SAMA
func (c *Client) Reconcile(ctx context.Context, onStatus StatusCallback) (*ReconciliationResult, error) {
	reqBuf := BuildReconciliationBuffer()

	rawResp, err := c.executeExchange(ctx, reqBuf, onStatus)
	if err != nil {
		return nil, err
	}

	return ParseReconciliationResponse(rawResp)
}

// RepeatLast queries the terminal for the details of the last executed transaction
func (c *Client) RepeatLast(ctx context.Context) (*TransactionResult, error) {
	reqBuf := BuildRepeatLastBuffer()

	rawResp, err := c.executeExchange(ctx, reqBuf, nil)
	if err != nil {
		return nil, err
	}

	return ParseTransactionResponse(rawResp)
}

// Cancel sends the abort command to cancel an in-progress transaction
func (c *Client) Cancel(ctx context.Context) error {
	cancelBuf := BuildCancelBuffer()

	transport, err := c.openTransport(ctx)
	if err != nil {
		return err
	}
	defer transport.Close()

	if err := transport.Write(cancelBuf); err != nil {
		return fmt.Errorf("failed to send cancel request to terminal: %w", err)
	}
	return nil
}

const (
	probeTimeoutSeconds          = 15
	autoDetectProbeTimeout       = 2 * time.Second
	ackOnlyStatusGraceWindow     = 600 * time.Millisecond
)

// DefaultSerialBaudRates is the ordered list of baud rates probed during USB/Serial auto-detection.
// 38400 is the SAMA/mada default; 115200 is common on newer USB-CDC terminals.
var DefaultSerialBaudRates = []int{38400, 115200, 19200, 9600}

// readUntil accumulates bytes from the terminal until done returns true or the context expires.
func readUntil(ctx context.Context, transport Transport, done func([]byte) bool) ([]byte, error) {
	readChunk := make([]byte, 1024)
	var accumulated []byte
	ackReceived := false
	var ackAt time.Time

	for {
		select {
		case <-ctx.Done():
			if len(accumulated) > 0 && done(accumulated) {
				return accumulated, nil
			}
			if ackReceived && done([]byte{ByteACK}) {
				return []byte{ByteACK}, nil
			}
			if len(accumulated) > 0 {
				return accumulated, fmt.Errorf("timeout waiting for terminal response (received %d bytes: %s): %w",
					len(accumulated), hex.EncodeToString(accumulated), ctx.Err())
			}
			return accumulated, fmt.Errorf("timeout waiting for terminal response (received 0 bytes): %w", ctx.Err())
		default:
		}

		_ = transport.SetReadDeadline(time.Now().Add(500 * time.Millisecond))
		n, err := transport.Read(readChunk)
		if n > 0 {
			chunk := readChunk[:n]
			if !ackReceived {
				for i, b := range chunk {
					if b == ByteACK {
						ackReceived = true
						ackAt = time.Now()
						chunk = chunk[i+1:]
						break
					} else if b == ByteNAK {
						return nil, fmt.Errorf("terminal rejected message with NAK (0x15)")
					}
				}
			}
			if len(chunk) > 0 {
				accumulated = append(accumulated, chunk...)
			}
			if done(accumulated) {
				return accumulated, nil
			}
		} else if ackReceived && len(accumulated) == 0 && time.Since(ackAt) >= ackOnlyStatusGraceWindow && done([]byte{ByteACK}) {
			// Terminal acknowledged with ACK (0x06) only and sent no trailing TLV payload
			return []byte{ByteACK}, nil
		}

		if err != nil {
			if err == io.EOF {
				if len(accumulated) > 0 && done(accumulated) {
					return accumulated, nil
				}
				if ackReceived && done([]byte{ByteACK}) {
					return []byte{ByteACK}, nil
				}
				break
			}
			continue
		}
	}

	if len(accumulated) > 0 && done(accumulated) {
		return accumulated, nil
	}
	if ackReceived && done([]byte{ByteACK}) {
		return []byte{ByteACK}, nil
	}
	return accumulated, fmt.Errorf("no valid response from terminal")
}

func (c *Client) sendAndRead(ctx context.Context, transport Transport, req []byte, done func([]byte) bool) ([]byte, error) {
	if err := transport.Write(req); err != nil {
		return nil, fmt.Errorf("failed to send request to terminal: %w", err)
	}
	return readUntil(ctx, transport, done)
}

// ProbeConnection verifies connectivity and reads terminal / merchant identifiers when available.
func (c *Client) ProbeConnection(ctx context.Context) (*ConnectionCheckResult, error) {
	return c.ProbeConnectionWithTimeout(ctx, probeTimeoutSeconds*time.Second)
}

// ProbeConnectionWithTimeout verifies connectivity using a custom timeout.
func (c *Client) ProbeConnectionWithTimeout(ctx context.Context, timeout time.Duration) (*ConnectionCheckResult, error) {
	if timeout <= 0 {
		timeout = probeTimeoutSeconds * time.Second
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	transport, err := c.openTransport(ctx)
	if err != nil {
		return nil, err
	}
	defer transport.Close()

	return c.probeTransport(ctx, transport)
}

func (c *Client) probeTransport(ctx context.Context, transport Transport) (*ConnectionCheckResult, error) {
	statusResp, err := c.sendAndRead(ctx, transport, BuildCheckStatusBuffer(), IsCommunicationOKResponse)
	if err != nil {
		return nil, fmt.Errorf("check status failed: %w", err)
	}
	if !IsCommunicationOKResponse(statusResp) {
		return &ConnectionCheckResult{
			OK:      false,
			Message: "terminal did not respond with Communication OK (DF85)",
		}, nil
	}

	result := &ConnectionCheckResult{
		OK:      true,
		Message: "Communication OK",
	}

	// Best-effort identity fetch with a short bounded window so a slow/unsupported TID command
	// doesn't fail an already-verified Communication OK link.
	idCtx, idCancel := context.WithTimeout(ctx, 2*time.Second)
	defer idCancel()

	if tidResp, err := c.sendAndRead(idCtx, transport, BuildGetTerminalIDBuffer(), func(b []byte) bool {
		return HasTerminalIdentityTLV(b) || bytes.Contains(b, []byte{0xDF, 0x29})
	}); err == nil {
		tid, mid, _ := ParseTerminalIdentityFromBuffer(tidResp)
		result.TerminalID = tid
		result.MerchantID = mid
	}

	if merchResp, err := c.sendAndRead(idCtx, transport, BuildGetMerchantInfoBuffer(), func(b []byte) bool {
		return len(ExtractTLVs(b)) > 0
	}); err == nil {
		tid, mid, info := ParseTerminalIdentityFromBuffer(merchResp)
		if result.TerminalID == "" {
			result.TerminalID = tid
		}
		if result.MerchantID == "" {
			result.MerchantID = mid
		}
		if info != "" {
			result.MerchantInfo = info
		}
	}

	if result.TerminalID != "" {
		result.Message = fmt.Sprintf("Communication OK — Terminal ID %s", result.TerminalID)
	}

	return result, nil
}

// AutoDetectSerial scans all active serial/USB-CDC COM ports across standard baud rates
// and returns the first responding Geidea terminal along with its identity and scan diagnostics.
func AutoDetectSerial(ctx context.Context) *AutoDetectResult {
	ports, err := ListSerialPorts()
	if err != nil {
		return &AutoDetectResult{
			Found:   false,
			Message: fmt.Sprintf("Failed to enumerate COM ports: %v", err),
		}
	}
	return autoDetectSerialWithOpener(ctx, ports, DefaultSerialBaudRates, autoDetectProbeTimeout, func(port string, baud int) (Transport, error) {
		return NewSerialTransport(port, baud)
	})
}

func autoDetectSerialWithOpener(
	ctx context.Context,
	ports []SerialPortInfo,
	baudRates []int,
	perAttemptTimeout time.Duration,
	opener func(port string, baud int) (Transport, error),
) *AutoDetectResult {
	res := &AutoDetectResult{
		PortsScanned: ports,
	}

	if len(ports) == 0 {
		res.Message = "No active COM / USB serial ports detected. Check the USB cable and install the terminal USB-CDC driver in Windows Device Manager."
		return res
	}

	if len(baudRates) == 0 {
		baudRates = DefaultSerialBaudRates
	}
	if perAttemptTimeout <= 0 {
		perAttemptTimeout = autoDetectProbeTimeout
	}

	probeClient := NewClient(TerminalConfig{Mode: "serial"})

	for _, p := range ports {
		for _, baud := range baudRates {
			select {
			case <-ctx.Done():
				res.Message = fmt.Sprintf("Auto-detect cancelled: %v", ctx.Err())
				return res
			default:
			}

			transport, err := opener(p.Port, baud)
			if err != nil {
				res.Attempts = append(res.Attempts, AutoDetectAttempt{
					Port:     p.Port,
					BaudRate: baud,
					Error:    err.Error(),
				})
				// If the OS cannot open the COM port at all (locked/missing), don't retry other baud rates on this port.
				break
			}

			attemptCtx, cancel := context.WithTimeout(ctx, perAttemptTimeout)
			probe, probeErr := probeClient.probeTransport(attemptCtx, transport)
			cancel()
			_ = transport.Close()

			if probeErr == nil && probe != nil && probe.OK {
				res.Found = true
				res.SerialPort = p.Port
				res.BaudRate = baud
				res.TerminalID = probe.TerminalID
				res.MerchantID = probe.MerchantID
				res.MerchantInfo = probe.MerchantInfo
				if probe.TerminalID != "" {
					res.Message = fmt.Sprintf("Detected Geidea terminal on %s (%d baud) — Terminal ID %s", p.Port, baud, probe.TerminalID)
				} else {
					res.Message = fmt.Sprintf("Detected Geidea terminal on %s (%d baud)", p.Port, baud)
				}
				return res
			}

			errMsg := "no valid response"
			if probeErr != nil {
				errMsg = probeErr.Error()
			}
			res.Attempts = append(res.Attempts, AutoDetectAttempt{
				Port:     p.Port,
				BaudRate: baud,
				Error:    errMsg,
			})
		}
	}

	res.Message = fmt.Sprintf(
		"Scanned %d COM port(s) (%s) with no Geidea ECR response. Verify the terminal is switched to ECR / USB-Serial mode and no other app is using the port.",
		len(ports), joinPortNames(ports),
	)
	return res
}

func joinPortNames(ports []SerialPortInfo) string {
	names := make([]string, 0, len(ports))
	for _, p := range ports {
		names = append(names, p.Port)
	}
	return strings.Join(names, ", ")
}

// CheckStatus pings the terminal to verify connectivity (legacy bool API)
func (c *Client) CheckStatus(ctx context.Context) (bool, error) {
	res, err := c.ProbeConnection(ctx)
	if err != nil {
		return false, err
	}
	return res.OK, nil
}
