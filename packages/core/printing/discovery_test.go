package printing

import (
	"strings"
	"testing"
)

func TestDecodeWindowsPrinterStatus(t *testing.T) {
	tests := []struct {
		name       string
		status     uint32
		attributes uint32
		jobs       int
		wantState  string
		wantOnline bool
	}{
		{
			name:       "ready with zero jobs",
			status:     0,
			attributes: 0,
			jobs:       0,
			wantState:  "ready",
			wantOnline: true,
		},
		{
			name:       "work offline attribute",
			status:     0,
			attributes: winPrinterAttributeWorkOffline,
			jobs:       4,
			wantState:  "offline",
			wantOnline: false,
		},
		{
			name:       "paused printer",
			status:     winPrinterStatusPaused,
			attributes: 0,
			jobs:       2,
			wantState:  "paused",
			wantOnline: false,
		},
		{
			name:       "paper out",
			status:     winPrinterStatusPaperOut,
			attributes: 0,
			jobs:       1,
			wantState:  "paper_out",
			wantOnline: false,
		},
		{
			name:       "door open",
			status:     winPrinterStatusDoorOpen,
			attributes: 0,
			jobs:       0,
			wantState:  "door_open",
			wantOnline: false,
		},
		{
			name:       "error flag",
			status:     winPrinterStatusError,
			attributes: 0,
			jobs:       3,
			wantState:  "error",
			wantOnline: false,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			state, online, detail := DecodeWindowsPrinterStatus(tc.status, tc.attributes, tc.jobs)
			if state != tc.wantState || online != tc.wantOnline {
				t.Fatalf("got (%q, %v, %q), want (%q, %v)", state, online, detail, tc.wantState, tc.wantOnline)
			}
			if detail == "" {
				t.Fatalf("expected non-empty status detail")
			}
		})
	}
}

func TestClassifyAndSortDiscoveredPrinters(t *testing.T) {
	printers := []DiscoveredPrinter{
		{Name: "Microsoft Print to PDF", Port: "PORTPROMPT:", Driver: "Microsoft Print To PDF", IsOnline: true, IsDefault: true},
		{Name: "HP LaserJet", Port: "IP_192.168.0.20", Driver: "HP Universal", IsOnline: true},
		{Name: "XP-80C", Port: "USB001", Driver: "Generic / Text Only", IsOnline: true},
		{Name: "EPSON TM-T88V", Port: "USB002", Driver: "EPSON TM-T88V Receipt", IsOnline: false},
	}

	for i := range printers {
		tr, virt, therm := ClassifyPrinter(printers[i].Name, printers[i].Port, printers[i].Driver)
		printers[i].Transport = tr
		printers[i].IsVirtual = virt
		printers[i].IsThermal = therm
	}

	SortDiscoveredPrinters(printers)

	if printers[0].Name != "XP-80C" || !printers[0].IsThermal || printers[0].Transport != "usb" {
		t.Fatalf("expected online USB thermal printer first, got %+v", printers[0])
	}
	if printers[len(printers)-1].Name != "Microsoft Print to PDF" || !printers[len(printers)-1].IsVirtual {
		t.Fatalf("expected virtual printer last, got %+v", printers[len(printers)-1])
	}
}

func TestValidateNetworkTargetRejectsSelfIP(t *testing.T) {
	localIPs := []string{"192.168.0.180", "10.0.0.5"}

	if err := ValidateNetworkTarget("192.168.0.180", localIPs); err == nil || !strings.Contains(err.Error(), "own IP address") {
		t.Fatalf("expected self-IP error, got %v", err)
	}
	if err := ValidateNetworkTarget("127.0.0.1", localIPs); err == nil || !strings.Contains(err.Error(), "loopback") {
		t.Fatalf("expected loopback error, got %v", err)
	}
	if err := ValidateNetworkTarget("192.168.0.200", localIPs); err != nil {
		t.Fatalf("expected valid LAN printer IP to pass, got %v", err)
	}
}
