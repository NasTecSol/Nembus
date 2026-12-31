//go:build !windows

package printing

import (
	"fmt"
	"net"
	"runtime"
	"strings"
	"time"
)

// ─── Unified dispatcher for non-Windows platforms ───────────────────────────

// Print sends raw ESC/POS data to network printers or returns error for Windows-only modes.
func Print(cfg PrinterConfig, data []byte) error {
	netPort := cfg.NetworkPort
	if netPort == "" {
		netPort = "9100"
	}

	switch cfg.Mode {
	case "network":
		if err := ValidateNetworkTarget(cfg.NetworkIP, CollectLocalIPv4s()); err != nil {
			return err
		}
		return printViaNetwork(cfg.NetworkIP, netPort, data)
	case "usb", "serial":
		return fmt.Errorf("printer mode %q is supported on Windows only", cfg.Mode)
	default:
		return fmt.Errorf("unsupported printer mode %q; use network (usb and serial are Windows only)", cfg.Mode)
	}
}

// DiscoverPrinters returns host network IPs on non-Windows platforms (USB/Serial discovery is Windows-only).
func DiscoverPrinters() (*DiscoveryResult, error) {
	return &DiscoveryResult{
		Platform:    runtime.GOOS,
		Supported:   false,
		Printers:    []DiscoveredPrinter{},
		SerialPorts: []DiscoveredSerialPort{},
		LocalIPs:    CollectLocalIPv4s(),
	}, nil
}

// CheckConnection verifies LAN printer connectivity on non-Windows platforms.
func CheckConnection(cfg PrinterConfig) ConnectionCheckResult {
	start := time.Now()
	netPort := cfg.NetworkPort
	if netPort == "" {
		netPort = "9100"
	}

	switch cfg.Mode {
	case "network":
		if err := ValidateNetworkTarget(cfg.NetworkIP, CollectLocalIPv4s()); err != nil {
			return ConnectionCheckResult{
				OK: false, Mode: "network", Target: net.JoinHostPort(cfg.NetworkIP, netPort),
				Status: "invalid_target", Message: err.Error(),
			}
		}
		addr := net.JoinHostPort(strings.TrimSpace(cfg.NetworkIP), netPort)
		conn, err := net.DialTimeout("tcp", addr, 3*time.Second)
		if err != nil {
			return ConnectionCheckResult{
				OK: false, Mode: "network", Target: addr, Status: "unreachable",
				LatencyMs: time.Since(start).Milliseconds(),
				Message:   fmt.Sprintf("Cannot reach LAN printer at %s: %v", addr, err),
			}
		}
		_ = conn.Close()
		return ConnectionCheckResult{
			OK: true, Mode: "network", Target: addr, Status: "ready",
			LatencyMs: time.Since(start).Milliseconds(),
			Message:   fmt.Sprintf("LAN printer at %s is reachable and ready.", addr),
		}
	case "usb", "serial":
		return ConnectionCheckResult{
			OK: false, Mode: cfg.Mode, Status: "unsupported",
			Message: fmt.Sprintf("Printer mode %q is supported on Windows POS terminals only.", cfg.Mode),
		}
	default:
		return ConnectionCheckResult{
			OK: false, Mode: cfg.Mode, Status: "invalid",
			Message: fmt.Sprintf("Unsupported printer mode %q.", cfg.Mode),
		}
	}
}

// ─── Network – TCP port 9100 ─────────────────────────────────────────────────

// printViaNetwork sends raw bytes over TCP to the printer's network port.
func printViaNetwork(ip, port string, data []byte) error {
	addr := net.JoinHostPort(strings.TrimSpace(ip), port)
	conn, err := net.DialTimeout("tcp", addr, 5*time.Second)
	if err != nil {
		return fmt.Errorf("cannot connect to %s: %w", addr, err)
	}
	defer conn.Close()
	conn.SetWriteDeadline(time.Now().Add(10 * time.Second))

	if _, err = conn.Write(data); err != nil {
		return fmt.Errorf("network write failed: %w", err)
	}
	return nil
}
