package payment

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"strings"
	"time"
)

const (
	easypaisaSandboxEndpoint = "https://easypaystg.easypaisa.com.pk/easypay-service/rest/v4/initiate-ma-transaction"
	easypaisaLiveEndpoint    = "https://easypay.easypaisa.com.pk/easypay-service/rest/v4/initiate-ma-transaction"
	easypaisaPayloadAAD      = "easypaisa-postData"
)

// easypaisaAdapter implements the Easypaisa (PK) mobile-account/wallet gateway boundary.
// Outbound requests are AES-256-GCM encrypted (postData) and HMAC-SHA256 signed (requestHash).
type easypaisaAdapter struct {
	cfg AdapterConfig
}

func newEasypaisaAdapter(cfg AdapterConfig) (GatewayAdapter, error) {
	if strings.TrimSpace(cfg.Credentials.MerchantID) == "" {
		return nil, fmt.Errorf("%w: easypaisa store_id is required", ErrMissingCredentials)
	}
	if strings.TrimSpace(cfg.Credentials.Secret) == "" {
		return nil, fmt.Errorf("%w: easypaisa hash key is required", ErrMissingCredentials)
	}
	return &easypaisaAdapter{cfg: cfg}, nil
}

func (a *easypaisaAdapter) Provider() string    { return ProviderEasypaisa }
func (a *easypaisaAdapter) CountryCode() string { return "PK" }

func (a *easypaisaAdapter) now() time.Time {
	if a.cfg.Now != nil {
		return a.cfg.Now()
	}
	return time.Now()
}

func (a *easypaisaAdapter) endpoint() string {
	if ep := strings.TrimSpace(a.cfg.EndpointURL); ep != "" {
		return ep
	}
	if a.cfg.TestMode {
		return easypaisaSandboxEndpoint
	}
	return easypaisaLiveEndpoint
}

func (a *easypaisaAdapter) clearingRole() string {
	return firstNonEmpty(a.cfg.ClearingRoleKey, DefaultSettlementRole)
}

func (a *easypaisaAdapter) encryptionKey() string {
	return firstNonEmpty(a.cfg.Credentials.Password, a.cfg.Credentials.Secret)
}

// EasypaisaSecureHash computes the canonical Easypaisa requestHash:
// HMAC-SHA256(key = hashKey, data = sorted "k=v" pairs excluding requestHash), lowercase hex.
func EasypaisaSecureHash(params map[string]string, hashKey string) string {
	canonical := canonicalParamsString(params, "requestHash")
	mac := hmac.New(sha256.New, []byte(hashKey))
	mac.Write([]byte(canonical))
	return strings.ToLower(hex.EncodeToString(mac.Sum(nil)))
}

// EncryptEasypaisaPayload encrypts a request payload with AES-256-GCM keyed by
// SHA-256(keyMaterial). Output is base64(nonce || ciphertext).
func EncryptEasypaisaPayload(keyMaterial string, plaintext []byte) (string, error) {
	key := sha256.Sum256([]byte(keyMaterial))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}
	sealed := gcm.Seal(nil, nonce, plaintext, []byte(easypaisaPayloadAAD))
	return base64.StdEncoding.EncodeToString(append(nonce, sealed...)), nil
}

// DecryptEasypaisaPayload reverses EncryptEasypaisaPayload.
func DecryptEasypaisaPayload(keyMaterial, encoded string) ([]byte, error) {
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(encoded))
	if err != nil {
		return nil, fmt.Errorf("%w: invalid easypaisa postData encoding", ErrInvalidRequest)
	}
	key := sha256.Sum256([]byte(keyMaterial))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	if len(raw) < gcm.NonceSize() {
		return nil, fmt.Errorf("%w: easypaisa postData too short", ErrInvalidRequest)
	}
	nonce, ciphertext := raw[:gcm.NonceSize()], raw[gcm.NonceSize():]
	plaintext, err := gcm.Open(nil, nonce, ciphertext, []byte(easypaisaPayloadAAD))
	if err != nil {
		return nil, fmt.Errorf("%w: unable to decrypt easypaisa postData", ErrMissingCredentials)
	}
	return plaintext, nil
}

func mapEasypaisaStatus(code string) string {
	switch strings.TrimSpace(code) {
	case "000", "00", "0":
		return StatusApproved
	case "":
		return StatusUncertain
	default:
		return StatusDeclined
	}
}

func (a *easypaisaAdapter) signFields(fields map[string]string) map[string]string {
	out := copyParams(fields)
	for k, v := range out {
		if strings.TrimSpace(v) == "" {
			delete(out, k)
		}
	}
	out["requestHash"] = EasypaisaSecureHash(out, a.cfg.Credentials.Secret)
	return out
}

// Initiate builds an encrypted and signed Easypaisa mobile-account payment request.
func (a *easypaisaAdapter) Initiate(_ context.Context, req InitiateRequest) (*InitiateResult, error) {
	if err := validateInitiate(req); err != nil {
		return nil, err
	}
	now := a.now()
	currency := defaultCurrency(req.Amount.Currency, "PKR")
	inner := map[string]string{
		"orderId":             req.Reference,
		"storeId":             a.cfg.Credentials.MerchantID,
		"transactionAmount":   req.Amount.DecimalString(),
		"transactionType":     "MA",
		"transactionCurrency": currency,
		"mobileAccountNo":     req.CustomerMobile,
		"emailAddress":        req.CustomerEmail,
		"orderDateTime":       now.UTC().Format("2006-01-02T15:04:05Z"),
		"description":         defaultString(req.Description, "Payment"),
	}
	if strings.TrimSpace(req.ReturnURL) != "" {
		inner["postBackURL"] = req.ReturnURL
	}
	innerJSON, err := json.Marshal(inner)
	if err != nil {
		return nil, err
	}
	postData, err := EncryptEasypaisaPayload(a.encryptionKey(), innerJSON)
	if err != nil {
		return nil, err
	}
	fields := a.signFields(map[string]string{
		"storeId":           a.cfg.Credentials.MerchantID,
		"orderId":           req.Reference,
		"transactionAmount": req.Amount.DecimalString(),
		"transactionType":   "MA",
		"postData":          postData,
	})
	return &InitiateResult{
		Provider:        ProviderEasypaisa,
		Status:          StatusPending,
		Reference:       req.Reference,
		RedirectURL:     a.endpoint(),
		RequestFields:   fields,
		ResponseMessage: "signed Easypaisa request built",
	}, nil
}

// VerifyCallback verifies the requestHash of an Easypaisa callback.
func (a *easypaisaAdapter) VerifyCallback(_ context.Context, req CallbackRequest) (*CallbackResult, error) {
	params := copyParams(req.Params)
	if len(params) == 0 && len(req.Body) > 0 {
		params = parseFormOrJSON(req.Body)
	}
	if len(params) == 0 {
		return nil, fmt.Errorf("%w: empty callback", ErrInvalidRequest)
	}
	provided := strings.ToLower(strings.TrimSpace(firstNonEmpty(params["requestHash"], params["hash"])))
	if provided == "" {
		return nil, fmt.Errorf("%w: missing requestHash", ErrInvalidSignature)
	}
	delete(params, "hash")
	params["requestHash"] = provided
	expected := EasypaisaSecureHash(params, a.cfg.Credentials.Secret)
	if !hmac.Equal([]byte(provided), []byte(expected)) {
		return nil, ErrInvalidSignature
	}
	code := firstNonEmpty(params["responseCode"], params["response_code"])
	res := &CallbackResult{
		Provider:         ProviderEasypaisa,
		Status:           mapEasypaisaStatus(code),
		Reference:        firstNonEmpty(params["orderId"], params["order_id"]),
		GatewayReference: firstNonEmpty(params["transactionId"], params["transaction_id"]),
		Amount: Money{
			AmountMinor: decimalStringToMinor(firstNonEmpty(params["transactionAmount"], params["amount"])),
			Currency:    defaultCurrency(firstNonEmpty(params["transactionCurrency"], params["currency"]), "PKR"),
		},
		ResponseCode:    code,
		ResponseMessage: firstNonEmpty(params["responseMessage"], params["response_message"]),
		SignatureValid:  true,
	}
	if len(req.Body) > 0 {
		res.Raw = append(json.RawMessage(nil), req.Body...)
	}
	return res, nil
}

// Refund builds an encrypted and signed Easypaisa refund request.
func (a *easypaisaAdapter) Refund(_ context.Context, req RefundRequest) (*RefundResult, error) {
	if err := validateRefund(req); err != nil {
		return nil, err
	}
	inner := map[string]string{
		"orderId":             req.Reference,
		"originalOrderId":     req.OriginalReference,
		"storeId":             a.cfg.Credentials.MerchantID,
		"transactionAmount":   req.Amount.DecimalString(),
		"transactionType":     "REFUND",
		"transactionCurrency": defaultCurrency(req.Amount.Currency, "PKR"),
		"description":         defaultString(req.Reason, "Refund"),
	}
	if txn := strings.TrimSpace(req.GatewayReference); txn != "" {
		inner["originalTransactionId"] = txn
	}
	innerJSON, err := json.Marshal(inner)
	if err != nil {
		return nil, err
	}
	postData, err := EncryptEasypaisaPayload(a.encryptionKey(), innerJSON)
	if err != nil {
		return nil, err
	}
	fields := a.signFields(map[string]string{
		"storeId":           a.cfg.Credentials.MerchantID,
		"orderId":           req.Reference,
		"originalOrderId":   req.OriginalReference,
		"transactionAmount": req.Amount.DecimalString(),
		"transactionType":   "REFUND",
		"postData":          postData,
	})
	return &RefundResult{
		Provider:         ProviderEasypaisa,
		Status:           StatusPending,
		Reference:        req.Reference,
		GatewayReference: req.GatewayReference,
		Amount:           req.Amount,
		RequestFields:    fields,
		ResponseMessage:  "signed Easypaisa refund request built",
	}, nil
}

// ReconcileClearing builds a signed Easypaisa settlement reconciliation request and
// balanced clearing GL legs.
func (a *easypaisaAdapter) ReconcileClearing(_ context.Context, req ClearingRequest) (*ClearingResult, error) {
	now := a.now()
	from := req.DateFrom
	if from.IsZero() {
		from = now.AddDate(0, 0, -1)
	}
	to := req.DateTo
	if to.IsZero() {
		to = now
	}
	currency := defaultCurrency(req.Currency, "PKR")
	fields := a.signFields(map[string]string{
		"storeId":         a.cfg.Credentials.MerchantID,
		"fromDate":        from.UTC().Format("2006-01-02"),
		"toDate":          to.UTC().Format("2006-01-02"),
		"transactionType": "RECON",
		"batchReference":  req.BatchReference,
		"currency":        currency,
	})
	clearingRole := a.clearingRole()
	legs, err := BuildClearingLegs(clearingRole, a.cfg.SettlementRoleKey, a.cfg.GatewayFeeRoleKey, req.GrossMinor, req.FeeMinor, currency)
	if err != nil {
		return nil, err
	}
	return &ClearingResult{
		Provider:        ProviderEasypaisa,
		Status:          StatusPending,
		BatchReference:  req.BatchReference,
		GrossMinor:      req.GrossMinor,
		FeeMinor:        req.FeeMinor,
		SettlementMinor: req.GrossMinor - req.FeeMinor,
		Currency:        currency,
		ClearingRoleKey: clearingRole,
		Legs:            legs,
		RequestFields:   fields,
	}, nil
}
