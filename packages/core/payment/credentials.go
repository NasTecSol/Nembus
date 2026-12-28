package payment

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
)

const (
	// MasterKeyEnv names the environment variable holding the payment credential master key.
	// Accepted formats: base64-encoded 32 bytes, 64-char hex, or a high-entropy passphrase
	// (hashed with SHA-256 to derive the AES-256 key).
	MasterKeyEnv = "NEMBUS_PAYMENT_MASTER_KEY"

	// SealedCredentialsKey is the tenant_payment_methods.config field holding the sealed secret envelope.
	SealedCredentialsKey = "sealed_credentials"

	sealedSecretVersion = 1
	sealedSecretAlgo    = "aes-256-gcm"
)

// Credentials holds decrypted tenant-scoped gateway secrets. It is never returned from
// APIs and must only be persisted sealed inside tenant_payment_methods.config.
type Credentials struct {
	Provider   string            `json:"provider,omitempty"`
	MerchantID string            `json:"merchant_id,omitempty"`
	Secret     string            `json:"secret,omitempty"` // HMAC integrity salt / shared secret / password
	Password   string            `json:"password,omitempty"`
	PrivateKey string            `json:"private_key,omitempty"`
	PublicKey  string            `json:"public_key,omitempty"`
	Extra      map[string]string `json:"extra,omitempty"`
}

// HasSecret reports whether at least one secret-bearing field is populated.
func (c Credentials) HasSecret() bool {
	return strings.TrimSpace(c.Secret) != "" ||
		strings.TrimSpace(c.Password) != "" ||
		strings.TrimSpace(c.PrivateKey) != ""
}

// SealedSecret is an authenticated AES-256-GCM envelope stored in tenant config.
type SealedSecret struct {
	Version    int    `json:"v"`
	Algorithm  string `json:"alg"`
	Nonce      string `json:"nonce"`
	Ciphertext string `json:"ciphertext"`
}

// DeriveMasterKey derives a 32-byte AES-256 key from a raw key string.
// It accepts base64-encoded 32-byte keys, 64-char hex keys, or derives SHA-256
// over any other non-empty passphrase.
func DeriveMasterKey(raw string) ([]byte, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, fmt.Errorf("%w: master key is empty", ErrMissingCredentials)
	}
	if decoded, err := base64.StdEncoding.DecodeString(trimmed); err == nil && len(decoded) == 32 {
		return decoded, nil
	}
	if len(trimmed) == 64 {
		if decoded, err := hex.DecodeString(trimmed); err == nil && len(decoded) == 32 {
			return decoded, nil
		}
	}
	sum := sha256.Sum256([]byte(trimmed))
	return sum[:], nil
}

// MasterKeyFromEnv loads the master key from NEMBUS_PAYMENT_MASTER_KEY.
func MasterKeyFromEnv() ([]byte, error) {
	return DeriveMasterKey(os.Getenv(MasterKeyEnv))
}

// CredentialAAD builds the tenant-scoped associated data binding a sealed secret
// to an organization + provider so ciphertext cannot be replayed across tenants.
func CredentialAAD(organizationID int32, provider string) string {
	return fmt.Sprintf("tenant:%d|provider:%s", organizationID, normalizeProvider(provider))
}

// SealBytes encrypts plaintext with AES-256-GCM using the given AAD.
func SealBytes(masterKey []byte, aad string, plaintext []byte) (*SealedSecret, error) {
	if len(masterKey) != 32 {
		return nil, fmt.Errorf("%w: master key must be 32 bytes", ErrInvalidRequest)
	}
	block, err := aes.NewCipher(masterKey)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return nil, err
	}
	ciphertext := gcm.Seal(nil, nonce, plaintext, []byte(aad))
	return &SealedSecret{
		Version:    sealedSecretVersion,
		Algorithm:  sealedSecretAlgo,
		Nonce:      base64.StdEncoding.EncodeToString(nonce),
		Ciphertext: base64.StdEncoding.EncodeToString(ciphertext),
	}, nil
}

// OpenBytes decrypts a SealedSecret with AES-256-GCM using the given AAD.
func OpenBytes(masterKey []byte, aad string, sealed *SealedSecret) ([]byte, error) {
	if sealed == nil {
		return nil, fmt.Errorf("%w: sealed secret is nil", ErrMissingCredentials)
	}
	if len(masterKey) != 32 {
		return nil, fmt.Errorf("%w: master key must be 32 bytes", ErrInvalidRequest)
	}
	if sealed.Version != 0 && sealed.Version != sealedSecretVersion {
		return nil, fmt.Errorf("%w: unsupported sealed secret version %d", ErrInvalidRequest, sealed.Version)
	}
	nonce, err := base64.StdEncoding.DecodeString(sealed.Nonce)
	if err != nil {
		return nil, fmt.Errorf("%w: invalid sealed nonce", ErrInvalidRequest)
	}
	ciphertext, err := base64.StdEncoding.DecodeString(sealed.Ciphertext)
	if err != nil {
		return nil, fmt.Errorf("%w: invalid sealed ciphertext", ErrInvalidRequest)
	}
	block, err := aes.NewCipher(masterKey)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	if len(nonce) != gcm.NonceSize() {
		return nil, fmt.Errorf("%w: invalid sealed nonce length", ErrInvalidRequest)
	}
	plaintext, err := gcm.Open(nil, nonce, ciphertext, []byte(aad))
	if err != nil {
		return nil, fmt.Errorf("%w: unable to decrypt sealed credentials", ErrMissingCredentials)
	}
	return plaintext, nil
}

// SealCredentials encrypts tenant credentials into an envelope bound to org+provider.
func SealCredentials(masterKey []byte, organizationID int32, creds Credentials) (*SealedSecret, error) {
	if !creds.HasSecret() {
		return nil, fmt.Errorf("%w: credentials contain no secret material", ErrMissingCredentials)
	}
	provider := normalizeProvider(creds.Provider)
	payload, err := json.Marshal(creds)
	if err != nil {
		return nil, err
	}
	return SealBytes(masterKey, CredentialAAD(organizationID, provider), payload)
}

// OpenCredentials decrypts a tenant's sealed credentials bound to org+provider.
func OpenCredentials(masterKey []byte, organizationID int32, provider string, sealed *SealedSecret) (Credentials, error) {
	plaintext, err := OpenBytes(masterKey, CredentialAAD(organizationID, provider), sealed)
	if err != nil {
		return Credentials{}, err
	}
	var creds Credentials
	if err := json.Unmarshal(plaintext, &creds); err != nil {
		return Credentials{}, fmt.Errorf("%w: invalid credential payload", ErrMissingCredentials)
	}
	if creds.Provider == "" {
		creds.Provider = normalizeProvider(provider)
	}
	return creds, nil
}

// BuildMethodConfig builds a tenant_payment_methods.config JSON document containing only
// public config plus the sealed credentials envelope. Any secret-like keys passed in the
// public map are stripped.
func BuildMethodConfig(masterKey []byte, organizationID int32, provider string, public map[string]any, creds Credentials) (json.RawMessage, error) {
	provider = normalizeProvider(provider)
	creds.Provider = provider
	sealed, err := SealCredentials(masterKey, organizationID, creds)
	if err != nil {
		return nil, err
	}
	cfg := make(map[string]any, len(public)+2)
	for k, v := range public {
		if isSecretConfigKey(k) || k == SealedCredentialsKey {
			continue
		}
		cfg[k] = v
	}
	cfg[SealedCredentialsKey] = sealed
	return json.Marshal(cfg)
}

func isSecretConfigKey(key string) bool {
	lower := strings.ToLower(strings.TrimSpace(key))
	switch lower {
	case "secret", "password", "salt", "integrity_salt", "private_key", "public_key",
		"token", "api_key", "apikey", "hash_key", "merchant_password", "pp_password":
		return true
	}
	for _, token := range []string{"secret", "password", "private_key", "api_key", "apikey", "hash_key"} {
		if strings.Contains(lower, token) {
			return true
		}
	}
	return false
}

// MaskConfig returns a safe copy of tenant_payment_methods.config for API responses.
// Sealed credentials are omitted entirely and any secret-like values are redacted.
func MaskConfig(raw json.RawMessage) map[string]any {
	out := map[string]any{}
	if len(raw) == 0 {
		return out
	}
	var decoded map[string]any
	if err := json.Unmarshal(raw, &decoded); err != nil {
		return out
	}
	sealed := false
	for k, v := range decoded {
		if k == SealedCredentialsKey {
			sealed = true
			continue
		}
		if isSecretConfigKey(k) {
			out[k] = "***"
			continue
		}
		if nested, ok := v.(map[string]any); ok {
			out[k] = maskNestedMap(nested)
			continue
		}
		out[k] = v
	}
	if sealed {
		out["credentials_sealed"] = true
	}
	return out
}

// MaskConfigJSON marshals MaskConfig to JSON for API responses.
func MaskConfigJSON(raw json.RawMessage) json.RawMessage {
	encoded, err := json.Marshal(MaskConfig(raw))
	if err != nil {
		return json.RawMessage(`{}`)
	}
	return encoded
}

func maskNestedMap(in map[string]any) map[string]any {
	out := make(map[string]any, len(in))
	for k, v := range in {
		if k == SealedCredentialsKey || isSecretConfigKey(k) {
			out[k] = "***"
			continue
		}
		if nested, ok := v.(map[string]any); ok {
			out[k] = maskNestedMap(nested)
			continue
		}
		out[k] = v
	}
	return out
}

func decodeSealedSecret(v any) (*SealedSecret, error) {
	switch t := v.(type) {
	case string:
		raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(t))
		if err != nil {
			raw = []byte(t)
		}
		var sealed SealedSecret
		if err := json.Unmarshal(raw, &sealed); err != nil {
			return nil, fmt.Errorf("%w: invalid sealed credentials envelope", ErrMissingCredentials)
		}
		v = &sealed
	case *SealedSecret:
		if t == nil {
			return nil, fmt.Errorf("%w: sealed credentials are nil", ErrMissingCredentials)
		}
		if strings.TrimSpace(t.Ciphertext) == "" {
			return nil, fmt.Errorf("%w: sealed credentials are empty", ErrMissingCredentials)
		}
		return t, nil
	}
	if v == nil {
		return nil, fmt.Errorf("%w: sealed credentials are missing", ErrMissingCredentials)
	}
	raw, err := json.Marshal(v)
	if err != nil {
		return nil, fmt.Errorf("%w: invalid sealed credentials", ErrMissingCredentials)
	}
	var sealed SealedSecret
	if err := json.Unmarshal(raw, &sealed); err != nil {
		return nil, fmt.Errorf("%w: invalid sealed credentials", ErrMissingCredentials)
	}
	if strings.TrimSpace(sealed.Ciphertext) == "" || strings.TrimSpace(sealed.Nonce) == "" {
		return nil, fmt.Errorf("%w: sealed credentials are incomplete", ErrMissingCredentials)
	}
	return &sealed, nil
}

// ErrSealedConfigInvalid is returned when a config document carries a malformed sealed envelope.
var ErrSealedConfigInvalid = errors.New("payment: sealed credentials are malformed")
