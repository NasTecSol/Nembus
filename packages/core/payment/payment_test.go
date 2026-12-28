package payment

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"
)

func testMasterKey(t *testing.T) []byte {
	t.Helper()
	raw := make([]byte, 32)
	for i := range raw {
		raw[i] = byte(i + 1)
	}
	return raw
}

func testClock() time.Time {
	return time.Date(2026, 12, 28, 10, 30, 0, 0, time.UTC)
}

type fakeMethodRepo struct {
	methods map[string]*TenantPaymentMethod
	err     error
}

func (f *fakeMethodRepo) GetTenantPaymentMethod(_ context.Context, organizationID int32, code string) (*TenantPaymentMethod, error) {
	if f.err != nil {
		return nil, f.err
	}
	m, ok := f.methods[code]
	if !ok || m.OrganizationID != organizationID {
		return nil, ErrMethodNotFound
	}
	return m, nil
}

func TestRegistryProvidersAndCountryScoping(t *testing.T) {
	reg := NewRegistry()
	got := reg.Providers()
	want := []string{ProviderEasypaisa, ProviderGeidea, ProviderJazzCash}
	if strings.Join(got, ",") != strings.Join(want, ",") {
		t.Fatalf("providers = %v, want %v", got, want)
	}
	if cc := reg.ProviderCountry(ProviderGeidea); cc != "SA" {
		t.Fatalf("geidea country = %q, want SA", cc)
	}
	if cc := reg.ProviderCountry(ProviderJazzCash); cc != "PK" {
		t.Fatalf("jazzcash country = %q, want PK", cc)
	}
	if cc := reg.ProviderCountry(ProviderEasypaisa); cc != "PK" {
		t.Fatalf("easypaisa country = %q, want PK", cc)
	}

	if _, err := reg.Resolve(AdapterConfig{Provider: "unknown-provider", CountryCode: "PK"}); !errors.Is(err, ErrUnknownProvider) {
		t.Fatalf("unknown provider err = %v, want ErrUnknownProvider", err)
	}
	if _, err := reg.Resolve(AdapterConfig{
		Provider:    ProviderJazzCash,
		CountryCode: "SA",
		Credentials: Credentials{MerchantID: "M1", Secret: "salt"},
	}); !errors.Is(err, ErrCountryMismatch) {
		t.Fatalf("country mismatch err = %v, want ErrCountryMismatch", err)
	}
	adapter, err := reg.Resolve(AdapterConfig{
		Provider:    ProviderGeidea,
		CountryCode: "SA",
		TestMode:    true,
	})
	if err != nil {
		t.Fatalf("resolve geidea test mode: %v", err)
	}
	if adapter.Provider() != ProviderGeidea || adapter.CountryCode() != "SA" {
		t.Fatalf("unexpected geidea adapter identity: %s/%s", adapter.Provider(), adapter.CountryCode())
	}
}

func TestDeriveMasterKeyFormats(t *testing.T) {
	raw := testMasterKey(t)
	b64 := base64.StdEncoding.EncodeToString(raw)
	derived, err := DeriveMasterKey(b64)
	if err != nil || len(derived) != 32 {
		t.Fatalf("base64 derive failed: len=%d err=%v", len(derived), err)
	}
	if string(derived) != string(raw) {
		t.Fatal("base64 key did not decode to raw bytes")
	}
	hexKey := hex.EncodeToString(raw)
	derivedHex, err := DeriveMasterKey(hexKey)
	if err != nil || string(derivedHex) != string(raw) {
		t.Fatalf("hex derive failed: err=%v", err)
	}
	pass, err := DeriveMasterKey("high-entropy-passphrase-for-tests")
	if err != nil || len(pass) != 32 {
		t.Fatalf("passphrase derive failed: len=%d err=%v", len(pass), err)
	}
	sum := sha256.Sum256([]byte("high-entropy-passphrase-for-tests"))
	if string(pass) != string(sum[:]) {
		t.Fatal("passphrase derive must equal sha256[:]")
	}
	if _, err := DeriveMasterKey("   "); !errors.Is(err, ErrMissingCredentials) {
		t.Fatalf("empty key err = %v, want ErrMissingCredentials", err)
	}
}

func TestCredentialSealRoundTripAndMasking(t *testing.T) {
	key := testMasterKey(t)
	creds := Credentials{
		Provider:   ProviderJazzCash,
		MerchantID: "MC-1001",
		Secret:     "integrity-salt-super-secret-value",
		Password:   "merchant-password-value",
		Extra:      map[string]string{"channel": "wallet"},
	}
	sealed, err := SealCredentials(key, 7, creds)
	if err != nil {
		t.Fatalf("seal credentials: %v", err)
	}
	opened, err := OpenCredentials(key, 7, ProviderJazzCash, sealed)
	if err != nil {
		t.Fatalf("open credentials: %v", err)
	}
	if opened.MerchantID != creds.MerchantID || opened.Secret != creds.Secret || opened.Password != creds.Password {
		t.Fatalf("round-trip mismatch: %+v", opened)
	}
	if opened.Provider != ProviderJazzCash {
		t.Fatalf("provider = %q", opened.Provider)
	}

	// Tenant scoping: wrong org or wrong provider must fail.
	if _, err := OpenCredentials(key, 8, ProviderJazzCash, sealed); err == nil {
		t.Fatal("expected failure when opening with different organization id")
	}
	if _, err := OpenCredentials(key, 7, ProviderGeidea, sealed); err == nil {
		t.Fatal("expected failure when opening with different provider")
	}
	// Wrong master key must fail.
	otherKey := make([]byte, 32)
	if _, err := OpenCredentials(otherKey, 7, ProviderJazzCash, sealed); err == nil {
		t.Fatal("expected failure when opening with wrong master key")
	}
	// Tampered ciphertext must fail.
	tampered := *sealed
	rawCT, _ := base64.StdEncoding.DecodeString(sealed.Ciphertext)
	rawCT[len(rawCT)-1] ^= 0xff
	tampered.Ciphertext = base64.StdEncoding.EncodeToString(rawCT)
	if _, err := OpenCredentials(key, 7, ProviderJazzCash, &tampered); err == nil {
		t.Fatal("expected failure for tampered ciphertext")
	}

	// BuildMethodConfig strips secret-like public keys and never embeds plaintext secrets.
	public := map[string]any{
		"merchant_id":        "MC-1001",
		"is_test_mode":       true,
		"endpoint_url":       "https://sandbox.example.test/pay",
		"secret":             creds.Secret,
		"integrity_salt":     creds.Secret,
		"password":           creds.Password,
		"sealed_credentials": "bogus",
		"clearing_role_key":  "bank_clearing",
	}
	cfg, err := BuildMethodConfig(key, 7, ProviderJazzCash, public, creds)
	if err != nil {
		t.Fatalf("build method config: %v", err)
	}
	if strings.Contains(string(cfg), creds.Secret) || strings.Contains(string(cfg), creds.Password) {
		t.Fatalf("sealed method config leaked plaintext secret: %s", string(cfg))
	}
	var decoded map[string]any
	if err := json.Unmarshal(cfg, &decoded); err != nil {
		t.Fatalf("unmarshal config: %v", err)
	}
	if _, ok := decoded[SealedCredentialsKey]; !ok {
		t.Fatal("config missing sealed_credentials envelope")
	}
	if decoded["secret"] != nil || decoded["password"] != nil || decoded["integrity_salt"] != nil {
		t.Fatalf("secret keys were not stripped: %v", decoded)
	}
	if decoded["merchant_id"] != "MC-1001" || decoded["is_test_mode"] != true {
		t.Fatalf("public config lost: %v", decoded)
	}

	masked := MaskConfig(cfg)
	if masked["credentials_sealed"] != true {
		t.Fatalf("masked config must flag credentials_sealed=true: %v", masked)
	}
	if _, ok := masked[SealedCredentialsKey]; ok {
		t.Fatal("masked config must omit sealed_credentials")
	}
	maskedJSON, _ := json.Marshal(masked)
	if strings.Contains(string(maskedJSON), creds.Secret) || strings.Contains(string(maskedJSON), creds.Password) {
		t.Fatalf("masked config leaked secret: %s", maskedJSON)
	}
	if strings.Contains(string(MaskConfigJSON(cfg)), "ciphertext") {
		t.Fatal("MaskConfigJSON must not expose ciphertext")
	}

	// Empty credentials must be rejected when sealing.
	if _, err := SealCredentials(key, 7, Credentials{Provider: ProviderJazzCash, MerchantID: "M"}); !errors.Is(err, ErrMissingCredentials) {
		t.Fatalf("seal without secret err = %v, want ErrMissingCredentials", err)
	}
}

func TestRouterResolvesTenantScopedEncryptedCredentials(t *testing.T) {
	key := testMasterKey(t)
	creds := Credentials{Provider: ProviderJazzCash, MerchantID: "MC-77", Secret: "jazzcash-integrity-salt"}
	cfg, err := BuildMethodConfig(key, 12, ProviderJazzCash, map[string]any{
		"merchant_id":  "MC-77",
		"is_test_mode": true,
		"endpoint_url": "https://sandbox.jazzcash.test/pay",
	}, creds)
	if err != nil {
		t.Fatalf("build config: %v", err)
	}
	repo := &fakeMethodRepo{methods: map[string]*TenantPaymentMethod{
		"JAZZCASH": {
			OrganizationID:  12,
			Code:            "JAZZCASH",
			Provider:        ProviderJazzCash,
			CountryCode:     "PK",
			IsGateway:       true,
			IsEnabled:       true,
			IsActive:        true,
			ClearingRoleKey: "bank_clearing",
			Config:          cfg,
		},
		"DISABLED": {
			OrganizationID: 12,
			Code:           "DISABLED",
			Provider:       ProviderJazzCash,
			CountryCode:    "PK",
			IsGateway:      true,
			IsEnabled:      false,
			IsActive:       true,
		},
		"WRONGCOUNTRY": {
			OrganizationID: 12,
			Code:           "WRONGCOUNTRY",
			Provider:       ProviderJazzCash,
			CountryCode:    "SA",
			IsGateway:      true,
			IsEnabled:      true,
			IsActive:       true,
			Config:         cfg,
		},
		"NOCREDS": {
			OrganizationID: 12,
			Code:           "NOCREDS",
			Provider:       ProviderJazzCash,
			CountryCode:    "PK",
			IsGateway:      true,
			IsEnabled:      true,
			IsActive:       true,
			Config:         json.RawMessage(`{"merchant_id":"MC-77"}`),
		},
	}}
	router := NewRouter(NewRegistry(), key, repo)

	adapter, method, err := router.Resolve(context.Background(), 12, "JAZZCASH")
	if err != nil {
		t.Fatalf("resolve jazzcash: %v", err)
	}
	if adapter.Provider() != ProviderJazzCash {
		t.Fatalf("adapter provider = %q", adapter.Provider())
	}
	if method == nil || method.Code != "JAZZCASH" {
		t.Fatalf("method not returned: %+v", method)
	}
	res, err := adapter.Initiate(context.Background(), InitiateRequest{
		Reference: "ORD-1",
		Amount:    Money{AmountMinor: 25075, Currency: "PKR"},
	})
	if err != nil {
		t.Fatalf("initiate via router-resolved adapter: %v", err)
	}
	if res.RequestFields["pp_MerchantID"] != "MC-77" {
		t.Fatalf("decrypted merchant id missing from request: %v", res.RequestFields)
	}
	if res.RequestFields["pp_SecureHash"] == "" {
		t.Fatal("signed request missing pp_SecureHash")
	}
	if res.RedirectURL != "https://sandbox.jazzcash.test/pay" {
		t.Fatalf("redirect url = %q", res.RedirectURL)
	}

	if _, _, err := router.Resolve(context.Background(), 12, "DISABLED"); !errors.Is(err, ErrGatewayDisabled) {
		t.Fatalf("disabled err = %v, want ErrGatewayDisabled", err)
	}
	if _, _, err := router.Resolve(context.Background(), 12, "WRONGCOUNTRY"); !errors.Is(err, ErrCountryMismatch) {
		t.Fatalf("wrong country err = %v, want ErrCountryMismatch", err)
	}
	if _, _, err := router.Resolve(context.Background(), 12, "NOCREDS"); !errors.Is(err, ErrMissingCredentials) {
		t.Fatalf("missing creds err = %v, want ErrMissingCredentials", err)
	}
	if _, _, err := router.Resolve(context.Background(), 12, "MISSING"); !errors.Is(err, ErrMethodNotFound) {
		t.Fatalf("missing method err = %v, want ErrMethodNotFound", err)
	}

	// Wrong tenant org cannot decrypt the tenant-scoped credentials.
	adapterWrongOrg, _, err := router.Resolve(context.Background(), 99, "JAZZCASH")
	if !errors.Is(err, ErrMethodNotFound) || adapterWrongOrg != nil {
		t.Fatalf("cross-tenant resolve err = %v, want ErrMethodNotFound", err)
	}
}

func TestJazzCashHMACCallbackRefundAndClearing(t *testing.T) {
	salt := "test-integrity-salt"
	adapter, err := newJazzCashAdapter(AdapterConfig{
		Provider:        ProviderJazzCash,
		CountryCode:     "PK",
		MethodCode:      "JAZZCASH",
		ClearingRoleKey: "bank_clearing",
		TestMode:        true,
		Now:             testClock,
		Credentials:     Credentials{Provider: ProviderJazzCash, MerchantID: "MC-200", Secret: salt, Password: "pw"},
	})
	if err != nil {
		t.Fatalf("new jazzcash adapter: %v", err)
	}

	initRes, err := adapter.Initiate(context.Background(), InitiateRequest{
		Reference: "TXN-100",
		Amount:    Money{AmountMinor: 150000, Currency: "PKR"},
		ReturnURL: "https://erp.example.test/return",
	})
	if err != nil {
		t.Fatalf("initiate: %v", err)
	}
	hash, ok := initRes.RequestFields["pp_SecureHash"]
	if !ok || len(hash) != 64 {
		t.Fatalf("expected 64-char HMAC-SHA256 hash, got %q", hash)
	}
	if hash != JazzCashSecureHash(initRes.RequestFields, salt) {
		t.Fatal("pp_SecureHash is not a deterministic HMAC over request fields")
	}
	if initRes.RequestFields["pp_Amount"] != "150000" {
		t.Fatalf("pp_Amount = %q, want minor-unit paisa 150000", initRes.RequestFields["pp_Amount"])
	}
	if !strings.HasPrefix(initRes.RedirectURL, "https://sandbox.jazzcash.com.pk/") {
		t.Fatalf("unexpected sandbox endpoint: %q", initRes.RedirectURL)
	}

	// Valid signed callback.
	callbackParams := map[string]string{
		"pp_TxnRefNo":             "TXN-100",
		"pp_Amount":               "150000",
		"pp_TxnCurrency":          "PKR",
		"pp_ResponseCode":         "000",
		"pp_ResponseMessage":      "Successful",
		"pp_RetreivalReferenceNo": "8877665544",
	}
	callbackParams["pp_SecureHash"] = JazzCashSecureHash(callbackParams, salt)
	cb, err := adapter.VerifyCallback(context.Background(), CallbackRequest{MethodCode: "JAZZCASH", Params: callbackParams})
	if err != nil {
		t.Fatalf("verify valid callback: %v", err)
	}
	if cb.Status != StatusApproved || !cb.SignatureValid || cb.Reference != "TXN-100" || cb.Amount.AmountMinor != 150000 {
		t.Fatalf("unexpected callback result: %+v", cb)
	}

	// Tampered callback (amount changed after signing) must fail.
	tampered := copyParams(callbackParams)
	tampered["pp_Amount"] = "1"
	if _, err := adapter.VerifyCallback(context.Background(), CallbackRequest{Params: tampered}); !errors.Is(err, ErrInvalidSignature) {
		t.Fatalf("tampered callback err = %v, want ErrInvalidSignature", err)
	}
	missing := copyParams(callbackParams)
	delete(missing, "pp_SecureHash")
	if _, err := adapter.VerifyCallback(context.Background(), CallbackRequest{Params: missing}); !errors.Is(err, ErrInvalidSignature) {
		t.Fatalf("missing signature err = %v, want ErrInvalidSignature", err)
	}
	declinedParams := map[string]string{
		"pp_TxnRefNo":     "TXN-101",
		"pp_Amount":       "50000",
		"pp_TxnCurrency":  "PKR",
		"pp_ResponseCode": "121",
	}
	declinedParams["pp_SecureHash"] = JazzCashSecureHash(declinedParams, salt)
	declined, err := adapter.VerifyCallback(context.Background(), CallbackRequest{Params: declinedParams})
	if err != nil {
		t.Fatalf("verify declined callback: %v", err)
	}
	if declined.Status != StatusDeclined {
		t.Fatalf("declined status = %q", declined.Status)
	}

	// Refund request builder.
	refund, err := adapter.Refund(context.Background(), RefundRequest{
		Reference:         "RF-100",
		OriginalReference: "TXN-100",
		Amount:            Money{AmountMinor: 150000, Currency: "PKR"},
		Reason:            "Customer return",
	})
	if err != nil {
		t.Fatalf("refund: %v", err)
	}
	if refund.RequestFields["pp_TxnType"] != "REFUND" || refund.RequestFields["pp_OriginalTxnRefNo"] != "TXN-100" {
		t.Fatalf("refund fields invalid: %v", refund.RequestFields)
	}
	if refund.RequestFields["pp_SecureHash"] != JazzCashSecureHash(refund.RequestFields, salt) {
		t.Fatal("refund request hash does not verify")
	}
	if refund.Status != StatusPending {
		t.Fatalf("refund status = %q", refund.Status)
	}

	// Clearing reconciliation payload + DR == CR legs.
	clearing, err := adapter.ReconcileClearing(context.Background(), ClearingRequest{
		BatchReference: "JC-BATCH-1",
		DateFrom:       time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC),
		DateTo:         time.Date(2026, 12, 28, 0, 0, 0, 0, time.UTC),
		GrossMinor:     150000,
		FeeMinor:       3750,
		Currency:       "PKR",
	})
	if err != nil {
		t.Fatalf("reconcile clearing: %v", err)
	}
	if clearing.SettlementMinor != 146250 {
		t.Fatalf("settlement minor = %d, want 146250", clearing.SettlementMinor)
	}
	if len(clearing.Legs) != 3 {
		t.Fatalf("clearing legs = %d, want 3", len(clearing.Legs))
	}
	if !Balanced(clearing.Legs) {
		t.Fatalf("clearing legs not balanced: DR=%d CR=%d", DebitTotal(clearing.Legs), CreditTotal(clearing.Legs))
	}
	if DebitTotal(clearing.Legs) != 150000 || CreditTotal(clearing.Legs) != 150000 {
		t.Fatalf("clearing totals wrong: DR=%d CR=%d", DebitTotal(clearing.Legs), CreditTotal(clearing.Legs))
	}
	if clearing.Legs[0].RoleKey != "bank_clearing" || clearing.Legs[0].Side != SideDebit {
		t.Fatalf("expected DR bank_clearing settlement leg, got %+v", clearing.Legs[0])
	}
	if clearing.RequestFields["pp_TxnType"] != "RECON" || clearing.RequestFields["pp_SecureHash"] == "" {
		t.Fatalf("clearing request fields invalid: %v", clearing.RequestFields)
	}
	if clearing.RequestFields["pp_SecureHash"] != JazzCashSecureHash(clearing.RequestFields, salt) {
		t.Fatal("clearing request hash does not verify")
	}
}

func TestEasypaisaSignedCallbackEncryptionRefundAndClearing(t *testing.T) {
	hashKey := "easypaisa-hash-key"
	adapter, err := newEasypaisaAdapter(AdapterConfig{
		Provider:        ProviderEasypaisa,
		CountryCode:     "PK",
		MethodCode:      "EASYPAISA",
		ClearingRoleKey: "bank_clearing",
		TestMode:        true,
		Now:             testClock,
		Credentials: Credentials{
			Provider:   ProviderEasypaisa,
			MerchantID: "EP-300",
			Secret:     hashKey,
			Password:   "easypaisa-encryption-key",
		},
	})
	if err != nil {
		t.Fatalf("new easypaisa adapter: %v", err)
	}

	initRes, err := adapter.Initiate(context.Background(), InitiateRequest{
		Reference:      "EP-TXN-1",
		Amount:         Money{AmountMinor: 42050, Currency: "PKR"},
		CustomerMobile: "03001234567",
		CustomerEmail:  "cust@example.test",
	})
	if err != nil {
		t.Fatalf("initiate: %v", err)
	}
	if initRes.RequestFields["postData"] == "" {
		t.Fatal("missing encrypted postData")
	}
	if initRes.RequestFields["transactionAmount"] != "420.50" {
		t.Fatalf("transactionAmount = %q, want 420.50", initRes.RequestFields["transactionAmount"])
	}
	if initRes.RequestFields["requestHash"] != EasypaisaSecureHash(initRes.RequestFields, hashKey) {
		t.Fatal("requestHash does not verify over outbound fields")
	}
	plaintext, err := DecryptEasypaisaPayload("easypaisa-encryption-key", initRes.RequestFields["postData"])
	if err != nil {
		t.Fatalf("decrypt postData: %v", err)
	}
	var inner map[string]string
	if err := json.Unmarshal(plaintext, &inner); err != nil {
		t.Fatalf("unmarshal inner payload: %v", err)
	}
	if inner["orderId"] != "EP-TXN-1" || inner["mobileAccountNo"] != "03001234567" {
		t.Fatalf("inner payload mismatch: %v", inner)
	}
	if _, err := DecryptEasypaisaPayload("wrong-key", initRes.RequestFields["postData"]); err == nil {
		t.Fatal("expected decryption failure with wrong key")
	}

	// Valid signed callback.
	callbackParams := map[string]string{
		"orderId":             "EP-TXN-1",
		"transactionId":       "EP-TR-900",
		"transactionAmount":   "420.50",
		"transactionCurrency": "PKR",
		"responseCode":        "000",
		"responseMessage":     "SUCCESS",
	}
	callbackParams["requestHash"] = EasypaisaSecureHash(callbackParams, hashKey)
	cb, err := adapter.VerifyCallback(context.Background(), CallbackRequest{Params: callbackParams})
	if err != nil {
		t.Fatalf("verify valid callback: %v", err)
	}
	if cb.Status != StatusApproved || !cb.SignatureValid || cb.Amount.AmountMinor != 42050 || cb.Reference != "EP-TXN-1" {
		t.Fatalf("unexpected callback result: %+v", cb)
	}

	// Tampered callback must fail.
	tampered := copyParams(callbackParams)
	tampered["transactionAmount"] = "9.99"
	if _, err := adapter.VerifyCallback(context.Background(), CallbackRequest{Params: tampered}); !errors.Is(err, ErrInvalidSignature) {
		t.Fatalf("tampered callback err = %v, want ErrInvalidSignature", err)
	}
	noHash := copyParams(callbackParams)
	delete(noHash, "requestHash")
	if _, err := adapter.VerifyCallback(context.Background(), CallbackRequest{Params: noHash}); !errors.Is(err, ErrInvalidSignature) {
		t.Fatalf("missing hash err = %v, want ErrInvalidSignature", err)
	}

	// Refund request builder.
	refund, err := adapter.Refund(context.Background(), RefundRequest{
		Reference:         "EP-RF-1",
		OriginalReference: "EP-TXN-1",
		GatewayReference:  "EP-TR-900",
		Amount:            Money{AmountMinor: 42050, Currency: "PKR"},
	})
	if err != nil {
		t.Fatalf("refund: %v", err)
	}
	if refund.RequestFields["transactionType"] != "REFUND" || refund.RequestFields["originalOrderId"] != "EP-TXN-1" {
		t.Fatalf("refund fields invalid: %v", refund.RequestFields)
	}
	if refund.RequestFields["requestHash"] != EasypaisaSecureHash(refund.RequestFields, hashKey) {
		t.Fatal("refund requestHash does not verify")
	}

	// Clearing reconciliation payload + DR == CR legs.
	clearing, err := adapter.ReconcileClearing(context.Background(), ClearingRequest{
		BatchReference: "EP-BATCH-1",
		GrossMinor:     42050,
		FeeMinor:       0,
		Currency:       "PKR",
	})
	if err != nil {
		t.Fatalf("reconcile clearing: %v", err)
	}
	if !Balanced(clearing.Legs) || DebitTotal(clearing.Legs) != 42050 || CreditTotal(clearing.Legs) != 42050 {
		t.Fatalf("clearing legs not balanced: %+v", clearing.Legs)
	}
	if len(clearing.Legs) != 2 {
		t.Fatalf("zero-fee clearing legs = %d, want 2", len(clearing.Legs))
	}
	if clearing.RequestFields["transactionType"] != "RECON" {
		t.Fatalf("clearing fields invalid: %v", clearing.RequestFields)
	}
	if clearing.RequestFields["requestHash"] != EasypaisaSecureHash(clearing.RequestFields, hashKey) {
		t.Fatal("clearing requestHash does not verify")
	}
}

func TestGeideaAdapterWrappingAndCallback(t *testing.T) {
	secret := "geidea-callback-secret"
	adapter, err := newGeideaAdapter(AdapterConfig{
		Provider:          ProviderGeidea,
		CountryCode:       "SA",
		MethodCode:        "CARD",
		ClearingRoleKey:   "bank_clearing",
		GatewayFeeRoleKey: "operating_expense",
		TestMode:          true,
		Credentials:       Credentials{Provider: ProviderGeidea, Secret: secret},
	})
	if err != nil {
		t.Fatalf("new geidea adapter: %v", err)
	}
	if adapter.Provider() != ProviderGeidea || adapter.CountryCode() != "SA" {
		t.Fatalf("unexpected identity: %s/%s", adapter.Provider(), adapter.CountryCode())
	}

	approved, err := adapter.Initiate(context.Background(), InitiateRequest{
		Reference: "ECR-1",
		Amount:    Money{AmountMinor: 12550, Currency: "SAR"},
	})
	if err != nil {
		t.Fatalf("initiate approved: %v", err)
	}
	if approved.Status != StatusApproved || approved.GatewayReference == "" || approved.AuthCode == "" {
		t.Fatalf("unexpected approved result: %+v", approved)
	}

	declined, err := adapter.Initiate(context.Background(), InitiateRequest{
		Reference: "ECR-2",
		Amount:    Money{AmountMinor: 10099, Currency: "SAR"},
	})
	if err != nil {
		t.Fatalf("initiate declined: %v", err)
	}
	if declined.Status != StatusDeclined {
		t.Fatalf("declined status = %q, want declined", declined.Status)
	}

	// Signed callback (valid + tampered).
	cbParams := map[string]string{
		"reference":        "ECR-1",
		"ecr_reference_id": "ECR-1",
		"status":           "approved",
		"rrn":              "999000111222",
		"amount_minor":     "12550",
		"currency":         "SAR",
		"response_code":    "00",
	}
	cbParams["signature"] = canonicalHMACSignature(cbParams, "signature", secret)
	cb, err := adapter.VerifyCallback(context.Background(), CallbackRequest{Params: cbParams})
	if err != nil {
		t.Fatalf("verify signed geidea callback: %v", err)
	}
	if cb.Status != StatusApproved || !cb.SignatureValid || cb.Amount.AmountMinor != 12550 || cb.GatewayReference != "999000111222" {
		t.Fatalf("unexpected geidea callback: %+v", cb)
	}
	tampered := copyParams(cbParams)
	tampered["status"] = "declined"
	if _, err := adapter.VerifyCallback(context.Background(), CallbackRequest{Params: tampered}); !errors.Is(err, ErrInvalidSignature) {
		t.Fatalf("tampered geidea callback err = %v, want ErrInvalidSignature", err)
	}

	// Refund through the wrapped terminal driver.
	refund, err := adapter.Refund(context.Background(), RefundRequest{
		Reference:         "ECR-RF-1",
		OriginalReference: "ECR-1",
		GatewayReference:  "999000111222",
		Amount:            Money{AmountMinor: 12550, Currency: "SAR"},
	})
	if err != nil {
		t.Fatalf("geidea refund: %v", err)
	}
	if refund.Status != StatusApproved || refund.GatewayReference == "" {
		t.Fatalf("unexpected refund result: %+v", refund)
	}

	// Clearing reconciliation through the wrapped terminal batch endpoint.
	item, err := adapter.ReconcileClearing(context.Background(), ClearingRequest{
		GrossMinor: 100000,
		FeeMinor:   2500,
		Currency:   "SAR",
	})
	if err != nil {
		t.Fatalf("geidea reconcile clearing: %v", err)
	}
	if item.SettlementMinor != 97500 {
		t.Fatalf("settlement minor = %d, want 97500", item.SettlementMinor)
	}
	if !Balanced(item.Legs) || DebitTotal(item.Legs) != 100000 || CreditTotal(item.Legs) != 100000 {
		t.Fatalf("geidea clearing legs not balanced: %+v", item.Legs)
	}
}

func TestGeideaNonTestRequiresTerminalIP(t *testing.T) {
	adapter, err := newGeideaAdapter(AdapterConfig{
		Provider:    ProviderGeidea,
		CountryCode: "SA",
		TestMode:    false,
	})
	if err != nil {
		t.Fatalf("new geidea adapter: %v", err)
	}
	if _, err := adapter.Initiate(context.Background(), InitiateRequest{
		Reference: "ECR-NOIP",
		Amount:    Money{AmountMinor: 1000, Currency: "SAR"},
	}); !errors.Is(err, ErrNotConfigured) {
		t.Fatalf("missing terminal_ip err = %v, want ErrNotConfigured", err)
	}
}

func TestBuildClearingLegsRoleMappingBalanced(t *testing.T) {
	legs, err := BuildClearingLegs("bank_clearing", "", "", 100000, 2500, "PKR")
	if err != nil {
		t.Fatalf("build clearing legs: %v", err)
	}
	if DebitTotal(legs) != 100000 || CreditTotal(legs) != 100000 {
		t.Fatalf("DR (%d) != CR (%d)", DebitTotal(legs), CreditTotal(legs))
	}
	if !Balanced(legs) {
		t.Fatal("legs must balance")
	}
	if len(legs) != 3 {
		t.Fatalf("legs = %d, want 3", len(legs))
	}
	// DR settlement net 97500, DR fee 2500, CR clearing gross 100000
	if legs[0].RoleKey != DefaultSettlementRole || legs[0].Side != SideDebit || legs[0].AmountMinor != 97500 {
		t.Fatalf("leg0 = %+v", legs[0])
	}
	if legs[1].RoleKey != DefaultGatewayFeeRole || legs[1].Side != SideDebit || legs[1].AmountMinor != 2500 {
		t.Fatalf("leg1 = %+v", legs[1])
	}
	if legs[2].RoleKey != "bank_clearing" || legs[2].Side != SideCredit || legs[2].AmountMinor != 100000 {
		t.Fatalf("leg2 = %+v", legs[2])
	}

	custom, err := BuildClearingLegs("gateway_clearing", "bank_settlement", "gateway_fees", 50000, 0, "SAR")
	if err != nil {
		t.Fatalf("custom roles: %v", err)
	}
	if len(custom) != 2 || custom[0].RoleKey != "bank_settlement" || custom[1].RoleKey != "gateway_clearing" {
		t.Fatalf("custom legs = %+v", custom)
	}
	if !Balanced(custom) {
		t.Fatal("custom legs must balance")
	}

	if _, err := BuildClearingLegs("bank_clearing", "", "", 100, 200, "PKR"); !errors.Is(err, ErrInvalidRequest) {
		t.Fatalf("fee > gross err = %v, want ErrInvalidRequest", err)
	}
	if _, err := BuildClearingLegs("bank_clearing", "", "", -1, 0, "PKR"); !errors.Is(err, ErrInvalidRequest) {
		t.Fatalf("negative gross err = %v, want ErrInvalidRequest", err)
	}
}

func TestInitiateAndRefundRequestValidation(t *testing.T) {
	adapter, err := newJazzCashAdapter(AdapterConfig{
		Provider:    ProviderJazzCash,
		CountryCode: "PK",
		Credentials: Credentials{MerchantID: "MC", Secret: "salt"},
	})
	if err != nil {
		t.Fatalf("new jazzcash adapter: %v", err)
	}
	if _, err := adapter.Initiate(context.Background(), InitiateRequest{Amount: Money{AmountMinor: 100}}); !errors.Is(err, ErrInvalidRequest) {
		t.Fatalf("missing reference err = %v, want ErrInvalidRequest", err)
	}
	if _, err := adapter.Initiate(context.Background(), InitiateRequest{Reference: "R"}); !errors.Is(err, ErrInvalidRequest) {
		t.Fatalf("zero amount err = %v, want ErrInvalidRequest", err)
	}
	if _, err := adapter.Refund(context.Background(), RefundRequest{Reference: "R", Amount: Money{AmountMinor: 100}}); !errors.Is(err, ErrInvalidRequest) {
		t.Fatalf("missing original reference err = %v, want ErrInvalidRequest", err)
	}
	if _, err := newJazzCashAdapter(AdapterConfig{Provider: ProviderJazzCash}); !errors.Is(err, ErrMissingCredentials) {
		t.Fatalf("jazzcash missing creds err = %v, want ErrMissingCredentials", err)
	}
	if _, err := newEasypaisaAdapter(AdapterConfig{Provider: ProviderEasypaisa}); !errors.Is(err, ErrMissingCredentials) {
		t.Fatalf("easypaisa missing creds err = %v, want ErrMissingCredentials", err)
	}
}
