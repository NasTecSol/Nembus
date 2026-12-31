package printing

import (
	"fmt"
	"net"
	"sort"
	"strings"
)

// DiscoveredPrinter represents an OS-installed printer queue with live health metadata.
type DiscoveredPrinter struct {
	Name         string `json:"name"`
	Port         string `json:"port"`
	Driver       string `json:"driver"`
	Transport    string `json:"transport"` // "usb", "network", "serial", "virtual", "other"
	Status       string `json:"status"`    // "ready", "offline", "paused", "error", "paper_out", "door_open", "busy", "unknown"
	StatusDetail string `json:"status_detail,omitempty"`
	JobsQueued   int    `json:"jobs_queued"`
	IsDefault    bool   `json:"is_default"`
	IsThermal    bool   `json:"is_thermal"`
	IsOnline     bool   `json:"is_online"`
	IsVirtual    bool   `json:"is_virtual"`
}

// DiscoveredSerialPort represents an active OS serial/COM port.
type DiscoveredSerialPort struct {
	Port        string `json:"port"`
	Description string `json:"description,omitempty"`
}

// DiscoveryResult contains all locally discovered printer endpoints and host network info.
type DiscoveryResult struct {
	Platform    string                 `json:"platform"`
	Supported   bool                   `json:"supported"`
	Printers    []DiscoveredPrinter    `json:"printers"`
	SerialPorts []DiscoveredSerialPort `json:"serial_ports"`
	LocalIPs    []string               `json:"local_ips"`
}

// ConnectionCheckResult describes the outcome of a non-printing connectivity check.
type ConnectionCheckResult struct {
	OK           bool   `json:"ok"`
	Mode         string `json:"mode"`
	Target       string `json:"target"`
	Status       string `json:"status"`
	Message      string `json:"message"`
	Port         string `json:"port,omitempty"`
	Driver       string `json:"driver,omitempty"`
	JobsQueued   int    `json:"jobs_queued,omitempty"`
	LatencyMs    int64  `json:"latency_ms,omitempty"`
}

// Windows spooler status & attribute bitmasks (winspool.h).
const (
	winPrinterStatusPaused            uint32 = 0x00000001
	winPrinterStatusError             uint32 = 0x00000002
	winPrinterStatusPendingDeletion   uint32 = 0x00000004
	winPrinterStatusPaperJam          uint32 = 0x00000008
	winPrinterStatusPaperOut          uint32 = 0x00000010
	winPrinterStatusPaperProblem      uint32 = 0x00000040
	winPrinterStatusOffline           uint32 = 0x00000080
	winPrinterStatusBusy              uint32 = 0x00000200
	winPrinterStatusPrinting          uint32 = 0x00000400
	winPrinterStatusNotAvailable      uint32 = 0x00001000
	winPrinterStatusDoorOpen          uint32 = 0x00400000
	winPrinterStatusUserIntervention  uint32 = 0x00100000
	winPrinterAttributeWorkOffline    uint32 = 0x00000400
)

// DecodeWindowsPrinterStatus translates Windows PRINTER_INFO_2 Status + Attributes bitmasks
// into a normalized status, online flag, and actionable detail string.
func DecodeWindowsPrinterStatus(status uint32, attributes uint32, jobs int) (state string, online bool, detail string) {
	if attributes&winPrinterAttributeWorkOffline != 0 {
		return "offline", false, "Set to 'Use Printer Offline' in Windows"
	}
	if status&winPrinterStatusOffline != 0 {
		return "offline", false, "Printer is offline or disconnected"
	}
	if status&winPrinterStatusNotAvailable != 0 {
		return "offline", false, "Printer is not available"
	}
	if status&winPrinterStatusPendingDeletion != 0 {
		return "offline", false, "Printer is pending deletion"
	}
	if status&winPrinterStatusPaused != 0 {
		return "paused", false, "Printing is paused in Windows queue"
	}
	if status&winPrinterStatusPaperOut != 0 {
		return "paper_out", false, "Out of paper"
	}
	if status&winPrinterStatusPaperJam != 0 {
		return "error", false, "Paper jam detected"
	}
	if status&winPrinterStatusDoorOpen != 0 {
		return "door_open", false, "Printer cover/door is open"
	}
	if status&winPrinterStatusError != 0 || status&winPrinterStatusPaperProblem != 0 || status&winPrinterStatusUserIntervention != 0 {
		return "error", false, "Printer reports an error — check power, paper, and USB cable"
	}
	if status&(winPrinterStatusBusy|winPrinterStatusPrinting) != 0 {
		if jobs > 0 {
			return "busy", true, fmt.Sprintf("Printing (%d job(s) in queue)", jobs)
		}
		return "busy", true, "Printing"
	}
	if jobs > 0 {
		return "ready", true, fmt.Sprintf("%d job(s) currently in Windows queue", jobs)
	}
	return "ready", true, "Ready"
}

var virtualPrinterKeywords = []string{
	"microsoft print to pdf",
	"microsoft xps",
	"onenote",
	"fax",
	"send to onenote",
	"adobe pdf",
	"foxit",
	"cutepdf",
	"pdfcreator",
	"anydesk",
	"teamviewer",
}

var thermalPrinterKeywords = []string{
	"pos",
	"receipt",
	"thermal",
	"xp-",
	"xprinter",
	"epson",
	"tm-t",
	"tm-m",
	"tm-u",
	"star ",
	"tsp",
	"bixolon",
	"srp-",
	"rongta",
	"rp80",
	"rp58",
	"sunmi",
	"zywell",
	"gprinter",
	"gp-",
	"citizen",
	"ct-s",
	"sewoo",
	"munbyn",
	"hprt",
	"80mm",
	"58mm",
	"generic / text only",
	"esc/pos",
}

// ClassifyPrinter determines transport type, virtual flag, and thermal receipt likelihood.
func ClassifyPrinter(name, port, driver string) (transport string, isVirtual bool, isThermal bool) {
	lowerName := strings.ToLower(strings.TrimSpace(name))
	lowerPort := strings.ToLower(strings.TrimSpace(port))
	lowerDriver := strings.ToLower(strings.TrimSpace(driver))
	combined := lowerName + " " + lowerDriver

	for _, kw := range virtualPrinterKeywords {
		if strings.Contains(lowerName, kw) || strings.Contains(lowerDriver, kw) {
			isVirtual = true
			break
		}
	}

	switch {
	case isVirtual || lowerPort == "portprompt:" || lowerPort == "nul:" || strings.HasPrefix(lowerPort, "shr") || strings.Contains(lowerPort, "pdf") || strings.Contains(lowerPort, "xps"):
		transport = "virtual"
		isVirtual = true
	case strings.HasPrefix(lowerPort, "usb") || strings.HasPrefix(lowerPort, "dot4") || strings.Contains(lowerPort, "usbprint"):
		transport = "usb"
	case strings.HasPrefix(lowerPort, "com"):
		transport = "serial"
	case strings.HasPrefix(lowerPort, "ip_") || strings.HasPrefix(lowerPort, "tcp") || strings.HasPrefix(lowerPort, "wsd") || net.ParseIP(strings.TrimSpace(port)) != nil:
		transport = "network"
	default:
		transport = "other"
	}

	if !isVirtual {
		for _, kw := range thermalPrinterKeywords {
			if strings.Contains(combined, kw) {
				isThermal = true
				break
			}
		}
		if transport == "usb" && strings.Contains(lowerDriver, "generic") {
			isThermal = true
		}
	}

	return transport, isVirtual, isThermal
}

// SortDiscoveredPrinters orders printers so the best POS receipt candidates appear first:
// online thermal USB printers -> thermal printers -> other USB/physical printers -> virtual printers.
func SortDiscoveredPrinters(printers []DiscoveredPrinter) {
	score := func(p DiscoveredPrinter) int {
		s := 0
		if !p.IsVirtual {
			s += 100
		}
		if p.IsOnline {
			s += 40
		}
		if p.IsThermal {
			s += 30
		}
		if p.Transport == "usb" {
			s += 20
		}
		if p.IsDefault && !p.IsVirtual {
			s += 10
		}
		return s
	}

	sort.SliceStable(printers, func(i, j int) bool {
		si, sj := score(printers[i]), score(printers[j])
		if si != sj {
			return si > sj
		}
		return strings.ToLower(printers[i].Name) < strings.ToLower(printers[j].Name)
	})
}

// CollectLocalIPv4s returns non-loopback IPv4 addresses assigned to this host.
func CollectLocalIPv4s() []string {
	ifaces, err := net.Interfaces()
	if err != nil {
		return nil
	}
	seen := make(map[string]struct{})
	var ips []string
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, addr := range addrs {
			var ip net.IP
			switch v := addr.(type) {
			case *net.IPNet:
				ip = v.IP
			case *net.IPAddr:
				ip = v.IP
			}
			if ip == nil || ip.IsLoopback() {
				continue
			}
			v4 := ip.To4()
			if v4 == nil {
				continue
			}
			s := v4.String()
			if _, exists := seen[s]; !exists {
				seen[s] = struct{}{}
				ips = append(ips, s)
			}
		}
	}
	sort.Strings(ips)
	return ips
}

// ValidateNetworkTarget guards against common setup mistakes like pointing LAN printer mode
// at the POS PC's own IP address or localhost.
func ValidateNetworkTarget(ip string, localIPs []string) error {
	trimmed := strings.TrimSpace(ip)
	if trimmed == "" {
		return fmt.Errorf("network_ip is required for network mode")
	}
	lower := strings.ToLower(trimmed)
	if lower == "localhost" || trimmed == "127.0.0.1" || trimmed == "::1" {
		return fmt.Errorf("%s points to this POS computer (loopback), not the thermal printer. Enter the printer's LAN IP address", trimmed)
	}
	for _, local := range localIPs {
		if trimmed == local {
			return fmt.Errorf("%s is this POS computer's own IP address, not the printer's IP. Print a self-test page on the printer to find its LAN IP", trimmed)
		}
	}
	return nil
}
