package usecase

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/NasTecSol/nembus-core/payment"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrOrgLocalizationInvalid  = errors.New("invalid localization request")
	ErrOrgLocalizationNotFound = errors.New("localization record not found")
)

type OrgTaxCategoryComponentDTO struct {
	ID                  int32   `json:"id"`
	TaxCategoryID       int32   `json:"tax_category_id"`
	Code                string  `json:"code"`
	Name                string  `json:"name"`
	RatePercent         float64 `json:"rate_percent"`
	Sequence            int32   `json:"sequence"`
	IsInclusive         bool    `json:"is_inclusive"`
	AppliesOn           string  `json:"applies_on"`
	GLRoleKey           string  `json:"gl_role_key,omitempty"`
	GLAccountID         *int32  `json:"gl_account_id,omitempty"`
	ComplianceCode      string  `json:"compliance_code,omitempty"`
	ExemptionReasonCode string  `json:"exemption_reason_code,omitempty"`
	IsActive            bool    `json:"is_active"`
}

type OrgTaxCategoryDTO struct {
	ID                  int32                        `json:"id"`
	OrganizationID      int32                        `json:"organization_id"`
	Code                string                       `json:"code"`
	Name                string                       `json:"name"`
	RatePercent         float64                      `json:"rate_percent"`
	GLAccountID         *int32                       `json:"gl_account_id,omitempty"`
	GLRoleKey           string                       `json:"gl_role_key,omitempty"`
	ComplianceCode      string                       `json:"compliance_code,omitempty"`
	ExemptionReasonCode string                       `json:"exemption_reason_code,omitempty"`
	ExemptionReasonText string                       `json:"exemption_reason_text,omitempty"`
	IsCompound          bool                         `json:"is_compound"`
	CatalogOrigin       string                       `json:"catalog_origin,omitempty"`
	IsCustomized        bool                         `json:"is_customized"`
	IsActive            bool                         `json:"is_active"`
	Components          []OrgTaxCategoryComponentDTO `json:"components,omitempty"`
}

type OrgTaxCategoryInput struct {
	Code                string   `json:"code"`
	Name                string   `json:"name"`
	RatePercent         *float64 `json:"rate_percent"`
	GLAccountID         *int32   `json:"gl_account_id"`
	GLRoleKey           *string  `json:"gl_role_key"`
	ComplianceCode      *string  `json:"compliance_code"`
	ExemptionReasonCode *string  `json:"exemption_reason_code"`
	ExemptionReasonText *string  `json:"exemption_reason_text"`
	IsCompound          *bool    `json:"is_compound"`
	IsActive            *bool    `json:"is_active"`
}

type OrgTaxCategoryComponentInput struct {
	Code                string  `json:"code"`
	Name                string  `json:"name"`
	RatePercent         float64 `json:"rate_percent"`
	Sequence            int32   `json:"sequence"`
	IsInclusive         bool    `json:"is_inclusive"`
	AppliesOn           string  `json:"applies_on"`
	GLRoleKey           string  `json:"gl_role_key"`
	GLAccountID         *int32  `json:"gl_account_id"`
	ComplianceCode      string  `json:"compliance_code"`
	ExemptionReasonCode string  `json:"exemption_reason_code"`
	IsActive            *bool   `json:"is_active"`
}

type OrgPaymentMethodDTO struct {
	ID                int32          `json:"id"`
	OrganizationID    int32          `json:"organization_id"`
	Code              string         `json:"code"`
	Name              string         `json:"name"`
	MethodKind        string         `json:"method_kind"`
	Provider          string         `json:"provider"`
	IsEnabled         bool           `json:"is_enabled"`
	ClearingGLRoleKey string         `json:"clearing_gl_role_key,omitempty"`
	ClearingAccountID *int32         `json:"clearing_account_id,omitempty"`
	Config            map[string]any `json:"config,omitempty"`
	CatalogOrigin     string         `json:"catalog_origin,omitempty"`
	IsCustomized      bool           `json:"is_customized"`
}

type OrgPaymentMethodPatchInput struct {
	Name              *string        `json:"name"`
	IsEnabled         *bool          `json:"is_enabled"`
	ClearingGLRoleKey *string        `json:"clearing_gl_role_key"`
	ClearingAccountID *int32         `json:"clearing_account_id"`
	Config            map[string]any `json:"config"`
}

// OrgLocalizationUseCase serves org-scoped tax categories (+ stacked components)
// and tenant payment methods settings without mutable shared repository state.
type OrgLocalizationUseCase struct{}

func NewOrgLocalizationUseCase() *OrgLocalizationUseCase {
	return &OrgLocalizationUseCase{}
}

func (uc *OrgLocalizationUseCase) ListTaxCategories(ctx context.Context, pool *pgxpool.Pool, orgID int32, includeComponents bool) ([]OrgTaxCategoryDTO, error) {
	if pool == nil || orgID <= 0 {
		return nil, ErrOrgLocalizationInvalid
	}
	rows, err := pool.Query(ctx, `
		SELECT id, code, name, COALESCE(tax_rate, 0)::float8,
		       gl_account_id, COALESCE(gl_role_key, ''), COALESCE(compliance_code, ''),
		       COALESCE(exemption_reason_code, ''), COALESCE(exemption_reason_text, ''),
		       COALESCE(is_compound, false), COALESCE(catalog_origin, ''),
		       COALESCE(is_customized, false), COALESCE(is_active, true)
		FROM tax_categories
		ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]OrgTaxCategoryDTO, 0)
	indexByID := make(map[int32]int)
	for rows.Next() {
		var item OrgTaxCategoryDTO
		item.OrganizationID = orgID
		if err := rows.Scan(
			&item.ID, &item.Code, &item.Name, &item.RatePercent,
			&item.GLAccountID, &item.GLRoleKey, &item.ComplianceCode,
			&item.ExemptionReasonCode, &item.ExemptionReasonText,
			&item.IsCompound, &item.CatalogOrigin,
			&item.IsCustomized, &item.IsActive,
		); err != nil {
			return nil, err
		}
		indexByID[item.ID] = len(out)
		out = append(out, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if includeComponents && len(out) > 0 {
		compRows, err := pool.Query(ctx, `
			SELECT id, tax_category_id, code, name, COALESCE(rate, 0)::float8,
			       COALESCE(sequence, 1), COALESCE(is_inclusive, false), COALESCE(applies_on, 'base'),
			       COALESCE(gl_role_key, ''), gl_account_id, COALESCE(compliance_code, ''),
			       COALESCE(exemption_reason_code, ''), COALESCE(is_active, true)
			FROM tax_category_components
			ORDER BY tax_category_id, sequence, code`)
		if err != nil {
			return nil, err
		}
		defer compRows.Close()
		for compRows.Next() {
			var c OrgTaxCategoryComponentDTO
			if err := compRows.Scan(
				&c.ID, &c.TaxCategoryID, &c.Code, &c.Name, &c.RatePercent,
				&c.Sequence, &c.IsInclusive, &c.AppliesOn,
				&c.GLRoleKey, &c.GLAccountID, &c.ComplianceCode,
				&c.ExemptionReasonCode, &c.IsActive,
			); err != nil {
				return nil, err
			}
			if idx, ok := indexByID[c.TaxCategoryID]; ok {
				out[idx].Components = append(out[idx].Components, c)
			}
		}
		if err := compRows.Err(); err != nil {
			return nil, err
		}
	}
	return out, nil
}

func (uc *OrgLocalizationUseCase) CreateTaxCategory(ctx context.Context, pool *pgxpool.Pool, orgID int32, in OrgTaxCategoryInput) (*OrgTaxCategoryDTO, error) {
	if pool == nil || orgID <= 0 {
		return nil, ErrOrgLocalizationInvalid
	}
	code := strings.TrimSpace(in.Code)
	name := strings.TrimSpace(in.Name)
	if code == "" || name == "" {
		return nil, fmt.Errorf("%w: code and name are required", ErrOrgLocalizationInvalid)
	}
	rate := 0.0
	if in.RatePercent != nil {
		rate = *in.RatePercent
	}
	if rate < 0 || rate > 100 {
		return nil, fmt.Errorf("%w: rate_percent must be between 0 and 100", ErrOrgLocalizationInvalid)
	}
	isCompound := in.IsCompound != nil && *in.IsCompound
	isActive := true
	if in.IsActive != nil {
		isActive = *in.IsActive
	}

	var item OrgTaxCategoryDTO
	item.OrganizationID = orgID
	err := pool.QueryRow(ctx, `
		INSERT INTO tax_categories (
			code, name, tax_rate, is_inclusive, is_active,
			gl_account_id, gl_role_key, compliance_code,
			exemption_reason_code, exemption_reason_text,
			is_compound, is_customized
		) VALUES (
			$1, $2, $3, false, $4,
			$5, NULLIF($6, ''), NULLIF($7, ''),
			NULLIF($8, ''), NULLIF($9, ''),
			$10, true
		)
		RETURNING id, code, name, COALESCE(tax_rate, 0)::float8,
		          gl_account_id, COALESCE(gl_role_key, ''), COALESCE(compliance_code, ''),
		          COALESCE(exemption_reason_code, ''), COALESCE(exemption_reason_text, ''),
		          COALESCE(is_compound, false), COALESCE(catalog_origin, ''),
		          COALESCE(is_customized, false), COALESCE(is_active, true)`,
		code, name, rate, isActive,
		in.GLAccountID, derefStr(in.GLRoleKey), derefStr(in.ComplianceCode),
		derefStr(in.ExemptionReasonCode), derefStr(in.ExemptionReasonText),
		isCompound,
	).Scan(
		&item.ID, &item.Code, &item.Name, &item.RatePercent,
		&item.GLAccountID, &item.GLRoleKey, &item.ComplianceCode,
		&item.ExemptionReasonCode, &item.ExemptionReasonText,
		&item.IsCompound, &item.CatalogOrigin,
		&item.IsCustomized, &item.IsActive,
	)
	if err != nil {
		return nil, err
	}
	return &item, nil
}

func (uc *OrgLocalizationUseCase) UpdateTaxCategory(ctx context.Context, pool *pgxpool.Pool, orgID, id int32, in OrgTaxCategoryInput) (*OrgTaxCategoryDTO, error) {
	if pool == nil || orgID <= 0 || id <= 0 {
		return nil, ErrOrgLocalizationInvalid
	}
	if in.RatePercent != nil && (*in.RatePercent < 0 || *in.RatePercent > 100) {
		return nil, fmt.Errorf("%w: rate_percent must be between 0 and 100", ErrOrgLocalizationInvalid)
	}
	var nameArg *string
	if strings.TrimSpace(in.Name) != "" {
		s := strings.TrimSpace(in.Name)
		nameArg = &s
	}

	var item OrgTaxCategoryDTO
	item.OrganizationID = orgID
	err := pool.QueryRow(ctx, `
		UPDATE tax_categories
		SET name = COALESCE($2, name),
		    tax_rate = COALESCE($3, tax_rate),
		    gl_account_id = COALESCE($4, gl_account_id),
		    gl_role_key = COALESCE($5, gl_role_key),
		    compliance_code = COALESCE($6, compliance_code),
		    exemption_reason_code = COALESCE($7, exemption_reason_code),
		    exemption_reason_text = COALESCE($8, exemption_reason_text),
		    is_compound = COALESCE($9, is_compound),
		    is_active = COALESCE($10, is_active),
		    is_customized = true,
		    updated_at = CURRENT_TIMESTAMP
		WHERE id = $1
		RETURNING id, code, name, COALESCE(tax_rate, 0)::float8,
		          gl_account_id, COALESCE(gl_role_key, ''), COALESCE(compliance_code, ''),
		          COALESCE(exemption_reason_code, ''), COALESCE(exemption_reason_text, ''),
		          COALESCE(is_compound, false), COALESCE(catalog_origin, ''),
		          COALESCE(is_customized, false), COALESCE(is_active, true)`,
		id, nameArg, in.RatePercent, in.GLAccountID,
		in.GLRoleKey, in.ComplianceCode, in.ExemptionReasonCode, in.ExemptionReasonText,
		in.IsCompound, in.IsActive,
	).Scan(
		&item.ID, &item.Code, &item.Name, &item.RatePercent,
		&item.GLAccountID, &item.GLRoleKey, &item.ComplianceCode,
		&item.ExemptionReasonCode, &item.ExemptionReasonText,
		&item.IsCompound, &item.CatalogOrigin,
		&item.IsCustomized, &item.IsActive,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrOrgLocalizationNotFound
	}
	if err != nil {
		return nil, err
	}
	return &item, nil
}

func (uc *OrgLocalizationUseCase) ListTaxCategoryComponents(ctx context.Context, pool *pgxpool.Pool, taxCategoryID int32) ([]OrgTaxCategoryComponentDTO, error) {
	if pool == nil || taxCategoryID <= 0 {
		return nil, ErrOrgLocalizationInvalid
	}
	rows, err := pool.Query(ctx, `
		SELECT id, tax_category_id, code, name, COALESCE(rate, 0)::float8,
		       COALESCE(sequence, 1), COALESCE(is_inclusive, false), COALESCE(applies_on, 'base'),
		       COALESCE(gl_role_key, ''), gl_account_id, COALESCE(compliance_code, ''),
		       COALESCE(exemption_reason_code, ''), COALESCE(is_active, true)
		FROM tax_category_components
		WHERE tax_category_id = $1
		ORDER BY sequence, code`, taxCategoryID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]OrgTaxCategoryComponentDTO, 0)
	for rows.Next() {
		var c OrgTaxCategoryComponentDTO
		if err := rows.Scan(
			&c.ID, &c.TaxCategoryID, &c.Code, &c.Name, &c.RatePercent,
			&c.Sequence, &c.IsInclusive, &c.AppliesOn,
			&c.GLRoleKey, &c.GLAccountID, &c.ComplianceCode,
			&c.ExemptionReasonCode, &c.IsActive,
		); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func (uc *OrgLocalizationUseCase) UpsertTaxCategoryComponent(ctx context.Context, pool *pgxpool.Pool, taxCategoryID int32, in OrgTaxCategoryComponentInput) (*OrgTaxCategoryComponentDTO, error) {
	if pool == nil || taxCategoryID <= 0 {
		return nil, ErrOrgLocalizationInvalid
	}
	code := strings.TrimSpace(in.Code)
	name := strings.TrimSpace(in.Name)
	if code == "" || name == "" {
		return nil, fmt.Errorf("%w: component code and name are required", ErrOrgLocalizationInvalid)
	}
	if in.RatePercent < 0 || in.RatePercent > 100 {
		return nil, fmt.Errorf("%w: rate_percent must be between 0 and 100", ErrOrgLocalizationInvalid)
	}
	appliesOn := strings.TrimSpace(in.AppliesOn)
	if appliesOn == "" {
		appliesOn = "base"
	}
	if appliesOn != "base" && appliesOn != "base_plus_previous" {
		return nil, fmt.Errorf("%w: applies_on must be 'base' or 'base_plus_previous'", ErrOrgLocalizationInvalid)
	}
	seq := in.Sequence
	if seq <= 0 {
		seq = 1
	}
	isActive := true
	if in.IsActive != nil {
		isActive = *in.IsActive
	}

	var c OrgTaxCategoryComponentDTO
	err := pool.QueryRow(ctx, `
		INSERT INTO tax_category_components (
			tax_category_id, code, name, rate, sequence, is_inclusive,
			applies_on, gl_account_id, gl_role_key, compliance_code,
			exemption_reason_code, is_active
		) VALUES (
			$1, $2, $3, $4, $5, $6,
			$7, $8, NULLIF($9, ''), NULLIF($10, ''),
			NULLIF($11, ''), $12
		)
		ON CONFLICT (tax_category_id, code) DO UPDATE SET
			name = EXCLUDED.name,
			rate = EXCLUDED.rate,
			sequence = EXCLUDED.sequence,
			is_inclusive = EXCLUDED.is_inclusive,
			applies_on = EXCLUDED.applies_on,
			gl_account_id = EXCLUDED.gl_account_id,
			gl_role_key = EXCLUDED.gl_role_key,
			compliance_code = EXCLUDED.compliance_code,
			exemption_reason_code = EXCLUDED.exemption_reason_code,
			is_active = EXCLUDED.is_active,
			updated_at = CURRENT_TIMESTAMP
		RETURNING id, tax_category_id, code, name, COALESCE(rate, 0)::float8,
		          COALESCE(sequence, 1), COALESCE(is_inclusive, false), COALESCE(applies_on, 'base'),
		          COALESCE(gl_role_key, ''), gl_account_id, COALESCE(compliance_code, ''),
		          COALESCE(exemption_reason_code, ''), COALESCE(is_active, true)`,
		taxCategoryID, code, name, in.RatePercent, seq, in.IsInclusive,
		appliesOn, in.GLAccountID, strings.TrimSpace(in.GLRoleKey), strings.TrimSpace(in.ComplianceCode),
		strings.TrimSpace(in.ExemptionReasonCode), isActive,
	).Scan(
		&c.ID, &c.TaxCategoryID, &c.Code, &c.Name, &c.RatePercent,
		&c.Sequence, &c.IsInclusive, &c.AppliesOn,
		&c.GLRoleKey, &c.GLAccountID, &c.ComplianceCode,
		&c.ExemptionReasonCode, &c.IsActive,
	)
	if err != nil {
		return nil, err
	}
	_, _ = pool.Exec(ctx, `UPDATE tax_categories SET is_compound = true, is_customized = true, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, taxCategoryID)
	return &c, nil
}

func (uc *OrgLocalizationUseCase) ListPaymentMethods(ctx context.Context, pool *pgxpool.Pool, orgID int32) ([]OrgPaymentMethodDTO, error) {
	if pool == nil || orgID <= 0 {
		return nil, ErrOrgLocalizationInvalid
	}
	rows, err := pool.Query(ctx, `
		SELECT id, organization_id, code, name, COALESCE(method_kind, 'instrument'),
		       COALESCE(provider, ''), COALESCE(is_enabled, false),
		       COALESCE(clearing_role_key, ''), clearing_account_id,
		       COALESCE(config, '{}'::jsonb), COALESCE(catalog_origin, ''),
		       COALESCE(is_customized, false)
		FROM tenant_payment_methods
		WHERE organization_id = $1 AND COALESCE(is_active, true) = true
		ORDER BY display_order, code`, orgID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]OrgPaymentMethodDTO, 0)
	for rows.Next() {
		var pm OrgPaymentMethodDTO
		var rawCfg []byte
		if err := rows.Scan(
			&pm.ID, &pm.OrganizationID, &pm.Code, &pm.Name, &pm.MethodKind,
			&pm.Provider, &pm.IsEnabled, &pm.ClearingGLRoleKey, &pm.ClearingAccountID,
			&rawCfg, &pm.CatalogOrigin, &pm.IsCustomized,
		); err != nil {
			return nil, err
		}
		pm.Config = maskPaymentConfigBytes(rawCfg)
		out = append(out, pm)
	}
	return out, rows.Err()
}

func (uc *OrgLocalizationUseCase) UpdatePaymentMethod(ctx context.Context, pool *pgxpool.Pool, orgID, id int32, in OrgPaymentMethodPatchInput) (*OrgPaymentMethodDTO, error) {
	if pool == nil || orgID <= 0 || id <= 0 {
		return nil, ErrOrgLocalizationInvalid
	}
	var mergedCfgArg []byte
	if in.Config != nil {
		var existingRaw []byte
		err := pool.QueryRow(ctx, `SELECT COALESCE(config, '{}'::jsonb) FROM tenant_payment_methods WHERE organization_id = $1 AND id = $2`, orgID, id).Scan(&existingRaw)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrOrgLocalizationNotFound
		}
		if err != nil {
			return nil, err
		}
		existing := map[string]any{}
		_ = json.Unmarshal(existingRaw, &existing)
		// Preserve any sealed_credentials envelope while merging non-secret public fields.
		for k, v := range in.Config {
			if strings.EqualFold(k, "sealed_credentials") || strings.EqualFold(k, "credentials_sealed") {
				continue
			}
			existing[k] = v
		}
		b, err := json.Marshal(existing)
		if err != nil {
			return nil, err
		}
		mergedCfgArg = b
	}

	var pm OrgPaymentMethodDTO
	var rawCfg []byte
	err := pool.QueryRow(ctx, `
		UPDATE tenant_payment_methods
		SET name = COALESCE($3, name),
		    is_enabled = COALESCE($4, is_enabled),
		    clearing_role_key = COALESCE($5, clearing_role_key),
		    clearing_account_id = COALESCE($6, clearing_account_id),
		    config = COALESCE($7::jsonb, config),
		    is_customized = true,
		    updated_at = CURRENT_TIMESTAMP
		WHERE organization_id = $1 AND id = $2
		RETURNING id, organization_id, code, name, COALESCE(method_kind, 'instrument'),
		          COALESCE(provider, ''), COALESCE(is_enabled, false),
		          COALESCE(clearing_role_key, ''), clearing_account_id,
		          COALESCE(config, '{}'::jsonb), COALESCE(catalog_origin, ''),
		          COALESCE(is_customized, false)`,
		orgID, id, in.Name, in.IsEnabled, in.ClearingGLRoleKey, in.ClearingAccountID, mergedCfgArg,
	).Scan(
		&pm.ID, &pm.OrganizationID, &pm.Code, &pm.Name, &pm.MethodKind,
		&pm.Provider, &pm.IsEnabled, &pm.ClearingGLRoleKey, &pm.ClearingAccountID,
		&rawCfg, &pm.CatalogOrigin, &pm.IsCustomized,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrOrgLocalizationNotFound
	}
	if err != nil {
		return nil, err
	}
	pm.Config = maskPaymentConfigBytes(rawCfg)
	return &pm, nil
}

func maskPaymentConfigBytes(raw []byte) map[string]any {
	if len(raw) == 0 {
		return map[string]any{}
	}
	return payment.MaskConfig(json.RawMessage(raw))
}

func derefStr(s *string) string {
	if s == nil {
		return ""
	}
	return strings.TrimSpace(*s)
}
