# Multi-Country Expansion Playbook (Country #3+)

This playbook defines the **repeatable, declarative-only** checklist for onboarding a new country into Nembus. A new country MUST pass the `LocalePack × VerticalProfile × IntegrationPack` contract matrix without touching any core usecase code.

**Reference proof:** Country #3 = `AE` (United Arab Emirates, UAE VAT 5%, AED, Jan fiscal year) — `packages/core/tenantcatalog/locale_packs.go` (`localePackAE`) + `packages/core/tenantcatalog/expansion_playbook_test.go`.

## Non-Negotiable Invariants
- **Declarative only:** add a `LocalePack` bundle; do NOT add `if country == ...` conditionals in core usecases.
- **Role-driven accounting:** statutory CoA/tax/payment wiring resolves through `system_role_key` (never hardcoded account numbers).
- **Immutability:** historical tax rates and posted `tax_breakdown` snapshots are never mutated by pack upgrades.
- **Isolation:** SAP modules/policies/rules are seeded ONLY when the `sap` integration pack is explicitly selected.
- **DB safety:** apply migrations only to allowlisted local demo DBs (`nembus_master_demo`, `nembus_demo_*`, `nembus_chezious`). **NEVER touch `nastecsol` or any non-demo DB.**
- **Git safety:** never `git commit` / `git push` / merge / delete branches from the harness worktree.

## 1) Declarative LocalePack Bundle
Edit `packages/core/tenantcatalog/locale_packs.go`:
1. Add `"<CC>": localePack<CC>(),` to `LocalePacks()`.
2. Implement `func localePack<CC>() LocalePack { ... }` with:
   - Identity: `Code`, `CountryCode`, `Name`, `Currency` (ISO), `Timezone` (IANA), `FiscalYearStartMonth` (1-12), `FiscalRegime`.
   - `FiscalConfig`: include `regime`, `country_code`, `currency_code`, `default_tax_code`, and regime-specific flags (e.g. e-invoicing mode). This is seeded into `tenant_fiscal_config` (regime + `regime_config` JSONB).
   - `ChartOfAccounts`: statutory CoA with unique `Code`, valid `ParentCode` chain (acyclic), `Type`, multilingual `Labels` (at least `en` + local language), and `SystemRoleKey` for all semantic posting targets. **Must include every `CoreAccountingRoleKeys` entry** (`cash`, `bank_clearing`, `accounts_receivable`, `inventory`, `accounts_payable`, `tax_payable`, `equity`, `sales_revenue`, `cogs`, `operating_expense`) plus country-specific statutory roles (e.g. `zakat_payable`, `wht_payable`).
   - `TaxCategories`: atomic and/or stacked (composite) taxes. Every atomic tax (or every component of a stacked tax) must set `GLRoleKey` resolving to a CoA `SystemRoleKey`. Stacked component `Rate` sum must equal headline `TaxRate`. Use `ComplianceCode` / `ExemptionReason` aligned with the fiscal regime; keep `IsInclusive` explicit.
   - `PaymentMethods`: at least `CASH` + local card/bank instrument; gateways declare `MethodKind=gateway`, `Provider`, `ClearingGLRoleKey` resolving to CoA, and `GatewayDisabledByDefault: true` (opt-in). No plaintext credentials.

## 2) VerticalProfile & IntegrationPack Compatibility (No Code Changes Expected)
- Vertical overlays (`vertical_profiles.go`) attach additive CoA by `ParentSystemRoleKey`; confirm the new locale supplies those parent role keys (core keys already required).
- Integration packs (`integration_packs.go`) are opt-in. SAP must never leak into non-SAP tenants. No new-country edits required unless a new integration pack is being added.

## 3) Payment Gateway Adapter (Optional, only if a real gateway is required)
If the country needs a live payment gateway beyond existing adapters:
1. Add `packages/core/payment/<provider>.go` implementing `payment.GatewayAdapter` (`Initiate`, `VerifyCallback`, `Refund`, `ReconcileClearing`).
2. Register the provider + country in `payment.DefaultRegistry()` (or the registry constructor) and keep credential resolution tenant-scoped/encrypted (`tenant_payment_methods.config` sealed via AES-GCM; `NEMBUS_PAYMENT_MASTER_KEY` env; never return plaintext).
3. Add unit tests in `packages/core/payment/` for registry dispatch, HMAC/signature verify (valid + tampered), refund, and balanced clearing legs (`DR == CR`).
4. Gate: `go vet ./packages/core/payment/... && go test -race ./packages/core/payment/...`

## 4) Fiscal Regime Adapter (Optional, only if mandatory e-invoicing exists)
If the country has mandatory e-invoicing/fiscalization:
1. Add `packages/core/<regime>/` adapter implementing `fiscal.RegimeAdapter` (`SubmitInvoice`, `SubmitCreditNote`, `CheckStatus`, `ValidateConfig`).
2. Register the adapter in the fiscal router wiring (`apps/cloud-server/main.go` / router composition) — driven strictly by `tenant_fiscal_config.fiscal_regime`, **no country conditionals in core invoicing usecases**.
3. Build payloads from immutable `tax_breakdown` snapshots; support sandbox/disabled graceful handling.
4. Add unit tests for routing + payload/status mapping; keep existing ZATCA tests green.
5. Gate: `go test -race ./packages/core/fiscal/... ./packages/core/<regime>/... ./packages/core/usecase/...`

## 5) Contract Matrix Tests (Required)
1. Add/extend `packages/core/tenantcatalog/expansion_playbook_test.go` (or a country-specific contract test) proving the new locale:
   - is registered and has correct identity (country/currency/timezone/FY start/regime);
   - contains all `CoreAccountingRoleKeys` and multilingual labels;
   - has acyclic CoA with resolvable parents;
   - has 100% GL role resolution for tax categories/components and payment method clearing roles;
   - passes the full `LocalePack × VerticalProfile × IntegrationPack` matrix with zero SAP leakage for non-SAP combinations and full SAP module presence for SAP combinations.
2. Run: `go test -race ./packages/core/tenantcatalog/...` (must PASS).

## 6) Regenerate Catalog / Seed Artifacts (Required when catalog/profile data changes)
```bash
cd packages/core && go generate ./tenantcatalog/...
```
Confirm regenerated `packages/core/db/seed_packs/v1/catalog_release.sql` + `manifest.json` are consistent, then verify:
```bash
cd packages/core && go test -race ./tenantcatalog/...
```

## 7) Backfill / Upgrade Verification (Required for existing tenants)
- Ensure `PreviewPackUpgrade` / `ApplyPackUpgrade` (`packages/core/tenantprovision/pack_upgrade.go`) surfaces the new locale's additive accounts/taxes/payment methods while preserving `is_customized=true` rows and historical tax rates.
- Add/confirm unit tests for the diff/apply path (`packages/core/tenantprovision/pack_upgrade_test.go`).
- For local demo rollout only (never `nastecsol`): run explicit per-DB `atlas migrate apply` for `nastecsol_master_demo`, `nembus_demo_*`, `nembus_chezious`, then run backfill/upgrade preview+apply as a dry-run/controlled apply and capture evidence.

## 8) Verification Gates (Minimum)
```bash
# declarative contract
go test -race ./packages/core/tenantcatalog/...

# provisioning / upgrade safety
go test -race ./packages/core/tenantprovision/...

# optional adapter gates (only when added)
go test -race ./packages/core/payment/...
go test -race ./packages/core/fiscal/... ./packages/core/<regime>/...

# schema/parity when migrations changed
make db-validate
cd packages/core && sqlc diff
```

## 9) Evidence & Handover
- Record evidence under `reports/evidence/cycle*/m*/`.
- Update cycle progress ledger with files changed, real command output, and PASS/FAIL.
- Do not commit/push; leave a clean handover for the operator.
