package geidea

import (
	"context"
	"encoding/hex"
	"fmt"
	"net"
	"strings"
	"sync"
	"testing"
	"time"
)

// mockTerminalServer simulates the physical Geidea EFT terminal over TCP
func startMockTerminal(t *testing.T) (string, func()) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("failed to start mock terminal server: %v", err)
	}

	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go handleMockTerminalConn(conn)
		}
	}()

	return ln.Addr().String(), func() { _ = ln.Close() }
}

func handleMockTerminalConn(conn net.Conn) {
	defer conn.Close()

	buf := make([]byte, 1024)
	for {
		n, err := conn.Read(buf)
		if err != nil || n == 0 {
			return
		}
		req := buf[:n]

		_, _ = conn.Write([]byte{ByteACK})
		time.Sleep(10 * time.Millisecond)

		if len(req) >= 7 && req[2] == 0x03 && req[5] == 0x04 {
			resp, _ := hex.DecodeString("DF85023030AA010002FF39C4")
			_, _ = conn.Write(resp)
			continue
		}
		if len(req) >= 7 && req[2] == 0x03 && req[5] == 0x07 {
			resp, _ := hex.DecodeString("DF291036333435303030313031343536393638DF2A0F363530393939303030393131202020")
			_, _ = conn.Write(resp)
			continue
		}
		if len(req) >= 7 && req[2] == 0x03 && req[5] == 0x0A {
			resp, _ := hex.DecodeString("DF291036333435303030313031343536393638DF2A0F363530393939303030393131202020DF870442534642")
			_, _ = conn.Write(resp)
			continue
		}

		// Purchase / default flow (first message only in legacy tests)
		break
	}

	// Legacy purchase simulation for TestClientPurchaseFlow
	_, _ = conn.Write([]byte{0x01, 0x00, 0x02, 0xFF, 0x41, 0x02 ^ 0xFF ^ 0x41})
	time.Sleep(30 * time.Millisecond)
	_, _ = conn.Write([]byte{0x01, 0x00, 0x02, 0xFF, 0x43, 0x02 ^ 0xFF ^ 0x43})
	time.Sleep(30 * time.Millisecond)
	_, _ = conn.Write([]byte{0x01, 0x00, 0x02, 0xFF, 0x46, 0x02 ^ 0xFF ^ 0x46})
	time.Sleep(30 * time.Millisecond)
	_, _ = conn.Write([]byte{0x01, 0x00, 0x02, 0xFF, 0x79, 0x02 ^ 0xFF ^ 0x79})
	time.Sleep(30 * time.Millisecond)

	sampleResp := "DF0210353838382A2A2A2A2A2A2A2A33323235" +
		"DF0406000000005000" +
		"DF0B06303030303438" +
		"DF0C0C323630343138313431393339" +
		"DF0E021012" +
		"DF250C383032313137323730303038" +
		"DF2606313630393339" +
		"DF2703303030" +
		"DF291036333435303030313031343536393638" +
		"DF82025031" +
		"DF870442534642" +
		"DF880435343131" +
		"DF903C5350414E7C4449505045447C41303030303030323238313031307C303834303034313030307C45383030" +
		"DF811030303030303030303030303030303031"
	finalBytes, _ := hex.DecodeString(sampleResp)
	_, _ = conn.Write(finalBytes)
}

func TestClientPurchaseFlow(t *testing.T) {
	addr, cleanup := startMockTerminal(t)
	defer cleanup()

	host, port, _ := net.SplitHostPort(addr)

	client := NewClient(TerminalConfig{
		Mode:           "network",
		IP:             host,
		Port:           port,
		TimeoutSeconds: 10,
	})

	var mu sync.Mutex
	var receivedStatuses []byte

	res, err := client.Purchase(context.Background(), PurchaseRequest{
		Amount:        50.00,
		InvoiceNumber: "1",
	}, func(evt TerminalStatusEvent) {
		mu.Lock()
		defer mu.Unlock()
		receivedStatuses = append(receivedStatuses, evt.Code)
	})

	if err != nil {
		t.Fatalf("Purchase failed: %v", err)
	}

	if !res.Success {
		t.Errorf("expected success=true, got false")
	}
	if res.ResponseCode != "000" {
		t.Errorf("expected code 000, got %s", res.ResponseCode)
	}
	if res.Amount != 50.00 {
		t.Errorf("expected amount 50.00, got %f", res.Amount)
	}
	if res.CardScheme != "mada" {
		t.Errorf("expected scheme mada, got %s", res.CardScheme)
	}
	if res.CardEntryMode != "DIPPED" {
		t.Errorf("expected entry mode DIPPED, got %s", res.CardEntryMode)
	}
	if res.BankID != "BSFB" {
		t.Errorf("expected bank BSFB, got %s", res.BankID)
	}

	mu.Lock()
	defer mu.Unlock()
	if len(receivedStatuses) < 2 {
		t.Errorf("expected at least 2 status callbacks, got %d", len(receivedStatuses))
	}
}

func TestClientCheckStatus(t *testing.T) {
	addr, cleanup := startMockTerminal(t)
	defer cleanup()

	host, port, _ := net.SplitHostPort(addr)

	client := NewClient(TerminalConfig{
		Mode:           "network",
		IP:             host,
		Port:           port,
		TimeoutSeconds: 5,
	})

	ok, err := client.CheckStatus(context.Background())
	if err != nil {
		t.Fatalf("CheckStatus error: %v", err)
	}
	if !ok {
		t.Errorf("expected CheckStatus=true, got false")
	}

	probe, err := client.ProbeConnection(context.Background())
	if err != nil {
		t.Fatalf("ProbeConnection error: %v", err)
	}
	if !probe.OK {
		t.Errorf("expected probe OK, got false: %s", probe.Message)
	}
	if probe.TerminalID == "" {
		t.Errorf("expected terminal ID from probe")
	}
}

func TestClientValidation(t *testing.T) {
	client := NewClient(TerminalConfig{
		Mode: "network",
		IP:   "127.0.0.1",
	})

	// Zero or negative amount
	_, err := client.Purchase(context.Background(), PurchaseRequest{Amount: 0}, nil)
	if err == nil || !strings.Contains(err.Error(), "greater than zero") {
		t.Errorf("expected validation error for amount <= 0, got: %v", err)
	}

	// Refund without RRN
	_, err = client.Refund(context.Background(), RefundRequest{Amount: 10, RRN: ""}, nil)
	if err == nil || !strings.Contains(err.Error(), "RRN") {
		t.Errorf("expected validation error for missing RRN, got: %v", err)
	}
}

type fakeSerialTransport struct {
	mu       sync.Mutex
	replies  [][]byte
	idx      int
	deadline time.Time
}

func (f *fakeSerialTransport) Write(_ []byte) error { return nil }

func (f *fakeSerialTransport) Read(buf []byte) (int, error) {
	f.mu.Lock()
	if f.idx < len(f.replies) {
		r := f.replies[f.idx]
		f.idx++
		f.mu.Unlock()
		n := copy(buf, r)
		return n, nil
	}
	f.mu.Unlock()
	time.Sleep(25 * time.Millisecond)
	return 0, nil
}

func (f *fakeSerialTransport) SetReadDeadline(t time.Time) error {
	f.mu.Lock()
	f.deadline = t
	f.mu.Unlock()
	return nil
}

func (f *fakeSerialTransport) Close() error { return nil }

func TestReadUntilAckOnlyCommunicationOK(t *testing.T) {
	tr := &fakeSerialTransport{
		replies: [][]byte{{ByteACK}},
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	got, err := readUntil(ctx, tr, IsCommunicationOKResponse)
	if err != nil {
		t.Fatalf("expected ACK-only probe to succeed, got error: %v", err)
	}
	if !IsCommunicationOKResponse(got) {
		t.Fatalf("expected IsCommunicationOKResponse=true, got %x", got)
	}
}

func TestAutoDetectSerialFindsRespondingPortAndBaud(t *testing.T) {
	ports := []SerialPortInfo{
		{Port: "COM3", DeviceName: `\Device\USBSER000`, Label: "COM3 (USB Serial)", IsUSB: true},
		{Port: "COM7", DeviceName: `\Device\USBSER001`, Label: "COM7 (USB Serial)", IsUSB: true},
		{Port: "COM1", DeviceName: `\Device\Serial0`, Label: "COM1 (Serial Port)", IsUSB: false},
	}

	openCalls := 0
	opener := func(port string, baud int) (Transport, error) {
		openCalls++
		if port == "COM3" {
			return nil, fmt.Errorf("cannot open COM port COM3: Access is denied")
		}
		if port == "COM7" && baud == 115200 {
			statusResp, _ := hex.DecodeString("06DF85023030")
			tidResp, _ := hex.DecodeString("06DF291036333435303030313031343536393638")
			return &fakeSerialTransport{
				replies: [][]byte{statusResp, tidResp},
			}, nil
		}
		return &fakeSerialTransport{}, nil
	}

	res := autoDetectSerialWithOpener(context.Background(), ports, []int{38400, 115200}, 200*time.Millisecond, opener)
	if !res.Found {
		t.Fatalf("expected terminal to be detected, got: %s", res.Message)
	}
	if res.SerialPort != "COM7" || res.BaudRate != 115200 {
		t.Fatalf("expected COM7 @ 115200, got %s @ %d", res.SerialPort, res.BaudRate)
	}
	if res.TerminalID != "6345000101456968" {
		t.Fatalf("expected TerminalID 6345000101456968, got %q", res.TerminalID)
	}
	// COM3 failed on open (1 call, skipped 115200) + COM7@38400 (1 call) + COM7@115200 (1 call) = 3
	if openCalls != 3 {
		t.Fatalf("expected 3 opener calls (skipping extra bauds on locked COM3), got %d", openCalls)
	}
}

func TestAutoDetectSerialNoPorts(t *testing.T) {
	res := autoDetectSerialWithOpener(context.Background(), nil, DefaultSerialBaudRates, 100*time.Millisecond, nil)
	if res.Found {
		t.Fatalf("expected Found=false when no ports exist")
	}
	if !strings.Contains(res.Message, "No active COM") {
		t.Fatalf("unexpected message: %s", res.Message)
	}
}
