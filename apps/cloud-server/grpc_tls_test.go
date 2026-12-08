package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"math/big"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func writeTestCertPair(t *testing.T, certPath, keyPath, cn string, serial int64) {
	t.Helper()
	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatalf("generate key: %v", err)
	}
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(serial),
		Subject:      pkix.Name{CommonName: cn},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &priv.PublicKey, priv)
	if err != nil {
		t.Fatalf("create cert: %v", err)
	}
	keyDER, err := x509.MarshalECPrivateKey(priv)
	if err != nil {
		t.Fatalf("marshal key: %v", err)
	}
	certPEM := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	keyPEM := pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: keyDER})
	if err := os.WriteFile(certPath, certPEM, 0600); err != nil {
		t.Fatalf("write cert: %v", err)
	}
	if err := os.WriteFile(keyPath, keyPEM, 0600); err != nil {
		t.Fatalf("write key: %v", err)
	}
}

func TestReloadingCertLoader(t *testing.T) {
	dir := t.TempDir()
	certPath := filepath.Join(dir, "fullchain.pem")
	keyPath := filepath.Join(dir, "privkey.pem")

	writeTestCertPair(t, certPath, keyPath, "v1.nembus.local", 101)
	loader, err := newReloadingCertLoader(certPath, keyPath)
	if err != nil {
		t.Fatalf("newReloadingCertLoader: %v", err)
	}

	c1, err := loader.GetCertificate(nil)
	if err != nil || c1 == nil {
		t.Fatalf("GetCertificate v1: %v", err)
	}
	leaf1, err := x509.ParseCertificate(c1.Certificate[0])
	if err != nil {
		t.Fatalf("parse v1: %v", err)
	}
	if leaf1.Subject.CommonName != "v1.nembus.local" {
		t.Fatalf("got CN %q, want v1.nembus.local", leaf1.Subject.CommonName)
	}

	// Replace cert/key with bumped mtime to simulate certbot renewal.
	writeTestCertPair(t, certPath, keyPath, "v2.nembus.local", 202)
	future := time.Now().Add(2 * time.Second)
	_ = os.Chtimes(certPath, future, future)
	_ = os.Chtimes(keyPath, future, future)

	c2, err := loader.GetCertificate(nil)
	if err != nil || c2 == nil {
		t.Fatalf("GetCertificate v2: %v", err)
	}
	leaf2, err := x509.ParseCertificate(c2.Certificate[0])
	if err != nil {
		t.Fatalf("parse v2: %v", err)
	}
	if leaf2.Subject.CommonName != "v2.nembus.local" {
		t.Fatalf("expected reloaded CN v2.nembus.local, got %q", leaf2.Subject.CommonName)
	}
}
