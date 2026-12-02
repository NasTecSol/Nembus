package main

import (
	"crypto/tls"
	"fmt"
	"log"
	"os"
	"sync"
	"time"
)

// reloadingCertLoader loads a TLS certificate/key pair from disk and
// transparently reloads it whenever either file's modification time changes
// (e.g. after Let's Encrypt certbot renewal) without restarting cloud-server.
type reloadingCertLoader struct {
	certFile string
	keyFile  string

	mu          sync.RWMutex
	cert        *tls.Certificate
	certModTime time.Time
	keyModTime  time.Time
}

func newReloadingCertLoader(certFile, keyFile string) (*reloadingCertLoader, error) {
	loader := &reloadingCertLoader{
		certFile: certFile,
		keyFile:  keyFile,
	}
	if err := loader.reload(); err != nil {
		return nil, err
	}
	return loader, nil
}

func (l *reloadingCertLoader) reload() error {
	certInfo, err := os.Stat(l.certFile)
	if err != nil {
		return fmt.Errorf("stat TLS cert %q: %w", l.certFile, err)
	}
	keyInfo, err := os.Stat(l.keyFile)
	if err != nil {
		return fmt.Errorf("stat TLS key %q: %w", l.keyFile, err)
	}
	pair, err := tls.LoadX509KeyPair(l.certFile, l.keyFile)
	if err != nil {
		return fmt.Errorf("load TLS key pair: %w", err)
	}
	l.mu.Lock()
	l.cert = &pair
	l.certModTime = certInfo.ModTime()
	l.keyModTime = keyInfo.ModTime()
	l.mu.Unlock()
	return nil
}

func (l *reloadingCertLoader) GetCertificate(_ *tls.ClientHelloInfo) (*tls.Certificate, error) {
	certInfo, certErr := os.Stat(l.certFile)
	keyInfo, keyErr := os.Stat(l.keyFile)

	l.mu.RLock()
	current := l.cert
	needsReload := certErr == nil && keyErr == nil &&
		(!certInfo.ModTime().Equal(l.certModTime) || !keyInfo.ModTime().Equal(l.keyModTime))
	l.mu.RUnlock()

	if needsReload {
		if err := l.reload(); err != nil {
			log.Printf("⚠️ gRPC TLS cert reload failed (continuing with existing cert): %v", err)
			return current, nil
		}
		log.Printf("🔄 gRPC TLS certificate reloaded from %s", l.certFile)
		l.mu.RLock()
		current = l.cert
		l.mu.RUnlock()
	}

	return current, nil
}
