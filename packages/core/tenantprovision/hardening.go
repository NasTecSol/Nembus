package tenantprovision

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"math/big"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrSlugAlreadyExists = errors.New("tenant slug already exists")
	ErrJobAlreadyActive  = errors.New("a provisioning job is already active for this slug")
	ErrReservedSlug      = errors.New("slug is reserved and cannot be provisioned or reset")
	ErrValidation        = errors.New("validation error")
	ErrNotFound          = errors.New("not found")
	ErrNonLocalhost      = errors.New("refusing operation on non-localhost database")
	ErrProductionBlocked = errors.New("endpoint disabled in production environment")
)

var slugRegex = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$`)
var dsnRegex = regexp.MustCompile(`postgres(?:ql)?://[^\s"']+`)
var passwordKVRegex = regexp.MustCompile(`(?i)(password|passwd|secret|token)\s*[:=]\s*[^\s,;]+`)

var reservedSlugs = map[string]struct{}{
	"nastecsol": {},
	"postgres":  {},
	"master":    {},
	"template0": {},
	"template1": {},
	"admin":     {},
	"system":    {},
	"root":      {},
	"default":   {},
	"public":    {},
	"nembus":    {},
}

// IsReservedSlug returns true if the slug is protected from provisioning or reset.
func IsReservedSlug(slug string) bool {
	s := strings.ToLower(strings.TrimSpace(slug))
	if _, ok := reservedSlugs[s]; ok {
		return true
	}
	return strings.HasPrefix(s, "template") || strings.HasPrefix(s, "pg_")
}

// ValidateSlug checks format and reserved-slug denylist.
func ValidateSlug(slug string) error {
	s := strings.ToLower(strings.TrimSpace(slug))
	if s == "" || !slugRegex.MatchString(s) {
		return fmt.Errorf("%w: slug must match ^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$", ErrValidation)
	}
	if IsReservedSlug(s) {
		return fmt.Errorf("%w: %q is reserved", ErrReservedSlug, s)
	}
	return nil
}

// ValidateDemoSlug enforces the CLI allowlist (demo-*) and reserved-slug denylist.
func ValidateDemoSlug(slug string) error {
	if err := ValidateSlug(slug); err != nil {
		return err
	}
	if !strings.HasPrefix(strings.ToLower(strings.TrimSpace(slug)), "demo-") {
		return fmt.Errorf("%w: CLI demo slug must start with 'demo-' (got %q)", ErrValidation, slug)
	}
	return nil
}

// ValidateLocalhostPool ensures demo/automated runs never touch a remote/shared DB.
func ValidateLocalhostPool(pool *pgxpool.Pool) error {
	if pool == nil {
		return fmt.Errorf("%w: master pool is nil", ErrValidation)
	}
	host := strings.ToLower(strings.TrimSpace(pool.Config().ConnConfig.Host))
	if host != "localhost" && host != "127.0.0.1" && host != "::1" && !strings.HasPrefix(host, "/") {
		return fmt.Errorf("%w: host=%q", ErrNonLocalhost, host)
	}
	return nil
}

// SanitizeError strips any postgres connection strings or credentials from error messages.
func SanitizeError(err error) string {
	if err == nil {
		return ""
	}
	msg := err.Error()
	msg = dsnRegex.ReplaceAllString(msg, "postgres://[REDACTED]")
	msg = passwordKVRegex.ReplaceAllString(msg, "$1=[REDACTED]")
	if len(msg) > 500 {
		msg = msg[:500] + "..."
	}
	return msg
}

const pwCharset = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*"

// GenerateOneTimePassword creates a cryptographically random password never derivable from slug.
func GenerateOneTimePassword(length int) (string, error) {
	if length < 16 {
		length = 16
	}
	out := make([]byte, length)
	max := big.NewInt(int64(len(pwCharset)))
	for i := range out {
		n, err := rand.Int(rand.Reader, max)
		if err != nil {
			return "", err
		}
		out[i] = pwCharset[n.Int64()]
	}
	return string(out), nil
}

func encodeOneTimePassword(pw string) string {
	if pw == "" {
		return ""
	}
	return "otp:v1:" + base64.StdEncoding.EncodeToString([]byte(pw))
}

func decodeOneTimePassword(enc string) string {
	if !strings.HasPrefix(enc, "otp:v1:") {
		return ""
	}
	b, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(enc, "otp:v1:"))
	if err != nil {
		return ""
	}
	return string(b)
}

func acquireSlugAdvisoryLock(ctx context.Context, conn interface {
	Exec(context.Context, string, ...any) (any, error)
}, slug string) error {
	return nil
}
