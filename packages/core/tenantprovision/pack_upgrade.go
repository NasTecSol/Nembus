package tenantprovision

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"

	"github.com/NasTecSol/nembus-core/tenantcatalog"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// LatestLocalePackVersion is the semantic version stamped onto
// organizations.locale_pack_version when a tenant applies the latest master
// LocalePack snapshot. Bump in lockstep with statutory pack revisions.
const LatestLocalePackVersion = "v1"

// LocalePackVersion returns the current declarative LocalePack version label.
func LocalePackVersion() string { return LatestLocalePackVersion }

// LatestLocalePackSnapshot returns the LocalePack for code from the canonical
// master ReleaseSnapshot (falling back to the compiled locale registry).
func LatestLocalePackSnapshot(code string) (tenantcatalog.LocalePack, bool) {
	code = strings.ToUpper(strings.TrimSpace(code))
	snap := tenantcatalog.BuildReleaseSnapshot()
	if lp, ok := snap.LocalePacks[code]; ok {
		return lp, true
	}
	return tenantcatalog.LocalePackByCode(code)
}

// LocalePackContentHash is the deterministic provenance hash for a LocalePack.
func LocalePackContentHash(lp tenantcatalog.LocalePack) string {
	return tenantcatalog.ContentHash(lp)
}

// LocalePackOrigin returns the provenance origin stored on tenant rows owned by a LocalePack.
func LocalePackOrigin(localeCode, key string) string {
	return fmt.Sprintf("locale:%s:%s:%s", strings.ToUpper(strings.TrimSpace(localeCode)), LatestLocalePackVersion, key)
}

// PaymentMethodDefaultEnabled implements the opt-in gateway rule: gateway methods
// are disabled by default unless a pack explicitly enables them.
func PaymentMethodDefaultEnabled(pm tenantcatalog.LocalePaymentMethod) bool {
	if pm.MethodKind == "gateway" || pm.GatewayDisabledByDefault {
		return pm.IsEnabledByDefault && !pm.GatewayDisabledByDefault
	}
	return pm.IsEnabledByDefault
}

// SAPSyncScopeTemplate is one declarative row of the SAP Sync Scope Control Matrix.
type SAPSyncScopeTemplate struct {
	Domain           string `json:"domain"`
	Direction        string `json:"direction"`
	Mode             string `json:"mode"`
	QuarantinePolicy string `json:"quarantine_policy"`
	IsEnabled        bool   `json:"is_enabled"`
	AutoPost         bool   `json:"auto_post"`
	ApprovalRequired bool   `json:"approval_required"`
}

// SAPDefaultSyncScopes returns the canonical SAP sync-scope matrix defaults.
// These are seeded only for SAP-entitled tenants (never for non-SAP tenants).
func SAPDefaultSyncScopes() []SAPSyncScopeTemplate {
	return []SAPSyncScopeTemplate{
		{Domain: "items", Direction: "sap_to_nembus", Mode: "staging", QuarantinePolicy: "quarantine_on_error", IsEnabled: true},
		{Domain: "business_partners", Direction: "sap_to_nembus", Mode: "staging", QuarantinePolicy: "quarantine_on_error", IsEnabled: true},
		{Domain: "price_lists", Direction: "sap_to_nembus", Mode: "staging", QuarantinePolicy: "quarantine_on_error", IsEnabled: true, ApprovalRequired: true},
		{Domain: "warehouses", Direction: "sap_to_nembus", Mode: "staging", QuarantinePolicy: "quarantine_on_error", IsEnabled: true},
		{Domain: "chart_of_accounts", Direction: "sap_to_nembus", Mode: "staging", QuarantinePolicy: "quarantine_on_error", IsEnabled: true, ApprovalRequired: true},
		{Domain: "sales_orders", Direction: "bidirectional", Mode: "staging", QuarantinePolicy: "quarantine_on_error", IsEnabled: true, ApprovalRequired: true},
		{Domain: "invoices", Direction: "bidirectional", Mode: "staging", QuarantinePolicy: "quarantine_on_error", IsEnabled: true, ApprovalRequired: true},
		{Domain: "credit_notes", Direction: "bidirectional", Mode: "staging", QuarantinePolicy: "quarantine_on_error", IsEnabled: true, ApprovalRequired: true},
		{Domain: "incoming_payments", Direction: "bidirectional", Mode: "staging", QuarantinePolicy: "quarantine_on_error", IsEnabled: true, ApprovalRequired: true},
		{Domain: "outgoing_payments", Direction: "bidirectional", Mode: "staging", QuarantinePolicy: "quarantine_on_error", IsEnabled: true, ApprovalRequired: true},
		{Domain: "goods_receipts", Direction: "sap_to_nembus", Mode: "staging", QuarantinePolicy: "quarantine_on_error", IsEnabled: true, ApprovalRequired: true},
		{Domain: "stock_transfers", Direction: "bidirectional", Mode: "staging", QuarantinePolicy: "quarantine_on_error", IsEnabled: true},
	}
}

// PackUpgradeRequest selects the tenant DB organization (0 = first org) and an
// optional LocalePack code override (defaults to organizations.country_code).
type PackUpgradeRequest struct {
	OrganizationID int32  `json:"organization_id,omitempty"`
	LocalePackCode string `json:"locale_pack_code,omitempty"`
}

// PackRowState captures the existing tenant row metadata needed for a
// non-destructive pack diff.
type PackRowState struct {
	ID             int32             `json:"-"`
	Code           string            `json:"code"`
	IsCustomized   bool              `json:"is_customized"`
	ContentHash    string            `json:"content_hash,omitempty"`
	SystemRoleKey  string            `json:"system_role_key,omitempty"`
	GLRoleKey      string            `json:"gl_role_key,omitempty"`
	ComplianceCode string            `json:"compliance_code,omitempty"`
	NameAR         string            `json:"name_ar,omitempty"`
	Labels         map[string]string `json:"labels,omitempty"`
	TaxRate        float64           `json:"tax_rate,omitempty"`
	IsInclusive    bool              `json:"is_inclusive,omitempty"`
	IsEnabled      bool              `json:"is_enabled,omitempty"`
	MethodKind     string            `json:"method_kind,omitempty"`
}

// PackTenantState is a snapshot of the tenant-local regulatory rows used to
// compute a pack upgrade plan without mutating data.
type PackTenantState struct {
	OrganizationID        int32
	CountryCode           string
	LocalePackVersion     string
	LocalePackContentHash string
	Accounts              map[string]PackRowState
	TaxCategories         map[string]PackRowState
	TaxComponents         map[string]map[string]PackRowState
	PaymentMethods        map[string]PackRowState
	SAPSyncScopes         map[string]PackRowState
	PolicyDefinitions     map[string]PackRowState
	SAPEntitled           bool
}

// PackUpgradeSkip records a row that was intentionally not changed during an upgrade.
type PackUpgradeSkip struct {
	Kind   string `json:"kind"`
	Code   string `json:"code"`
	Name   string `json:"name,omitempty"`
	Reason string `json:"reason"`
}

// TaxComponentAddition is a newly added component on an already-existing tax category.
type TaxComponentAddition struct {
	TaxCode   string                           `json:"tax_code"`
	Sequence  int                              `json:"sequence"`
	Component tenantcatalog.LocaleTaxComponent `json:"component"`
}

// PackUpgradePlan is the deterministic, non-destructive diff between the tenant's
// active LocalePack/SAP rows and the latest master release snapshot.
type PackUpgradePlan struct {
	OrganizationID        int32                                   `json:"organization_id"`
	LocalePackCode        string                                  `json:"locale_pack_code"`
	LocalePackName        string                                  `json:"locale_pack_name"`
	CountryCode           string                                  `json:"country_code"`
	CurrentVersion        string                                  `json:"current_version"`
	LatestVersion         string                                  `json:"latest_version"`
	CurrentContentHash    string                                  `json:"current_content_hash"`
	LatestContentHash     string                                  `json:"latest_content_hash"`
	UpToDate              bool                                    `json:"up_to_date"`
	SAPEntitled           bool                                    `json:"sap_entitled"`
	AddedAccounts         []tenantcatalog.LocaleChartOfAccount   `json:"added_accounts"`
	BackfillAccounts      []string                                `json:"backfill_accounts"`
	AddedTaxCategories    []tenantcatalog.LocaleTaxCategory       `json:"added_tax_categories"`
	AddedTaxComponents    []TaxComponentAddition                  `json:"added_tax_components"`
	BackfillTaxCategories []string                                `json:"backfill_tax_categories"`
	AddedPaymentMethods   []tenantcatalog.LocalePaymentMethod     `json:"added_payment_methods"`
	AddedSAPSyncScopes    []SAPSyncScopeTemplate                  `json:"added_sap_sync_scopes"`
	AddedSAPPolicies      []tenantcatalog.PolicyDefinitionTemplate `json:"added_sap_policies"`
	SkippedCustomized     []PackUpgradeSkip                       `json:"skipped_customized"`
	PreservedHistorical   []PackUpgradeSkip                       `json:"preserved_historical_rates"`
}

// PackUpgradeResult reports the applied changes plus the preview plan.
type PackUpgradeResult struct {
	Plan                     PackUpgradePlan `json:"plan"`
	Applied                  bool             `json:"applied"`
	AccountsInserted         int              `json:"accounts_inserted"`
	TaxCategoriesInserted    int              `json:"tax_categories_inserted"`
	TaxComponentsInserted    int              `json:"tax_components_inserted"`
	PaymentMethodsInserted   int              `json:"payment_methods_inserted"`
	SAPSyncScopesInserted    int              `json:"sap_sync_scopes_inserted"`
	SAPPoliciesInserted      int              `json:"sap_policies_inserted"`
	AccountsBackfilled       int              `json:"accounts_backfilled"`
	TaxCategoriesBackfilled  int              `json:"tax_categories_backfilled"`
	CustomizedPreserved      int              `json:"customized_preserved"`
	HistoricalRatesPreserved int              `json:"historical_rates_preserved"`
	LocalePackVersion        string           `json:"locale_pack_version"`
	ContentHash              string           `json:"content_hash"`
}

func labelAR(labels map[string]string) string {
	if v := strings.TrimSpace(labels["ar"]); v != "" {
		return v
	}
	return strings.TrimSpace(labels["ur"])
}

// BuildPackUpgradePlan computes the non-destructive upgrade diff for a LocalePack
// (and the SAP IntegrationPack when the tenant is SAP-entitled). It never mutates
// rows marked is_customized and never alters historical tax rates on existing rows.
func BuildPackUpgradePlan(locale tenantcatalog.LocalePack, state PackTenantState) PackUpgradePlan {
	plan := PackUpgradePlan{
		OrganizationID:        state.OrganizationID,
		LocalePackCode:        locale.Code,
		LocalePackName:        locale.Name,
		CountryCode:           locale.CountryCode,
		CurrentVersion:        state.LocalePackVersion,
		LatestVersion:         LatestLocalePackVersion,
		CurrentContentHash:    state.LocalePackContentHash,
		LatestContentHash:     LocalePackContentHash(locale),
		SAPEntitled:           state.SAPEntitled,
		AddedAccounts:         make([]tenantcatalog.LocaleChartOfAccount, 0),
		BackfillAccounts:      make([]string, 0),
		AddedTaxCategories:    make([]tenantcatalog.LocaleTaxCategory, 0),
		AddedTaxComponents:    make([]TaxComponentAddition, 0),
		BackfillTaxCategories: make([]string, 0),
		AddedPaymentMethods:   make([]tenantcatalog.LocalePaymentMethod, 0),
		AddedSAPSyncScopes:    make([]SAPSyncScopeTemplate, 0),
		AddedSAPPolicies:      make([]tenantcatalog.PolicyDefinitionTemplate, 0),
		SkippedCustomized:     make([]PackUpgradeSkip, 0),
		PreservedHistorical:   make([]PackUpgradeSkip, 0),
	}

	// 1. Statutory Chart of Accounts.
	for _, acc := range locale.ChartOfAccounts {
		existing, ok := state.Accounts[acc.Code]
		if !ok {
			plan.AddedAccounts = append(plan.AddedAccounts, acc)
			continue
		}
		if existing.IsCustomized {
			plan.SkippedCustomized = append(plan.SkippedCustomized, PackUpgradeSkip{Kind: "account", Code: acc.Code, Name: acc.Name, Reason: "is_customized"})
			continue
		}
		needsBackfill := (existing.SystemRoleKey == "" && acc.SystemRoleKey != "") ||
			(len(existing.Labels) == 0 && len(acc.Labels) > 0) ||
			(existing.NameAR == "" && labelAR(acc.Labels) != "")
		if needsBackfill {
			plan.BackfillAccounts = append(plan.BackfillAccounts, acc.Code)
		}
	}

	// 2. Tax categories + stacked tax components (never mutate historical rates).
	for _, tc := range locale.TaxCategories {
		existing, ok := state.TaxCategories[tc.Code]
		if !ok {
			plan.AddedTaxCategories = append(plan.AddedTaxCategories, tc)
			continue
		}
		if existing.IsCustomized {
			plan.SkippedCustomized = append(plan.SkippedCustomized, PackUpgradeSkip{Kind: "tax_category", Code: tc.Code, Name: tc.Name, Reason: "is_customized"})
			continue
		}
		rateChanged := math.Abs(existing.TaxRate-tc.TaxRate) > 0.0001 || existing.IsInclusive != tc.IsInclusive
		if rateChanged {
			plan.PreservedHistorical = append(plan.PreservedHistorical, PackUpgradeSkip{Kind: "tax_category", Code: tc.Code, Name: tc.Name, Reason: "historical_rate_preserved"})
		} else {
			// Only enrich new components when existing category still matches the pack definition.
			for i, comp := range tc.Components {
				if comps, has := state.TaxComponents[tc.Code]; has {
					if _, exists := comps[comp.Code]; exists {
						continue
					}
				}
				plan.AddedTaxComponents = append(plan.AddedTaxComponents, TaxComponentAddition{TaxCode: tc.Code, Sequence: i + 1, Component: comp})
			}
		}
		needsBackfill := (existing.GLRoleKey == "" && tc.GLRoleKey != "") || (existing.ComplianceCode == "" && tc.ComplianceCode != "")
		if needsBackfill {
			plan.BackfillTaxCategories = append(plan.BackfillTaxCategories, tc.Code)
		}
	}

	// 3. Payment methods (gateways disabled by default; existing rows untouched).
	for _, pm := range locale.PaymentMethods {
		existing, ok := state.PaymentMethods[pm.Code]
		if !ok {
			plan.AddedPaymentMethods = append(plan.AddedPaymentMethods, pm)
			continue
		}
		if existing.IsCustomized {
			plan.SkippedCustomized = append(plan.SkippedCustomized, PackUpgradeSkip{Kind: "payment_method", Code: pm.Code, Name: pm.Name, Reason: "is_customized"})
		}
	}

	// 4. SAP IntegrationPack (strictly opt-in: only for SAP-entitled tenants).
	if state.SAPEntitled {
		for _, sc := range SAPDefaultSyncScopes() {
			existing, ok := state.SAPSyncScopes[sc.Domain]
			if !ok {
				plan.AddedSAPSyncScopes = append(plan.AddedSAPSyncScopes, sc)
				continue
			}
			if existing.IsCustomized {
				plan.SkippedCustomized = append(plan.SkippedCustomized, PackUpgradeSkip{Kind: "sap_sync_scope", Code: sc.Domain, Name: sc.Domain, Reason: "is_customized"})
			}
		}
		for _, pd := range tenantcatalog.SAPPolicyDefinitions() {
			if _, ok := state.PolicyDefinitions[pd.Key]; !ok {
				plan.AddedSAPPolicies = append(plan.AddedSAPPolicies, pd)
			}
		}
	}

	plan.UpToDate = plan.CurrentVersion == plan.LatestVersion &&
		plan.CurrentContentHash == plan.LatestContentHash &&
		len(plan.AddedAccounts) == 0 &&
		len(plan.BackfillAccounts) == 0 &&
		len(plan.AddedTaxCategories) == 0 &&
		len(plan.AddedTaxComponents) == 0 &&
		len(plan.BackfillTaxCategories) == 0 &&
		len(plan.AddedPaymentMethods) == 0 &&
		len(plan.AddedSAPSyncScopes) == 0 &&
		len(plan.AddedSAPPolicies) == 0 &&
		len(plan.PreservedHistorical) == 0

	return plan
}

// rowQuerier abstracts *pgxpool.Pool and pgx.Tx for read-only state loading.
type rowQuerier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

func newPackTenantState() *PackTenantState {
	return &PackTenantState{
		Accounts:          map[string]PackRowState{},
		TaxCategories:     map[string]PackRowState{},
		TaxComponents:     map[string]map[string]PackRowState{},
		PaymentMethods:    map[string]PackRowState{},
		SAPSyncScopes:     map[string]PackRowState{},
		PolicyDefinitions: map[string]PackRowState{},
	}
}

func loadPackTenantState(ctx context.Context, q rowQuerier, orgID int32) (*PackTenantState, error) {
	st := newPackTenantState()
	var metaRaw []byte
	err := q.QueryRow(ctx, `
		SELECT id, COALESCE(country_code,''), COALESCE(locale_pack_version,''), COALESCE(metadata,'{}'::jsonb)
		FROM organizations
		WHERE ($1 <= 0 OR id = $1)
		ORDER BY id ASC
		LIMIT 1`, orgID).Scan(&st.OrganizationID, &st.CountryCode, &st.LocalePackVersion, &metaRaw)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, fmt.Errorf("%w: organization not found", ErrNotFound)
		}
		return nil, fmt.Errorf("load organization: %s", SanitizeError(err))
	}
	var meta map[string]any
	_ = json.Unmarshal(metaRaw, &meta)
	if h, ok := meta["locale_pack_content_hash"].(string); ok {
		st.LocalePackContentHash = h
	}

	// SAP entitlement: active SAP module or an active SAP agent pairing.
	var sapEntitled bool
	if err := q.QueryRow(ctx, `
		SELECT EXISTS(SELECT 1 FROM modules WHERE code = 'sap' AND is_active = true)
		    OR EXISTS(SELECT 1 FROM sap_agent_pairings WHERE organization_id = $1 AND status = 'active')`,
		st.OrganizationID).Scan(&sapEntitled); err != nil {
		return nil, fmt.Errorf("resolve sap entitlement: %s", SanitizeError(err))
	}
	st.SAPEntitled = sapEntitled

	// Chart of accounts.
	rows, err := q.Query(ctx, `
		SELECT id, account_code, COALESCE(is_customized,false), COALESCE(content_hash,''),
		       COALESCE(system_role_key,''), COALESCE(name_ar,''), COALESCE(labels,'{}'::jsonb)
		FROM chart_of_accounts
		WHERE organization_id = $1`, st.OrganizationID)
	if err != nil {
		return nil, fmt.Errorf("load chart_of_accounts: %s", SanitizeError(err))
	}
	for rows.Next() {
		var r PackRowState
		var labelsRaw []byte
		if err := rows.Scan(&r.ID, &r.Code, &r.IsCustomized, &r.ContentHash, &r.SystemRoleKey, &r.NameAR, &labelsRaw); err != nil {
			rows.Close()
			return nil, err
		}
		r.Labels = map[string]string{}
		_ = json.Unmarshal(labelsRaw, &r.Labels)
		st.Accounts[r.Code] = r
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	// Tax categories (global per tenant DB).
	rows, err = q.Query(ctx, `
		SELECT id, code, COALESCE(is_customized,false), COALESCE(content_hash,''),
		       COALESCE(gl_role_key,''), COALESCE(compliance_code,''),
		       COALESCE(tax_rate,0)::float8, COALESCE(is_inclusive,false)
		FROM tax_categories`)
	if err != nil {
		return nil, fmt.Errorf("load tax_categories: %s", SanitizeError(err))
	}
	for rows.Next() {
		var r PackRowState
		if err := rows.Scan(&r.ID, &r.Code, &r.IsCustomized, &r.ContentHash, &r.GLRoleKey, &r.ComplianceCode, &r.TaxRate, &r.IsInclusive); err != nil {
			rows.Close()
			return nil, err
		}
		st.TaxCategories[r.Code] = r
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	// Stacked tax components.
	rows, err = q.Query(ctx, `
		SELECT tcc.id, tc.code, tcc.code, COALESCE(tcc.gl_role_key,''), COALESCE(tcc.compliance_code,'')
		FROM tax_category_components tcc
		JOIN tax_categories tc ON tc.id = tcc.tax_category_id`)
	if err != nil {
		return nil, fmt.Errorf("load tax_category_components: %s", SanitizeError(err))
	}
	for rows.Next() {
		var id int32
		var taxCode, compCode, roleKey, compliance string
		if err := rows.Scan(&id, &taxCode, &compCode, &roleKey, &compliance); err != nil {
			rows.Close()
			return nil, err
		}
		if st.TaxComponents[taxCode] == nil {
			st.TaxComponents[taxCode] = map[string]PackRowState{}
		}
		st.TaxComponents[taxCode][compCode] = PackRowState{ID: id, Code: compCode, GLRoleKey: roleKey, ComplianceCode: compliance}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	// Payment methods.
	rows, err = q.Query(ctx, `
		SELECT id, code, COALESCE(is_customized,false), COALESCE(content_hash,''),
		       COALESCE(method_kind,''), COALESCE(is_enabled,false)
		FROM tenant_payment_methods
		WHERE organization_id = $1`, st.OrganizationID)
	if err != nil {
		return nil, fmt.Errorf("load tenant_payment_methods: %s", SanitizeError(err))
	}
	for rows.Next() {
		var r PackRowState
		if err := rows.Scan(&r.ID, &r.Code, &r.IsCustomized, &r.ContentHash, &r.MethodKind, &r.IsEnabled); err != nil {
			rows.Close()
			return nil, err
		}
		st.PaymentMethods[r.Code] = r
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	if st.SAPEntitled {
		rows, err = q.Query(ctx, `
			SELECT entity_domain, COALESCE(is_customized,false), COALESCE(content_hash,'')
			FROM sap_sync_scope_matrix
			WHERE organization_id = $1`, st.OrganizationID)
		if err != nil {
			return nil, fmt.Errorf("load sap_sync_scope_matrix: %s", SanitizeError(err))
		}
		for rows.Next() {
			var r PackRowState
			if err := rows.Scan(&r.Code, &r.IsCustomized, &r.ContentHash); err != nil {
				rows.Close()
				return nil, err
			}
			st.SAPSyncScopes[r.Code] = r
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return nil, err
		}
		rows.Close()

		rows, err = q.Query(ctx, `SELECT key, COALESCE(content_hash,'') FROM policy_definitions`)
		if err != nil {
			return nil, fmt.Errorf("load policy_definitions: %s", SanitizeError(err))
		}
		for rows.Next() {
			var r PackRowState
			if err := rows.Scan(&r.Code, &r.ContentHash); err != nil {
				rows.Close()
				return nil, err
			}
			st.PolicyDefinitions[r.Code] = r
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return nil, err
		}
		rows.Close()
	}

	return st, nil
}

func resolvePackUpgradeLocale(state *PackTenantState, req PackUpgradeRequest) (tenantcatalog.LocalePack, error) {
	code := strings.ToUpper(strings.TrimSpace(req.LocalePackCode))
	if code == "" {
		code = strings.ToUpper(strings.TrimSpace(state.CountryCode))
	}
	if code == "" {
		return tenantcatalog.LocalePack{}, fmt.Errorf("%w: cannot determine locale pack (organization country_code is empty)", ErrValidation)
	}
	lp, ok := LatestLocalePackSnapshot(code)
	if !ok {
		return tenantcatalog.LocalePack{}, fmt.Errorf("%w: unsupported locale pack %q", ErrValidation, code)
	}
	return lp, nil
}

// PreviewPackUpgrade computes a non-destructive diff between the tenant's active
// LocalePack (and SAP IntegrationPack when entitled) and the latest master snapshot.
func PreviewPackUpgrade(ctx context.Context, tenantPool *pgxpool.Pool, req PackUpgradeRequest) (*PackUpgradePlan, error) {
	if tenantPool == nil {
		return nil, fmt.Errorf("%w: tenant pool required", ErrValidation)
	}
	state, err := loadPackTenantState(ctx, tenantPool, req.OrganizationID)
	if err != nil {
		return nil, err
	}
	locale, err := resolvePackUpgradeLocale(state, req)
	if err != nil {
		return nil, err
	}
	plan := BuildPackUpgradePlan(locale, *state)
	return &plan, nil
}

// ApplyPackUpgrade applies the pack upgrade diff atomically in a single
// transaction, preserving is_customized rows and historical tax rates.
func ApplyPackUpgrade(ctx context.Context, tenantPool *pgxpool.Pool, req PackUpgradeRequest) (*PackUpgradeResult, error) {
	if tenantPool == nil {
		return nil, fmt.Errorf("%w: tenant pool required", ErrValidation)
	}
	tx, err := tenantPool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("begin pack upgrade tx: %s", SanitizeError(err))
	}
	defer tx.Rollback(ctx)

	state, err := loadPackTenantState(ctx, tx, req.OrganizationID)
	if err != nil {
		return nil, err
	}
	locale, err := resolvePackUpgradeLocale(state, req)
	if err != nil {
		return nil, err
	}
	plan := BuildPackUpgradePlan(locale, *state)
	res := &PackUpgradeResult{
		Plan:                     plan,
		LocalePackVersion:        LatestLocalePackVersion,
		ContentHash:              plan.LatestContentHash,
		CustomizedPreserved:      len(plan.SkippedCustomized),
		HistoricalRatesPreserved: len(plan.PreservedHistorical),
	}
	if err := applyPackUpgradeTx(ctx, tx, state, locale, plan, res); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit pack upgrade: %s", SanitizeError(err))
	}
	res.Applied = true
	return res, nil
}

func applyPackUpgradeTx(ctx context.Context, tx pgx.Tx, state *PackTenantState, locale tenantcatalog.LocalePack, plan PackUpgradePlan, res *PackUpgradeResult) error {
	coaIDByCode := make(map[string]int32, len(state.Accounts)+len(plan.AddedAccounts))
	coaIDByRole := make(map[string]int32, len(state.Accounts)+len(plan.AddedAccounts))
	for code, row := range state.Accounts {
		coaIDByCode[code] = row.ID
		if row.SystemRoleKey != "" && row.ID > 0 {
			coaIDByRole[row.SystemRoleKey] = row.ID
		}
	}

	// --- 1. Chart of accounts: insert new, then backfill missing role/labels only ---
	insertAccount := func(acc tenantcatalog.LocaleChartOfAccount, parentArg any) (int32, error) {
		labelsJSON, _ := json.Marshal(acc.Labels)
		metaJSON, _ := json.Marshal(map[string]any{"catalog_origin": LocalePackOrigin(locale.Code, acc.Key), "locale_pack": locale.Code})
		var id int32
		err := tx.QueryRow(ctx, `
			INSERT INTO chart_of_accounts (
				organization_id, account_code, account_name, name_ar, labels, account_type,
				parent_account_id, system_role_key, catalog_origin, content_hash,
				is_customized, metadata, is_active
			) VALUES ($1,$2,$3,NULLIF($4,''),$5::jsonb,$6,$7,NULLIF($8,''),$9,$10,false,$11::jsonb,true)
			ON CONFLICT (account_code) DO NOTHING
			RETURNING id`,
			state.OrganizationID, acc.Code, acc.Name, labelAR(acc.Labels), labelsJSON, acc.Type, parentArg,
			acc.SystemRoleKey, LocalePackOrigin(locale.Code, acc.Key), tenantcatalog.ContentHash(acc), metaJSON,
		).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			err = tx.QueryRow(ctx, `SELECT id FROM chart_of_accounts WHERE account_code = $1 LIMIT 1`, acc.Code).Scan(&id)
		}
		return id, err
	}
	passes := [2]bool{false, true} // pass 0: no parent refs, pass 1: parent refs
	for _, childPass := range passes {
		for _, acc := range plan.AddedAccounts {
			if _, done := coaIDByCode[acc.Code]; done {
				continue
			}
			hasParent := strings.TrimSpace(acc.ParentCode) != "" || strings.TrimSpace(acc.ParentSystemRoleKey) != ""
			if hasParent != childPass {
				continue
			}
			var parentArg any
			if pc := strings.TrimSpace(acc.ParentCode); pc != "" {
				if pid, ok := coaIDByCode[pc]; ok {
					parentArg = pid
				}
			}
			if parentArg == nil {
				if pr := strings.TrimSpace(acc.ParentSystemRoleKey); pr != "" {
					if pid, ok := coaIDByRole[pr]; ok {
						parentArg = pid
					}
				}
			}
			id, err := insertAccount(acc, parentArg)
			if err != nil {
				return fmt.Errorf("insert account %s: %s", acc.Code, SanitizeError(err))
			}
			coaIDByCode[acc.Code] = id
			if acc.SystemRoleKey != "" {
				coaIDByRole[acc.SystemRoleKey] = id
			}
			res.AccountsInserted++
		}
	}
	accByCode := make(map[string]tenantcatalog.LocaleChartOfAccount, len(locale.ChartOfAccounts))
	for _, acc := range locale.ChartOfAccounts {
		accByCode[acc.Code] = acc
	}
	for _, code := range plan.BackfillAccounts {
		acc, ok := accByCode[code]
		if !ok {
			continue
		}
		labelsJSON, _ := json.Marshal(acc.Labels)
		tag, err := tx.Exec(ctx, `
			UPDATE chart_of_accounts SET
				system_role_key = CASE WHEN COALESCE(system_role_key,'') = '' THEN NULLIF($2,'') ELSE system_role_key END,
				name_ar = CASE WHEN COALESCE(name_ar,'') = '' THEN NULLIF($3,'') ELSE name_ar END,
				labels = CASE WHEN labels IS NULL OR labels = '{}'::jsonb THEN $4::jsonb ELSE labels END,
				catalog_origin = COALESCE(NULLIF(catalog_origin,''), $5),
				content_hash = COALESCE(NULLIF(content_hash,''), $6),
				updated_at = NOW()
			WHERE organization_id = $1 AND account_code = $7 AND COALESCE(is_customized,false) = false`,
			state.OrganizationID, acc.SystemRoleKey, labelAR(acc.Labels), labelsJSON,
			LocalePackOrigin(locale.Code, acc.Key), tenantcatalog.ContentHash(acc), acc.Code)
		if err != nil {
			return fmt.Errorf("backfill account %s: %s", acc.Code, SanitizeError(err))
		}
		res.AccountsBackfilled += int(tag.RowsAffected())
		if row, ok := state.Accounts[code]; ok && row.ID > 0 && acc.SystemRoleKey != "" {
			coaIDByRole[acc.SystemRoleKey] = row.ID
		}
	}

	// --- 2. Tax categories + stacked components ---
	taxIDByCode := make(map[string]int32, len(state.TaxCategories)+len(plan.AddedTaxCategories))
	for code, row := range state.TaxCategories {
		taxIDByCode[code] = row.ID
	}
	insertComponent := func(taxID int32, seq int, comp tenantcatalog.LocaleTaxComponent) error {
		meta, _ := json.Marshal(map[string]any{
			"catalog_origin": LocalePackOrigin(locale.Code, comp.Key),
			"locale_pack":    locale.Code,
			"content_hash":   tenantcatalog.ContentHash(comp),
		})
		_, err := tx.Exec(ctx, `
			INSERT INTO tax_category_components (
				tax_category_id, code, name, rate, sequence, is_inclusive, applies_on,
				gl_role_key, compliance_code, exemption_reason_code, metadata, is_active
			) VALUES ($1,$2,$3,$4,$5,false,'base',$6,$7,NULL,$8::jsonb,true)
			ON CONFLICT (tax_category_id, code) DO NOTHING`,
			taxID, comp.Code, comp.Name, comp.Rate, seq, comp.GLRoleKey, comp.ComplianceCode, meta)
		return err
	}
	wireComponentGL := func(taxID int32, compCode, roleKey string) {
		if roleKey == "" {
			return
		}
		gl, ok := coaIDByRole[roleKey]
		if !ok {
			return
		}
		_, _ = tx.Exec(ctx, `
			UPDATE tax_category_components SET gl_account_id = $1, updated_at = NOW()
			WHERE tax_category_id = $2 AND code = $3 AND gl_account_id IS NULL`, gl, taxID, compCode)
	}

	for _, tc := range plan.AddedTaxCategories {
		meta, _ := json.Marshal(map[string]any{"catalog_origin": LocalePackOrigin(locale.Code, tc.Key), "locale_pack": locale.Code})
		var id int32
		err := tx.QueryRow(ctx, `
			INSERT INTO tax_categories (
				name, code, tax_rate, is_inclusive, is_active, metadata,
				gl_role_key, compliance_code, exemption_reason_code, is_compound,
				catalog_origin, content_hash, is_customized
			) VALUES ($1,$2,$3,$4,true,$5::jsonb,$6,$7,NULLIF($8,''),$9,$10,$11,false)
			ON CONFLICT (code) DO NOTHING
			RETURNING id`,
			tc.Name, tc.Code, tc.TaxRate, tc.IsInclusive, meta,
			tc.GLRoleKey, tc.ComplianceCode, strings.TrimSpace(tc.ExemptionReason),
			len(tc.Components) > 0, LocalePackOrigin(locale.Code, tc.Key), tenantcatalog.ContentHash(tc),
		).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			err = tx.QueryRow(ctx, `SELECT id FROM tax_categories WHERE code = $1 LIMIT 1`, tc.Code).Scan(&id)
		}
		if err != nil {
			return fmt.Errorf("insert tax_category %s: %s", tc.Code, SanitizeError(err))
		}
		taxIDByCode[tc.Code] = id
		res.TaxCategoriesInserted++
		if tc.GLRoleKey != "" {
			if gl, ok := coaIDByRole[tc.GLRoleKey]; ok {
				_, _ = tx.Exec(ctx, `UPDATE tax_categories SET gl_account_id = $1 WHERE id = $2 AND gl_account_id IS NULL AND is_customized = false`, gl, id)
			}
		}
		for i, comp := range tc.Components {
			if err := insertComponent(id, i+1, comp); err != nil {
				return fmt.Errorf("insert tax_component %s/%s: %s", tc.Code, comp.Code, SanitizeError(err))
			}
			wireComponentGL(id, comp.Code, comp.GLRoleKey)
			res.TaxComponentsInserted++
		}
	}

	for _, add := range plan.AddedTaxComponents {
		id, ok := taxIDByCode[add.TaxCode]
		if !ok {
			continue
		}
		if err := insertComponent(id, add.Sequence, add.Component); err != nil {
			return fmt.Errorf("insert tax_component %s/%s: %s", add.TaxCode, add.Component.Code, SanitizeError(err))
		}
		wireComponentGL(id, add.Component.Code, add.Component.GLRoleKey)
		res.TaxComponentsInserted++
	}

	tcByCode := make(map[string]tenantcatalog.LocaleTaxCategory, len(locale.TaxCategories))
	for _, tc := range locale.TaxCategories {
		tcByCode[tc.Code] = tc
	}
	for _, code := range plan.BackfillTaxCategories {
		tc, ok := tcByCode[code]
		if !ok {
			continue
		}
		tag, err := tx.Exec(ctx, `
			UPDATE tax_categories SET
				gl_role_key = CASE WHEN COALESCE(gl_role_key,'') = '' THEN NULLIF($2,'') ELSE gl_role_key END,
				compliance_code = CASE WHEN COALESCE(compliance_code,'') = '' THEN NULLIF($3,'') ELSE compliance_code END,
				exemption_reason_code = CASE WHEN COALESCE(exemption_reason_code,'') = '' THEN NULLIF($4,'') ELSE exemption_reason_code END,
				catalog_origin = COALESCE(NULLIF(catalog_origin,''), $5),
				content_hash = CASE WHEN COALESCE(tax_rate,0) = $6 AND COALESCE(is_inclusive,false) = $7
				                    THEN COALESCE(NULLIF(content_hash,''), $8) ELSE content_hash END,
				updated_at = NOW()
			WHERE code = $1 AND is_customized = false`,
			code, tc.GLRoleKey, tc.ComplianceCode, strings.TrimSpace(tc.ExemptionReason),
			LocalePackOrigin(locale.Code, tc.Key), tc.TaxRate, tc.IsInclusive, tenantcatalog.ContentHash(tc))
		if err != nil {
			return fmt.Errorf("backfill tax_category %s: %s", code, SanitizeError(err))
		}
		res.TaxCategoriesBackfilled += int(tag.RowsAffected())
		if tc.GLRoleKey != "" {
			if row, ok := state.TaxCategories[code]; ok && row.ID > 0 {
				if gl, ok := coaIDByRole[tc.GLRoleKey]; ok {
					_, _ = tx.Exec(ctx, `UPDATE tax_categories SET gl_account_id = $1 WHERE id = $2 AND gl_account_id IS NULL AND is_customized = false`, gl, row.ID)
				}
			}
		}
	}

	// Backfill missing component role keys/compliance codes on non-customized existing categories
	// (never touches component rates).
	for _, tc := range locale.TaxCategories {
		row, ok := state.TaxCategories[tc.Code]
		if !ok || row.IsCustomized {
			continue
		}
		id, ok := taxIDByCode[tc.Code]
		if !ok {
			continue
		}
		for _, comp := range tc.Components {
			_, _ = tx.Exec(ctx, `
				UPDATE tax_category_components SET
					gl_role_key = CASE WHEN COALESCE(gl_role_key,'') = '' THEN NULLIF($2,'') ELSE gl_role_key END,
					compliance_code = CASE WHEN COALESCE(compliance_code,'') = '' THEN NULLIF($3,'') ELSE compliance_code END,
					updated_at = NOW()
				WHERE tax_category_id = $1 AND code = $4`,
				id, comp.GLRoleKey, comp.ComplianceCode, comp.Code)
			wireComponentGL(id, comp.Code, comp.GLRoleKey)
		}
	}

	// --- 3. Payment methods (gateways disabled by default) ---
	for i, pm := range plan.AddedPaymentMethods {
		meta, _ := json.Marshal(map[string]any{"catalog_origin": LocalePackOrigin(locale.Code, pm.Key), "locale_pack": locale.Code})
		tag, err := tx.Exec(ctx, `
			INSERT INTO tenant_payment_methods (
				organization_id, code, name, method_kind, provider, clearing_role_key,
				is_gateway, is_enabled, is_active, display_order, config,
				catalog_origin, content_hash, is_customized, metadata
			) VALUES ($1,$2,$3,$4,NULLIF($5,''),NULLIF($6,''),$7,$8,true,$9,'{}'::jsonb,$10,$11,false,$12::jsonb)
			ON CONFLICT (organization_id, code) DO NOTHING`,
			state.OrganizationID, pm.Code, pm.Name, pm.MethodKind, pm.Provider, pm.ClearingGLRoleKey,
			pm.MethodKind == "gateway", PaymentMethodDefaultEnabled(pm), i+1,
			LocalePackOrigin(locale.Code, pm.Key), tenantcatalog.ContentHash(pm), meta)
		if err != nil {
			return fmt.Errorf("insert payment_method %s: %s", pm.Code, SanitizeError(err))
		}
		res.PaymentMethodsInserted += int(tag.RowsAffected())
		if gl, ok := coaIDByRole[pm.ClearingGLRoleKey]; ok && pm.ClearingGLRoleKey != "" {
			_, _ = tx.Exec(ctx, `
				UPDATE tenant_payment_methods SET clearing_account_id = $1, updated_at = NOW()
				WHERE organization_id = $2 AND code = $3 AND clearing_account_id IS NULL AND is_customized = false`,
				gl, state.OrganizationID, pm.Code)
		}
	}
	// Wire clearing accounts for existing non-customized payment methods with missing links.
	for _, pm := range locale.PaymentMethods {
		row, ok := state.PaymentMethods[pm.Code]
		if !ok || row.IsCustomized || pm.ClearingGLRoleKey == "" {
			continue
		}
		if gl, ok := coaIDByRole[pm.ClearingGLRoleKey]; ok {
			_, _ = tx.Exec(ctx, `
				UPDATE tenant_payment_methods SET clearing_account_id = $1, updated_at = NOW()
				WHERE organization_id = $2 AND code = $3 AND clearing_account_id IS NULL AND is_customized = false`,
				gl, state.OrganizationID, pm.Code)
		}
	}

	// --- 4. SAP IntegrationPack (only for SAP-entitled tenants) ---
	if state.SAPEntitled {
		for _, sc := range plan.AddedSAPSyncScopes {
			meta, _ := json.Marshal(map[string]any{"catalog_origin": "sap:default:" + LatestLocalePackVersion, "domain": sc.Domain})
			tag, err := tx.Exec(ctx, `
				INSERT INTO sap_sync_scope_matrix (
					organization_id, entity_domain, direction, mode, quarantine_policy,
					is_enabled, auto_post, approval_required, metadata, catalog_origin, content_hash, is_customized
				) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,false)
				ON CONFLICT (organization_id, entity_domain) DO NOTHING`,
				state.OrganizationID, sc.Domain, sc.Direction, sc.Mode, sc.QuarantinePolicy,
				sc.IsEnabled, sc.AutoPost, sc.ApprovalRequired, meta,
				"sap:default:"+LatestLocalePackVersion, tenantcatalog.ContentHash(sc))
			if err != nil {
				return fmt.Errorf("insert sap_sync_scope %s: %s", sc.Domain, SanitizeError(err))
			}
			res.SAPSyncScopesInserted += int(tag.RowsAffected())
		}
		for _, pd := range plan.AddedSAPPolicies {
			defVal, _ := json.Marshal(pd.DefaultValue)
			origin := "sap:" + LatestLocalePackVersion + ":" + pd.Key
			hash := tenantcatalog.ContentHash(pd)
			var pdID int32
			err := tx.QueryRow(ctx, `
				INSERT INTO policy_definitions (key, domain, name, description, value_type, default_value, override_level, catalog_origin, content_hash, is_active)
				VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,true)
				ON CONFLICT (key) DO NOTHING
				RETURNING id`,
				pd.Key, pd.Domain, pd.Name, pd.Description, pd.ValueType, defVal, pd.OverrideLevel, origin, hash).Scan(&pdID)
			if errors.Is(err, pgx.ErrNoRows) {
				err = tx.QueryRow(ctx, `SELECT id FROM policy_definitions WHERE key = $1 LIMIT 1`, pd.Key).Scan(&pdID)
			}
			if err != nil {
				return fmt.Errorf("insert sap policy_definition %s: %s", pd.Key, SanitizeError(err))
			}
			tag, err := tx.Exec(ctx, `
				INSERT INTO org_policies (organization_id, store_id, policy_definition_id, policy_key, value, catalog_origin, content_hash, is_customized)
				VALUES ($1, NULL, $2, $3, $4::jsonb, $5, $6, false)
				ON CONFLICT ON CONSTRAINT uq_org_policies_scope_key DO NOTHING`,
				state.OrganizationID, pdID, pd.Key, defVal, origin, hash)
			if err != nil {
				return fmt.Errorf("insert sap org_policy %s: %s", pd.Key, SanitizeError(err))
			}
			if tag.RowsAffected() > 0 {
				res.SAPPoliciesInserted++
			}
		}
	}

	// --- 5. Stamp organization locale_pack_version + provenance content_hash atomically ---
	if _, err := tx.Exec(ctx, `
		UPDATE organizations SET
			country_code = CASE WHEN COALESCE(country_code,'') = '' THEN $2 ELSE country_code END,
			locale_pack_version = $3,
			metadata = COALESCE(metadata,'{}'::jsonb) || jsonb_build_object(
				'locale_pack_code', $2,
				'locale_pack_version', $3,
				'locale_pack_content_hash', $4
			),
			updated_at = NOW()
		WHERE id = $1`,
		state.OrganizationID, locale.CountryCode, LatestLocalePackVersion, plan.LatestContentHash); err != nil {
		return fmt.Errorf("stamp organization locale pack version: %s", SanitizeError(err))
	}

	return nil
}
