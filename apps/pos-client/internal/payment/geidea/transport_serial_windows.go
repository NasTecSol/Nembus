//go:build windows

package geidea

import (
	"fmt"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

// SerialTransport implements Transport over Windows COM port
type SerialTransport struct {
	handle syscall.Handle
	port   string
}

// COMMTIMEOUTS structure for Windows Win32
type COMMTIMEOUTS struct {
	ReadIntervalTimeout         uint32
	ReadTotalTimeoutMultiplier  uint32
	ReadTotalTimeoutConstant    uint32
	WriteTotalTimeoutMultiplier uint32
	WriteTotalTimeoutConstant   uint32
}

// DCB structure for Windows Win32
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

const (
	dcbFlagBinary        uint32 = 1 << 0
	dcbFlagDtrControlEn  uint32 = 1 << 4  // DTR_CONTROL_ENABLE (required for USB-CDC virtual COM terminals)
	dcbFlagRtsControlEn  uint32 = 1 << 12 // RTS_CONTROL_ENABLE
	purgeAllCommBuffers  uint32 = 0x000F  // PURGE_TXABORT | PURGE_RXABORT | PURGE_TXCLEAR | PURGE_RXCLEAR
	regErrorNoMoreItems         = 259     // ERROR_NO_MORE_ITEMS
)

var (
	modKernel32         = syscall.NewLazyDLL("kernel32.dll")
	procGetCommState    = modKernel32.NewProc("GetCommState")
	procSetCommState    = modKernel32.NewProc("SetCommState")
	procSetCommTimeouts = modKernel32.NewProc("SetCommTimeouts")
	procSetupComm       = modKernel32.NewProc("SetupComm")
	procPurgeComm       = modKernel32.NewProc("PurgeComm")

	modAdvapi32       = syscall.NewLazyDLL("advapi32.dll")
	procRegEnumValueW = modAdvapi32.NewProc("RegEnumValueW")
)

// NewSerialTransport opens a Windows COM port for Geidea terminal communication.
// It enables DTR and RTS in the Win32 DCB (required by USB-CDC virtual COM terminals)
// and purges any stale bytes before returning.
func NewSerialTransport(port string, baudRate int) (*SerialTransport, error) {
	port = strings.ToUpper(strings.TrimSpace(port))
	if port == "" {
		return nil, fmt.Errorf("serial port name is required")
	}
	if baudRate <= 0 {
		baudRate = 38400
	}

	portPath := `\\.\` + port
	ptr, err := syscall.UTF16PtrFromString(portPath)
	if err != nil {
		return nil, fmt.Errorf("invalid port name %s: %w", port, err)
	}

	h, err := syscall.CreateFile(
		ptr,
		syscall.GENERIC_READ|syscall.GENERIC_WRITE,
		0,
		nil,
		syscall.OPEN_EXISTING,
		0,
		0,
	)
	if err != nil || h == syscall.InvalidHandle {
		return nil, fmt.Errorf("cannot open COM port %s: %w", port, err)
	}

	// Read current DCB first so driver-specific defaults are preserved, then apply 8N1 + DTR/RTS
	var dcb DCB
	dcb.DCBlength = uint32(unsafe.Sizeof(dcb))
	_, _, _ = procGetCommState.Call(uintptr(h), uintptr(unsafe.Pointer(&dcb)))

	dcb.DCBlength = uint32(unsafe.Sizeof(dcb))
	dcb.BaudRate = uint32(baudRate)
	dcb.ByteSize = 8
	dcb.Parity = 0   // NOPARITY
	dcb.StopBits = 0 // ONESTOPBIT
	dcb.Flags = dcbFlagBinary | dcbFlagDtrControlEn | dcbFlagRtsControlEn

	r, _, err := procSetCommState.Call(uintptr(h), uintptr(unsafe.Pointer(&dcb)))
	if r == 0 {
		syscall.CloseHandle(h)
		return nil, fmt.Errorf("SetCommState failed on %s (%d baud): %w", port, baudRate, err)
	}

	// Configure driver queue sizes and flush stale RX/TX buffers
	_, _, _ = procSetupComm.Call(uintptr(h), 4096, 4096)
	_, _, _ = procPurgeComm.Call(uintptr(h), uintptr(purgeAllCommBuffers))

	// Set Comm Timeouts (responsive chunk reads so probe/cancel deadlines are honored promptly)
	timeouts := COMMTIMEOUTS{
		ReadIntervalTimeout:         50,
		ReadTotalTimeoutMultiplier:  5,
		ReadTotalTimeoutConstant:    250,
		WriteTotalTimeoutMultiplier: 10,
		WriteTotalTimeoutConstant:   1000,
	}
	r, _, err = procSetCommTimeouts.Call(uintptr(h), uintptr(unsafe.Pointer(&timeouts)))
	if r == 0 {
		syscall.CloseHandle(h)
		return nil, fmt.Errorf("SetCommTimeouts failed on %s: %w", port, err)
	}

	return &SerialTransport{handle: h, port: port}, nil
}

// ListSerialPorts enumerates active Windows COM ports from HKLM\HARDWARE\DEVICEMAP\SERIALCOMM,
// prioritizing USB-CDC / virtual COM ports ahead of legacy serial ports.
func ListSerialPorts() ([]SerialPortInfo, error) {
	subkey, err := syscall.UTF16PtrFromString(`HARDWARE\DEVICEMAP\SERIALCOMM`)
	if err != nil {
		return nil, err
	}

	var key syscall.Handle
	if err := syscall.RegOpenKeyEx(syscall.HKEY_LOCAL_MACHINE, subkey, 0, syscall.KEY_READ, &key); err != nil {
		// Registry key may not exist if no COM ports are currently attached
		return []SerialPortInfo{}, nil
	}
	defer syscall.RegCloseKey(key)

	var ports []SerialPortInfo
	seen := make(map[string]bool)

	for idx := uint32(0); ; idx++ {
		nameBuf := make([]uint16, 256)
		nameLen := uint32(len(nameBuf))
		dataBuf := make([]uint16, 256)
		dataLenBytes := uint32(len(dataBuf) * 2)
		var valType uint32

		ret, _, _ := procRegEnumValueW.Call(
			uintptr(key),
			uintptr(idx),
			uintptr(unsafe.Pointer(&nameBuf[0])),
			uintptr(unsafe.Pointer(&nameLen)),
			0,
			uintptr(unsafe.Pointer(&valType)),
			uintptr(unsafe.Pointer(&dataBuf[0])),
			uintptr(unsafe.Pointer(&dataLenBytes)),
		)
		if ret == regErrorNoMoreItems {
			break
		}
		if ret != 0 {
			continue
		}

		deviceName := syscall.UTF16ToString(nameBuf[:nameLen])
		portName := strings.ToUpper(strings.TrimSpace(syscall.UTF16ToString(dataBuf[:dataLenBytes/2])))
		if portName == "" || seen[portName] {
			continue
		}
		seen[portName] = true

		isUSB := isUSBSerialDevice(deviceName)
		label := formatSerialPortLabel(portName, deviceName, isUSB)
		ports = append(ports, SerialPortInfo{
			Port:       portName,
			DeviceName: deviceName,
			Label:      label,
			IsUSB:      isUSB,
		})
	}

	sortSerialPorts(ports)
	return ports, nil
}

func isUSBSerialDevice(deviceName string) bool {
	upper := strings.ToUpper(deviceName)
	for _, token := range []string{"USBSER", "USB", "VCP", "SILAB", "FTDI", "PROLIFIC", "CDC", "WINUSB", "PAX", "INGENICO", "NEWLAND", "GEIDEA"} {
		if strings.Contains(upper, token) {
			return true
		}
	}
	return false
}

func formatSerialPortLabel(port, deviceName string, isUSB bool) string {
	upper := strings.ToUpper(deviceName)
	switch {
	case isUSB:
		return fmt.Sprintf("%s (USB Serial)", port)
	case strings.Contains(upper, "BTH"):
		return fmt.Sprintf("%s (Bluetooth)", port)
	default:
		return fmt.Sprintf("%s (Serial Port)", port)
	}
}

func sortSerialPorts(ports []SerialPortInfo) {
	sort.Slice(ports, func(i, j int) bool {
		if ports[i].IsUSB != ports[j].IsUSB {
			return ports[i].IsUSB
		}
		return comPortNumber(ports[i].Port) < comPortNumber(ports[j].Port)
	})
}

func comPortNumber(port string) int {
	trimmed := strings.TrimPrefix(strings.ToUpper(strings.TrimSpace(port)), "COM")
	n, err := strconv.Atoi(trimmed)
	if err != nil {
		return 9999
	}
	return n
}

func (s *SerialTransport) Write(data []byte) error {
	var written uint32
	if err := syscall.WriteFile(s.handle, data, &written, nil); err != nil {
		return fmt.Errorf("write to serial %s failed: %w", s.port, err)
	}
	return nil
}

func (s *SerialTransport) Read(buf []byte) (int, error) {
	var bytesRead uint32
	if err := syscall.ReadFile(s.handle, buf, &bytesRead, nil); err != nil {
		return 0, fmt.Errorf("read from serial %s failed: %w", s.port, err)
	}
	return int(bytesRead), nil
}

func (s *SerialTransport) SetReadDeadline(deadline time.Time) error {
	// Handled via COMMTIMEOUTS in Win32
	return nil
}

func (s *SerialTransport) Close() error {
	if s.handle != syscall.InvalidHandle {
		return syscall.CloseHandle(s.handle)
	}
	return nil
}
