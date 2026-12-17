//go:build !windows

package printing

import (
	coreprinting "github.com/NasTecSol/nembus-core/printing"
)

// PrinterConfig aliases the core package's configuration type.
type PrinterConfig = coreprinting.PrinterConfig

// Print delegates to the core package's Print function.
func Print(cfg PrinterConfig, data []byte) error {
	return coreprinting.Print(cfg, data)
}