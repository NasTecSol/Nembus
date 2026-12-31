package tenantcatalog

// LocalePack is a country-agnostic localization bundle. It owns statutory
// chart-of-accounts (with semantic system_role_key wiring), currency/timezone/
// fiscal-year metadata, tax categories (including parallel stacked components),
// payment methods, and fiscal compliance regime. It is decoupled from
// VerticalProfile and IntegrationPack.
type LocalePack struct {
	Code                 string                 `json:"code"` // "SA", "PK"
	CountryCode          string                 `json:"country_code"`
	Name                 string                 `json:"name"`
	Currency             string                 `json:"currency"`
	Timezone             string                 `json:"timezone"`
	FiscalYearStartMonth int                    `json:"fiscal_year_start_month"`
	FiscalRegime         string                 `json:"fiscal_regime"` // e.g. "zatca", "fbr"
	FiscalConfig         map[string]any         `json:"fiscal_config,omitempty"`
	ChartOfAccounts      []LocaleChartOfAccount `json:"chart_of_accounts"`
	TaxCategories        []LocaleTaxCategory    `json:"tax_categories"`
	PaymentMethods       []LocalePaymentMethod  `json:"payment_methods"`
}

// LocaleChartOfAccount is a locale-owned CoA account template. SystemRoleKey
// is the stable semantic identifier used by provisioning/usecase posting
// (never hardcode account numbers).
type LocaleChartOfAccount struct {
	Key                 string            `json:"key"`
	Code                string            `json:"code"`
	Name                string            `json:"name"`
	Labels              map[string]string `json:"labels,omitempty"` // {"en": "...", "ar": "..."}
	Type                string            `json:"type"`             // asset | liability | equity | revenue | expense
	ParentCode          string            `json:"parent_code,omitempty"`
	ParentSystemRoleKey string            `json:"parent_system_role_key,omitempty"`
	SystemRoleKey       string            `json:"system_role_key,omitempty"`
}

// LocaleTaxCategory defines a tax category (simple or composite group). When
// Components is non-empty, each component is calculated in parallel on the net
// line base (parallel-only base rule) and posted as a separate journal line.
type LocaleTaxCategory struct {
	Key             string               `json:"key"`
	Code            string               `json:"code"`
	Name            string               `json:"name"`
	TaxRate         float64              `json:"tax_rate"` // headline/total rate
	IsInclusive     bool                 `json:"is_inclusive"`
	GLRoleKey       string               `json:"gl_role_key,omitempty"`
	ComplianceCode  string               `json:"compliance_code,omitempty"`
	ExemptionReason string               `json:"exemption_reason,omitempty"`
	Components      []LocaleTaxComponent `json:"components,omitempty"`
}

// LocaleTaxComponent is one parallel component inside a stacked tax group.
type LocaleTaxComponent struct {
	Key            string  `json:"key"`
	Code           string  `json:"code"`
	Name           string  `json:"name"`
	Rate           float64 `json:"rate"`
	GLRoleKey      string  `json:"gl_role_key,omitempty"`
	ComplianceCode string  `json:"compliance_code,omitempty"`
}

// LocalePaymentMethod is a locale-owned payment method template.
type LocalePaymentMethod struct {
	Key                      string `json:"key"`
	Code                     string `json:"code"`
	Name                     string `json:"name"`
	MethodKind               string `json:"method_kind"`     // instrument | gateway
	InstrumentType           string `json:"instrument_type"` // cash, card, bank_transfer, wallet, bnpl
	Provider                 string `json:"provider,omitempty"`
	ClearingGLRoleKey        string `json:"clearing_gl_role_key,omitempty"`
	IsEnabledByDefault       bool   `json:"is_enabled_by_default,omitempty"`
	GatewayDisabledByDefault bool   `json:"gateway_disabled_by_default,omitempty"`
}

// IntegrationPack is an opt-in integration bundle. Modules/permissions/policies
// owned by an integration pack must never leak into non-opted-in tenants.
type IntegrationPack struct {
	Code        string   `json:"code"`
	Name        string   `json:"name"`
	Description string   `json:"description,omitempty"`
	ModuleCodes []string `json:"module_codes"`
}

// VerticalProfile describes a business vertical: menus/workflows (module set)
// and additive CoA overlays attached to standard parent system_role_key.
type VerticalProfile struct {
	Code        ProfileCode            `json:"code"`
	Name        string                 `json:"name"`
	Description string                 `json:"description,omitempty"`
	ModuleCodes []string               `json:"module_codes"`
	CoAOverlay  []LocaleChartOfAccount `json:"coa_overlay,omitempty"`
}

// CoreAccountingRoleKeys are the mandatory semantic role keys every LocalePack
// must provide so provisioning and posting can wire deterministically.
var CoreAccountingRoleKeys = []string{
	"cash",
	"bank_clearing",
	"accounts_receivable",
	"inventory",
	"accounts_payable",
	"tax_payable",
	"sales_revenue",
	"cogs",
}
