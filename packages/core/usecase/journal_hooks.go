package usecase

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
)

// isUndefinedTableError reports whether err represents a PostgreSQL
// undefined_table (SQLSTATE 42P01) error, e.g. when a tenant database has not
// yet applied an optional feature migration.
func isUndefinedTableError(err error) bool {
	if err == nil {
		return false
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		return pgErr.Code == "42P01"
	}
	return strings.Contains(err.Error(), "SQLSTATE 42P01")
}

// ResolveOrgPolicyString returns the effective string organization policy value
// for policyKey, falling back to fallback when absent or unparseable.
func ResolveOrgPolicyString(ctx context.Context, repo *repository.Queries, orgID int32, policyKey string, fallback string) string {
	if repo == nil || orgID <= 0 || policyKey == "" {
		return fallback
	}
	rows, err := repo.ListOrgPoliciesWithDefinitions(ctx, orgID)
	if err != nil {
		return fallback
	}
	for _, r := range rows {
		if r.PolicyKey != policyKey {
			continue
		}
		var s string
		if err := json.Unmarshal(r.EffectiveValue, &s); err == nil {
			s = strings.TrimSpace(s)
			if s != "" {
				return s
			}
		}
		return fallback
	}
	return fallback
}

// bytesTrimJSON returns nil for empty/null/{} JSON payloads and the trimmed raw
// bytes otherwise.
func bytesTrimJSON(raw json.RawMessage) json.RawMessage {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" || trimmed == "{}" {
		return nil
	}
	return json.RawMessage(trimmed)
}

// cartSpecSnapshot builds the canonical customization_details snapshot for a
// cart line from the validated spec resolution. When there is no spec
// resolution the trimmed raw payload is returned unchanged.
func cartSpecSnapshot(raw json.RawMessage, res *SpecResolution) json.RawMessage {
	trimmed := bytesTrimJSON(raw)
	if res == nil {
		return trimmed
	}
	meta := map[string]any{
		"spec_template_id": res.SpecTemplateID.String(),
		"template_code":    res.TemplateCode,
		"template_name":    res.TemplateName,
		"values":           res.Values,
		"price_adjustment": res.PriceAdjustment,
		"lead_time_days":   res.LeadTimeDays,
	}
	if res.AddonServiceProductID != nil {
		meta["addon_service_product_id"] = *res.AddonServiceProductID
	}
	if res.AddonSKU != "" {
		meta["addon_sku"] = res.AddonSKU
	}
	b, err := json.Marshal(meta)
	if err != nil {
		return trimmed
	}
	return b
}

// resolveHookAccount resolves an organization GL account for an accounting
// hook. Store-scoped GL mappings win over organization-level mappings; when no
// mapping is configured, fallback chart-of-account codes are tried in order.
func resolveHookAccount(
	ctx context.Context,
	repo *repository.Queries,
	orgID int32,
	storeID *int32,
	mappingTypes []string,
	fallbackCodes []string,
) (int32, bool) {
	if repo == nil || orgID <= 0 {
		return 0, false
	}
	if mappings, err := repo.ListGlAccountMappingsByOrganization(ctx, orgID); err == nil {
		if storeID != nil && *storeID > 0 {
			for _, mt := range mappingTypes {
				for _, m := range mappings {
					if m.MappingType == mt && m.StoreID.Valid && m.StoreID.Int32 == *storeID {
						return m.GlAccountID, true
					}
				}
			}
		}
		for _, mt := range mappingTypes {
			for _, m := range mappings {
				if m.MappingType == mt && !m.StoreID.Valid {
					return m.GlAccountID, true
				}
			}
		}
	}
	for _, code := range fallbackCodes {
		code = strings.TrimSpace(code)
		if code == "" {
			continue
		}
		acc, err := repo.GetChartOfAccountByCode(ctx, repository.GetChartOfAccountByCodeParams{
			OrganizationID: orgID,
			AccountCode:    code,
		})
		if err == nil && acc.IsActive.Bool {
			return acc.ID, true
		}
	}
	return 0, false
}

// postHookJournal posts an idempotent journal entry using the request-scoped
// tenant pool. When no pool is available in context it is a no-op so callers
// without accounting context (e.g. unit tests) are not broken.
func postHookJournal(ctx context.Context, repo *repository.Queries, input CreateJournalEntryInput) error {
	if repo == nil || input.OrganizationID <= 0 || input.ReferenceType == "" || input.ReferenceID == "" {
		return nil
	}
	pool := resolvePoolFromContext(ctx, nil)
	if pool == nil {
		return nil
	}
	existing, err := repo.GetJournalEntryByReference(ctx, repository.GetJournalEntryByReferenceParams{
		OrganizationID: input.OrganizationID,
		ReferenceType:  input.ReferenceType,
		ReferenceID:    input.ReferenceID,
	})
	if err == nil && existing.ID > 0 {
		return nil
	}
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	_, err = NewJournalEntriesUseCase().CreateJournalEntry(ctx, pool, repo, input)
	return err
}

func int32Ptr(v int32) *int32 { return &v }

// PostServicePOBillingJournal posts a balanced journal entry for a service
// purchase order: debit subcontract labor expense, credit accounts payable.
// It is idempotent per purchase order (reference_type service_po_billing).
func PostServicePOBillingJournal(
	ctx context.Context,
	repo *repository.Queries,
	orgID int32,
	storeID int32,
	poID int32,
	poNumber string,
	amount float64,
) error {
	if repo == nil || orgID <= 0 || poID <= 0 || amount <= 0 {
		return nil
	}
	var storePtr *int32
	if storeID > 0 {
		storePtr = int32Ptr(storeID)
	}
	debitAccount, ok := resolveHookAccount(ctx, repo, orgID, storePtr,
		[]string{"subcontract_labor_expense", "cogs"},
		[]string{"5110", "5000"})
	if !ok {
		return nil
	}
	creditAccount, ok := resolveHookAccount(ctx, repo, orgID, storePtr,
		[]string{"accounts_payable", "ap"},
		[]string{"2010"})
	if !ok {
		return nil
	}
	refID := fmt.Sprintf("%d", poID)
	memo := strings.TrimSpace(poNumber)
	if memo == "" {
		memo = refID
	}
	return postHookJournal(ctx, repo, CreateJournalEntryInput{
		OrganizationID: orgID,
		ReferenceType:  "service_po_billing",
		ReferenceID:    refID,
		Memo:           "Service purchase order billing " + memo,
		Lines: []CreateJournalLineInput{
			{AccountID: debitAccount, Debit: amount, Memo: "Subcontract labor expense " + memo},
			{AccountID: creditAccount, Credit: amount, Memo: "Accounts payable " + memo},
		},
	})
}

// PostStockCountVarianceJournal posts the net negative stock count variance
// (shrinkage/shortfall) as debit cogs_material_variance and credit
// inventory_raw_materials. Idempotent per stock count.
func PostStockCountVarianceJournal(
	ctx context.Context,
	repo *repository.Queries,
	orgID int32,
	storeID int32,
	countID uuid.UUID,
	countNumber string,
	lines []repository.StockCountLine,
) error {
	if repo == nil || orgID <= 0 || countID == uuid.Nil {
		return nil
	}
	// Only auto-post stock count material variance journals for organizations
	// explicitly configured with cogs_posting_mode = "periodic_stock_count" so
	// existing tenants that never opted in are unaffected.
	mode := strings.ToLower(ResolveOrgPolicyString(ctx, repo, orgID, "cogs_posting_mode", ""))
	if mode != "periodic_stock_count" {
		return nil
	}
	var shortfall float64
	for _, l := range lines {
		v := journalNumericToFloat(l.VarianceValue)
		if v < 0 {
			shortfall += -v
		}
	}
	if shortfall <= 0 {
		return nil
	}
	var storePtr *int32
	if storeID > 0 {
		storePtr = int32Ptr(storeID)
	}
	debitAccount, ok := resolveHookAccount(ctx, repo, orgID, storePtr,
		[]string{"cogs_material_variance", "cogs"},
		[]string{"5110", "5000"})
	if !ok {
		return nil
	}
	creditAccount, ok := resolveHookAccount(ctx, repo, orgID, storePtr,
		[]string{"inventory_raw_materials", "inventory"},
		[]string{"1310", "1200"})
	if !ok {
		return nil
	}
	memo := strings.TrimSpace(countNumber)
	if memo == "" {
		memo = countID.String()
	}
	return postHookJournal(ctx, repo, CreateJournalEntryInput{
		OrganizationID: orgID,
		ReferenceType:  "stock_count_variance",
		ReferenceID:    countID.String(),
		Memo:           "Stock count negative material variance " + memo,
		Lines: []CreateJournalLineInput{
			{AccountID: debitAccount, Debit: shortfall, Memo: "Material variance expense " + memo},
			{AccountID: creditAccount, Credit: shortfall, Memo: "Raw materials inventory " + memo},
		},
	})
}

// hookNumericValid reports whether a numeric is non-null.
func hookNumericValid(n pgtype.Numeric) bool { return n.Valid }
