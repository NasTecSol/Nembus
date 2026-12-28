package possync

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/jackc/pgx/v5/pgxpool"
)

// OfflineTaxCategoryComponent mirrors a locally replicated tax_category_components row.
// Tax component definitions are pulled from Cloud so offline checkouts compute the same
// stacked tax breakdowns as the server.
type OfflineTaxCategoryComponent struct {
	ID             int32   `json:"id"`
	TaxCategoryID  int32   `json:"tax_category_id"`
	Code           string  `json:"code"`
	Name           string  `json:"name"`
	NameAr         *string `json:"name_ar,omitempty"`
	Rate           float64 `json:"rate"`
	Sequence       int     `json:"sequence"`
	IsInclusive    bool    `json:"is_inclusive"`
	AppliesOn      string  `json:"applies_on"`
	GLRoleKey      string  `json:"gl_role_key"`
	ComplianceCode string  `json:"compliance_code"`
	IsActive       bool    `json:"is_active"`
}

// ToInput converts a replicated component row into the shared pure tax engine input.
func (c OfflineTaxCategoryComponent) ToInput() usecase.TaxComponentInput {
	return usecase.TaxComponentInput{
		Code:           c.Code,
		Name:           c.Name,
		RatePercent:    c.Rate,
		Sequence:       c.Sequence,
		IsInclusive:    c.IsInclusive,
		AppliesOn:      c.AppliesOn,
		GLRoleKey:      c.GLRoleKey,
		ComplianceCode: c.ComplianceCode,
	}
}

// OfflinePaymentMethod mirrors a locally replicated tenant_payment_methods row.
type OfflinePaymentMethod struct {
	ID           int32   `json:"id"`
	Code         string  `json:"code"`
	Name         string  `json:"name"`
	NameAr       *string `json:"name_ar,omitempty"`
	MethodKind   string  `json:"method_kind"`
	Provider     string  `json:"provider"`
	IsGateway    bool    `json:"is_gateway"`
	IsEnabled    bool    `json:"is_enabled"`
	DisplayOrder int     `json:"display_order"`
	ClearingRole string  `json:"clearing_role_key"`
	Config       []byte  `json:"config"`
}

const offlineTaxComponentsQuery = `
SELECT id, tax_category_id, code, name, name_ar, rate::float8, sequence,
       is_inclusive, COALESCE(applies_on, 'base'), COALESCE(gl_role_key, ''),
       COALESCE(compliance_code, ''), is_active
FROM tax_category_components
WHERE is_active = true
ORDER BY tax_category_id ASC, sequence ASC, code ASC`

const offlinePaymentMethodsQuery = `
SELECT id, code, name, name_ar, method_kind, COALESCE(provider, ''),
       is_gateway, is_enabled, display_order, COALESCE(clearing_role_key, ''),
       COALESCE(config, '{}'::jsonb)::text
FROM tenant_payment_methods
WHERE is_active = true AND is_enabled = true
ORDER BY display_order ASC, code ASC`

// LoadOfflineTaxComponents returns active stacked tax components keyed by tax_category_id.
func LoadOfflineTaxComponents(ctx context.Context, pool *pgxpool.Pool) (map[int32][]usecase.TaxComponentInput, error) {
	if pool == nil {
		return nil, fmt.Errorf("load offline tax components: nil pool")
	}
	rows, err := pool.Query(ctx, offlineTaxComponentsQuery)
	if err != nil {
		return nil, fmt.Errorf("query tax_category_components: %w", err)
	}
	defer rows.Close()
	out := make(map[int32][]usecase.TaxComponentInput)
	for rows.Next() {
		var c OfflineTaxCategoryComponent
		if err := rows.Scan(&c.ID, &c.TaxCategoryID, &c.Code, &c.Name, &c.NameAr, &c.Rate,
			&c.Sequence, &c.IsInclusive, &c.AppliesOn, &c.GLRoleKey, &c.ComplianceCode, &c.IsActive); err != nil {
			return nil, fmt.Errorf("scan tax_category_components: %w", err)
		}
		out[c.TaxCategoryID] = append(out[c.TaxCategoryID], c.ToInput())
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate tax_category_components: %w", err)
	}
	return out, nil
}

// LoadOfflinePaymentMethods returns active + enabled payment methods ordered for display.
func LoadOfflinePaymentMethods(ctx context.Context, pool *pgxpool.Pool) ([]OfflinePaymentMethod, error) {
	if pool == nil {
		return nil, fmt.Errorf("load offline payment methods: nil pool")
	}
	rows, err := pool.Query(ctx, offlinePaymentMethodsQuery)
	if err != nil {
		return nil, fmt.Errorf("query tenant_payment_methods: %w", err)
	}
	defer rows.Close()
	var out []OfflinePaymentMethod
	for rows.Next() {
		var (
			m      OfflinePaymentMethod
			config string
		)
		if err := rows.Scan(&m.ID, &m.Code, &m.Name, &m.NameAr, &m.MethodKind, &m.Provider,
			&m.IsGateway, &m.IsEnabled, &m.DisplayOrder, &m.ClearingRole, &config); err != nil {
			return nil, fmt.Errorf("scan tenant_payment_methods: %w", err)
		}
		m.Config = []byte(config)
		out = append(out, m)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate tenant_payment_methods: %w", err)
	}
	return out, nil
}

// OfflinePOSLineTax computes the immutable tax_breakdown JSONB payload for an offline
// POS line using the exact same pure tax engine as Cloud, guaranteeing parity on
// reconnect upload.
func OfflinePOSLineTax(netOrGross float64, isInclusive bool, taxCategoryCode string, components []usecase.TaxComponentInput) (json.RawMessage, *usecase.TaxBreakdownLine, error) {
	breakdown, err := usecase.CalculateLineTax(netOrGross, isInclusive, taxCategoryCode, components)
	if err != nil {
		return nil, nil, err
	}
	raw, err := usecase.MarshalTaxBreakdown(breakdown)
	if err != nil {
		return nil, nil, err
	}
	return raw, breakdown, nil
}

// OfflinePOSLineWT adds an additive withholding-tax component to a line breakdown
// (WHT never changes gross; it is posted to the wht_payable role).
func OfflinePOSLineWHT(breakdown *usecase.TaxBreakdownLine, baseAmount, ratePercent float64, code, name, glRoleKey string) (json.RawMessage, error) {
	if breakdown == nil {
		return nil, fmt.Errorf("offline wht: nil breakdown")
	}
	wht, err := usecase.CalculateWHT(baseAmount, ratePercent, code, name, glRoleKey)
	if err != nil {
		return nil, err
	}
	withWHT := *breakdown
	withWHT.WHT = wht
	return usecase.MarshalTaxBreakdown(&withWHT)
}

// OfflinePOSLinePayload builds a sync outbox payload for pos_transaction_lines that
// includes the immutable tax_breakdown snapshot so reconnects upload clean payloads.
func OfflinePOSLinePayload(line map[string]any, breakdown json.RawMessage) (json.RawMessage, error) {
	if line == nil {
		return nil, fmt.Errorf("offline line payload: nil line")
	}
	if len(breakdown) == 0 {
		breakdown = json.RawMessage("[]")
	}
	line["tax_breakdown"] = breakdown
	return json.Marshal(line)
}
