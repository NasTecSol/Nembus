package payment

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"net/url"
	"sort"
	"strconv"
	"strings"
)

// normalizeProvider lower-cases and trims a provider/method identifier.
func normalizeProvider(p string) string {
	return strings.ToLower(strings.TrimSpace(p))
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if s := strings.TrimSpace(v); s != "" {
			return s
		}
	}
	return ""
}

func defaultString(v, fallback string) string {
	if s := strings.TrimSpace(v); s != "" {
		return s
	}
	return fallback
}

func defaultCurrency(v, fallback string) string {
	if s := strings.ToUpper(strings.TrimSpace(v)); s != "" {
		return s
	}
	return fallback
}

func copyParams(in map[string]string) map[string]string {
	out := make(map[string]string, len(in))
	for k, v := range in {
		out[k] = v
	}
	return out
}

func stringValue(v any) string {
	switch t := v.(type) {
	case string:
		return strings.TrimSpace(t)
	case json.Number:
		return t.String()
	case float64:
		if t == math.Trunc(t) {
			return strconv.FormatInt(int64(t), 10)
		}
		return strconv.FormatFloat(t, 'f', -1, 64)
	case bool:
		return strconv.FormatBool(t)
	default:
		return ""
	}
}

func boolValue(v any) bool {
	switch t := v.(type) {
	case bool:
		return t
	case string:
		parsed, err := strconv.ParseBool(strings.TrimSpace(t))
		return err == nil && parsed
	default:
		return false
	}
}

func parseInt64(raw string) int64 {
	n, err := strconv.ParseInt(strings.TrimSpace(raw), 10, 64)
	if err != nil {
		return 0
	}
	return n
}

func decimalStringToMinor(raw string) int64 {
	s := strings.TrimSpace(raw)
	if s == "" {
		return 0
	}
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return 0
	}
	return int64(math.Round(f * 100))
}

func parseFormOrJSON(body []byte) map[string]string {
	trimmed := strings.TrimSpace(string(body))
	if trimmed == "" {
		return nil
	}
	if strings.HasPrefix(trimmed, "{") {
		var raw map[string]any
		if err := json.Unmarshal([]byte(trimmed), &raw); err == nil {
			out := make(map[string]string, len(raw))
			for k, v := range raw {
				out[k] = stringValue(v)
			}
			return out
		}
	}
	values, err := url.ParseQuery(trimmed)
	if err != nil {
		return nil
	}
	out := make(map[string]string, len(values))
	for k, vs := range values {
		if len(vs) > 0 {
			out[k] = vs[0]
		}
	}
	return out
}

// canonicalParamsString builds a deterministic `k=v&k=v` string over sorted keys,
// skipping excluded keys and empty values.
func canonicalParamsString(params map[string]string, exclude ...string) string {
	skip := make(map[string]struct{}, len(exclude))
	for _, e := range exclude {
		skip[e] = struct{}{}
	}
	keys := make([]string, 0, len(params))
	for k, v := range params {
		if _, excluded := skip[k]; excluded {
			continue
		}
		if strings.TrimSpace(v) == "" {
			continue
		}
		keys = append(keys, k)
	}
	sort.Strings(keys)
	parts := make([]string, 0, len(keys))
	for _, k := range keys {
		parts = append(parts, k+"="+params[k])
	}
	return strings.Join(parts, "&")
}

// hmacSHA256Hex returns the uppercase hex HMAC-SHA256 of data keyed by secret.
func hmacSHA256Hex(secret, data string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(data))
	return strings.ToUpper(hex.EncodeToString(mac.Sum(nil)))
}

// canonicalHMACSignature signs the canonical params over a shared secret, excluding the signature field.
func canonicalHMACSignature(params map[string]string, signatureField, secret string) string {
	return hmacSHA256Hex(secret, canonicalParamsString(params, signatureField))
}

func validateInitiate(req InitiateRequest) error {
	if strings.TrimSpace(req.Reference) == "" {
		return fmt.Errorf("%w: reference is required", ErrInvalidRequest)
	}
	if req.Amount.AmountMinor <= 0 {
		return fmt.Errorf("%w: amount must be greater than zero", ErrInvalidRequest)
	}
	return nil
}

func validateRefund(req RefundRequest) error {
	if strings.TrimSpace(req.Reference) == "" {
		return fmt.Errorf("%w: refund reference is required", ErrInvalidRequest)
	}
	if strings.TrimSpace(req.OriginalReference) == "" {
		return fmt.Errorf("%w: original reference is required", ErrInvalidRequest)
	}
	if req.Amount.AmountMinor <= 0 {
		return fmt.Errorf("%w: refund amount must be greater than zero", ErrInvalidRequest)
	}
	return nil
}
