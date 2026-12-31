//go:build windows

package printing

import (
	"fmt"
	"net"
	"sort"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

// ─── Unified dispatcher ───────────────────────────────────────────────────────

// Print sends raw ESC/POS data to the printer described by cfg.
func Print(cfg PrinterConfig, data []byte) error {
	netPort := cfg.NetworkPort
	if netPort == "" {
		netPort = "9100"
	}

	switch cfg.Mode {
	case "usb":
		if cfg.PrinterName == "" {
			return fmt.Errorf("printer_name is required for USB mode")
		}
		return printViaWindowsSpooler(cfg.PrinterName, data)
	case "serial":
		if cfg.SerialPort == "" {
			return fmt.Errorf("serial_port is required for serial mode")
		}
		return printViaCOMPort(cfg.SerialPort, cfg.BaudRate, data)
	case "network":
		if err := ValidateNetworkTarget(cfg.NetworkIP, CollectLocalIPv4s()); err != nil {
			return err
		}
		return printViaNetwork(cfg.NetworkIP, netPort, data)
	default:
		return fmt.Errorf("unsupported printer mode %q; use usb, serial, or network", cfg.Mode)
	}
}

// ─── Discovery & Health Check ─────────────────────────────────────────────────

// printerInfo2W mirrors Windows PRINTER_INFO_2W (winspool.h).
type printerInfo2W struct {
	pServerName         *uint16
	pPrinterName        *uint16
	pShareName          *uint16
	pPortName           *uint16
	pDriverName         *uint16
	pComment            *uint16
	pLocation           *uint16
	pDevMode            uintptr
	pSepFile            *uint16
	pPrintProcessor     *uint16
	pDatatype           *uint16
	pParameters         *uint16
	pSecurityDescriptor uintptr
	Attributes          uint32
	Priority            uint32
	DefaultPriority     uint32
	StartTime           uint32
	UntilTime           uint32
	Status              uint32
	cJobs               uint32
	AveragePPM          uint32
}

const (
	printerEnumLocal       uint32 = 0x00000002
	printerEnumConnections uint32 = 0x00000004
)

func utf16PtrToString(p *uint16) string {
	if p == nil {
		return ""
	}
	return syscall.UTF16ToString((*[1 << 20]uint16)(unsafe.Pointer(p))[:])
}

func getWindowsDefaultPrinter() string {
	winspool, err := syscall.LoadDLL("winspool.drv")
	if err != nil {
		return ""
	}
	proc, err := winspool.FindProc("GetDefaultPrinterW")
	if err != nil {
		return ""
	}
	var size uint32
	proc.Call(0, uintptr(unsafe.Pointer(&size)))
	if size == 0 {
		return ""
	}
	buf := make([]uint16, size)
	r, _, _ := proc.Call(uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&size)))
	if r == 0 {
		return ""
	}
	return syscall.UTF16ToString(buf)
}

func listWindowsPrinters() ([]DiscoveredPrinter, error) {
	winspool, err := syscall.LoadDLL("winspool.drv")
	if err != nil {
		return nil, fmt.Errorf("failed to load winspool.drv: %w", err)
	}
	enumPrinters, err := winspool.FindProc("EnumPrintersW")
	if err != nil {
		return nil, fmt.Errorf("EnumPrintersW not available: %w", err)
	}

	flags := printerEnumLocal | printerEnumConnections
	var needed, returned uint32
	enumPrinters.Call(
		uintptr(flags),
		0,
		2, // Level 2 -> PRINTER_INFO_2W
		0,
		0,
		uintptr(unsafe.Pointer(&needed)),
		uintptr(unsafe.Pointer(&returned)),
	)
	if needed == 0 {
		return []DiscoveredPrinter{}, nil
	}

	buf := make([]byte, needed)
	r, _, callErr := enumPrinters.Call(
		uintptr(flags),
		0,
		2,
		uintptr(unsafe.Pointer(&buf[0])),
		uintptr(needed),
		uintptr(unsafe.Pointer(&needed)),
		uintptr(unsafe.Pointer(&returned)),
	)
	if r == 0 {
		return nil, fmt.Errorf("EnumPrintersW failed: %w", callErr)
	}

	defaultPrinter := strings.ToLower(strings.TrimSpace(getWindowsDefaultPrinter()))
	infoSize := unsafe.Sizeof(printerInfo2W{})
	printers := make([]DiscoveredPrinter, 0, returned)

	for i := uint32(0); i < returned; i++ {
		info := (*printerInfo2W)(unsafe.Pointer(&buf[uintptr(i)*infoSize]))
		name := strings.TrimSpace(utf16PtrToString(info.pPrinterName))
		if name == "" {
			continue
		}
		port := strings.TrimSpace(utf16PtrToString(info.pPortName))
		driver := strings.TrimSpace(utf16PtrToString(info.pDriverName))
		jobs := int(info.cJobs)
		transport, isVirtual, isThermal := ClassifyPrinter(name, port, driver)
		status, online, detail := DecodeWindowsPrinterStatus(info.Status, info.Attributes, jobs)

		printers = append(printers, DiscoveredPrinter{
			Name:         name,
			Port:         port,
			Driver:       driver,
			Transport:    transport,
			Status:       status,
			StatusDetail: detail,
			JobsQueued:   jobs,
			IsDefault:    defaultPrinter != "" && strings.ToLower(name) == defaultPrinter,
			IsThermal:    isThermal,
			IsOnline:     online,
			IsVirtual:    isVirtual,
		})
	}

	SortDiscoveredPrinters(printers)
	return printers, nil
}

// listWindowsSerialPorts enumerates active COM ports from HKLM\HARDWARE\DEVICEMAP\SERIALCOMM.
func listWindowsSerialPorts() []DiscoveredSerialPort {
	advapi32, err := syscall.LoadDLL("advapi32.dll")
	if err != nil {
		return []DiscoveredSerialPort{}
	}
	regOpenKeyEx, err := advapi32.FindProc("RegOpenKeyExW")
	if err != nil {
		return []DiscoveredSerialPort{}
	}
	regEnumValue, err := advapi32.FindProc("RegEnumValueW")
	if err != nil {
		return []DiscoveredSerialPort{}
	}
	regCloseKey, err := advapi32.FindProc("RegCloseKey")
	if err != nil {
		return []DiscoveredSerialPort{}
	}

	subKey, _ := syscall.UTF16PtrFromString(`HARDWARE\DEVICEMAP\SERIALCOMM`)
	var hKey syscall.Handle
	const hkeyLocalMachine = 0x80000002
	const keyRead = 0x20019

	r, _, _ := regOpenKeyEx.Call(
		uintptr(hkeyLocalMachine),
		uintptr(unsafe.Pointer(subKey)),
		0,
		uintptr(keyRead),
		uintptr(unsafe.Pointer(&hKey)),
	)
	if r != 0 {
		return []DiscoveredSerialPort{}
	}
	defer regCloseKey.Call(uintptr(hKey))

	var ports []DiscoveredSerialPort
	for idx := uint32(0); idx < 64; idx++ {
		nameBuf := make([]uint16, 256)
		nameLen := uint32(len(nameBuf))
		dataBuf := make([]uint16, 256)
		dataBytes := uint32(len(dataBuf) * 2)
		var valType uint32

		rc, _, _ := regEnumValue.Call(
			uintptr(hKey),
			uintptr(idx),
			uintptr(unsafe.Pointer(&nameBuf[0])),
			uintptr(unsafe.Pointer(&nameLen)),
			0,
			uintptr(unsafe.Pointer(&valType)),
			uintptr(unsafe.Pointer(&dataBuf[0])),
			uintptr(unsafe.Pointer(&dataBytes)),
		)
		if rc != 0 {
			break
		}
		portName := strings.TrimSpace(syscall.UTF16ToString(dataBuf))
		desc := strings.TrimSpace(syscall.UTF16ToString(nameBuf))
		if portName != "" {
			ports = append(ports, DiscoveredSerialPort{
				Port:        portName,
				Description: desc,
			})
		}
	}

	sort.Slice(ports, func(i, j int) bool {
		return ports[i].Port < ports[j].Port
	})
	return ports
}

// DiscoverPrinters enumerates installed Windows printers, active COM ports, and local IPs.
func DiscoverPrinters() (*DiscoveryResult, error) {
	printers, err := listWindowsPrinters()
	if err != nil {
		return nil, err
	}
	return &DiscoveryResult{
		Platform:    "windows",
		Supported:   true,
		Printers:    printers,
		SerialPorts: listWindowsSerialPorts(),
		LocalIPs:    CollectLocalIPv4s(),
	}, nil
}

// inspectOpenPrinter reads PRINTER_INFO_2W for an already-opened Windows printer handle.
func inspectOpenPrinter(winspool *syscall.DLL, hPrinter uintptr) (*DiscoveredPrinter, error) {
	getPrinter, err := winspool.FindProc("GetPrinterW")
	if err != nil {
		return nil, err
	}
	var needed uint32
	getPrinter.Call(hPrinter, 2, 0, 0, uintptr(unsafe.Pointer(&needed)))
	if needed == 0 {
		return nil, fmt.Errorf("GetPrinterW returned empty buffer size")
	}
	buf := make([]byte, needed)
	r, _, callErr := getPrinter.Call(
		hPrinter,
		2,
		uintptr(unsafe.Pointer(&buf[0])),
		uintptr(needed),
		uintptr(unsafe.Pointer(&needed)),
	)
	if r == 0 {
		return nil, callErr
	}
	info := (*printerInfo2W)(unsafe.Pointer(&buf[0]))
	name := strings.TrimSpace(utf16PtrToString(info.pPrinterName))
	port := strings.TrimSpace(utf16PtrToString(info.pPortName))
	driver := strings.TrimSpace(utf16PtrToString(info.pDriverName))
	jobs := int(info.cJobs)
	transport, isVirtual, isThermal := ClassifyPrinter(name, port, driver)
	status, online, detail := DecodeWindowsPrinterStatus(info.Status, info.Attributes, jobs)

	return &DiscoveredPrinter{
		Name:         name,
		Port:         port,
		Driver:       driver,
		Transport:    transport,
		Status:       status,
		StatusDetail: detail,
		JobsQueued:   jobs,
		IsThermal:    isThermal,
		IsOnline:     online,
		IsVirtual:    isVirtual,
	}, nil
}

// CheckConnection tests whether the configured printer is reachable and ready without printing paper.
func CheckConnection(cfg PrinterConfig) ConnectionCheckResult {
	start := time.Now()
	netPort := cfg.NetworkPort
	if netPort == "" {
		netPort = "9100"
	}

	switch cfg.Mode {
	case "usb":
		if strings.TrimSpace(cfg.PrinterName) == "" {
			return ConnectionCheckResult{
				OK: false, Mode: "usb", Status: "invalid",
				Message: "Printer queue name is required for USB mode.",
			}
		}
		winspool, err := syscall.LoadDLL("winspool.drv")
		if err != nil {
			return ConnectionCheckResult{
				OK: false, Mode: "usb", Target: cfg.PrinterName, Status: "error",
				Message: fmt.Sprintf("Windows spooler unavailable: %v", err),
			}
		}
		openPrinter := winspool.MustFindProc("OpenPrinterW")
		closePrinter := winspool.MustFindProc("ClosePrinter")
		namePtr, _ := syscall.UTF16PtrFromString(cfg.PrinterName)
		var hPrinter uintptr
		r, _, callErr := openPrinter.Call(
			uintptr(unsafe.Pointer(namePtr)),
			uintptr(unsafe.Pointer(&hPrinter)),
			0,
		)
		if r == 0 {
			return ConnectionCheckResult{
				OK: false, Mode: "usb", Target: cfg.PrinterName, Status: "not_found",
				Message: fmt.Sprintf("Printer %q not found in Windows (%v). Click Scan USB Printers to pick an installed printer.", cfg.PrinterName, callErr),
			}
		}
		defer closePrinter.Call(hPrinter)

		info, inspectErr := inspectOpenPrinter(winspool, hPrinter)
		if inspectErr != nil || info == nil {
			return ConnectionCheckResult{
				OK: true, Mode: "usb", Target: cfg.PrinterName, Status: "ready",
				Message:   fmt.Sprintf("Connected to Windows printer %q.", cfg.PrinterName),
				LatencyMs: time.Since(start).Milliseconds(),
			}
		}
		if !info.IsOnline {
			return ConnectionCheckResult{
				OK: false, Mode: "usb", Target: info.Name, Status: info.Status,
				Port: info.Port, Driver: info.Driver, JobsQueued: info.JobsQueued,
				LatencyMs: time.Since(start).Milliseconds(),
				Message: fmt.Sprintf("Printer %q is %s (%s, port %s, %d job(s) queued).",
					info.Name, info.Status, info.StatusDetail, info.Port, info.JobsQueued),
			}
		}
		msg := fmt.Sprintf("Printer %q is ready on port %s.", info.Name, info.Port)
		if info.JobsQueued > 0 {
			msg = fmt.Sprintf("Printer %q is online on port %s, but has %d job(s) queued — if nothing is printing, check the USB cable or port mapping in Windows.",
				info.Name, info.Port, info.JobsQueued)
		}
		return ConnectionCheckResult{
			OK: true, Mode: "usb", Target: info.Name, Status: info.Status,
			Port: info.Port, Driver: info.Driver, JobsQueued: info.JobsQueued,
			LatencyMs: time.Since(start).Milliseconds(),
			Message:   msg,
		}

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

	case "serial":
		port := strings.TrimSpace(cfg.SerialPort)
		if port == "" {
			return ConnectionCheckResult{
				OK: false, Mode: "serial", Status: "invalid",
				Message: "COM port is required for serial mode.",
			}
		}
		portPath := `\\.\` + port
		ptr, err := syscall.UTF16PtrFromString(portPath)
		if err != nil {
			return ConnectionCheckResult{
				OK: false, Mode: "serial", Target: port, Status: "error", Message: err.Error(),
			}
		}
		h, err := syscall.CreateFile(ptr, syscall.GENERIC_WRITE, 0, nil, syscall.OPEN_EXISTING, 0, 0)
		if err != nil || h == syscall.InvalidHandle {
			return ConnectionCheckResult{
				OK: false, Mode: "serial", Target: port, Status: "unreachable",
				LatencyMs: time.Since(start).Milliseconds(),
				Message:   fmt.Sprintf("Cannot open %s: %v", port, err),
			}
		}
		_ = syscall.CloseHandle(h)
		return ConnectionCheckResult{
			OK: true, Mode: "serial", Target: port, Status: "ready",
			LatencyMs: time.Since(start).Milliseconds(),
			Message:   fmt.Sprintf("Serial port %s opened successfully.", port),
		}

	default:
		return ConnectionCheckResult{
			OK: false, Mode: cfg.Mode, Status: "invalid",
			Message: fmt.Sprintf("Unsupported printer mode %q.", cfg.Mode),
		}
	}
}

// ─── USB – Windows spooler ────────────────────────────────────────────────────

// printViaWindowsSpooler sends raw bytes using winspool.drv.
// Works with USB printers installed as "Generic / Text Only".
func printViaWindowsSpooler(printerName string, data []byte) error {
	winspool := syscall.MustLoadDLL("winspool.drv")
	openPrinter := winspool.MustFindProc("OpenPrinterW")
	startDoc := winspool.MustFindProc("StartDocPrinterW")
	startPage := winspool.MustFindProc("StartPagePrinter")
	writePrinter := winspool.MustFindProc("WritePrinter")
	endPage := winspool.MustFindProc("EndPagePrinter")
	endDoc := winspool.MustFindProc("EndDocPrinter")
	closePrinter := winspool.MustFindProc("ClosePrinter")

	type DocInfo1 struct {
		DocName    *uint16
		OutputFile *uint16
		Datatype   *uint16
	}

	namePtr, _ := syscall.UTF16PtrFromString(printerName)
	datatype, _ := syscall.UTF16PtrFromString("RAW")
	docName, _ := syscall.UTF16PtrFromString("POS Receipt")

	var hPrinter uintptr
	r, _, err := openPrinter.Call(
		uintptr(unsafe.Pointer(namePtr)),
		uintptr(unsafe.Pointer(&hPrinter)),
		0,
	)
	if r == 0 {
		return fmt.Errorf("OpenPrinter failed for %q: %w", printerName, err)
	}
	defer closePrinter.Call(hPrinter)

	// Fail fast if Windows already knows the printer is offline, paused, out of paper, or errored,
	// instead of silently dumping another job into a stalled Windows print queue.
	if info, inspectErr := inspectOpenPrinter(winspool, hPrinter); inspectErr == nil && info != nil && !info.IsOnline {
		return fmt.Errorf("printer %q is %s (%s; port %s, %d job(s) queued)",
			info.Name, info.Status, info.StatusDetail, info.Port, info.JobsQueued)
	}

	di := DocInfo1{DocName: docName, OutputFile: nil, Datatype: datatype}
	r, _, err = startDoc.Call(hPrinter, 1, uintptr(unsafe.Pointer(&di)))
	if r == 0 {
		return fmt.Errorf("StartDocPrinter failed: %w", err)
	}
	defer endDoc.Call(hPrinter)

	r, _, err = startPage.Call(hPrinter)
	if r == 0 {
		return fmt.Errorf("StartPagePrinter failed: %w", err)
	}
	defer endPage.Call(hPrinter)

	var written uint32
	r, _, err = writePrinter.Call(
		hPrinter,
		uintptr(unsafe.Pointer(&data[0])),
		uintptr(len(data)),
		uintptr(unsafe.Pointer(&written)),
	)
	if r == 0 {
		return fmt.Errorf("WritePrinter failed: %w", err)
	}

	return nil
}

// ─── Serial – COM port ────────────────────────────────────────────────────────

// printViaCOMPort sends raw bytes to a serial COM port (default 9600 baud, 8N1).
func printViaCOMPort(port string, baudRate int, data []byte) error {
	if baudRate <= 0 {
		baudRate = 9600
	}
	portPath := `\\.\` + port
	ptr, err := syscall.UTF16PtrFromString(portPath)
	if err != nil {
		return err
	}

	h, err := syscall.CreateFile(
		ptr,
		syscall.GENERIC_WRITE,
		0, nil,
		syscall.OPEN_EXISTING,
		0, 0,
	)
	if err != nil || h == syscall.InvalidHandle {
		return fmt.Errorf("cannot open %s: %w", port, err)
	}
	defer syscall.CloseHandle(h)

	// DCB – serial port config
	type DCB struct {
		DCBlength  uint32
		BaudRate   uint32
		Flags      uint32
		wReserved  uint16
		XonLim     uint16
		XoffLim    uint16
		ByteSize   byte
		Parity     byte
		StopBits   byte
		XonChar    byte
		XoffChar   byte
		ErrorChar  byte
		EofChar    byte
		EvtChar    byte
		wReserved1 uint16
	}
	dcb := DCB{DCBlength: 28, BaudRate: uint32(baudRate), ByteSize: 8}
	kernel32 := syscall.MustLoadDLL("kernel32.dll")
	setCommState := kernel32.MustFindProc("SetCommState")
	setCommState.Call(uintptr(h), uintptr(unsafe.Pointer(&dcb)))

	var written uint32
	if err = syscall.WriteFile(h, data, &written, nil); err != nil {
		return fmt.Errorf("write to %s failed: %w", port, err)
	}
	return nil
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
