package mobileengine

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"
)

func TestPGliteWebSocketBridgeAndInit(t *testing.T) {
	clientScript := strings.TrimSpace(os.Getenv("NEMBUS_PGLITE_WS_CLIENT"))
	if clientScript == "" {
		t.Skip("set NEMBUS_PGLITE_WS_CLIENT to run live WebSocket PGlite bridge test")
	}

	inst, err := StartEngineInstance("", "", "", "bridge-test-token")
	if err != nil {
		t.Fatalf("StartEngineInstance: %v", err)
	}
	defer func() { _ = inst.Stop() }()

	wsURL := fmt.Sprintf("ws://127.0.0.1:%d/ws/pglite?token=bridge-test-token", inst.Port())
	cmd := exec.Command("node", clientScript, wsURL)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatalf("stdout pipe: %v", err)
	}
	cmd.Stderr = os.Stderr
	if err := cmd.Start(); err != nil {
		t.Fatalf("start ws client: %v", err)
	}
	defer func() {
		_ = cmd.Process.Kill()
		_, _ = cmd.Process.Wait()
	}()

	ready := make(chan struct{})
	go func() {
		sc := bufio.NewScanner(stdout)
		for sc.Scan() {
			if strings.TrimSpace(sc.Text()) == "WS_READY" {
				close(ready)
				return
			}
		}
	}()

	select {
	case <-ready:
	case <-time.After(20 * time.Second):
		t.Fatal("timed out waiting for WS_READY")
	}

	initReq, _ := http.NewRequest(http.MethodPost, fmt.Sprintf("http://127.0.0.1:%d/api/mobile/pglite/init", inst.Port()), nil)
	initReq.Header.Set("X-Local-Engine-Token", "bridge-test-token")
	resp, err := http.DefaultClient.Do(initReq)
	if err != nil {
		t.Fatalf("POST /api/mobile/pglite/init: %v", err)
	}
	body, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("POST /api/mobile/pglite/init returned %d: %s", resp.StatusCode, string(body))
	}
	t.Logf("PASS: /api/mobile/pglite/init -> %s", string(body))

	healthReq, _ := http.NewRequest(http.MethodGet, fmt.Sprintf("http://127.0.0.1:%d/health", inst.Port()), nil)
	healthReq.Header.Set("X-Local-Engine-Token", "bridge-test-token")
	hResp, err := http.DefaultClient.Do(healthReq)
	if err != nil {
		t.Fatalf("GET /health: %v", err)
	}
	hBody, _ := io.ReadAll(hResp.Body)
	_ = hResp.Body.Close()
	if hResp.StatusCode != http.StatusOK {
		t.Fatalf("GET /health returned %d: %s", hResp.StatusCode, string(hBody))
	}
	var parsed map[string]any
	_ = json.Unmarshal(hBody, &parsed)
	t.Logf("PASS: /health -> %s", string(hBody))
}
