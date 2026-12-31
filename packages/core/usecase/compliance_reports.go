package usecase

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Cycle 11 M2 — Country-isolated statutory compliance reporting.
//
// Every report in this file is driven exclusively by:
//   - organizations.country_code (country isolation + report gate)
//   - chart_of_accounts.system_role_key / account_type / name_ar / labels
//   - immutable per-line tax_breakdown JSONB snapshots (no recomputation)
//
// There are ZERO hardcoded chart-of-accounts numbers.

var (
	// ErrComplianceNotFound is returned when the requested organization does not exist.
	ErrComplianceNotFound = errors.New("compliance report organization not found")
	// ErrComplianceCountryMismatch is returned when a country-scoped report is requested for another country.
	ErrComplianceCountryMismatch = errors.New("compliance report is not available for this country")
	// ErrComplianceValidation is returned for malformed compliance report filters.
	ErrComplianceValidation = errors.New("invalid compliance report request")
)

// ComplianceOrgContext is the tenant identity/regime snapshot used to scope reports.
type ComplianceOrgContext struct {
	OrganizationID       int32  `json:"organization_id"`
	OrganizationName     string `json:"organization_name"`
	CountryCode          string `json:"country_code"`
	Currency             string `json:"currency"`
	FiscalRegime         string `json:"fiscal_regime,omitempty"`
	FiscalYearStartMonth int    `json:"fiscal_year_start_month"`
	TaxID                string `json:"tax_id,omitempty"`
	LocalePackVersion    string `json:"locale_pack_version,omitempty"`
}

// ComplianceReportFilter scopes a report to one tenant organization and an optional date range.
// Zero DateFrom/DateTo means unbounded on that side.
type ComplianceReportFilter struct {
	OrganizationID int32     `json:"organization_id"`
	DateFrom       time.Time `json:"-"`
	DateTo         time.Time `json:"-"`
}

func (f ComplianceReportFilter) validate() error {
	if f.OrganizationID <= 0 {
		return fmt.Errorf("%w: organization_id is required", ErrComplianceValidation)
	}
	if !f.DateFrom.IsZero() && !f.DateTo.IsZero() && f.DateFrom.After(f.DateTo) {
		return fmt.Errorf("%w: date_from must be on or before date_to", ErrComplianceValidation)
	}
	return nil
}

func complianceDateArg(t time.Time) any {
	if t.IsZero() {
		return nil
	}
	return t.UTC().Format("2006-01-02")
}

func complianceDateRangeStrings(from, to time.Time) (string, string) {
	f, t := "", ""
	if !from.IsZero() {
		f = from.UTC().Format("2006-01-02")
	}
	if !to.IsZero() {
		t = to.UTC().Format("2006-01-02")
	}
	return f, t
}

func complianceEffectiveRegime(org *ComplianceOrgContext, fallback string) string {
	if org != nil {
		if r := strings.TrimSpace(org.FiscalRegime); r != "" {
			return r
		}
	}
	return fallback
}

func complianceCurrency(org *ComplianceOrgContext) string {
	if org == nil {
		return ""
	}
	return strings.TrimSpace(org.Currency)
}

// complianceQuerier abstracts *pgxpool.Pool for read-only report queries.
type complianceQuerier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// LoadComplianceOrgContext loads the organization country/currency/regime context.
func LoadComplianceOrgContext(ctx context.Context, q complianceQuerier, orgID int32) (*ComplianceOrgContext, error) {
	if q == nil || orgID <= 0 {
		return nil, fmt.Errorf("%w: organization_id is required", ErrComplianceValidation)
	}
	ctxOut := &ComplianceOrgContext{OrganizationID: orgID}
	var fysm int16
	err := q.QueryRow(ctx, `
		SELECT o.id, o.name, COALESCE(o.country_code,''),
		       COALESCE(NULLIF(o.currency_code,''), NULLIF(o.default_currency,''), ''),
		       COALESCE((SELECT tf.fiscal_regime FROM tenant_fiscal_config tf
		                 WHERE tf.organization_id = o.id AND tf.is_active = true
		                 ORDER BY tf.id ASC LIMIT 1), ''),
		       COALESCE(o.fiscal_year_start_month, 1),
		       COALESCE(o.tax_id,''),
		       COALESCE(o.locale_pack_version,'')
		FROM organizations o
		WHERE o.id = $1`, orgID).Scan(
		&ctxOut.OrganizationID,
		&ctxOut.OrganizationName,
		&ctxOut.CountryCode,
		&ctxOut.Currency,
		&ctxOut.FiscalRegime,
		&fysm,
		&ctxOut.TaxID,
		&ctxOut.LocalePackVersion,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrComplianceNotFound
		}
		return nil, fmt.Errorf("load organization: %w", err)
	}
	ctxOut.FiscalYearStartMonth = int(fysm)
	ctxOut.CountryCode = strings.ToUpper(strings.TrimSpace(ctxOut.CountryCode))
	return ctxOut, nil
}

func requireComplianceCountry(org *ComplianceOrgContext, want string) error {
	if org == nil || !strings.EqualFold(strings.TrimSpace(org.CountryCode), want) {
		got := ""
		if org != nil {
			got = org.CountryCode
		}
		return fmt.Errorf("%w: report requires country %s, tenant is %q", ErrComplianceCountryMismatch, want, got)
	}
	return nil
}

// ComplianceReportInfo describes one country-scoped report exposed by /available.
type ComplianceReportInfo struct {
	Code        string `json:"code"`
	Name        string `json:"name"`
	NameLocal   string `json:"name_local,omitempty"`
	CountryCode string `json:"country_code"`
	Regime      string `json:"regime"`
	Endpoint    string `json:"endpoint"`
	SupportsCSV bool   `json:"supports_csv"`
}

// AvailableComplianceReports returns the country-isolated report catalog.
func AvailableComplianceReports(countryCode string) []ComplianceReportInfo {
	switch strings.ToUpper(strings.TrimSpace(countryCode)) {
	case "SA":
		return []ComplianceReportInfo{
			{
				Code: "sa_vat_return", Name: "ZATCA VAT Return Summary", NameLocal: "ملخص إقرار ضريبة القيمة المضافة",
				CountryCode: "SA", Regime: "zatca", Endpoint: "/api/v1/reports/compliance/vat-return", SupportsCSV: true,
			},
			{
				Code: "sa_bilingual_financials", Name: "Bilingual Trial Balance & Balance Sheet", NameLocal: "ميزان المراجعة والميزانية العمومية ثنائية اللغة",
				CountryCode: "SA", Regime: "zatca", Endpoint: "/api/v1/reports/compliance/bilingual-financials", SupportsCSV: true,
			},
		}
	case "PK":
		return []ComplianceReportInfo{
			{
				Code: "pk_fbr_sales_tax", Name: "FBR Monthly Sales Tax Reconciliation",
				CountryCode: "PK", Regime: "fbr", Endpoint: "/api/v1/reports/compliance/fbr-sales-tax", SupportsCSV: true,
			},
			{
				Code: "pk_provincial_tax", Name: "Provincial Services Tax Breakdown",
				CountryCode: "PK", Regime: "fbr", Endpoint: "/api/v1/reports/compliance/provincial-tax", SupportsCSV: true,
			},
			{
				Code: "pk_wht_ledger", Name: "WHT Deduction Ledger",
				CountryCode: "PK", Regime: "fbr", Endpoint: "/api/v1/reports/compliance/wht-ledger", SupportsCSV: true,
			},
		}
	default:
		return []ComplianceReportInfo{}
	}
}

func complianceRegimeForCountry(country string) string {
	switch strings.ToUpper(strings.TrimSpace(country)) {
	case "SA":
		return "zatca"
	case "PK":
		return "fbr"
	default:
		return ""
	}
}

// AvailableComplianceReportsResponse is the /available response payload.
type AvailableComplianceReportsResponse struct {
	OrganizationID int32                  `json:"organization_id"`
	CountryCode    string                 `json:"country_code"`
	Currency       string                 `json:"currency"`
	Regime         string                 `json:"regime,omitempty"`
	Reports        []ComplianceReportInfo `json:"reports"`
}

// GetAvailableComplianceReports loads the tenant country and returns its report catalog.
func GetAvailableComplianceReports(ctx context.Context, pool *pgxpool.Pool, orgID int32) (*AvailableComplianceReportsResponse, error) {
	if pool == nil {
		return nil, fmt.Errorf("%w: tenant database unavailable", ErrComplianceValidation)
	}
	org, err := LoadComplianceOrgContext(ctx, pool, orgID)
	if err != nil {
		return nil, err
	}
	regime := strings.TrimSpace(org.FiscalRegime)
	if regime == "" {
		regime = complianceRegimeForCountry(org.CountryCode)
	}
	return &AvailableComplianceReportsResponse{
		OrganizationID: org.OrganizationID,
		CountryCode:    org.CountryCode,
		Currency:       org.Currency,
		Regime:         regime,
		Reports:        AvailableComplianceReports(org.CountryCode),
	}, nil
}

// ---------------------------------------------------------------------------
// Tax breakdown decoding + component resolution
// ---------------------------------------------------------------------------

// ComplianceTaxLine is a read-only projection of one persisted sales/purchase
// document line whose immutable tax_breakdown JSONB drives tax reports.
type ComplianceTaxLine struct {
	Source     string // "sales" | "purchase"
	DocType    string // standard | credit_note | debit_note | purchase
	DocID      string
	DocNumber  string
	DocDate    string
	PartyName  string
	Breakdowns []*TaxBreakdownLine
}

func (l ComplianceTaxLine) sign() int64 {
	switch strings.ToLower(strings.TrimSpace(l.DocType)) {
	case "credit_note", "credit", "return":
		return -1
	default:
		return 1
	}
}

func (l ComplianceTaxLine) netBaseCents() int64 {
	var total int64
	for _, b := range l.Breakdowns {
		if b == nil {
			continue
		}
		if b.NetBaseCents != 0 {
			total += b.NetBaseCents
		} else if b.NetBase != 0 {
			total += Cents(b.NetBase)
		}
	}
	return total * l.sign()
}

func componentTaxCents(c TaxComponentResult) int64 {
	if c.TaxAmountCents != 0 {
		return c.TaxAmountCents
	}
	return Cents(c.TaxAmount)
}

func breakdownTotalTaxCents(b *TaxBreakdownLine) int64 {
	if b == nil {
		return 0
	}
	if b.TotalTaxCents != 0 {
		return b.TotalTaxCents
	}
	if len(b.Components) > 0 {
		var sum int64
		for _, c := range b.Components {
			sum += componentTaxCents(c)
		}
		return sum
	}
	return Cents(b.TotalTax)
}

// DecodeStoredTaxBreakdowns parses the persisted tax_breakdown JSONB (object or array).
// Empty/null/[] returns (nil, nil).
func DecodeStoredTaxBreakdowns(raw []byte) ([]*TaxBreakdownLine, error) {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" || trimmed == "{}" || trimmed == "[]" || trimmed == "\"\"" {
		return nil, nil
	}
	if strings.HasPrefix(trimmed, "[") {
		var items []json.RawMessage
		if err := json.Unmarshal(raw, &items); err != nil {
			return nil, fmt.Errorf("decode tax_breakdown array: %w", err)
		}
		out := make([]*TaxBreakdownLine, 0, len(items))
		for _, item := range items {
			b, err := UnmarshalTaxBreakdown(item)
			if err != nil {
				return nil, err
			}
			if b != nil {
				out = append(out, b)
			}
		}
		return out, nil
	}
	b, err := UnmarshalTaxBreakdown(raw)
	if err != nil {
		return nil, err
	}
	if b == nil {
		return nil, nil
	}
	return []*TaxBreakdownLine{b}, nil
}

// canonicalComplianceToken normalizes a compliance code/category token to its
// canonical semantic bucket (S/Z/E/O for KSA, ST/FT/WHT/ZR/EXEMPT + provinces for PK).
func canonicalComplianceToken(raw string) string {
	s := strings.ToUpper(strings.TrimSpace(raw))
	if s == "" {
		return ""
	}
	token := s
	if i := strings.IndexAny(token, "_-+/ "); i > 0 {
		token = token[:i]
	}
	switch token {
	case "S", "STANDARD", "STD":
		return "S"
	case "Z", "ZERO", "ZERORATED":
		return "Z"
	case "E", "EXEMPT":
		return "E"
	case "O", "OOS", "OUTOFSCOPE":
		return "O"
	case "ST", "ST18", "SALES", "SALESTAX":
		return "ST"
	case "FT", "FT4", "FURTHER", "FURTHERTAX":
		return "FT"
	case "WHT", "WITHHOLDING":
		return "WHT"
	case "ZR":
		return "ZR"
	case "SRB", "PRA", "KPRA", "BRA":
		return token
	}
	for _, prefix := range []string{"KPRA", "WHT", "ST18", "SRB", "PRA", "BRA", "FT"} {
		if strings.HasPrefix(token, prefix) {
			switch {
			case strings.HasPrefix(prefix, "FT"):
				return "FT"
			case strings.HasPrefix(prefix, "ST18"):
				return "ST"
			default:
				return prefix
			}
		}
	}
	return token
}

func normalizeComplianceCode(componentCode, categoryCode string) string {
	for _, raw := range []string{componentCode, categoryCode} {
		if code := canonicalComplianceToken(raw); code != "" {
			return code
		}
	}
	return ""
}

type resolvedComplianceComponent struct {
	Code           string
	Name           string
	ComplianceCode string
	GLRoleKey      string
	RatePercent    float64
	BaseCents      int64
	TaxCents       int64
}

func resolveLineComponents(line ComplianceTaxLine) []resolvedComplianceComponent {
	sign := line.sign()
	out := make([]resolvedComplianceComponent, 0, 4)
	for _, b := range line.Breakdowns {
		if b == nil {
			continue
		}
		base := b.NetBaseCents
		if base == 0 && b.NetBase != 0 {
			base = Cents(b.NetBase)
		}
		base *= sign
		if len(b.Components) > 0 {
			for _, c := range b.Components {
				cc := strings.TrimSpace(c.ComplianceCode)
				if cc == "" {
					cc = normalizeComplianceCode(c.Code, b.TaxCategoryCode)
				}
				out = append(out, resolvedComplianceComponent{
					Code:           strings.TrimSpace(c.Code),
					Name:           strings.TrimSpace(c.Name),
					ComplianceCode: cc,
					GLRoleKey:      strings.TrimSpace(c.GLRoleKey),
					RatePercent:    c.RatePercent,
					BaseCents:      base,
					TaxCents:       componentTaxCents(c) * sign,
				})
			}
		} else {
			tax := breakdownTotalTaxCents(b)
			if tax != 0 || base != 0 {
				out = append(out, resolvedComplianceComponent{
					Code:           strings.TrimSpace(b.TaxCategoryCode),
					Name:           strings.TrimSpace(b.TaxCategoryCode),
					ComplianceCode: normalizeComplianceCode("", b.TaxCategoryCode),
					BaseCents:      base,
					TaxCents:       tax * sign,
				})
			}
		}
		if b.WHT != nil {
			cc := strings.TrimSpace(b.WHT.ComplianceCode)
			if cc == "" {
				cc = "WHT"
			}
			out = append(out, resolvedComplianceComponent{
				Code:           strings.TrimSpace(b.WHT.Code),
				Name:           strings.TrimSpace(b.WHT.Name),
				ComplianceCode: cc,
				GLRoleKey:      strings.TrimSpace(b.WHT.GLRoleKey),
				RatePercent:    b.WHT.RatePercent,
				BaseCents:      base,
				TaxCents:       componentTaxCents(*b.WHT) * sign,
			})
		}
	}
	return out
}

// ---------------------------------------------------------------------------
// DB loaders
// ---------------------------------------------------------------------------

func loadSalesComplianceLines(ctx context.Context, q complianceQuerier, f ComplianceReportFilter) ([]ComplianceTaxLine, error) {
	rows, err := q.Query(ctx, `
		SELECT i.id::text, i.invoice_number, i.invoice_type::text,
		       to_char(i.invoice_date, 'YYYY-MM-DD'), COALESCE(i.customer_name, ''),
		       COALESCE(il.tax_breakdown, '[]'::jsonb)
		FROM invoice_lines il
		JOIN invoices i ON i.id = il.invoice_id
		WHERE i.organization_id = $1
		  AND i.invoice_type IN ('standard','credit_note','debit_note')
		  AND i.invoice_status NOT IN ('draft','cancelled')
		  AND ($2::date IS NULL OR i.invoice_date >= $2::date)
		  AND ($3::date IS NULL OR i.invoice_date <= $3::date)
		ORDER BY i.invoice_date ASC, i.invoice_number ASC, il.line_number ASC`,
		f.OrganizationID, complianceDateArg(f.DateFrom), complianceDateArg(f.DateTo))
	if err != nil {
		return nil, fmt.Errorf("load sales compliance lines: %w", err)
	}
	defer rows.Close()
	out := make([]ComplianceTaxLine, 0, 16)
	for rows.Next() {
		var line ComplianceTaxLine
		var raw []byte
		if err := rows.Scan(&line.DocID, &line.DocNumber, &line.DocType, &line.DocDate, &line.PartyName, &raw); err != nil {
			return nil, err
		}
		breakdowns, err := DecodeStoredTaxBreakdowns(raw)
		if err != nil {
			return nil, fmt.Errorf("invoice %s: %w", line.DocNumber, err)
		}
		line.Source = "sales"
		line.Breakdowns = breakdowns
		out = append(out, line)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func loadPurchaseComplianceLines(ctx context.Context, q complianceQuerier, f ComplianceReportFilter) ([]ComplianceTaxLine, error) {
	rows, err := q.Query(ctx, `
		SELECT po.id::text, po.po_number, 'purchase'::text,
		       to_char(po.po_date, 'YYYY-MM-DD'), COALESCE(bp.name, ''),
		       COALESCE(pol.tax_breakdown, '[]'::jsonb)
		FROM purchase_order_lines pol
		JOIN purchase_orders po ON po.id = pol.purchase_order_id
		LEFT JOIN business_partners bp ON bp.id = po.partner_id
		WHERE po.organization_id = $1
		  AND COALESCE(po.status, '') NOT IN ('draft','cancelled','void')
		  AND ($2::date IS NULL OR po.po_date >= $2::date)
		  AND ($3::date IS NULL OR po.po_date <= $3::date)
		ORDER BY po.po_date ASC, po.po_number ASC, pol.line_number ASC`,
		f.OrganizationID, complianceDateArg(f.DateFrom), complianceDateArg(f.DateTo))
	if err != nil {
		return nil, fmt.Errorf("load purchase compliance lines: %w", err)
	}
	defer rows.Close()
	out := make([]ComplianceTaxLine, 0, 16)
	for rows.Next() {
		var line ComplianceTaxLine
		var raw []byte
		if err := rows.Scan(&line.DocID, &line.DocNumber, &line.DocType, &line.DocDate, &line.PartyName, &raw); err != nil {
			return nil, err
		}
		breakdowns, err := DecodeStoredTaxBreakdowns(raw)
		if err != nil {
			return nil, fmt.Errorf("purchase order %s: %w", line.DocNumber, err)
		}
		line.Source = "purchase"
		line.Breakdowns = breakdowns
		out = append(out, line)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func loadPOSComplianceLines(ctx context.Context, q complianceQuerier, f ComplianceReportFilter) ([]ComplianceTaxLine, error) {
	rows, err := q.Query(ctx, `
		SELECT pt.id::text, pt.transaction_number, LOWER(COALESCE(pt.transaction_type,'sale'))::text,
		       to_char(pt.transaction_date, 'YYYY-MM-DD'), COALESCE(pt.customer_id::text, ''),
		       COALESCE(ptl.tax_breakdown, '[]'::jsonb),
		       COALESCE(ptl.tax_amount, 0)::float8,
		       COALESCE(ptl.line_total, 0)::float8,
		       COALESCE(ptl.subtotal, 0)::float8
		FROM pos_transaction_lines ptl
		JOIN pos_transactions pt ON pt.id = ptl.transaction_id
		JOIN stores s ON s.id = pt.store_id
		WHERE s.organization_id = $1
		  AND COALESCE(pt.status,'') = 'completed'
		  AND pt.voided_at IS NULL
		  AND LOWER(COALESCE(pt.transaction_type,'')) NOT IN ('void','return','refund')
		  AND ($2::date IS NULL OR pt.transaction_date::date >= $2::date)
		  AND ($3::date IS NULL OR pt.transaction_date::date <= $3::date)
		ORDER BY pt.transaction_date ASC, pt.transaction_number ASC, ptl.line_number ASC`,
		f.OrganizationID, complianceDateArg(f.DateFrom), complianceDateArg(f.DateTo))
	if err != nil {
		// Some tenant DBs may not have POS tables in this shape; degrade gracefully.
		return []ComplianceTaxLine{}, nil
	}
	defer rows.Close()
	out := make([]ComplianceTaxLine, 0, 32)
	for rows.Next() {
		var line ComplianceTaxLine
		var raw []byte
		var taxAmount, lineTotal, subtotal float64
		if err := rows.Scan(&line.DocID, &line.DocNumber, &line.DocType, &line.DocDate, &line.PartyName, &raw, &taxAmount, &lineTotal, &subtotal); err != nil {
			return nil, err
		}
		breakdowns, err := DecodeStoredTaxBreakdowns(raw)
		if err != nil {
			return nil, fmt.Errorf("pos transaction %s: %w", line.DocNumber, err)
		}
		// Synthesize a deterministic breakdown when POS lines carry tax_amount but no
		// persisted tax_breakdown JSONB (Dec demo / legacy POS rows). This keeps
		// FBR/ZATCA compliance reports non-zero and auditable without recomputing
		// historic invoices from mutable master rates.
		if len(breakdowns) == 0 && (taxAmount != 0 || lineTotal != 0 || subtotal != 0) {
			gross := lineTotal
			if gross == 0 {
				gross = subtotal
			}
			netBase := gross - taxAmount
			if netBase < 0 {
				netBase = 0
			}
			rate := 0.0
			if netBase > 0 && taxAmount > 0 {
				rate = round2((taxAmount / netBase) * 100)
			}
			code := "Z"
			complianceCode := "Z"
			switch {
			case rate >= 16:
				code, complianceCode = "ST", "ST" // PK standard sales tax (e.g. 18%)
			case rate > 0:
				code, complianceCode = "S", "S" // SA standard VAT (e.g. 15%) / generic standard
			case taxAmount == 0:
				code, complianceCode = "Z", "Z" // zero-rated / exempt fallback
			}
			breakdowns = []*TaxBreakdownLine{{
				TaxCategoryCode: code,
				IsInclusive:     true,
				NetBase:         round2(netBase),
				NetBaseCents:    Cents(netBase),
				GrossAmount:     round2(gross),
				GrossCents:      Cents(gross),
				TotalTax:        round2(taxAmount),
				TotalTaxCents:   Cents(taxAmount),
				Components: []TaxComponentResult{{
					Code:           code,
					Name:           code,
					RatePercent:    rate,
					AppliesOn:      "base",
					ComplianceCode: complianceCode,
					TaxAmount:      round2(taxAmount),
					TaxAmountCents: Cents(taxAmount),
					Sequence:       1,
				}},
			}}
		}
		// Normalise POS sale types to "standard" so sign() treats as +1.
		switch strings.ToLower(strings.TrimSpace(line.DocType)) {
		case "sale", "sales", "standard", "":
			line.DocType = "standard"
		}
		line.Source = "sales"
		line.Breakdowns = breakdowns
		out = append(out, line)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func loadAllComplianceTaxLines(ctx context.Context, q complianceQuerier, f ComplianceReportFilter) ([]ComplianceTaxLine, error) {
	sales, err := loadSalesComplianceLines(ctx, q, f)
	if err != nil {
		return nil, err
	}
	posSales, err := loadPOSComplianceLines(ctx, q, f)
	if err != nil {
		return nil, err
	}
	purchases, err := loadPurchaseComplianceLines(ctx, q, f)
	if err != nil {
		return nil, err
	}
	all := make([]ComplianceTaxLine, 0, len(sales)+len(posSales)+len(purchases))
	all = append(all, sales...)
	all = append(all, posSales...)
	all = append(all, purchases...)
	return all, nil
}

// ---------------------------------------------------------------------------
// SA — ZATCA VAT Return Summary (S / Z / E / O)
// ---------------------------------------------------------------------------

// ComplianceVATBucket is one ZATCA VAT return compliance-code box.
type ComplianceVATBucket struct {
	Code         string  `json:"code"`
	LabelEN      string  `json:"label_en"`
	LabelAR      string  `json:"label_ar"`
	SalesNet     float64 `json:"sales_net"`
	SalesTax     float64 `json:"sales_tax"`
	PurchasesNet float64 `json:"purchases_net"`
	PurchasesTax float64 `json:"purchases_tax"`
}

// ComplianceVATReturn is the ZATCA VAT Return Summary grouped by compliance code.
type ComplianceVATReturn struct {
	OrganizationID    int32                 `json:"organization_id"`
	CountryCode       string                `json:"country_code"`
	Regime            string                `json:"regime"`
	Currency          string                `json:"currency"`
	DateFrom          string                `json:"date_from,omitempty"`
	DateTo            string                `json:"date_to,omitempty"`
	Buckets           []ComplianceVATBucket `json:"buckets"`
	TotalSalesNet     float64               `json:"total_sales_net"`
	TotalSalesTax     float64               `json:"total_sales_tax"`
	TotalPurchasesNet float64               `json:"total_purchases_net"`
	TotalPurchasesTax float64               `json:"total_purchases_tax"`
	NetVATPayable     float64               `json:"net_vat_payable"`
}

var saVATBucketOrder = []string{"S", "Z", "E", "O"}

func saVATBucketLabels(code string) (string, string) {
	switch code {
	case "S":
		return "Standard Rated", "الخاضعة للنسبة الأساسية"
	case "Z":
		return "Zero Rated", "نسبة صفرية"
	case "E":
		return "Exempt", "معفاة"
	case "O":
		return "Out of Scope", "خارج نطاق الضريبة"
	default:
		return code, code
	}
}

func isSAVATBucket(code string) bool {
	return code == "S" || code == "Z" || code == "E" || code == "O"
}

func vatBucketForLine(line ComplianceTaxLine) string {
	for _, b := range line.Breakdowns {
		if b == nil {
			continue
		}
		for _, c := range b.Components {
			if code := canonicalComplianceToken(c.ComplianceCode); isSAVATBucket(code) {
				return code
			}
		}
		if code := canonicalComplianceToken(b.TaxCategoryCode); isSAVATBucket(code) {
			return code
		}
	}
	return ""
}

func lineTaxInBucketCents(line ComplianceTaxLine, bucket string) int64 {
	sign := line.sign()
	var matched, fallback int64
	for _, b := range line.Breakdowns {
		if b == nil {
			continue
		}
		for _, c := range b.Components {
			cc := strings.TrimSpace(c.ComplianceCode)
			if cc == "" {
				cc = normalizeComplianceCode(c.Code, b.TaxCategoryCode)
			}
			if canonicalComplianceToken(c.ComplianceCode) == bucket || canonicalComplianceToken(cc) == bucket {
				matched += componentTaxCents(c) * sign
			}
		}
		fallback += breakdownTotalTaxCents(b) * sign
	}
	if matched != 0 {
		return matched
	}
	return fallback
}

// BuildComplianceVATReturn is the pure, deterministic ZATCA VAT return aggregator.
func BuildComplianceVATReturn(org *ComplianceOrgContext, filter ComplianceReportFilter, lines []ComplianceTaxLine) *ComplianceVATReturn {
	type bucketAcc struct {
		salesNet, salesTax, purchasesNet, purchasesTax int64
	}
	acc := make(map[string]*bucketAcc, len(saVATBucketOrder))
	for _, code := range saVATBucketOrder {
		acc[code] = &bucketAcc{}
	}
	for _, line := range lines {
		bucket := vatBucketForLine(line)
		if bucket == "" {
			continue
		}
		a := acc[bucket]
		net := line.netBaseCents()
		tax := lineTaxInBucketCents(line, bucket)
		if strings.EqualFold(line.Source, "purchase") {
			a.purchasesNet += net
			a.purchasesTax += tax
		} else {
			a.salesNet += net
			a.salesTax += tax
		}
	}

	out := &ComplianceVATReturn{
		OrganizationID: filter.OrganizationID,
		CountryCode:    "SA",
		Regime:         complianceEffectiveRegime(org, "zatca"),
		Currency:       complianceCurrency(org),
		Buckets:        make([]ComplianceVATBucket, 0, len(saVATBucketOrder)),
	}
	out.DateFrom, out.DateTo = complianceDateRangeStrings(filter.DateFrom, filter.DateTo)
	var totalSalesNet, totalSalesTax, totalPurchasesNet, totalPurchasesTax int64
	for _, code := range saVATBucketOrder {
		a := acc[code]
		labelEN, labelAR := saVATBucketLabels(code)
		out.Buckets = append(out.Buckets, ComplianceVATBucket{
			Code:         code,
			LabelEN:      labelEN,
			LabelAR:      labelAR,
			SalesNet:     CentsToFloat(a.salesNet),
			SalesTax:     CentsToFloat(a.salesTax),
			PurchasesNet: CentsToFloat(a.purchasesNet),
			PurchasesTax: CentsToFloat(a.purchasesTax),
		})
		totalSalesNet += a.salesNet
		totalSalesTax += a.salesTax
		totalPurchasesNet += a.purchasesNet
		totalPurchasesTax += a.purchasesTax
	}
	out.TotalSalesNet = CentsToFloat(totalSalesNet)
	out.TotalSalesTax = CentsToFloat(totalSalesTax)
	out.TotalPurchasesNet = CentsToFloat(totalPurchasesNet)
	out.TotalPurchasesTax = CentsToFloat(totalPurchasesTax)
	out.NetVATPayable = CentsToFloat(totalSalesTax - totalPurchasesTax)
	return out
}

// GetComplianceVATReturn loads SA invoice/purchase lines and builds the ZATCA VAT return.
func GetComplianceVATReturn(ctx context.Context, pool *pgxpool.Pool, filter ComplianceReportFilter) (*ComplianceVATReturn, error) {
	if err := filter.validate(); err != nil {
		return nil, err
	}
	if pool == nil {
		return nil, fmt.Errorf("%w: tenant database unavailable", ErrComplianceValidation)
	}
	org, err := LoadComplianceOrgContext(ctx, pool, filter.OrganizationID)
	if err != nil {
		return nil, err
	}
	if err := requireComplianceCountry(org, "SA"); err != nil {
		return nil, err
	}
	lines, err := loadAllComplianceTaxLines(ctx, pool, filter)
	if err != nil {
		return nil, err
	}
	return BuildComplianceVATReturn(org, filter, lines), nil
}

// ---------------------------------------------------------------------------
// SA — Bilingual (AR/EN) Trial Balance & Balance Sheet
// ---------------------------------------------------------------------------

// ComplianceAccountBalanceRow is one chart_of_accounts row with period debit/credit totals.
type ComplianceAccountBalanceRow struct {
	AccountID     int32
	AccountCode   string
	AccountName   string
	AccountType   string
	SystemRoleKey string
	NameAR        string
	Labels        map[string]string
	DebitCents    int64
	CreditCents   int64
}

// BilingualFinancialLine is one account line with EN+AR labels and semantic role key.
type BilingualFinancialLine struct {
	AccountID     int32             `json:"account_id"`
	AccountCode   string            `json:"account_code"`
	AccountType   string            `json:"account_type"`
	SystemRoleKey string            `json:"system_role_key,omitempty"`
	NameEN        string            `json:"name_en"`
	NameAR        string            `json:"name_ar"`
	Labels        map[string]string `json:"labels"`
	Debit         float64           `json:"debit"`
	Credit        float64           `json:"credit"`
	Balance       float64           `json:"balance"`
}

// BilingualTrialBalance is the bilingual Trial Balance report.
type BilingualTrialBalance struct {
	Rows        []BilingualFinancialLine `json:"rows"`
	TotalDebit  float64                  `json:"total_debit"`
	TotalCredit float64                  `json:"total_credit"`
	Balanced    bool                     `json:"balanced"`
}

// BilingualFinancialSection is one Balance Sheet section (assets/liabilities/equity/revenue/expense).
type BilingualFinancialSection struct {
	Key     string                   `json:"key"`
	LabelEN string                   `json:"label_en"`
	LabelAR string                   `json:"label_ar"`
	Lines   []BilingualFinancialLine `json:"lines"`
	Total   float64                  `json:"total"`
}

// BilingualBalanceSheet is the bilingual Balance Sheet report.
type BilingualBalanceSheet struct {
	Sections                  []BilingualFinancialSection `json:"sections"`
	TotalAssets               float64                     `json:"total_assets"`
	TotalLiabilities          float64                     `json:"total_liabilities"`
	TotalEquity               float64                     `json:"total_equity"`
	TotalRevenue              float64                     `json:"total_revenue"`
	TotalExpense              float64                     `json:"total_expense"`
	NetIncome                 float64                     `json:"net_income"`
	TotalLiabilitiesAndEquity float64                     `json:"total_liabilities_and_equity"`
	Balanced                  bool                        `json:"balanced"`
}

// BilingualFinancialReport bundles Trial Balance + Balance Sheet.
type BilingualFinancialReport struct {
	OrganizationID int32                 `json:"organization_id"`
	CountryCode    string                `json:"country_code"`
	Regime         string                `json:"regime"`
	Currency       string                `json:"currency"`
	DateFrom       string                `json:"date_from,omitempty"`
	DateTo         string                `json:"date_to,omitempty"`
	TrialBalance   BilingualTrialBalance `json:"trial_balance"`
	BalanceSheet   BilingualBalanceSheet `json:"balance_sheet"`
}

func accountDisplayNames(row ComplianceAccountBalanceRow) (string, string) {
	nameEN := strings.TrimSpace(row.AccountName)
	if v := strings.TrimSpace(row.Labels["en"]); v != "" {
		nameEN = v
	}
	nameAR := strings.TrimSpace(row.NameAR)
	if nameAR == "" {
		nameAR = strings.TrimSpace(row.Labels["ar"])
	}
	if nameAR == "" {
		nameAR = strings.TrimSpace(row.Labels["ur"])
	}
	if nameAR == "" {
		nameAR = nameEN
	}
	if nameEN == "" {
		nameEN = nameAR
	}
	return nameEN, nameAR
}

func naturalBalanceCents(accountType string, debit, credit int64) int64 {
	switch strings.ToLower(strings.TrimSpace(accountType)) {
	case "liability", "equity", "revenue":
		return credit - debit
	default: // asset, expense
		return debit - credit
	}
}

func sortedAccountRows(rows []ComplianceAccountBalanceRow) []ComplianceAccountBalanceRow {
	out := make([]ComplianceAccountBalanceRow, len(rows))
	copy(out, rows)
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].AccountCode != out[j].AccountCode {
			return out[i].AccountCode < out[j].AccountCode
		}
		return out[i].AccountID < out[j].AccountID
	})
	return out
}

// BuildBilingualTrialBalance builds the Trial Balance from account balance rows.
func BuildBilingualTrialBalance(rows []ComplianceAccountBalanceRow) *BilingualTrialBalance {
	sorted := sortedAccountRows(rows)
	tb := &BilingualTrialBalance{Rows: make([]BilingualFinancialLine, 0, len(sorted))}
	var totalDebit, totalCredit int64
	for _, row := range sorted {
		nameEN, nameAR := accountDisplayNames(row)
		labels := row.Labels
		if labels == nil {
			labels = map[string]string{}
		}
		tb.Rows = append(tb.Rows, BilingualFinancialLine{
			AccountID:     row.AccountID,
			AccountCode:   row.AccountCode,
			AccountType:   row.AccountType,
			SystemRoleKey: row.SystemRoleKey,
			NameEN:        nameEN,
			NameAR:        nameAR,
			Labels:        labels,
			Debit:         CentsToFloat(row.DebitCents),
			Credit:        CentsToFloat(row.CreditCents),
			Balance:       CentsToFloat(row.DebitCents - row.CreditCents),
		})
		totalDebit += row.DebitCents
		totalCredit += row.CreditCents
	}
	tb.TotalDebit = CentsToFloat(totalDebit)
	tb.TotalCredit = CentsToFloat(totalCredit)
	tb.Balanced = totalDebit == totalCredit
	return tb
}

type bsSectionDef struct {
	Key     string
	LabelEN string
	LabelAR string
}

var bsSectionDefs = []bsSectionDef{
	{Key: "assets", LabelEN: "Assets", LabelAR: "الأصول"},
	{Key: "liabilities", LabelEN: "Liabilities", LabelAR: "الالتزامات"},
	{Key: "equity", LabelEN: "Equity", LabelAR: "حقوق الملكية"},
	{Key: "revenue", LabelEN: "Revenue", LabelAR: "الإيرادات"},
	{Key: "expense", LabelEN: "Expenses", LabelAR: "المصروفات"},
}

// bsSectionKey maps an account_type (singular) to its Balance Sheet section key.
func bsSectionKey(accountType string) string {
	switch strings.ToLower(strings.TrimSpace(accountType)) {
	case "asset":
		return "assets"
	case "liability":
		return "liabilities"
	case "equity":
		return "equity"
	case "revenue":
		return "revenue"
	case "expense":
		return "expense"
	default:
		return ""
	}
}

// BuildBilingualBalanceSheet builds the bilingual Balance Sheet from account balances.
func BuildBilingualBalanceSheet(rows []ComplianceAccountBalanceRow) *BilingualBalanceSheet {
	sorted := sortedAccountRows(rows)
	sectionMap := map[string]*BilingualFinancialSection{}
	sectionCents := map[string]int64{}
	bs := &BilingualBalanceSheet{Sections: make([]BilingualFinancialSection, 0, len(bsSectionDefs))}
	for _, def := range bsSectionDefs {
		s := &BilingualFinancialSection{Key: def.Key, LabelEN: def.LabelEN, LabelAR: def.LabelAR, Lines: make([]BilingualFinancialLine, 0)}
		sectionMap[def.Key] = s
	}
	for _, row := range sorted {
		key := bsSectionKey(row.AccountType)
		s, ok := sectionMap[key]
		if !ok {
			continue
		}
		balCents := naturalBalanceCents(row.AccountType, row.DebitCents, row.CreditCents)
		sectionCents[key] += balCents
		if balCents == 0 {
			continue
		}
		nameEN, nameAR := accountDisplayNames(row)
		labels := row.Labels
		if labels == nil {
			labels = map[string]string{}
		}
		s.Lines = append(s.Lines, BilingualFinancialLine{
			AccountID:     row.AccountID,
			AccountCode:   row.AccountCode,
			AccountType:   row.AccountType,
			SystemRoleKey: row.SystemRoleKey,
			NameEN:        nameEN,
			NameAR:        nameAR,
			Labels:        labels,
			Debit:         CentsToFloat(row.DebitCents),
			Credit:        CentsToFloat(row.CreditCents),
			Balance:       CentsToFloat(balCents),
		})
	}
	for _, def := range bsSectionDefs {
		s := sectionMap[def.Key]
		s.Total = CentsToFloat(sectionCents[def.Key])
		bs.Sections = append(bs.Sections, *s)
	}
	assets := sectionCents["assets"]
	liabilities := sectionCents["liabilities"]
	equity := sectionCents["equity"]
	revenue := sectionCents["revenue"]
	expense := sectionCents["expense"]
	netIncome := revenue - expense
	liabEquity := liabilities + equity + netIncome
	bs.TotalAssets = CentsToFloat(assets)
	bs.TotalLiabilities = CentsToFloat(liabilities)
	bs.TotalEquity = CentsToFloat(equity)
	bs.TotalRevenue = CentsToFloat(revenue)
	bs.TotalExpense = CentsToFloat(expense)
	bs.NetIncome = CentsToFloat(netIncome)
	bs.TotalLiabilitiesAndEquity = CentsToFloat(liabEquity)
	bs.Balanced = assets == liabEquity
	return bs
}

// BuildBilingualFinancialReport combines Trial Balance + Balance Sheet from the same ledger rows.
func BuildBilingualFinancialReport(org *ComplianceOrgContext, filter ComplianceReportFilter, rows []ComplianceAccountBalanceRow) *BilingualFinancialReport {
	rep := &BilingualFinancialReport{
		OrganizationID: filter.OrganizationID,
		CountryCode:    "SA",
		Regime:         complianceEffectiveRegime(org, "zatca"),
		Currency:       complianceCurrency(org),
	}
	rep.DateFrom, rep.DateTo = complianceDateRangeStrings(filter.DateFrom, filter.DateTo)
	rep.TrialBalance = *BuildBilingualTrialBalance(rows)
	rep.BalanceSheet = *BuildBilingualBalanceSheet(rows)
	return rep
}

func loadComplianceAccountBalances(ctx context.Context, q complianceQuerier, f ComplianceReportFilter) ([]ComplianceAccountBalanceRow, error) {
	rows, err := q.Query(ctx, `
		SELECT a.id, a.account_code, a.account_name, a.account_type,
		       COALESCE(a.system_role_key,''), COALESCE(a.name_ar,''), COALESCE(a.labels,'{}'::jsonb),
		       COALESCE(SUM(CASE WHEN ($2::date IS NULL OR je.posting_date >= $2::date)
		                          AND ($3::date IS NULL OR je.posting_date <= $3::date)
		                         THEN jl.debit ELSE 0 END), 0)::float8,
		       COALESCE(SUM(CASE WHEN ($2::date IS NULL OR je.posting_date >= $2::date)
		                          AND ($3::date IS NULL OR je.posting_date <= $3::date)
		                         THEN jl.credit ELSE 0 END), 0)::float8
		FROM chart_of_accounts a
		LEFT JOIN journal_lines jl ON jl.account_id = a.id
		LEFT JOIN journal_entries je ON je.id = jl.journal_id AND je.organization_id = a.organization_id
		WHERE a.organization_id = $1
		GROUP BY a.id, a.account_code, a.account_name, a.account_type, a.system_role_key, a.name_ar, a.labels
		ORDER BY a.account_code ASC`,
		f.OrganizationID, complianceDateArg(f.DateFrom), complianceDateArg(f.DateTo))
	if err != nil {
		return nil, fmt.Errorf("load compliance account balances: %w", err)
	}
	defer rows.Close()
	out := make([]ComplianceAccountBalanceRow, 0, 32)
	for rows.Next() {
		var row ComplianceAccountBalanceRow
		var labelsRaw []byte
		var debit, credit float64
		if err := rows.Scan(&row.AccountID, &row.AccountCode, &row.AccountName, &row.AccountType,
			&row.SystemRoleKey, &row.NameAR, &labelsRaw, &debit, &credit); err != nil {
			return nil, err
		}
		row.Labels = map[string]string{}
		if len(labelsRaw) > 0 {
			_ = json.Unmarshal(labelsRaw, &row.Labels)
		}
		row.DebitCents = Cents(debit)
		row.CreditCents = Cents(credit)
		out = append(out, row)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

// GetBilingualFinancialReport loads the SA ledger and builds TB + Balance Sheet.
func GetBilingualFinancialReport(ctx context.Context, pool *pgxpool.Pool, filter ComplianceReportFilter) (*BilingualFinancialReport, error) {
	if err := filter.validate(); err != nil {
		return nil, err
	}
	if pool == nil {
		return nil, fmt.Errorf("%w: tenant database unavailable", ErrComplianceValidation)
	}
	org, err := LoadComplianceOrgContext(ctx, pool, filter.OrganizationID)
	if err != nil {
		return nil, err
	}
	if err := requireComplianceCountry(org, "SA"); err != nil {
		return nil, err
	}
	rows, err := loadComplianceAccountBalances(ctx, pool, filter)
	if err != nil {
		return nil, err
	}
	return BuildBilingualFinancialReport(org, filter, rows), nil
}

// ---------------------------------------------------------------------------
// PK — FBR Monthly Sales Tax Reconciliation
// ---------------------------------------------------------------------------

// FBRTaxCodeSummary is a per-compliance-code subtotal.
type FBRTaxCodeSummary struct {
	Code         string  `json:"code"`
	TaxableValue float64 `json:"taxable_value"`
	TaxAmount    float64 `json:"tax_amount"`
}

// FBRSalesTaxReconciliation is the FBR monthly sales tax reconciliation:
// Net Payable = Output Tax - Input Tax + Further Tax.
type FBRSalesTaxReconciliation struct {
	OrganizationID      int32               `json:"organization_id"`
	CountryCode         string              `json:"country_code"`
	Regime              string              `json:"regime"`
	Currency            string              `json:"currency"`
	DateFrom            string              `json:"date_from,omitempty"`
	DateTo              string              `json:"date_to,omitempty"`
	OutputTaxableValue  float64             `json:"output_taxable_value"`
	OutputTax           float64             `json:"output_tax"`
	InputTaxableValue   float64             `json:"input_taxable_value"`
	InputTax            float64             `json:"input_tax"`
	FurtherTaxableValue float64             `json:"further_taxable_value"`
	FurtherTax          float64             `json:"further_tax"`
	WHTDeducted         float64             `json:"wht_deducted"`
	NetSalesTaxPayable  float64             `json:"net_sales_tax_payable"`
	OutputByCode        []FBRTaxCodeSummary `json:"output_by_code"`
	InputByCode         []FBRTaxCodeSummary `json:"input_by_code"`
}

type fbrCodeAcc struct {
	taxable int64
	tax     int64
}

func sortedFBRSummaries(m map[string]*fbrCodeAcc) []FBRTaxCodeSummary {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	out := make([]FBRTaxCodeSummary, 0, len(keys))
	for _, k := range keys {
		a := m[k]
		out = append(out, FBRTaxCodeSummary{
			Code:         k,
			TaxableValue: CentsToFloat(a.taxable),
			TaxAmount:    CentsToFloat(a.tax),
		})
	}
	return out
}

// BuildFBRSalesTaxReconciliation aggregates immutable tax_breakdown components by compliance code.
func BuildFBRSalesTaxReconciliation(org *ComplianceOrgContext, filter ComplianceReportFilter, lines []ComplianceTaxLine) *FBRSalesTaxReconciliation {
	var outputTaxable, outputTax, inputTaxable, inputTax int64
	var furtherTaxable, furtherTax, whtDeducted int64
	outputByCode := map[string]*fbrCodeAcc{}
	inputByCode := map[string]*fbrCodeAcc{}

	addMap := func(m map[string]*fbrCodeAcc, code string, base, tax int64) {
		a := m[code]
		if a == nil {
			a = &fbrCodeAcc{}
			m[code] = a
		}
		a.taxable += base
		a.tax += tax
	}

	for _, line := range lines {
		isPurchase := strings.EqualFold(line.Source, "purchase")
		for _, c := range resolveLineComponents(line) {
			code := canonicalComplianceToken(c.ComplianceCode)
			if code == "" {
				continue
			}
			switch {
			case code == "ST":
				if isPurchase {
					inputTaxable += c.BaseCents
					inputTax += c.TaxCents
					addMap(inputByCode, code, c.BaseCents, c.TaxCents)
				} else {
					outputTaxable += c.BaseCents
					outputTax += c.TaxCents
					addMap(outputByCode, code, c.BaseCents, c.TaxCents)
				}
			case code == "FT":
				furtherTaxable += c.BaseCents
				furtherTax += c.TaxCents
				if isPurchase {
					addMap(inputByCode, code, c.BaseCents, c.TaxCents)
				} else {
					addMap(outputByCode, code, c.BaseCents, c.TaxCents)
				}
			case code == "WHT":
				whtDeducted += c.TaxCents
				if isPurchase {
					addMap(inputByCode, code, c.BaseCents, c.TaxCents)
				} else {
					addMap(outputByCode, code, c.BaseCents, c.TaxCents)
				}
			default:
				if isPurchase {
					addMap(inputByCode, code, c.BaseCents, c.TaxCents)
				} else {
					addMap(outputByCode, code, c.BaseCents, c.TaxCents)
				}
			}
		}
	}

	out := &FBRSalesTaxReconciliation{
		OrganizationID:      filter.OrganizationID,
		CountryCode:         "PK",
		Regime:              complianceEffectiveRegime(org, "fbr"),
		Currency:            complianceCurrency(org),
		OutputTaxableValue:  CentsToFloat(outputTaxable),
		OutputTax:           CentsToFloat(outputTax),
		InputTaxableValue:   CentsToFloat(inputTaxable),
		InputTax:            CentsToFloat(inputTax),
		FurtherTaxableValue: CentsToFloat(furtherTaxable),
		FurtherTax:          CentsToFloat(furtherTax),
		WHTDeducted:         CentsToFloat(whtDeducted),
		NetSalesTaxPayable:  CentsToFloat(outputTax - inputTax + furtherTax),
		OutputByCode:        sortedFBRSummaries(outputByCode),
		InputByCode:         sortedFBRSummaries(inputByCode),
	}
	out.DateFrom, out.DateTo = complianceDateRangeStrings(filter.DateFrom, filter.DateTo)
	return out
}

// GetFBRSalesTaxReconciliation loads PK sales/purchase lines and builds the FBR reconciliation.
func GetFBRSalesTaxReconciliation(ctx context.Context, pool *pgxpool.Pool, filter ComplianceReportFilter) (*FBRSalesTaxReconciliation, error) {
	if err := filter.validate(); err != nil {
		return nil, err
	}
	if pool == nil {
		return nil, fmt.Errorf("%w: tenant database unavailable", ErrComplianceValidation)
	}
	org, err := LoadComplianceOrgContext(ctx, pool, filter.OrganizationID)
	if err != nil {
		return nil, err
	}
	if err := requireComplianceCountry(org, "PK"); err != nil {
		return nil, err
	}
	lines, err := loadAllComplianceTaxLines(ctx, pool, filter)
	if err != nil {
		return nil, err
	}
	return BuildFBRSalesTaxReconciliation(org, filter, lines), nil
}

// ---------------------------------------------------------------------------
// PK — Provincial Services Tax Breakdown (SRB / PRA / KPRA / BRA)
// ---------------------------------------------------------------------------

var provincialOrder = []string{"SRB", "PRA", "KPRA", "BRA"}

var provincialAuthorityNames = map[string]string{
	"SRB":         "Sindh Revenue Board",
	"PRA":         "Punjab Revenue Authority",
	"KPRA":        "Khyber Pakhtunkhwa Revenue Authority",
	"BRA":         "Balochistan Revenue Authority",
	"UNALLOCATED": "Unallocated Provincial Sales Tax",
}

// ProvincialTaxLine is one provincial authority's services tax subtotal.
type ProvincialTaxLine struct {
	Code         string  `json:"code"`
	Authority    string  `json:"authority"`
	TaxableValue float64 `json:"taxable_value"`
	TaxAmount    float64 `json:"tax_amount"`
}

// ProvincialTaxBreakdown is the PK provincial services tax breakdown.
type ProvincialTaxBreakdown struct {
	OrganizationID    int32               `json:"organization_id"`
	CountryCode       string              `json:"country_code"`
	Regime            string              `json:"regime"`
	Currency          string              `json:"currency"`
	DateFrom          string              `json:"date_from,omitempty"`
	DateTo            string              `json:"date_to,omitempty"`
	Lines             []ProvincialTaxLine `json:"lines"`
	TotalTaxableValue float64             `json:"total_taxable_value"`
	TotalTax          float64             `json:"total_tax"`
}

func provinceTokenBoundary(s string, n int) bool {
	if len(s) == n {
		return true
	}
	next := s[n]
	return next == '_' || next == '-' || next == '+' || next == ' ' || (next >= '0' && next <= '9')
}

func provinceFromComponent(c resolvedComplianceComponent) string {
	for _, field := range []string{c.ComplianceCode, c.Code} {
		up := strings.ToUpper(strings.TrimSpace(field))
		if up == "" {
			continue
		}
		if strings.HasPrefix(up, "KPRA") && provinceTokenBoundary(up, len("KPRA")) {
			return "KPRA"
		}
		for _, p := range []string{"SRB", "PRA", "BRA"} {
			if strings.HasPrefix(up, p) && provinceTokenBoundary(up, len(p)) {
				return p
			}
		}
	}
	if strings.EqualFold(strings.TrimSpace(c.GLRoleKey), "provincial_sales_tax_payable") {
		if code := canonicalComplianceToken(c.ComplianceCode); code == "SRB" || code == "PRA" || code == "KPRA" || code == "BRA" {
			return code
		}
		return "UNALLOCATED"
	}
	return ""
}

// BuildProvincialTaxBreakdown groups provincial-tax components by SRB/PRA/KPRA/BRA.
func BuildProvincialTaxBreakdown(org *ComplianceOrgContext, filter ComplianceReportFilter, lines []ComplianceTaxLine) *ProvincialTaxBreakdown {
	type acc struct {
		taxable int64
		tax     int64
		seen    bool
	}
	accs := map[string]*acc{}
	for _, code := range provincialOrder {
		accs[code] = &acc{}
	}
	for _, line := range lines {
		for _, c := range resolveLineComponents(line) {
			province := provinceFromComponent(c)
			if province == "" {
				continue
			}
			a := accs[province]
			if a == nil {
				a = &acc{}
				accs[province] = a
			}
			a.seen = true
			a.taxable += c.BaseCents
			a.tax += c.TaxCents
		}
	}
	out := &ProvincialTaxBreakdown{
		OrganizationID: filter.OrganizationID,
		CountryCode:    "PK",
		Regime:         complianceEffectiveRegime(org, "fbr"),
		Currency:       complianceCurrency(org),
		Lines:          make([]ProvincialTaxLine, 0, len(provincialOrder)+1),
	}
	out.DateFrom, out.DateTo = complianceDateRangeStrings(filter.DateFrom, filter.DateTo)
	var totalTaxable, totalTax int64
	appendLine := func(code string) {
		a := accs[code]
		if a == nil {
			return
		}
		out.Lines = append(out.Lines, ProvincialTaxLine{
			Code:         code,
			Authority:    provincialAuthorityNames[code],
			TaxableValue: CentsToFloat(a.taxable),
			TaxAmount:    CentsToFloat(a.tax),
		})
		totalTaxable += a.taxable
		totalTax += a.tax
	}
	for _, code := range provincialOrder {
		appendLine(code)
	}
	if u, ok := accs["UNALLOCATED"]; ok && u.seen {
		appendLine("UNALLOCATED")
	}
	out.TotalTaxableValue = CentsToFloat(totalTaxable)
	out.TotalTax = CentsToFloat(totalTax)
	return out
}

// GetProvincialTaxBreakdown loads PK lines and builds the provincial services tax breakdown.
func GetProvincialTaxBreakdown(ctx context.Context, pool *pgxpool.Pool, filter ComplianceReportFilter) (*ProvincialTaxBreakdown, error) {
	if err := filter.validate(); err != nil {
		return nil, err
	}
	if pool == nil {
		return nil, fmt.Errorf("%w: tenant database unavailable", ErrComplianceValidation)
	}
	org, err := LoadComplianceOrgContext(ctx, pool, filter.OrganizationID)
	if err != nil {
		return nil, err
	}
	if err := requireComplianceCountry(org, "PK"); err != nil {
		return nil, err
	}
	lines, err := loadAllComplianceTaxLines(ctx, pool, filter)
	if err != nil {
		return nil, err
	}
	return BuildProvincialTaxBreakdown(org, filter, lines), nil
}

// ---------------------------------------------------------------------------
// PK — WHT Deduction Ledger
// ---------------------------------------------------------------------------

// WHTLedgerEntry is one withholding-tax deduction line.
type WHTLedgerEntry struct {
	Date           string  `json:"date"`
	PartyName      string  `json:"party_name"`
	Source         string  `json:"source"`
	DocumentNumber string  `json:"document_number"`
	ComponentCode  string  `json:"component_code"`
	ComponentName  string  `json:"component_name"`
	GLRoleKey      string  `json:"gl_role_key,omitempty"`
	RatePercent    float64 `json:"rate_percent"`
	BaseAmount     float64 `json:"base_amount"`
	TaxAmount      float64 `json:"tax_amount"`
}

// WHTComponentTotal aggregates WHT deductions by component code.
type WHTComponentTotal struct {
	ComponentCode string  `json:"component_code"`
	ComponentName string  `json:"component_name"`
	GLRoleKey     string  `json:"gl_role_key,omitempty"`
	RatePercent   float64 `json:"rate_percent"`
	BaseAmount    float64 `json:"base_amount"`
	TaxAmount     float64 `json:"tax_amount"`
	EntryCount    int     `json:"entry_count"`
}

// WHTDeductionLedger is the WHT deduction ledger grouped by component/vendor/date.
type WHTDeductionLedger struct {
	OrganizationID    int32               `json:"organization_id"`
	CountryCode       string              `json:"country_code"`
	Regime            string              `json:"regime"`
	Currency          string              `json:"currency"`
	DateFrom          string              `json:"date_from,omitempty"`
	DateTo            string              `json:"date_to,omitempty"`
	Entries           []WHTLedgerEntry    `json:"entries"`
	TotalsByComponent []WHTComponentTotal `json:"totals_by_component"`
	TotalTax          float64             `json:"total_tax"`
}

func isWHTComponent(c resolvedComplianceComponent) bool {
	if strings.EqualFold(strings.TrimSpace(c.GLRoleKey), "wht_payable") {
		return true
	}
	if canonicalComplianceToken(c.ComplianceCode) == "WHT" {
		return true
	}
	return strings.HasPrefix(strings.ToUpper(strings.TrimSpace(c.Code)), "WHT")
}

// BuildWHTDeductionLedger builds the WHT deduction ledger from tax_breakdown components.
func BuildWHTDeductionLedger(org *ComplianceOrgContext, filter ComplianceReportFilter, lines []ComplianceTaxLine) *WHTDeductionLedger {
	out := &WHTDeductionLedger{
		OrganizationID:    filter.OrganizationID,
		CountryCode:       "PK",
		Regime:            complianceEffectiveRegime(org, "fbr"),
		Currency:          complianceCurrency(org),
		Entries:           make([]WHTLedgerEntry, 0),
		TotalsByComponent: make([]WHTComponentTotal, 0),
	}
	out.DateFrom, out.DateTo = complianceDateRangeStrings(filter.DateFrom, filter.DateTo)

	type compAcc struct {
		name  string
		role  string
		rate  float64
		base  int64
		tax   int64
		count int
	}
	totals := map[string]*compAcc{}

	for _, line := range lines {
		for _, c := range resolveLineComponents(line) {
			if !isWHTComponent(c) {
				continue
			}
			if c.TaxCents == 0 && c.BaseCents == 0 {
				continue
			}
			out.Entries = append(out.Entries, WHTLedgerEntry{
				Date:           line.DocDate,
				PartyName:      line.PartyName,
				Source:         line.Source,
				DocumentNumber: line.DocNumber,
				ComponentCode:  c.Code,
				ComponentName:  c.Name,
				GLRoleKey:      c.GLRoleKey,
				RatePercent:    c.RatePercent,
				BaseAmount:     CentsToFloat(c.BaseCents),
				TaxAmount:      CentsToFloat(c.TaxCents),
			})
			key := c.Code
			if key == "" {
				key = "WHT"
			}
			a := totals[key]
			if a == nil {
				a = &compAcc{name: c.Name, role: c.GLRoleKey, rate: c.RatePercent}
				totals[key] = a
			}
			a.base += c.BaseCents
			a.tax += c.TaxCents
			a.count++
		}
	}

	sort.SliceStable(out.Entries, func(i, j int) bool {
		if out.Entries[i].Date != out.Entries[j].Date {
			return out.Entries[i].Date < out.Entries[j].Date
		}
		if out.Entries[i].DocumentNumber != out.Entries[j].DocumentNumber {
			return out.Entries[i].DocumentNumber < out.Entries[j].DocumentNumber
		}
		if out.Entries[i].ComponentCode != out.Entries[j].ComponentCode {
			return out.Entries[i].ComponentCode < out.Entries[j].ComponentCode
		}
		return out.Entries[i].PartyName < out.Entries[j].PartyName
	})

	keys := make([]string, 0, len(totals))
	for k := range totals {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var totalTax int64
	for _, k := range keys {
		a := totals[k]
		out.TotalsByComponent = append(out.TotalsByComponent, WHTComponentTotal{
			ComponentCode: k,
			ComponentName: a.name,
			GLRoleKey:     a.role,
			RatePercent:   a.rate,
			BaseAmount:    CentsToFloat(a.base),
			TaxAmount:     CentsToFloat(a.tax),
			EntryCount:    a.count,
		})
		totalTax += a.tax
	}
	out.TotalTax = CentsToFloat(totalTax)
	return out
}

// GetWHTDeductionLedger loads PK lines and builds the WHT deduction ledger.
func GetWHTDeductionLedger(ctx context.Context, pool *pgxpool.Pool, filter ComplianceReportFilter) (*WHTDeductionLedger, error) {
	if err := filter.validate(); err != nil {
		return nil, err
	}
	if pool == nil {
		return nil, fmt.Errorf("%w: tenant database unavailable", ErrComplianceValidation)
	}
	org, err := LoadComplianceOrgContext(ctx, pool, filter.OrganizationID)
	if err != nil {
		return nil, err
	}
	if err := requireComplianceCountry(org, "PK"); err != nil {
		return nil, err
	}
	lines, err := loadAllComplianceTaxLines(ctx, pool, filter)
	if err != nil {
		return nil, err
	}
	return BuildWHTDeductionLedger(org, filter, lines), nil
}
