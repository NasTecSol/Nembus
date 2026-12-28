# Cycle 11 — Safe Pack Upgrades, Statutory Compliance Reporting, Offline POS Parity, Payment/Fiscal Adapters & Multi-Country Playbook (`M0`–`M8`, Phases 3–4)

**Progress Ledger:** One bounded milestone cleanly per turn.

| Milestone | Phase | Status |
| :---: | :---: | :--- |
| **M0** | Prep | `COMPLETE` — Tier 0 baseline verified. |
| **M1** | P3a | `COMPLETE` — Pack Diff & Sync Engine (LocalePack & SAP upgrades) fully implemented and verified. |
| **M2** | P3b | `COMPLETE` — Country-Isolated Statutory Compliance Reporting (SA: ZATCA VAT; PK: FBR/SRB/WHT) fully implemented and verified. |
| **M3** | P3c | `COMPLETE` — Angular UI for Pack Upgrade Diff/Apply & Compliance Reports fully implemented and verified. |
| **M4** | P3d | `COMPLETE` — Offline POS & Mobile Sync Parity fully implemented and verified. |
| **M5** | P4a | `COMPLETE` — Unified Payment Gateway Boundary fully implemented and verified. |
| **M6** | P4b | `ACTIVE` — Fiscal Regime Router. |
| **M7** | P4c | `PENDING` — Multi-Country Expansion Playbook & AE Contract. |
| **M8** | Gate | `PENDING` — Final Pre-Prod Gate & Stewardship. |

---

## M5 Milestone Evidence — Unified Payment Gateway Boundary

**Implementation:** `packages/core/payment/types.go`, `packages/core/payment/registry.go`, `packages/core/payment/geidea.go`, `packages/core/payment/jazzcash.go`, `packages/core/payment/easypaisa.go`, `packages/core/payment/payment_test.go`

**GatewayAdapter Interface** (`types.go:186-194`):
```go
type GatewayAdapter interface {
    Provider() string
    CountryCode() string
    Initiate(ctx context.Context, req InitiateRequest) (*InitiateResult, error)
    VerifyCallback(ctx context.Context, req CallbackRequest) (*CallbackResult, error)
    Refund(ctx context.Request, req RefundRequest) (*RefundResult, error)
    ReconcileClearing(ctx context.Context, req ClearingRequest) (*ClearingResult, error)
}
```

**Canonical Payment Types** (`types.go`):
- `InitiateRequest` / `InitiateResult` — provider-agnostic payment initiation input/output.
- `CallbackRequest` / `CallbackResult` — normalized callback parameters/outcome with `SignatureValid`.
- `RefundRequest` / `RefundResult` — provider-agnostic refund input/output.
- `ClearingRequest` / `ClearingResult` — settlement/clearing reconciliation with `Legs` (GLPosting).
- `GLPosting` — double-entry clearing leg keyed by semantic role key (`DR`/`CR`).
- `Money` — minor-unit amount with ISO currency.
- `SideDebit` / `SideCredit` — GL entry sides.
- `BuildClearingLegs` / `DebitTotal` / `CreditTotal` / `Balanced` — clearing leg construction and balance verification.

**Provider Constants** (`types.go:44-48`):
- `ProviderGeidea = "geidea"` (`SA`)
- `ProviderJazzCash = "jazzcash"` (`PK`)
- `ProviderEasypaisa = "easypaisa"` (`PK`)

**Registry** (`registry.go`):
- `NewRegistry()` — pre-populated with Geidea (SA), JazzCash (PK), Easypaisa (PK).
- `Registry.Register` / `Registry.Has` / `Registry.Providers` / `Registry.ProviderCountry` — registry management.
- `Router` — resolves tenant-scoped `GatewayAdapter` from encrypted credentials in `tenant_payment_methods.config`.
- `Router.Resolve(ctx, orgID, methodCode)` — loads method, validates enablement/country, decrypts credentials, returns adapter.
- `Router.ResolveMethod(method)` — validates method is gateway + active + enabled, looks up factory, checks country scope, builds `AdapterConfig`, resolves adapter.
- `AdapterConfig` — tenant-scoped config with decrypted `Credentials` (never serialized/logged).
- `BuildMethodConfig(key, orgID, provider, publicMap, creds)` — seals credentials into JSON config; `MaskConfig` / `MaskConfigJSON` — never returns plaintext secrets.
- `TenantPaymentMethod` — subset of `tenant_payment_methods` + country code for resolution.

**Credential Sealing** (privacy-first):
- `SealCredentials(masterKey, orgID, provider, sealed)` / `OpenCredentials(masterKey, orgID, provider, sealed)` — AES-GCM sealed envelope; wrong key/orig/provider fails; tampered ciphertext fails.
- `SealedCredentialsKey = "credentials_sealed"` — constant key name for config JSON envelope.
- `MaskConfig` / `MaskConfigJSON` — always flags `credentials_sealed=true`, omits `secret`/`password`/`integrity_salt` from output.
- **Verified:** `TestCredentialSealRoundTripAndMasking` — round-trip preserves MerchantID/Secret/Password; plaintext never leaks in masked config; empty credentials rejected.

**Adapter Implementations:**

- **`geidea.go` (`SA`):** Wraps existing Geidea Local ECR terminal flow behind `GatewayAdapter`.
  - `Initiate` — purchase via `geidea.TerminalDriver` (TCP client or test simulator).
  - `VerifyCallback` — HMAC-SHA256 signature over callback params; validates `signature` field.
  - `Refund` — terminal refund through driver.
  - `ReconcileClearing` — batch reconciliation via driver; `BuildClearingLegs` ensures DR==CR.

- **`jazzcash.go` (`PK`):** HMAC-SHA256 integrity hash gateway.
  - `Initiate` — builds signed redirect request with `pp_Version`, `pp_TxnType`, `pp_MerchantID`, `pp_TxnRefNo`, `pp_Amount`, `pp_TxnCurrency`, `pp_TxnDateTime`, `pp_TxnExpiryDateTime`, `pp_BillReference`, `pp_Description`, `pp_ReturnURL`, `pp_SecureHashType` = `HMAC-SHA256`, and `pp_SecureHash` = `JazzCashSecureHash(fields, integritySalt)`.
  - `VerifyCallback` — extracts `pp_SecureHash`, recomputes `JazzCashSecureHash(params, secret)`, uses `hmac.Equal` constant-time comparison; rejects tampered/missing hash.
  - `Refund` — builds signed refund request with `REFUND` txn type and `pp_SecureHash`.
  - `ReconcileClearing` — builds RECON request with `pp_SecureHash` and balanced clearing legs (DR settlement net + DR fee CR gross).

- **`easypaisa.go` (`PK`):** AES-256-GCM encrypted + HMAC-SHA256 signed gateway.
  - `Initiate` — marshals inner payload (`orderId`, `storeId`, `transactionAmount`, `transactionType`, `transactionCurrency`, `mobileAccountNo`, `emailAddress`, `orderDateTime`, optionally `postBackURL`); encrypts with `EncryptEasypaisaPayload(keyMaterial)` → `base64(nonce || ciphertext)`; signs with `signFields` → `EasypaisaSecureHash(out, hashKey)` adding `requestHash` field.
  - `VerifyCallback` — extracts `requestHash`, recomputes `EasypaisaSecureHash(params, hashKey)`, uses `hmac.Equal` constant-time comparison; rejects tampered/missing hash.
  - `Refund` — builds encrypted+signed refund request with `REFUND` transaction type.
  - `ReconcileClearing` — builds RECON request with `requestHash` and balanced clearing legs (zero fee → 2 legs: DR settlement CR gross).

**Parity Unit Tests (all PASS, `go test -race -count=1`):** 
- `TestRegistryProvidersAndCountryScoping` — registry has 3 providers; correct country scoping (geidea→SA, jazzcash/easypaisa→PK); unknown provider & country mismatch errors.
- `TestDeriveMasterKeyFormats` — base64 and hex key derivation to 32-byte key; SHA-256 passphrase derivation; empty key error.
- `TestCredentialSealRoundTripAndMasking` — credential sealing/opening with round-trip preservation; tenant scoping (wrong org/provider fails); wrong master key fails; tampered ciphertext fails; `BuildMethodConfig` strips secret-like keys from public output; `MaskConfig` flags `credentials_sealed=true` and omits all secret keys; `MaskConfigJSON` omits ciphertext.
- `TestRouterResolvesTenantScopedEncryptedCredentials` — router resolves JazzCash for org 12, PK country; initiates with decrypted merchant ID; signed `pp_SecureHash` present; correct sandbox endpoint; disabled method returns `ErrGatewayWrongCountry` returns `ErrCountryMismatch`; method with only `merchant_id` (no sealed creds) returns `ErrMissingCredentials`; wrong tenant org cannot decrypt.
- `TestJazzCashHMACCallbackRefundAndClearing` — valid signed callback → `StatusApproved`, `SignatureValid=true`; tampered amount → `ErrInvalidSignature`; missing signature → `ErrInvalidSignature`; declined status → `StatusDeclined`; refund request builder with `REFUND` txn type; clearing reconciliation payload with `GrossMinor=150000, FeeMinor=3750` → `SettlementMinor=146250`; 3 legs (DR net 97500, DR fee 2500, CR gross 100000); `Balanced` → true; `DR==CR` both 150000; correct leg role keys.
- `TestEasypaisaSignedCallbackEncryptionRefundAndClearing` — encrypted+signed initiate with `postData` + `requestHash`; decryption with correct key succeeds; wrong key fails; valid callback → `StatusApproved`; tampered amount → `ErrInvalidSignature`; missing hash → `ErrInvalidSignature`; refund request builder; clearing reconciliation with zero fee → 2 legs (DR settlement 42050, CR gross 42050); balanced; `transactionType="RECON"`; `requestHash` verifies.
- `TestGeideaAdapterWrappingAndCallback` — approved initiate with `StatusApproved`, `AuthCode`, `GatewayReference`; declined initiate → `StatusDeclined`; signed callback → `StatusApproved`, `SignatureValid=true`; tampered callback → `ErrInvalidSignature`; refund through terminal driver → `StatusApproved`; clearing reconciliation `GrossMinor=100000, FeeMinor=2500` → `SettlementMinor=97500`; 3 legs balanced; `DR==CR` both 100000.
- `TestGeideaNonTestRequiresTerminalIP` — non-test mode without `terminal_ip` → `ErrNotConfigured`.
- `TestBuildClearingLegsRoleMappingBalanced` — standard roles: DR settlement net 97500, DR fee 2500, CR gross 100000; custom roles supported; fee > gross → `ErrInvalidRequest`; negative gross → `ErrInvalidRequest`.
- `TestInitiateAndRefundRequestValidation` — missing reference → `ErrInvalidRequest`; zero amount → `ErrInvalidRequest`; missing original reference → `ErrInvalidRequest`; adapter creation with missing creds → `ErrMissingCredentials` (JazzCash + Easypaisa).

**Verification Gate (all passed, `go test -race -count=1`):**
```bash
go test -race -count=1 ./packages/core/payment/...                              # 1.809s, PASS (payment + geidea)
go vet ./packages/core/payment/...                                             # PASS
go test -race -count=1 ./packages/core/payment/... ./packages/core/usecase/...  # PASS (payment + usecase foundation)
```

---

**ACTIVE:** M6  
**STATUS:** M5_COMPLETE
