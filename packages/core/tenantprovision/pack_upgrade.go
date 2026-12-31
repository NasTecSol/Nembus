package tenantprovision

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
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
	// EnabledIntegrations requests opt-in activation of integration packs
	// ("zatca", "fbr", "sap") on an existing tenant. Activation is additive:
	// already-enabled packs are never disabled by a pack upgrade.
	EnabledIntegrations []string `json:"enabled_integrations,omitempty"`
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
	ProfileCode           string
	EnabledIntegrations   []string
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
	OrganizationID        int32                                    `json:"organization_id"`
	LocalePackCode        string                                   `json:"locale_pack_code"`
	LocalePackName        string                                   `json:"locale_pack_name"`
	CountryCode           string                                   `json:"country_code"`
	CurrentVersion        string                                   `json:"current_version"`
	LatestVersion         string                                   `json:"latest_version"`
	CurrentContentHash    string                                   `json:"current_content_hash"`
	LatestContentHash     string                                   `json:"latest_content_hash"`
	UpToDate              bool                                     `json:"up_to_date"`
	SAPEntitled           bool                                     `json:"sap_entitled"`
	CurrentIntegrations   []string                                 `json:"current_integrations"`
	AddedIntegrations     []string                                 `json:"added_integrations"`
	AddedAccounts         []tenantcatalog.LocaleChartOfAccount     `json:"added_accounts"`
	BackfillAccounts      []string                                 `json:"backfill_accounts"`
	AddedTaxCategories    []tenantcatalog.LocaleTaxCategory        `json:"added_tax_categories"`
	AddedTaxComponents    []TaxComponentAddition                   `json:"added_tax_components"`
	BackfillTaxCategories []string                                 `json:"backfill_tax_categories"`
	AddedPaymentMethods   []tenantcatalog.LocalePaymentMethod      `json:"added_payment_methods"`
	AddedSAPSyncScopes    []SAPSyncScopeTemplate                   `json:"added_sap_sync_scopes"`
	AddedSAPPolicies      []tenantcatalog.PolicyDefinitionTemplate `json:"added_sap_policies"`
	AddedPolicies         []tenantcatalog.PolicyDefinitionTemplate `json:"added_integration_policies"`
	SkippedCustomized     []PackUpgradeSkip                        `json:"skipped_customized"`
	PreservedHistorical   []PackUpgradeSkip                        `json:"preserved_historical_rates"`
}

// PackUpgradeResult reports the applied changes plus the preview plan.
type PackUpgradeResult struct {
	Plan                      PackUpgradePlan `json:"plan"`
	Applied                   bool            `json:"applied"`
	AccountsInserted          int             `json:"accounts_inserted"`
	TaxCategoriesInserted     int             `json:"tax_categories_inserted"`
	TaxComponentsInserted     int             `json:"tax_components_inserted"`
	PaymentMethodsInserted    int             `json:"payment_methods_inserted"`
	SAPSyncScopesInserted     int             `json:"sap_sync_scopes_inserted"`
	SAPPoliciesInserted       int             `json:"sap_policies_inserted"`
	IntegrationsActivated     []string        `json:"integrations_activated,omitempty"`
	IntegrationModulesSeeded  int             `json:"integration_modules_seeded"`
	IntegrationPoliciesSeeded int             `json:"integration_policies_seeded"`
	AccountsBackfilled        int             `json:"accounts_backfilled"`
	TaxCategoriesBackfilled   int             `json:"tax_categories_backfilled"`
	CustomizedPreserved       int             `json:"customized_preserved"`
	HistoricalRatesPreserved  int             `json:"historical_rates_preserved"`
	LocalePackVersion         string          `json:"locale_pack_version"`
	ContentHash               string          `json:"content_hash"`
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
func BuildPackUpgradePlan(locale tenantcatalog.LocalePack, state PackTenantState, requestedIntegrations ...string) PackUpgradePlan {
	currentIntegrations := NormalizeIntegrationCodes(state.EnabledIntegrations)
	if state.SAPEntitled && !HasIntegration(currentIntegrations, tenantcatalog.IntegrationPackSAP) {
		currentIntegrations = NormalizeIntegrationCodes(append(append([]string{}, currentIntegrations...), tenantcatalog.IntegrationPackSAP))
	}
	desired := NormalizeIntegrationCodes(append(append([]string{}, currentIntegrations...), requestedIntegrations...))
	addedIntegrations := make([]string, 0, len(desired))
	for _, pack := range desired {
		if !HasIntegration(currentIntegrations, pack) {
			addedIntegrations = append(addedIntegrations, pack)
		}
	}
	sapEntitledAfter := HasIntegration(desired, tenantcatalog.IntegrationPackSAP)
	integrationPolicies := tenantcatalog.IntegrationPolicyDefinitions(addedIntegrations)

	plan := PackUpgradePlan{
		OrganizationID:        state.OrganizationID,
		LocalePackCode:        locale.Code,
		LocalePackName:        locale.Name,
		CountryCode:           locale.CountryCode,
		CurrentVersion:        state.LocalePackVersion,
		LatestVersion:         LatestLocalePackVersion,
		CurrentContentHash:    state.LocalePackContentHash,
		LatestContentHash:     LocalePackContentHash(locale),
		SAPEntitled:           sapEntitledAfter,
		CurrentIntegrations:   currentIntegrations,
		AddedIntegrations:     addedIntegrations,
		AddedAccounts:         make([]tenantcatalog.LocaleChartOfAccount, 0),
		BackfillAccounts:      make([]string, 0),
		AddedTaxCategories:    make([]tenantcatalog.LocaleTaxCategory, 0),
		AddedTaxComponents:    make([]TaxComponentAddition, 0),
		BackfillTaxCategories: make([]string, 0),
		AddedPaymentMethods:   make([]tenantcatalog.LocalePaymentMethod, 0),
		AddedSAPSyncScopes:    make([]SAPSyncScopeTemplate, 0),
		AddedSAPPolicies:      make([]tenantcatalog.PolicyDefinitionTemplate, 0),
		AddedPolicies:         make([]tenantcatalog.PolicyDefinitionTemplate, 0),
		SkippedCustomized:     make([]PackUpgradeSkip, 0),
		PreservedHistorical:   make([]PackUpgradeSkip, 0),
	}
	// Newly activated integration packs surface their policy definitions in the preview.
	for _, pd := range integrationPolicies {
		if _, exists := state.PolicyDefinitions[pd.Key]; !exists {
			plan.AddedPolicies = append(plan.AddedPolicies, pd)
		}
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
	if sapEntitledAfter {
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
				// Avoid double-reporting in AddedPolicies when SAP was activated via this request.
				if HasIntegration(addedIntegrations, tenantcatalog.IntegrationPackSAP) {
					plan.AddedPolicies = filterPolicyDefinitions(plan.AddedPolicies, pd.Key)
				}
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
		len(plan.AddedPolicies) == 0 &&
		len(plan.AddedIntegrations) == 0 &&
		len(plan.PreservedHistorical) == 0

	return plan
}

func filterPolicyDefinitions(defs []tenantcatalog.PolicyDefinitionTemplate, key string) []tenantcatalog.PolicyDefinitionTemplate {
	out := make([]tenantcatalog.PolicyDefinitionTemplate, 0, len(defs))
	for _, d := range defs {
		if d.Key != key {
			out = append(out, d)
		}
	}
	return out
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
	var enabledRaw []byte
	err := q.QueryRow(ctx, `
		SELECT id, COALESCE(country_code,''), COALESCE(locale_pack_version,''), COALESCE(metadata,'{}'::jsonb),
		       COALESCE(enabled_integrations,'[]'::jsonb)
		FROM organizations
		WHERE ($1 <= 0 OR id = $1)
		ORDER BY id ASC
		LIMIT 1`, orgID).Scan(&st.OrganizationID, &st.CountryCode, &st.LocalePackVersion, &metaRaw, &enabledRaw)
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
	if pc, ok := meta["profile_code"].(string); ok {
		st.ProfileCode = pc
	}
	var enabledCodes []string
	if json.Unmarshal(enabledRaw, &enabledCodes) == nil {
		st.EnabledIntegrations = NormalizeIntegrationCodes(enabledCodes)
	}

	// SAP entitlement: explicit integration pack OR legacy active SAP module /
	// active SAP agent pairing.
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
	requested, err := validateRequestedIntegrations(req.EnabledIntegrations)
	if err != nil {
		return nil, err
	}
	plan := BuildPackUpgradePlan(locale, *state, requested...)
	return &plan, nil
}

func validateRequestedIntegrations(codes []string) ([]string, error) {
	for _, code := range codes {
		norm := strings.ToLower(strings.TrimSpace(code))
		if norm == "" {
			continue
		}
		if _, ok := tenantcatalog.IntegrationPacks()[norm]; !ok {
			return nil, fmt.Errorf("%w: unsupported integration pack %q", ErrValidation, code)
		}
	}
	return NormalizeIntegrationCodes(codes), nil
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
	requested, err := validateRequestedIntegrations(req.EnabledIntegrations)
	if err != nil {
		return nil, err
	}
	plan := BuildPackUpgradePlan(locale, *state, requested...)
	res := &PackUpgradeResult{
		Plan:                     plan,
		LocalePackVersion:        LatestLocalePackVersion,
		ContentHash:              plan.LatestContentHash,
		CustomizedPreserved:      len(plan.SkippedCustomized),
		HistoricalRatesPreserved: len(plan.PreservedHistorical),
		IntegrationsActivated:    plan.AddedIntegrations,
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

	// --- 5. Opt-in integration pack activation (zatca / fbr / sap) ---
	desiredIntegrations := NormalizeIntegrationCodes(append(append([]string{}, plan.CurrentIntegrations...), plan.AddedIntegrations...))
	if len(plan.AddedIntegrations) > 0 {
		if err := applyIntegrationActivationTx(ctx, tx, state, plan, desiredIntegrations, res); err != nil {
			return err
		}
	}

	// --- 6. Stamp organization locale_pack_version + enabled_integrations atomically ---
	enabledJSON, _ := json.Marshal(desiredIntegrations)
	if _, err := tx.Exec(ctx, `
		UPDATE organizations SET
			country_code = CASE WHEN COALESCE(country_code,'') = '' THEN $2 ELSE country_code END,
			locale_pack_version = $3,
			enabled_integrations = $5::jsonb,
			metadata = COALESCE(metadata,'{}'::jsonb) || jsonb_build_object(
				'locale_pack_code', $2,
				'locale_pack_version', $3,
				'locale_pack_content_hash', $4,
				'enabled_integrations', to_jsonb($5::text)
			),
			updated_at = NOW()
		WHERE id = $1`,
		state.OrganizationID, locale.CountryCode, LatestLocalePackVersion, plan.LatestContentHash, string(enabledJSON)); err != nil {
		return fmt.Errorf("stamp organization locale pack version: %s", SanitizeError(err))
	}

	return nil
}

// applyIntegrationActivationTx seeds all artifacts owned by newly activated
// integration packs inside the pack-upgrade transaction: modules + menus +
// permissions, integration policy definitions/org policies, approval
// policies, notification event types/templates/rules, role permission grants,
// and (for SAP) sync-scope matrix + agent pairing credential.
func applyIntegrationActivationTx(ctx context.Context, tx pgx.Tx, state *PackTenantState, plan PackUpgradePlan, desired []string, res *PackUpgradeResult) error {
	activatedPacks := plan.AddedIntegrations
	originBase := "pack:" + LatestLocalePackVersion + ":"
	goldenByCode := map[string]tenantcatalog.GoldenModule{}
	for _, m := range tenantcatalog.GoldenCatalog() {
		goldenByCode[m.Code] = m
	}
	permIDByCode := map[string]int32{}
	ensurePerm := func(name, code, desc, origin string) (int32, error) {
		if id, ok := permIDByCode[code]; ok {
			return id, nil
		}
		var id int32
		err := tx.QueryRow(ctx, `
			INSERT INTO permissions (name, code, description, metadata)
			VALUES ($1,$2,$3,$4::jsonb)
			ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
			RETURNING id`, name, code, desc, json.RawMessage(`{"catalog_origin":"`+origin+`"}`)).Scan(&id)
		if err != nil {
			return 0, err
		}
		permIDByCode[code] = id
		return id, nil
	}

	// 1. Modules + menus + submenus + module permissions for activated packs.
	for _, pack := range activatedPacks {
		for _, modCode := range tenantcatalog.PackModuleCodes(pack) {
			mod, ok := goldenByCode[modCode]
			if !ok {
				continue
			}
			meta, _ := json.Marshal(map[string]any{"catalog_origin": originBase + "mod." + mod.Code, "integration_pack": pack})
			var modID int32
			if err := tx.QueryRow(ctx, `
				INSERT INTO modules (name, code, description, icon, display_order, is_active, metadata)
				VALUES ($1,$2,$3,$4,$5,true,$6::jsonb)
				ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name, description=EXCLUDED.description,
					icon=EXCLUDED.icon, display_order=EXCLUDED.display_order, is_active=true, metadata=EXCLUDED.metadata
				RETURNING id`,
				mod.Name, mod.Code, mod.Description, mod.Icon, mod.Order, meta).Scan(&modID); err != nil {
				return fmt.Errorf("activate module %s: %s", mod.Code, SanitizeError(err))
			}
			res.IntegrationModulesSeeded++
			permID, err := ensurePerm(mod.Name+" access", mod.Code+":access", "Access "+mod.Name, originBase+"perm."+mod.Code+":access")
			if err != nil {
				return fmt.Errorf("activate permission %s:access: %s", mod.Code, SanitizeError(err))
			}
			_, _ = tx.Exec(ctx, `INSERT INTO module_permissions (module_id, permission_id, metadata) VALUES ($1,$2,'{}'::jsonb) ON CONFLICT DO NOTHING`, modID, permID)
			for _, menu := range mod.Menus {
				var menuID int32
				if err := tx.QueryRow(ctx, `
					INSERT INTO menus (module_id, parent_menu_id, name, code, route_path, icon, display_order, is_active, metadata)
					VALUES ($1,NULL,$2,$3,$4,$5,$6,true,$7::jsonb)
					ON CONFLICT (module_id, code) DO UPDATE SET route_path=EXCLUDED.route_path, metadata=EXCLUDED.metadata
					RETURNING id`,
					modID, menu.Name, menu.Code, menu.RoutePath, menu.Icon, menu.Order,
					json.RawMessage(`{"catalog_origin":"`+originBase+`menu.`+menu.Code+`"}`)).Scan(&menuID); err != nil {
					return fmt.Errorf("activate menu %s: %s", menu.Code, SanitizeError(err))
				}
				_, _ = tx.Exec(ctx, `INSERT INTO menu_permissions (menu_id, permission_id, metadata) VALUES ($1,$2,'{}'::jsonb) ON CONFLICT DO NOTHING`, menuID, permID)
				submenus := menu.Submenus
				if len(submenus) == 0 && menu.RoutePath != "" {
					submenus = []tenantcatalog.GoldenSubmenu{{Code: menu.Code + "_entry", Name: menu.Name, RoutePath: menu.RoutePath, Icon: menu.Icon, Order: 1}}
				}
				for _, sm := range submenus {
					var submenuID int32
					if err := tx.QueryRow(ctx, `
						INSERT INTO submenus (menu_id, parent_submenu_id, name, code, route_path, icon, display_order, is_active, metadata)
						VALUES ($1,NULL,$2,$3,$4,$5,$6,true,$7::jsonb)
						ON CONFLICT (menu_id, code) DO UPDATE SET route_path=EXCLUDED.route_path
						RETURNING id`,
						menuID, sm.Name, sm.Code, sm.RoutePath, sm.Icon, sm.Order,
						json.RawMessage(`{"catalog_origin":"`+originBase+`submenu.`+sm.Code+`"}`)).Scan(&submenuID); err != nil {
						return fmt.Errorf("activate submenu %s: %s", sm.Code, SanitizeError(err))
					}
					_, _ = tx.Exec(ctx, `INSERT INTO submenu_permissions (submenu_id, permission_id, metadata) VALUES ($1,$2,'{}'::jsonb) ON CONFLICT DO NOTHING`, submenuID, permID)
				}
			}
		}
	}

	// 2. Integration CRUD permissions for activated packs.
	for _, p := range tenantcatalog.DomainPermissions() {
		pack, ok := tenantcatalog.IntegrationPackForPermissionCode(p.Code)
		if !ok || !HasIntegration(activatedPacks, pack) {
			continue
		}
		if _, err := ensurePerm(p.Name, p.Code, p.Description, originBase+"perm."+p.Code); err != nil {
			return fmt.Errorf("activate permission %s: %s", p.Code, SanitizeError(err))
		}
	}

	// 3. Role grants for activated pack permissions (existing roles only; no new roles invented).
	profile := tenantcatalog.ProfileCode(strings.TrimSpace(state.ProfileCode))
	if _, ok := tenantcatalog.Profiles[profile]; !ok {
		profile = tenantcatalog.ProfileRetail
	}
	bundle := tenantcatalog.DomainBundleForProfileWithIntegrations(profile, desired)
	for _, rt := range bundle.RoleTemplates {
		var roleID int32
		if err := tx.QueryRow(ctx, `SELECT id FROM roles WHERE code = $1`, rt.Code).Scan(&roleID); err != nil {
			continue
		}
		for _, permCode := range rt.Permissions {
			pack, isIntegration := tenantcatalog.IntegrationPackForPermissionCode(permCode)
			if isIntegration && !HasIntegration(activatedPacks, pack) {
				continue
			}
			if isIntegration && !HasIntegration(desired, pack) {
				continue
			}
			pid, ok := permIDByCode[permCode]
			if !ok {
				if err := tx.QueryRow(ctx, `SELECT id FROM permissions WHERE code = $1`, permCode).Scan(&pid); err != nil {
					continue
				}
			}
			_, _ = tx.Exec(ctx, `INSERT INTO role_permissions (role_id, permission_id, metadata)
				VALUES ($1,$2,'{}'::jsonb) ON CONFLICT DO NOTHING`, roleID, pid)
		}
	}

	// 4. Policy definitions + org policies for activated packs.
	for _, pd := range tenantcatalog.IntegrationPolicyDefinitions(activatedPacks) {
		defVal := pd.DefaultValue
		switch pd.Key {
		case "zatca.reporting_mode":
			defVal = "simulation"
		case "fbr.reporting_mode":
			defVal = "sandbox"
		case "sap.sync_enabled":
			defVal = true
		}
		defValJSON, _ := json.Marshal(defVal)
		hash := tenantcatalog.ContentHash(pd)
		origin := originBase + pd.Key
		var pdID int32
		err := tx.QueryRow(ctx, `
			INSERT INTO policy_definitions (key, domain, name, description, value_type, default_value, override_level, catalog_origin, content_hash, is_active)
			VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,true)
			ON CONFLICT (key) DO UPDATE SET default_value = EXCLUDED.default_value, content_hash = EXCLUDED.content_hash
			RETURNING id`,
			pd.Key, pd.Domain, pd.Name, pd.Description, pd.ValueType, defValJSON, pd.OverrideLevel, origin, hash).Scan(&pdID)
		if err != nil {
			return fmt.Errorf("activate policy %s: %s", pd.Key, SanitizeError(err))
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO org_policies (organization_id, store_id, policy_definition_id, policy_key, value, catalog_origin, content_hash, is_customized)
			VALUES ($1,NULL,$2,$3,$4::jsonb,$5,$6,false)
			ON CONFLICT ON CONSTRAINT uq_org_policies_scope_key DO NOTHING`,
			state.OrganizationID, pdID, pd.Key, defValJSON, origin, hash); err != nil {
			return fmt.Errorf("activate org policy %s: %s", pd.Key, SanitizeError(err))
		}
		res.IntegrationPoliciesSeeded++
	}

	// 5. Approval policies for activated packs.
	for _, ap := range tenantcatalog.IntegrationApprovalPolicies(activatedPacks) {
		rulesMap := map[string]any{
			"approver_role_code": ap.ApproverRoleCode,
			"catalog_origin":     originBase + ap.Key,
			"content_hash":       tenantcatalog.ContentHash(ap),
		}
		for k, v := range ap.Rules {
			rulesMap[k] = v
		}
		rulesJSON, _ := json.Marshal(rulesMap)
		if _, err := tx.Exec(ctx, `
			INSERT INTO approval_policies (organization_id, domain, action, is_enabled, requires_approval, required_permission, rules)
			VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)
			ON CONFLICT (organization_id, domain, action) DO UPDATE SET
				is_enabled = EXCLUDED.is_enabled,
				requires_approval = EXCLUDED.requires_approval,
				required_permission = EXCLUDED.required_permission,
				rules = EXCLUDED.rules`,
			state.OrganizationID, ap.Domain, ap.Action, ap.IsEnabled, ap.RequiresApproval, ap.RequiredPermission, rulesJSON); err != nil {
			return fmt.Errorf("activate approval policy %s: %s", ap.Domain, SanitizeError(err))
		}
	}

	// 6. Notification event types, templates and rules for activated packs.
	for _, evt := range tenantcatalog.IntegrationNotificationEventTypes(activatedPacks) {
		if _, err := tx.Exec(ctx, `
			INSERT INTO notification_event_types (id, category, description) VALUES ($1,$2,$3)
			ON CONFLICT (id) DO UPDATE SET category = EXCLUDED.category, description = EXCLUDED.description`,
			evt.ID, evt.Category, evt.Description); err != nil {
			return fmt.Errorf("activate notification event %s: %s", evt.ID, SanitizeError(err))
		}
	}
	for _, tpl := range tenantcatalog.IntegrationNotificationTemplates(activatedPacks) {
		if _, err := tx.Exec(ctx, `
			INSERT INTO notification_templates (organization_id, event_type_id, channel_type, locale, subject_template, body_template)
			VALUES ($1,$2,$3,$4,$5,$6)
			ON CONFLICT (organization_id, event_type_id, channel_type, locale) DO NOTHING`,
			state.OrganizationID, tpl.EventTypeID, tpl.ChannelType, tpl.Locale, tpl.SubjectTemplate, tpl.BodyTemplate); err != nil {
			return fmt.Errorf("activate notification template %s: %s", tpl.Key, SanitizeError(err))
		}
	}
	for _, nr := range tenantcatalog.IntegrationNotificationRules(activatedPacks) {
		var roleID *int32
		if nr.TargetRoleCode != "" {
			var rid int32
			if err := tx.QueryRow(ctx, `SELECT id FROM roles WHERE code = $1`, nr.TargetRoleCode).Scan(&rid); err == nil {
				roleID = &rid
			}
		}
		chsJSON, _ := json.Marshal(nr.Channels)
		condJSON, _ := json.Marshal(nr.Conditions)
		var existing int
		_ = tx.QueryRow(ctx, `
			SELECT COUNT(*) FROM notification_rules
			WHERE organization_id = $1 AND event_type_id = $2 AND audience_type = $3 AND (target_role_id IS NOT DISTINCT FROM $4)`,
			state.OrganizationID, nr.EventTypeID, nr.AudienceType, roleID).Scan(&existing)
		if existing == 0 {
			if _, err := tx.Exec(ctx, `
				INSERT INTO notification_rules (organization_id, event_type_id, audience_type, target_role_id, channels, conditions, is_active)
				VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)`,
				state.OrganizationID, nr.EventTypeID, nr.AudienceType, roleID, chsJSON, condJSON, nr.IsActive); err != nil {
				return fmt.Errorf("activate notification rule %s: %s", nr.Key, SanitizeError(err))
			}
		}
	}

	// 7. SAP-only artifacts: sync-scope matrix + agent pairing key.
	if HasIntegration(activatedPacks, tenantcatalog.IntegrationPackSAP) {
		for _, sc := range SAPDefaultSyncScopes() {
			meta, _ := json.Marshal(map[string]any{"catalog_origin": originBase + "sap.sync_scope", "domain": sc.Domain})
			if _, err := tx.Exec(ctx, `
				INSERT INTO sap_sync_scope_matrix (
					organization_id, entity_domain, direction, mode, quarantine_policy,
					is_enabled, auto_post, approval_required, metadata, catalog_origin, content_hash, is_customized
				) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,false)
				ON CONFLICT (organization_id, entity_domain) DO NOTHING`,
				state.OrganizationID, sc.Domain, sc.Direction, sc.Mode, sc.QuarantinePolicy,
				sc.IsEnabled, sc.AutoPost, sc.ApprovalRequired, meta,
				originBase+"sap.sync_scope", tenantcatalog.ContentHash(sc)); err != nil {
				return fmt.Errorf("activate sap sync scope %s: %s", sc.Domain, SanitizeError(err))
			}
			res.SAPSyncScopesInserted++
		}
		var existingAgent int
		_ = tx.QueryRow(ctx, `SELECT COUNT(*) FROM sap_agent_pairings WHERE organization_id = $1`, state.OrganizationID).Scan(&existingAgent)
		if existingAgent == 0 {
			buf := make([]byte, 24)
			if _, err := rand.Read(buf); err != nil {
				return fmt.Errorf("activate sap agent key: %w", err)
			}
			rawKey := "sap_" + hex.EncodeToString(buf)
			sum := sha256.Sum256([]byte(rawKey))
			hint := rawKey
			if len(hint) > 8 {
				hint = hint[len(hint)-8:]
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO sap_agent_pairings (organization_id, agent_id, agent_name, api_key_hash, api_key_hint, status, metadata)
				VALUES ($1,$2,$3,$4,$5,'active',$6::jsonb)
				ON CONFLICT (organization_id, agent_id) DO NOTHING`,
				state.OrganizationID, "default-agent", "Default SAP Agent", hex.EncodeToString(sum[:]), hint,
				`{"activated_by":"pack_upgrade","version":1}`); err != nil {
				return fmt.Errorf("activate sap agent pairing: %s", SanitizeError(err))
			}
		}
	}

	return nil
}
