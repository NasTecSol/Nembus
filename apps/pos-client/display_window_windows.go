//go:build windows

package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
)

func openExternalDisplayWindow(url string, left, top, width, height int) error {
	edge, err := findEdge()
	if err != nil {
		return err
	}
	args := []string{
		"--app=" + url,
		"--new-window",
		fmt.Sprintf("--window-position=%d,%d", left, top),
		fmt.Sprintf("--window-size=%d,%d", width, height),
		"--start-fullscreen",
	}
	cmd := exec.Command(edge, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x00000200}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("launch Edge display: %w", err)
	}
	go func() { _ = cmd.Wait() }()
	return nil
}

func findEdge() (string, error) {
	if path, err := exec.LookPath("msedge.exe"); err == nil {
		return path, nil
	}
	for _, root := range []string{os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramFiles"), os.Getenv("LOCALAPPDATA")} {
		if root == "" {
			continue
		}
		candidate := filepath.Join(root, "Microsoft", "Edge", "Application", "msedge.exe")
		if _, err := os.Stat(candidate); err == nil {
			return candidate, nil
		}
	}
	return "", fmt.Errorf("Microsoft Edge was not found")
}
