//go:build !windows

package main

import "fmt"

func openExternalDisplayWindow(string, int, int, int, int) error {
	return fmt.Errorf("managed external display windows are only supported on Windows")
}
