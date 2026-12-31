package usecase

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type MarginReportPeriod string

const (
	MarginPeriodDaily   MarginReportPeriod = "daily"
	MarginPeriodWeekly  MarginReportPeriod = "weekly"
	MarginPeriodMonthly MarginReportPeriod = "monthly"
	MarginPeriodYearly  MarginReportPeriod = "yearly"
)

func (p MarginReportPeriod) Valid() bool {
	switch p {
	case MarginPeriodDaily, MarginPeriodWeekly, MarginPeriodMonthly, MarginPeriodYearly:
		return true
	default:
		return false
	}
}

func (p MarginReportPeriod) toSalesPeriod() SalesSummaryPeriod {
	switch p {
	case MarginPeriodDaily:
		return PeriodDaily
	case MarginPeriodWeekly:
		return PeriodWeekly
	case MarginPeriodMonthly:
		return PeriodMonthly
	case MarginPeriodYearly:
		return PeriodYearly
	default:
		return PeriodMonthly
	}
}

type ProductMarginFilter struct {
	OrganizationID int32
	Period         MarginReportPeriod
	DateFrom       time.Time
	DateTo         time.Time
	StoreID        int32
	CategoryID     int32
}

func (f ProductMarginFilter) Validate() error {
	if f.OrganizationID <= 0 {
		return fmt.Errorf("%w: organization_id is required", ErrBusinessReportValidation)
	}
	if !f.Period.Valid() {
		return fmt.Errorf("%w: period must be daily, weekly, monthly, or yearly", ErrBusinessReportValidation)
	}
	if !f.DateFrom.IsZero() && !f.DateTo.IsZero() && f.DateFrom.After(f.DateTo) {
		return fmt.Errorf("%w: date_from must be on or before date_to", ErrBusinessReportValidation)
	}
	return nil
}

type ProductMarginRow struct {
	ProductID      int32   `json:"product_id"`
	SKU            string  `json:"sku"`
	Barcode        string  `json:"barcode"`
	ProductName    string  `json:"product_name"`
	CategoryName   string  `json:"category_name"`
	UnitsSold      float64 `json:"units_sold"`
	NetRevenue     float64 `json:"net_revenue"`
	COGSTotal      float64 `json:"cogs_total"`
	GrossProfit    float64 `json:"gross_profit"`
	GrossMarginPct float64 `json:"gross_margin_pct"`
	DiscountTotal  float64 `json:"discount_total"`
	OnHandQty      float64 `json:"on_hand_qty"`
	MarginTier     string  `json:"margin_tier"`
}

type ProductMarginSummary struct {
	UnitsSold      float64 `json:"units_sold"`
	NetRevenue     float64 `json:"net_revenue"`
	COGSTotal      float64 `json:"cogs_total"`
	GrossProfit    float64 `json:"gross_profit"`
	GrossMarginPct float64 `json:"gross_margin_pct"`
	DiscountTotal  float64 `json:"discount_total"`
}

type ProductMarginReport struct {
	Period            string               `json:"period"`
	DateFrom          string               `json:"date_from"`
	DateTo            string               `json:"date_to"`
	StoreID           int32                `json:"store_id,omitempty"`
	CategoryID        int32                `json:"category_id,omitempty"`
	CurrencyCode      string               `json:"currency_code"`
	Summary           ProductMarginSummary `json:"summary"`
	Items             []ProductMarginRow   `json:"items"`
	TopProfitProducts []ProductMarginRow   `json:"top_profit_products"`
	LowMarginAlerts   []ProductMarginRow   `json:"low_margin_alerts"`
	SlowMovers        []ProductMarginRow   `json:"slow_movers"`
}

func marginTier(pct float64, netRevenue float64, grossProfit float64) string {
	if netRevenue <= 0 && grossProfit < 0 {
		return "loss"
	}
	switch {
	case pct < 0:
		return "loss"
	case pct < 20:
		return "low"
	case pct < 40:
		return "healthy"
	default:
		return "high"
	}
}

func safeMarginPct(grossProfit, netRevenue float64) float64 {
	if netRevenue == 0 {
		if grossProfit == 0 {
			return 0
		}
		if grossProfit < 0 {
			return -100
		}
		return 100
	}
	return round2((grossProfit / netRevenue) * 100)
}

// GetProductMarginReport computes across-product margins from POS transaction lines.
// COGS resolution: line cost snapshot (ptl.cost_price) -> product.cost_price -> 0 (BOM fallback placeholder).
func GetProductMarginReport(ctx context.Context, pool *pgxpool.Pool, f ProductMarginFilter) (*ProductMarginReport, error) {
	if err := f.Validate(); err != nil {
		return nil, err
	}
	org, err := LoadComplianceOrgContext(ctx, pool, f.OrganizationID)
	if err != nil {
		return nil, err
	}
	from, to := normalizePeriodDatesIn(time.Now().UTC(), f.Period.toSalesPeriod(), f.DateFrom, f.DateTo, reportLocation(org))

	// Sales + COGS from POS lines (net of voids/returns/refunds).
	// Net revenue is TAX-EXCLUSIVE: line gross (qty*unit_price) minus line discount minus
	// the transaction-header discount allocated proportionally to line gross. This avoids
	// using ptl.subtotal which is tax-inclusive in the POS data model and would overstate revenue.
	// cost snapshot: COALESCE(NULLIF(ptl.cost_price,0), NULLIF(p.cost_price,0), 0)
	rows, err := pool.Query(ctx, `
		SELECT
			p.id,
			COALESCE(p.sku,''),
			COALESCE((SELECT pb.barcode FROM product_barcodes pb WHERE pb.product_id = p.id AND pb.is_primary = true LIMIT 1), '') AS barcode,
			COALESCE(p.name,''),
			COALESCE(pc.name,'') AS category_name,
			COALESCE(SUM(ptl.quantity),0)::float8 AS units_sold,
			COALESCE(SUM(
				(ptl.quantity * ptl.unit_price) - COALESCE(ptl.discount_amount,0)
				- CASE WHEN COALESCE(tg.tx_gross,0) > 0
					THEN COALESCE(pt.discount_amount,0) * ((ptl.quantity * ptl.unit_price) / tg.tx_gross)
					ELSE 0 END
			),0)::float8 AS net_revenue,
			COALESCE(SUM(COALESCE(NULLIF(ptl.cost_price,0), NULLIF(p.cost_price,0), 0) * ptl.quantity),0)::float8 AS cogs_total,
			COALESCE(SUM(
				COALESCE(ptl.discount_amount,0)
				+ CASE WHEN COALESCE(tg.tx_gross,0) > 0
					THEN COALESCE(pt.discount_amount,0) * ((ptl.quantity * ptl.unit_price) / tg.tx_gross)
					ELSE 0 END
			),0)::float8 AS discount_total,
			COALESCE((SELECT SUM(inv.quantity_on_hand) FROM inventory_stock inv WHERE inv.product_id = p.id AND ($3::int = 0 OR inv.store_id = $3::int)),0)::float8 AS on_hand_qty
		FROM pos_transaction_lines ptl
		JOIN pos_transactions pt ON pt.id = ptl.transaction_id
		JOIN stores s ON s.id = pt.store_id
		JOIN products p ON p.id = ptl.product_id
		LEFT JOIN product_categories pc ON pc.id = p.category_id
		LEFT JOIN LATERAL (
			SELECT SUM(l2.quantity * l2.unit_price)::float8 AS tx_gross
			FROM pos_transaction_lines l2 WHERE l2.transaction_id = pt.id
		) tg ON true
		WHERE s.organization_id = $1
		  AND COALESCE(pt.status,'') = 'completed'
		  AND pt.voided_at IS NULL
		  AND LOWER(COALESCE(pt.transaction_type,'')) NOT IN ('void','return','refund')
		  AND pt.transaction_date >= $2
		  AND pt.transaction_date <= $4
		  AND ($3::int = 0 OR pt.store_id = $3::int)
		  AND ($5::int = 0 OR p.category_id = $5::int)
		GROUP BY p.id, p.sku, p.name, pc.name
		ORDER BY net_revenue DESC, p.name ASC`, f.OrganizationID, from, f.StoreID, to, f.CategoryID)
	if err != nil {
		return nil, fmt.Errorf("load product margin rows: %w", err)
	}
	defer rows.Close()

	items := make([]ProductMarginRow, 0, 64)
	var sumUnits, sumNet, sumCOGS, sumDiscount, sumProfit float64
	for rows.Next() {
		var r ProductMarginRow
		if err := rows.Scan(&r.ProductID, &r.SKU, &r.Barcode, &r.ProductName, &r.CategoryName, &r.UnitsSold, &r.NetRevenue, &r.COGSTotal, &r.DiscountTotal, &r.OnHandQty); err != nil {
			return nil, err
		}
		// Deduct sales returns per product for the period (best-effort; reduces revenue/units/COGS proportionally not tracked here, subtract net refund).
		r.NetRevenue = round2(r.NetRevenue)
		r.COGSTotal = round2(r.COGSTotal)
		r.DiscountTotal = round2(r.DiscountTotal)
		r.UnitsSold = round2(r.UnitsSold)
		r.OnHandQty = round2(r.OnHandQty)
		r.GrossProfit = round2(r.NetRevenue - r.COGSTotal)
		r.GrossMarginPct = safeMarginPct(r.GrossProfit, r.NetRevenue)
		r.MarginTier = marginTier(r.GrossMarginPct, r.NetRevenue, r.GrossProfit)
		items = append(items, r)
		sumUnits += r.UnitsSold
		sumNet += r.NetRevenue
		sumCOGS += r.COGSTotal
		sumDiscount += r.DiscountTotal
		sumProfit += r.GrossProfit
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// Subtract approved/completed sales return lines from matching products (net revenue/units/COGS impact).
	// This adjusts the in-memory rows; for simplicity we apply per-product return totals.
	returnAdjustments, err := loadProductReturnAdjustments(ctx, pool, f.OrganizationID, from, to, f.StoreID)
	if err == nil && len(returnAdjustments) > 0 {
		idx := map[int32]int{}
		for i := range items {
			idx[items[i].ProductID] = i
		}
		for pid, adj := range returnAdjustments {
			i, ok := idx[pid]
			if !ok {
				// Return for product not in sales window: skip (no margin row to distort).
				continue
			}
			items[i].UnitsSold = round2(items[i].UnitsSold - adj.Units)
			if items[i].UnitsSold < 0 {
				items[i].UnitsSold = 0
			}
			items[i].NetRevenue = round2(items[i].NetRevenue - adj.NetRevenue)
			items[i].COGSTotal = round2(items[i].COGSTotal - adj.COGS)
			if items[i].COGSTotal < 0 {
				items[i].COGSTotal = 0
			}
			items[i].GrossProfit = round2(items[i].NetRevenue - items[i].COGSTotal)
			items[i].GrossMarginPct = safeMarginPct(items[i].GrossProfit, items[i].NetRevenue)
			items[i].MarginTier = marginTier(items[i].GrossMarginPct, items[i].NetRevenue, items[i].GrossProfit)
		}
		// recompute summary
		sumUnits, sumNet, sumCOGS, sumDiscount, sumProfit = 0, 0, 0, 0, 0
		for _, r := range items {
			sumUnits += r.UnitsSold
			sumNet += r.NetRevenue
			sumCOGS += r.COGSTotal
			sumDiscount += r.DiscountTotal
			sumProfit += r.GrossProfit
		}
	}

	rep := &ProductMarginReport{
		Period:       string(f.Period),
		DateFrom:     from.Format("2006-01-02"),
		DateTo:       to.Format("2006-01-02"),
		StoreID:      f.StoreID,
		CategoryID:   f.CategoryID,
		CurrencyCode: complianceCurrency(org),
		Summary: ProductMarginSummary{
			UnitsSold:      round2(sumUnits),
			NetRevenue:     round2(sumNet),
			COGSTotal:      round2(sumCOGS),
			GrossProfit:    round2(sumProfit),
			GrossMarginPct: safeMarginPct(round2(sumProfit), round2(sumNet)),
			DiscountTotal:  round2(sumDiscount),
		},
		Items: items,
	}

	// Top profit products (by gross profit desc)
	top := append([]ProductMarginRow(nil), items...)
	sort.Slice(top, func(i, j int) bool { return top[i].GrossProfit > top[j].GrossProfit })
	if len(top) > 5 {
		top = top[:5]
	}
	rep.TopProfitProducts = top

	// Low margin alerts: loss or low margin, sorted worst first
	alerts := make([]ProductMarginRow, 0)
	for _, it := range items {
		if it.MarginTier == "loss" || it.MarginTier == "low" {
			alerts = append(alerts, it)
		}
	}
	sort.Slice(alerts, func(i, j int) bool { return alerts[i].GrossMarginPct < alerts[j].GrossMarginPct })
	if len(alerts) > 10 {
		alerts = alerts[:10]
	}
	rep.LowMarginAlerts = alerts

	// Slow movers: on-hand > 0 but low units sold; sort by units asc then on_hand desc
	slow := make([]ProductMarginRow, 0)
	for _, it := range items {
		if it.OnHandQty > 0 && it.UnitsSold <= math.Max(1, rep.Summary.UnitsSold*0.02) {
			slow = append(slow, it)
		}
	}
	sort.Slice(slow, func(i, j int) bool {
		if slow[i].UnitsSold == slow[j].UnitsSold {
			return slow[i].OnHandQty > slow[j].OnHandQty
		}
		return slow[i].UnitsSold < slow[j].UnitsSold
	})
	if len(slow) > 10 {
		slow = slow[:10]
	}
	rep.SlowMovers = slow

	return rep, nil
}

type productReturnAdj struct {
	Units      float64
	NetRevenue float64
	COGS       float64
}

func loadProductReturnAdjustments(ctx context.Context, pool *pgxpool.Pool, orgID int32, from, to time.Time, storeID int32) (map[int32]productReturnAdj, error) {
	rows, err := pool.Query(ctx, `
		SELECT srl.product_id,
		       COALESCE(SUM(srl.quantity),0)::float8,
		       COALESCE(SUM(srl.line_total),0)::float8,
		       COALESCE(SUM(COALESCE(NULLIF(ptl.cost_price,0), NULLIF(p.cost_price,0), 0) * srl.quantity),0)::float8
		FROM sales_return_lines srl
		JOIN sales_returns sr ON sr.id = srl.sales_return_id
		JOIN stores s ON s.id = sr.store_id
		LEFT JOIN pos_transaction_lines ptl ON ptl.id = srl.pos_transaction_line_id
		LEFT JOIN products p ON p.id = srl.product_id
		WHERE s.organization_id = $1
		  AND COALESCE(sr.status,'') IN ('approved','completed')
		  AND sr.return_date >= $2
		  AND sr.return_date <= $3
		  AND ($4::int = 0 OR sr.store_id = $4::int)
		GROUP BY srl.product_id`, orgID, from, to, storeID)
	if err != nil {
		// table may not exist in some envs; return empty
		return map[int32]productReturnAdj{}, nil
	}
	defer rows.Close()
	out := map[int32]productReturnAdj{}
	for rows.Next() {
		var pid int32
		var a productReturnAdj
		if err := rows.Scan(&pid, &a.Units, &a.NetRevenue, &a.COGS); err != nil {
			return nil, err
		}
		out[pid] = a
	}
	return out, rows.Err()
}

// ---------------------------------------------------------------------------
// Profit & Loss (Dual Lens: SME layman + Accountant GL breakdown)
// ---------------------------------------------------------------------------

type ProfitLossFilter struct {
	OrganizationID int32
	Period         MarginReportPeriod
	DateFrom       time.Time
	DateTo         time.Time
	StoreID        int32
}

func (f ProfitLossFilter) Validate() error {
	if f.OrganizationID <= 0 {
		return fmt.Errorf("%w: organization_id is required", ErrBusinessReportValidation)
	}
	if !f.Period.Valid() {
		return fmt.Errorf("%w: period must be daily, weekly, monthly, or yearly", ErrBusinessReportValidation)
	}
	if !f.DateFrom.IsZero() && !f.DateTo.IsZero() && f.DateFrom.After(f.DateTo) {
		return fmt.Errorf("%w: date_from must be on or before date_to", ErrBusinessReportValidation)
	}
	return nil
}

type ProfitLossSummary struct {
	MoneyInNetSales     float64  `json:"money_in_net_sales"`
	ProductCostCOGS     float64  `json:"product_cost_cogs"`
	GrossProfit         float64  `json:"gross_profit"`
	GrossMarginPct      float64  `json:"gross_margin_pct"`
	OperatingExpenses   float64  `json:"operating_expenses"`
	NetProfit           float64  `json:"net_profit"`
	NetMarginPct        float64  `json:"net_margin_pct"`
	PriorPeriodNetProfit float64 `json:"prior_period_net_profit"`
	DeltaPct            *float64 `json:"delta_pct"`
	CurrencyCode        string   `json:"currency_code"`
}

type ProfitLossAccountRow struct {
	AccountID     int32             `json:"account_id"`
	AccountCode   string            `json:"account_code"`
	AccountName   string            `json:"account_name"`
	NameAR        string            `json:"name_ar,omitempty"`
	SystemRoleKey string            `json:"system_role_key,omitempty"`
	AccountType   string            `json:"account_type"`
	Labels        map[string]string `json:"labels,omitempty"`
	Amount        float64           `json:"amount"`
}

type ProfitLossAccountantView struct {
	Revenue           []ProfitLossAccountRow `json:"revenue"`
	COGS              []ProfitLossAccountRow `json:"cogs"`
	OperatingExpenses []ProfitLossAccountRow `json:"operating_expenses"`
	TotalRevenue      float64                `json:"total_revenue"`
	TotalCOGS         float64                `json:"total_cogs"`
	TotalOperatingExpenses float64           `json:"total_operating_expenses"`
	NetProfit         float64                `json:"net_profit"`
}

type ProfitLossReport struct {
	Period          string                  `json:"period"`
	DateFrom        string                  `json:"date_from"`
	DateTo          string                  `json:"date_to"`
	StoreID         int32                   `json:"store_id,omitempty"`
	CurrencyCode    string                  `json:"currency_code"`
	LaymanSummary   ProfitLossSummary       `json:"layman_summary"`
	AccountantView  ProfitLossAccountantView `json:"accountant_breakdown"`
}

func isCOGSRoleKey(roleKey string, accountType string) bool {
	rk := strings.ToLower(strings.TrimSpace(roleKey))
	if rk == "" {
		// fallback: some systems mark account_type as cogs
		return strings.ToLower(accountType) == "cogs"
	}
	// semantic role-key match (not account codes)
	for _, needle := range []string{"cogs", "cost_of_goods", "cost_of_sales", "cost_goods_sold"} {
		if strings.Contains(rk, needle) {
			return true
		}
	}
	return strings.ToLower(accountType) == "cogs"
}

func isRevenueAccountType(accountType string) bool {
	return strings.ToLower(strings.TrimSpace(accountType)) == "revenue"
}

func isExpenseAccountType(accountType string) bool {
	t := strings.ToLower(strings.TrimSpace(accountType))
	return t == "expense" || t == "cogs"
}

func signedGLAmount(accountType string, debit, credit float64) float64 {
	// Revenue: credit - debit. Expense/COGS/Asset: debit - credit? For P&L we want:
	// revenue positive when credited, expenses positive when debited.
	switch strings.ToLower(strings.TrimSpace(accountType)) {
	case "revenue", "liability", "equity":
		return round2(credit - debit)
	default: // expense, asset, cogs
		return round2(debit - credit)
	}
}

func loadPLAccountRows(ctx context.Context, pool *pgxpool.Pool, orgID int32, from, to time.Time) ([]ProfitLossAccountRow, error) {
	rows, err := pool.Query(ctx, `
		SELECT a.id, COALESCE(a.account_code,''), COALESCE(a.account_name,''), COALESCE(a.name_ar,''),
		       COALESCE(a.system_role_key,''), COALESCE(a.account_type,''), COALESCE(a.labels,'{}'::jsonb),
		       COALESCE(SUM(jl.debit),0)::float8,
		       COALESCE(SUM(jl.credit),0)::float8
		FROM chart_of_accounts a
		LEFT JOIN journal_lines jl ON jl.account_id = a.id
		LEFT JOIN journal_entries je ON je.id = jl.journal_id AND je.organization_id = a.organization_id
			AND je.posting_date >= $2::date AND je.posting_date <= $3::date
		WHERE a.organization_id = $1
		  AND a.is_active = true
		  AND LOWER(COALESCE(a.account_type,'')) IN ('revenue','expense','cogs')
		GROUP BY a.id, a.account_code, a.account_name, a.name_ar, a.system_role_key, a.account_type, a.labels
		HAVING COALESCE(SUM(jl.debit),0) <> 0 OR COALESCE(SUM(jl.credit),0) <> 0
		ORDER BY a.account_type, a.account_code`, orgID, from.UTC().Format("2006-01-02"), to.UTC().Format("2006-01-02"))
	if err != nil {
		return nil, fmt.Errorf("load pl account rows: %w", err)
	}
	defer rows.Close()
	out := []ProfitLossAccountRow{}
	for rows.Next() {
		var r ProfitLossAccountRow
		var labelsRaw []byte
		var debit, credit float64
		if err := rows.Scan(&r.AccountID, &r.AccountCode, &r.AccountName, &r.NameAR, &r.SystemRoleKey, &r.AccountType, &labelsRaw, &debit, &credit); err != nil {
			return nil, err
		}
		r.Labels = map[string]string{}
		if len(labelsRaw) > 0 {
			_ = json.Unmarshal(labelsRaw, &r.Labels)
		}
		r.Amount = signedGLAmount(r.AccountType, debit, credit)
		// normalize negative revenue/expense display to 0? keep signed for accountant accuracy.
		out = append(out, r)
	}
	return out, rows.Err()
}

func computePLFromRows(rows []ProfitLossAccountRow) (revenue, cogs, opEx []ProfitLossAccountRow, totalRev, totalCOGS, totalOpEx float64) {
	for _, r := range rows {
		switch {
		case isRevenueAccountType(r.AccountType):
			revenue = append(revenue, r)
			totalRev += r.Amount
		case isCOGSRoleKey(r.SystemRoleKey, r.AccountType):
			cogs = append(cogs, r)
			totalCOGS += r.Amount
		case isExpenseAccountType(r.AccountType):
			opEx = append(opEx, r)
			totalOpEx += r.Amount
		}
	}
	totalRev = round2(totalRev)
	totalCOGS = round2(totalCOGS)
	totalOpEx = round2(totalOpEx)
	return
}

// GetProfitLossSummaryReport builds the dual-lens P&L.
// Layman lens uses store-filterable POS-derived sales/COGS for "money in"/"product cost" and org-level GL operating expenses.
// Accountant lens uses GL account balances (role-key/account_type driven, no hardcoded account codes).
func GetProfitLossSummaryReport(ctx context.Context, pool *pgxpool.Pool, f ProfitLossFilter) (*ProfitLossReport, error) {
	if err := f.Validate(); err != nil {
		return nil, err
	}
	org, err := LoadComplianceOrgContext(ctx, pool, f.OrganizationID)
	if err != nil {
		return nil, err
	}
	from, to := normalizePeriodDatesIn(time.Now().UTC(), f.Period.toSalesPeriod(), f.DateFrom, f.DateTo, reportLocation(org))
	currency := complianceCurrency(org)

	// Layman sales/COGS from POS (store-filterable)
	salesRows, err := loadPOSSalesRows(ctx, pool, f.OrganizationID, from, to, f.StoreID)
	if err != nil {
		return nil, err
	}
	returnRows, _ := loadPOSSalesReturnRows(ctx, pool, f.OrganizationID, from, to, f.StoreID)
	invoiceRows, err := loadInvoiceSalesRows(ctx, pool, f.OrganizationID, from, to, f.StoreID)
	if err != nil {
		// invoice rows optional if table differs; keep POS numbers
		invoiceRows = []salesRow{}
	}
	allSales := append(append([]salesRow{}, salesRows...), returnRows...)
	allSales = append(allSales, invoiceRows...)
	gross, discount, net, _, _ := aggregateSalesRows(allSales)
	_ = gross
	_ = discount

	// COGS from POS lines (store-filterable)
	cogsTotal, err := loadPOSCOGSTotal(ctx, pool, f.OrganizationID, from, to, f.StoreID)
	if err != nil {
		return nil, err
	}
	// subtract COGS for returns
	returnCOGS, _ := loadPOSReturnCOGSTotal(ctx, pool, f.OrganizationID, from, to, f.StoreID)
	cogsTotal = round2(cogsTotal - returnCOGS)
	if cogsTotal < 0 {
		cogsTotal = 0
	}

	// Accountant / OpEx from GL
	glRows, err := loadPLAccountRows(ctx, pool, f.OrganizationID, from, to)
	if err != nil {
		// If GL tables unavailable, degrade gracefully with empty accountant view.
		glRows = []ProfitLossAccountRow{}
	}
	revRows, cogsRows, opExRows, totalRev, totalCOGS, totalOpEx := computePLFromRows(glRows)
	_ = totalRev
	_ = totalCOGS

	// For layman lens prefer POS-derived sales/cogs; operating expenses from GL.
	grossProfit := round2(net - cogsTotal)
	netProfit := round2(grossProfit - totalOpEx)

	// Prior period
	prevFrom, prevTo := previousPeriod(from, to)
	prevSalesRows, _ := loadPOSSalesRows(ctx, pool, f.OrganizationID, prevFrom, prevTo, f.StoreID)
	prevReturnRows, _ := loadPOSSalesReturnRows(ctx, pool, f.OrganizationID, prevFrom, prevTo, f.StoreID)
	prevInvRows, _ := loadInvoiceSalesRows(ctx, pool, f.OrganizationID, prevFrom, prevTo, f.StoreID)
	prevAll := append(append([]salesRow{}, prevSalesRows...), prevReturnRows...)
	prevAll = append(prevAll, prevInvRows...)
	_, _, prevNet, _, _ := aggregateSalesRows(prevAll)
	prevCOGS, _ := loadPOSCOGSTotal(ctx, pool, f.OrganizationID, prevFrom, prevTo, f.StoreID)
	prevRetCOGS, _ := loadPOSReturnCOGSTotal(ctx, pool, f.OrganizationID, prevFrom, prevTo, f.StoreID)
	prevCOGS = round2(prevCOGS - prevRetCOGS)
	if prevCOGS < 0 {
		prevCOGS = 0
	}
	prevGLRows, _ := loadPLAccountRows(ctx, pool, f.OrganizationID, prevFrom, prevTo)
	_, _, _, _, _, prevOpEx := computePLFromRows(prevGLRows)
	prevNetProfit := round2((prevNet - prevCOGS) - prevOpEx)

	return &ProfitLossReport{
		Period:       string(f.Period),
		DateFrom:     from.Format("2006-01-02"),
		DateTo:       to.Format("2006-01-02"),
		StoreID:      f.StoreID,
		CurrencyCode: currency,
		LaymanSummary: ProfitLossSummary{
			MoneyInNetSales:      round2(net),
			ProductCostCOGS:      round2(cogsTotal),
			GrossProfit:          grossProfit,
			GrossMarginPct:       safeMarginPct(grossProfit, round2(net)),
			OperatingExpenses:    round2(totalOpEx),
			NetProfit:            netProfit,
			NetMarginPct:         safeMarginPct(netProfit, round2(net)),
			PriorPeriodNetProfit: prevNetProfit,
			DeltaPct:             computeDeltaPct(netProfit, prevNetProfit),
			CurrencyCode:         currency,
		},
		AccountantView: ProfitLossAccountantView{
			Revenue:                revRows,
			COGS:                   cogsRows,
			OperatingExpenses:      opExRows,
			TotalRevenue:           round2(totalRev),
			TotalCOGS:              round2(totalCOGS),
			TotalOperatingExpenses: round2(totalOpEx),
			NetProfit:              round2(totalRev - totalCOGS - totalOpEx),
		},
	}, nil
}

func loadPOSCOGSTotal(ctx context.Context, pool *pgxpool.Pool, orgID int32, from, to time.Time, storeID int32) (float64, error) {
	var total float64
	err := pool.QueryRow(ctx, `
		SELECT COALESCE(SUM(COALESCE(NULLIF(ptl.cost_price,0), NULLIF(p.cost_price,0), 0) * ptl.quantity),0)::float8
		FROM pos_transaction_lines ptl
		JOIN pos_transactions pt ON pt.id = ptl.transaction_id
		JOIN stores s ON s.id = pt.store_id
		LEFT JOIN products p ON p.id = ptl.product_id
		WHERE s.organization_id = $1
		  AND COALESCE(pt.status,'') = 'completed'
		  AND pt.voided_at IS NULL
		  AND LOWER(COALESCE(pt.transaction_type,'')) NOT IN ('void','return','refund')
		  AND pt.transaction_date >= $2
		  AND pt.transaction_date <= $3
		  AND ($4::int = 0 OR pt.store_id = $4::int)`, orgID, from, to, storeID).Scan(&total)
	if err != nil {
		return 0, fmt.Errorf("load pos cogs total: %w", err)
	}
	return round2(total), nil
}

func loadPOSReturnCOGSTotal(ctx context.Context, pool *pgxpool.Pool, orgID int32, from, to time.Time, storeID int32) (float64, error) {
	var total float64
	err := pool.QueryRow(ctx, `
		SELECT COALESCE(SUM(COALESCE(NULLIF(ptl.cost_price,0), NULLIF(p.cost_price,0), 0) * srl.quantity),0)::float8
		FROM sales_return_lines srl
		JOIN sales_returns sr ON sr.id = srl.sales_return_id
		JOIN stores s ON s.id = sr.store_id
		LEFT JOIN pos_transaction_lines ptl ON ptl.id = srl.pos_transaction_line_id
		LEFT JOIN products p ON p.id = srl.product_id
		WHERE s.organization_id = $1
		  AND COALESCE(sr.status,'') IN ('approved','completed')
		  AND sr.return_date >= $2
		  AND sr.return_date <= $3
		  AND ($4::int = 0 OR sr.store_id = $4::int)`, orgID, from, to, storeID).Scan(&total)
	if err != nil {
		// if tables missing, ignore
		return 0, nil
	}
	return round2(total), nil
}

// ---------------------------------------------------------------------------
// Operational Reports (inventory turnover, discounts, purchases, suppliers)
// ---------------------------------------------------------------------------

type SimpleReportFilter struct {
	OrganizationID int32
	Period         MarginReportPeriod
	DateFrom       time.Time
	DateTo         time.Time
	StoreID        int32
}

func (f SimpleReportFilter) Validate() error {
	if f.OrganizationID <= 0 {
		return fmt.Errorf("%w: organization_id is required", ErrBusinessReportValidation)
	}
	if !f.Period.Valid() {
		return fmt.Errorf("%w: period must be daily, weekly, monthly, or yearly", ErrBusinessReportValidation)
	}
	if !f.DateFrom.IsZero() && !f.DateTo.IsZero() && f.DateFrom.After(f.DateTo) {
		return fmt.Errorf("%w: date_from must be on or before date_to", ErrBusinessReportValidation)
	}
	return nil
}

func (f SimpleReportFilter) window(now time.Time) (time.Time, time.Time) {
	return normalizePeriodDates(now, f.Period.toSalesPeriod(), f.DateFrom, f.DateTo)
}

type InventoryTurnoverRow struct {
	ProductID        int32   `json:"product_id"`
	SKU              string  `json:"sku"`
	ProductName      string  `json:"product_name"`
	CategoryName     string  `json:"category_name"`
	UnitsSold        float64 `json:"units_sold"`
	COGS             float64 `json:"cogs"`
	AvgOnHandQty     float64 `json:"avg_on_hand_qty"`
	OnHandQty        float64 `json:"on_hand_qty"`
	InventoryValue   float64 `json:"inventory_value"`
	TurnoverRatio    float64 `json:"turnover_ratio"`
	DaysOfInventory  *float64 `json:"days_of_inventory"`
}

type InventoryTurnoverReport struct {
	Period       string                 `json:"period"`
	DateFrom     string                 `json:"date_from"`
	DateTo       string                 `json:"date_to"`
	StoreID      int32                  `json:"store_id,omitempty"`
	CurrencyCode string                 `json:"currency_code"`
	Items        []InventoryTurnoverRow `json:"items"`
	Summary      map[string]float64     `json:"summary"`
}

func GetInventoryTurnoverReport(ctx context.Context, pool *pgxpool.Pool, f SimpleReportFilter) (*InventoryTurnoverReport, error) {
	if err := f.Validate(); err != nil {
		return nil, err
	}
	org, err := LoadComplianceOrgContext(ctx, pool, f.OrganizationID)
	if err != nil {
		return nil, err
	}
	from, to := normalizePeriodDatesIn(time.Now().UTC(), f.Period.toSalesPeriod(), f.DateFrom, f.DateTo, reportLocation(org))
	days := math.Max(1, to.Sub(from).Hours()/24)
	rows, err := pool.Query(ctx, `
		SELECT p.id, COALESCE(p.sku,''), COALESCE(p.name,''), COALESCE(pc.name,''),
		       COALESCE(sales.units_sold,0)::float8,
		       COALESCE(sales.cogs,0)::float8,
		       COALESCE(inv.on_hand_qty,0)::float8,
		       COALESCE(inv.inventory_value,0)::float8
		FROM products p
		LEFT JOIN product_categories pc ON pc.id = p.category_id
		LEFT JOIN (
			SELECT ptl.product_id,
			       SUM(ptl.quantity)::float8 AS units_sold,
			       SUM(COALESCE(NULLIF(ptl.cost_price,0), NULLIF(pr.cost_price,0), 0) * ptl.quantity)::float8 AS cogs
			FROM pos_transaction_lines ptl
			JOIN pos_transactions pt ON pt.id = ptl.transaction_id
			JOIN stores s ON s.id = pt.store_id
			LEFT JOIN products pr ON pr.id = ptl.product_id
			WHERE s.organization_id = $1
			  AND COALESCE(pt.status,'')='completed' AND pt.voided_at IS NULL
			  AND LOWER(COALESCE(pt.transaction_type,'')) NOT IN ('void','return','refund')
			  AND pt.transaction_date >= $2 AND pt.transaction_date <= $3
			  AND ($4::int = 0 OR pt.store_id = $4::int)
			GROUP BY ptl.product_id
		) sales ON sales.product_id = p.id
		LEFT JOIN (
			SELECT inv.product_id,
			       SUM(inv.quantity_on_hand)::float8 AS on_hand_qty,
			       SUM(inv.quantity_on_hand * COALESCE(NULLIF(p2.cost_price,0),0))::float8 AS inventory_value
			FROM inventory_stock inv
			JOIN products p2 ON p2.id = inv.product_id
			WHERE p2.organization_id = $1
			  AND ($4::int = 0 OR inv.store_id = $4::int)
			GROUP BY inv.product_id
		) inv ON inv.product_id = p.id
		WHERE p.organization_id = $1 AND p.is_active = true
		  AND (COALESCE(sales.units_sold,0) > 0 OR COALESCE(inv.on_hand_qty,0) > 0)
		ORDER BY COALESCE(sales.cogs,0) DESC, p.name ASC
		LIMIT 500`, f.OrganizationID, from, to, f.StoreID)
	if err != nil {
		return nil, fmt.Errorf("load inventory turnover: %w", err)
	}
	defer rows.Close()
	items := []InventoryTurnoverRow{}
	var totalCOGS, totalValue float64
	for rows.Next() {
		var r InventoryTurnoverRow
		if err := rows.Scan(&r.ProductID, &r.SKU, &r.ProductName, &r.CategoryName, &r.UnitsSold, &r.COGS, &r.OnHandQty, &r.InventoryValue); err != nil {
			return nil, err
		}
		r.AvgOnHandQty = round2(r.OnHandQty) // snapshot; avg not historically tracked
		r.COGS = round2(r.COGS)
		r.InventoryValue = round2(r.InventoryValue)
		r.UnitsSold = round2(r.UnitsSold)
		if r.InventoryValue > 0 {
			r.TurnoverRatio = round2(r.COGS / r.InventoryValue)
			dio := round2(days / math.Max(r.TurnoverRatio, 0.0001))
			if r.TurnoverRatio == 0 {
				dio = round2(days)
			}
			r.DaysOfInventory = &dio
		} else if r.COGS > 0 {
			r.TurnoverRatio = round2(r.COGS)
			dio := 0.0
			r.DaysOfInventory = &dio
		}
		items = append(items, r)
		totalCOGS += r.COGS
		totalValue += r.InventoryValue
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	overallTurnover := 0.0
	if totalValue > 0 {
		overallTurnover = round2(totalCOGS / totalValue)
	}
	return &InventoryTurnoverReport{
		Period: string(f.Period), DateFrom: from.Format("2006-01-02"), DateTo: to.Format("2006-01-02"),
		StoreID: f.StoreID, CurrencyCode: complianceCurrency(org),
		Items: items,
		Summary: map[string]float64{
			"total_cogs": round2(totalCOGS), "total_inventory_value": round2(totalValue),
			"overall_turnover_ratio": overallTurnover, "period_days": round2(days),
		},
	}, nil
}

type DiscountReportRow struct {
	Date             string  `json:"date"`
	TransactionCount int64   `json:"transaction_count"`
	GrossSales       float64 `json:"gross_sales"`
	DiscountTotal    float64 `json:"discount_total"`
	DiscountPct      float64 `json:"discount_pct"`
	NetSales         float64 `json:"net_sales"`
}

type DiscountReport struct {
	Period       string              `json:"period"`
	DateFrom     string              `json:"date_from"`
	DateTo       string              `json:"date_to"`
	StoreID      int32               `json:"store_id,omitempty"`
	CurrencyCode string              `json:"currency_code"`
	Summary      map[string]float64  `json:"summary"`
	Items        []DiscountReportRow `json:"items"`
}

func GetDiscountsReport(ctx context.Context, pool *pgxpool.Pool, f SimpleReportFilter) (*DiscountReport, error) {
	if err := f.Validate(); err != nil {
		return nil, err
	}
	org, err := LoadComplianceOrgContext(ctx, pool, f.OrganizationID)
	if err != nil {
		return nil, err
	}
	from, to := normalizePeriodDatesIn(time.Now().UTC(), f.Period.toSalesPeriod(), f.DateFrom, f.DateTo, reportLocation(org))
	rows, err := pool.Query(ctx, `
		SELECT DATE(pt.transaction_date) AS day,
		       COUNT(*)::int8,
		       COALESCE(SUM(pt.subtotal),0)::float8,
		       COALESCE(SUM(pt.discount_amount),0)::float8,
		       COALESCE(SUM(pt.subtotal - COALESCE(pt.discount_amount,0)),0)::float8
		FROM pos_transactions pt
		JOIN stores s ON s.id = pt.store_id
		WHERE s.organization_id = $1
		  AND COALESCE(pt.status,'')='completed' AND pt.voided_at IS NULL
		  AND LOWER(COALESCE(pt.transaction_type,'')) NOT IN ('void','return','refund')
		  AND pt.transaction_date >= $2 AND pt.transaction_date <= $3
		  AND ($4::int = 0 OR pt.store_id = $4::int)
		GROUP BY DATE(pt.transaction_date)
		ORDER BY day ASC`, f.OrganizationID, from, to, f.StoreID)
	if err != nil {
		return nil, fmt.Errorf("load discounts report: %w", err)
	}
	defer rows.Close()
	items := []DiscountReportRow{}
	var totalGross, totalDisc, totalNet float64
	var totalTx int64
	for rows.Next() {
		var r DiscountReportRow
		var day time.Time
		if err := rows.Scan(&day, &r.TransactionCount, &r.GrossSales, &r.DiscountTotal, &r.NetSales); err != nil {
			return nil, err
		}
		r.Date = day.Format("2006-01-02")
		r.GrossSales = round2(r.GrossSales)
		r.DiscountTotal = round2(r.DiscountTotal)
		r.NetSales = round2(r.NetSales)
		r.DiscountPct = safeMarginPct(r.DiscountTotal, r.GrossSales) // reuse safe pct
		items = append(items, r)
		totalGross += r.GrossSales
		totalDisc += r.DiscountTotal
		totalNet += r.NetSales
		totalTx += r.TransactionCount
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return &DiscountReport{
		Period: string(f.Period), DateFrom: from.Format("2006-01-02"), DateTo: to.Format("2006-01-02"),
		StoreID: f.StoreID, CurrencyCode: complianceCurrency(org),
		Summary: map[string]float64{
			"transaction_count": float64(totalTx), "gross_sales": round2(totalGross),
			"discount_total": round2(totalDisc), "net_sales": round2(totalNet),
			"discount_pct": safeMarginPct(round2(totalDisc), round2(totalGross)),
		},
		Items: items,
	}, nil
}

type PurchaseSummaryRow struct {
	SupplierID   int32   `json:"supplier_id"`
	SupplierName string  `json:"supplier_name"`
	POCount      int64   `json:"po_count"`
	Subtotal     float64 `json:"subtotal"`
	TaxTotal     float64 `json:"tax_total"`
	TotalAmount  float64 `json:"total_amount"`
}

type PurchasesSummaryReport struct {
	Period       string               `json:"period"`
	DateFrom     string               `json:"date_from"`
	DateTo       string               `json:"date_to"`
	StoreID      int32                `json:"store_id,omitempty"`
	CurrencyCode string               `json:"currency_code"`
	Summary      map[string]float64   `json:"summary"`
	Items        []PurchaseSummaryRow `json:"items"`
}

func GetPurchasesSummaryReport(ctx context.Context, pool *pgxpool.Pool, f SimpleReportFilter) (*PurchasesSummaryReport, error) {
	if err := f.Validate(); err != nil {
		return nil, err
	}
	org, err := LoadComplianceOrgContext(ctx, pool, f.OrganizationID)
	if err != nil {
		return nil, err
	}
	from, to := normalizePeriodDatesIn(time.Now().UTC(), f.Period.toSalesPeriod(), f.DateFrom, f.DateTo, reportLocation(org))
	rows, err := pool.Query(ctx, `
		SELECT bp.id, COALESCE(bp.name,''),
		       COUNT(*)::int8,
		       COALESCE(SUM(po.subtotal),0)::float8,
		       COALESCE(SUM(po.tax_amount),0)::float8,
		       COALESCE(SUM(po.total_amount),0)::float8
		FROM purchase_orders po
		JOIN business_partners bp ON bp.id = po.partner_id
		WHERE po.organization_id = $1
		  AND LOWER(COALESCE(po.status,'')) NOT IN ('draft','cancelled')
		  AND po.po_date >= $2::date AND po.po_date <= $3::date
		  AND ($4::int = 0 OR po.store_id = $4::int)
		GROUP BY bp.id, bp.name
		ORDER BY SUM(po.total_amount) DESC, bp.name ASC`, f.OrganizationID, from.UTC().Format("2006-01-02"), to.UTC().Format("2006-01-02"), f.StoreID)
	if err != nil {
		return nil, fmt.Errorf("load purchases summary: %w", err)
	}
	defer rows.Close()
	items := []PurchaseSummaryRow{}
	var totalCount int64
	var totalSub, totalTax, totalAmt float64
	for rows.Next() {
		var r PurchaseSummaryRow
		if err := rows.Scan(&r.SupplierID, &r.SupplierName, &r.POCount, &r.Subtotal, &r.TaxTotal, &r.TotalAmount); err != nil {
			return nil, err
		}
		r.Subtotal = round2(r.Subtotal); r.TaxTotal = round2(r.TaxTotal); r.TotalAmount = round2(r.TotalAmount)
		items = append(items, r)
		totalCount += r.POCount; totalSub += r.Subtotal; totalTax += r.TaxTotal; totalAmt += r.TotalAmount
	}
	if err := rows.Err(); err != nil { return nil, err }
	return &PurchasesSummaryReport{
		Period: string(f.Period), DateFrom: from.Format("2006-01-02"), DateTo: to.Format("2006-01-02"),
		StoreID: f.StoreID, CurrencyCode: complianceCurrency(org),
		Summary: map[string]float64{"po_count": float64(totalCount), "subtotal": round2(totalSub), "tax_total": round2(totalTax), "total_amount": round2(totalAmt)},
		Items: items,
	}, nil
}

type SupplierSummaryRow struct {
	SupplierID     int32   `json:"supplier_id"`
	SupplierCode   string  `json:"supplier_code"`
	SupplierName   string  `json:"supplier_name"`
	POCount        int64   `json:"po_count"`
	TotalPurchased float64 `json:"total_purchased"`
	TaxTotal       float64 `json:"tax_total"`
	OutstandingBalance float64 `json:"outstanding_balance"`
	CurrencyCode   string  `json:"currency_code"`
}

type SuppliersSummaryReport struct {
	Period       string               `json:"period"`
	DateFrom     string               `json:"date_from"`
	DateTo       string               `json:"date_to"`
	StoreID      int32                `json:"store_id,omitempty"`
	CurrencyCode string               `json:"currency_code"`
	Summary      map[string]float64   `json:"summary"`
	Items        []SupplierSummaryRow `json:"items"`
}

func GetSuppliersSummaryReport(ctx context.Context, pool *pgxpool.Pool, f SimpleReportFilter) (*SuppliersSummaryReport, error) {
	if err := f.Validate(); err != nil {
		return nil, err
	}
	org, err := LoadComplianceOrgContext(ctx, pool, f.OrganizationID)
	if err != nil {
		return nil, err
	}
	from, to := normalizePeriodDatesIn(time.Now().UTC(), f.Period.toSalesPeriod(), f.DateFrom, f.DateTo, reportLocation(org))
	rows, err := pool.Query(ctx, `
		SELECT bp.id, COALESCE(bp.code,''), COALESCE(bp.name,''),
		       COUNT(po.id)::int8,
		       COALESCE(SUM(po.total_amount),0)::float8,
		       COALESCE(SUM(po.tax_amount),0)::float8,
		       COALESCE(bp.outstanding_balance,0)::float8,
		       COALESCE(bp.currency_code, $5)
		FROM business_partners bp
		LEFT JOIN purchase_orders po ON po.partner_id = bp.id AND po.organization_id = bp.organization_id
		  AND LOWER(COALESCE(po.status,'')) NOT IN ('draft','cancelled')
		  AND po.po_date >= $2::date AND po.po_date <= $3::date
		  AND ($4::int = 0 OR po.store_id = $4::int)
		WHERE bp.organization_id = $1
		  AND bp.is_active = true
		  AND LOWER(COALESCE(bp.partner_role,'')) IN ('supplier','vendor')
		GROUP BY bp.id, bp.code, bp.name, bp.outstanding_balance, bp.currency_code
		ORDER BY SUM(po.total_amount) DESC NULLS LAST, bp.name ASC`, f.OrganizationID, from.UTC().Format("2006-01-02"), to.UTC().Format("2006-01-02"), f.StoreID, complianceCurrency(org))
	if err != nil {
		return nil, fmt.Errorf("load suppliers summary: %w", err)
	}
	defer rows.Close()
	items := []SupplierSummaryRow{}
	var totalPurchased, totalTax, totalOutstanding float64
	var totalPOs int64
	for rows.Next() {
		var r SupplierSummaryRow
		if err := rows.Scan(&r.SupplierID, &r.SupplierCode, &r.SupplierName, &r.POCount, &r.TotalPurchased, &r.TaxTotal, &r.OutstandingBalance, &r.CurrencyCode); err != nil {
			return nil, err
		}
		r.TotalPurchased = round2(r.TotalPurchased); r.TaxTotal = round2(r.TaxTotal); r.OutstandingBalance = round2(r.OutstandingBalance)
		items = append(items, r)
		totalPurchased += r.TotalPurchased; totalTax += r.TaxTotal; totalOutstanding += r.OutstandingBalance; totalPOs += r.POCount
	}
	if err := rows.Err(); err != nil { return nil, err }
	return &SuppliersSummaryReport{
		Period: string(f.Period), DateFrom: from.Format("2006-01-02"), DateTo: to.Format("2006-01-02"),
		StoreID: f.StoreID, CurrencyCode: complianceCurrency(org),
		Summary: map[string]float64{"supplier_count": float64(len(items)), "po_count": float64(totalPOs), "total_purchased": round2(totalPurchased), "tax_total": round2(totalTax), "outstanding_balance": round2(totalOutstanding)},
		Items: items,
	}, nil
}
