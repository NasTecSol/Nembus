package usecase

import (
	"encoding/json"
	"context"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrBusinessReportValidation = errors.New("invalid business report request")
)

type SalesSummaryPeriod string

const (
	PeriodDaily   SalesSummaryPeriod = "daily"
	PeriodWeekly  SalesSummaryPeriod = "weekly"
	PeriodMonthly SalesSummaryPeriod = "monthly"
	PeriodYearly  SalesSummaryPeriod = "yearly"
)

func (p SalesSummaryPeriod) Valid() bool {
	switch p {
	case PeriodDaily, PeriodWeekly, PeriodMonthly, PeriodYearly:
		return true
	default:
		return false
	}
}

type SalesSummaryFilter struct {
	OrganizationID int32
	Period         SalesSummaryPeriod
	DateFrom       time.Time
	DateTo         time.Time
	StoreID        int32
}

func (f SalesSummaryFilter) Validate() error {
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

type SalesSummaryKPIs struct {
	GrossSales          float64  `json:"gross_sales"`
	DiscountTotal       float64  `json:"discount_total"`
	NetSales            float64  `json:"net_sales"` // tax-exclusive: gross - discount
	TaxTotal            float64  `json:"tax_total"`
	GrandTotal          float64  `json:"grand_total"` // tax-inclusive: net_sales + tax_total
	TransactionCount    int64    `json:"transaction_count"`
	AverageBasket       float64  `json:"average_basket"`
	PriorPeriodDeltaPct *float64 `json:"prior_period_delta_pct"`
}

type SalesTaxComponent struct {
	Code   string  `json:"code"`
	Name   string  `json:"name"`
	Amount float64 `json:"amount"`
}

type PaymentMethodTotal struct {
	Method string  `json:"method"`
	Amount float64 `json:"amount"`
	Count  int64   `json:"count"`
}

type SalesSummaryBucket struct {
	Bucket           string  `json:"bucket"`
	Label            string  `json:"label"`
	GrossSales       float64 `json:"gross_sales"`
	DiscountTotal    float64 `json:"discount_total"`
	NetSales         float64 `json:"net_sales"` // tax-exclusive: gross - discount
	TaxTotal         float64 `json:"tax_total"`
	GrandTotal       float64 `json:"grand_total"` // tax-inclusive: net_sales + tax_total
	TransactionCount int64   `json:"transaction_count"`
}

type SalesSummaryReport struct {
	Period                 string               `json:"period"`
	DateFrom               string               `json:"date_from"`
	DateTo                 string               `json:"date_to"`
	StoreID                int32                `json:"store_id,omitempty"`
	CurrencyCode           string               `json:"currency_code"`
	KPIs                   SalesSummaryKPIs     `json:"kpis"`
	TaxComponents          []SalesTaxComponent  `json:"tax_components"`
	PaymentMethodBreakdown []PaymentMethodTotal `json:"payment_method_breakdown"`
	Series                 []SalesSummaryBucket `json:"series"`
}

// salesRow is a normalized row for aggregation.
type salesRow struct {
	At        time.Time
	Gross     float64
	Discount  float64
	Net       float64
	Tax       float64
	TxCount   int64
	Breakdown []byte
	Sign      float64 // +1 or -1, applied to breakdown-derived tax components
}

type paymentRow struct {
	Method string
	Amount float64
}

// round2 is defined in tax_engine.go (same package)

func normalizePeriodDates(now time.Time, period SalesSummaryPeriod, from, to time.Time) (time.Time, time.Time) {
	return normalizePeriodDatesIn(now, period, from, to, now.Location())
}

// normalizePeriodDatesIn computes report boundaries in loc (tenant timezone).
// Date-only inputs are interpreted as calendar dates in loc, then converted to
// absolute instants for DB filtering (C4 M2 timezone bucketing).
func normalizePeriodDatesIn(now time.Time, period SalesSummaryPeriod, from, to time.Time, loc *time.Location) (time.Time, time.Time) {
	if loc == nil {
		loc = time.UTC
	}
	now = now.In(loc)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc)
	if from.IsZero() && to.IsZero() {
		switch period {
		case PeriodDaily:
			return today, today.Add(24*time.Hour - time.Nanosecond)
		case PeriodWeekly:
			// ISO week start (Monday)
			weekday := int(today.Weekday())
			if weekday == 0 {
				weekday = 7
			}
			start := today.AddDate(0, 0, -(weekday - 1))
			return start, start.AddDate(0, 0, 7).Add(-time.Nanosecond)
		case PeriodMonthly:
			start := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, loc)
			end := start.AddDate(0, 1, 0).Add(-time.Nanosecond)
			return start, end
		case PeriodYearly:
			start := time.Date(now.Year(), 1, 1, 0, 0, 0, 0, loc)
			end := start.AddDate(1, 0, 0).Add(-time.Nanosecond)
			return start, end
		}
	}
	if from.IsZero() {
		from = today
	} else {
		from = from.In(loc)
	}
	if to.IsZero() {
		to = today.Add(24*time.Hour - time.Nanosecond)
	} else {
		to = to.In(loc)
	}
	// normalize to day bounds in tenant timezone
	from = time.Date(from.Year(), from.Month(), from.Day(), 0, 0, 0, 0, loc)
	to = time.Date(to.Year(), to.Month(), to.Day(), 23, 59, 59, 999999999, loc)
	return from, to
}

func previousPeriod(from, to time.Time) (time.Time, time.Time) {
	dur := to.Sub(from)
	if dur < 0 {
		dur = -dur
	}
	// move back by duration+1ns to get an adjacent previous window
	prevTo := from.Add(-time.Nanosecond)
	prevFrom := prevTo.Add(-dur)
	return prevFrom, prevTo
}

func bucketKeyAndLabel(t time.Time, period SalesSummaryPeriod, loc *time.Location) (string, string) {
	t = t.In(loc)
	switch period {
	case PeriodDaily:
		k := t.Format("2006-01-02 15:00")
		return k, t.Format("15:00")
	case PeriodWeekly, PeriodMonthly:
		k := t.Format("2006-01-02")
		return k, t.Format("Jan 2")
	case PeriodYearly:
		k := t.Format("2006-01")
		return k, t.Format("Jan 2006")
	default:
		k := t.Format("2006-01-02")
		return k, k
	}
}

func buildSeries(rows []salesRow, from, to time.Time, period SalesSummaryPeriod) []SalesSummaryBucket {
	loc := from.Location()
	buckets := map[string]*SalesSummaryBucket{}
	order := []string{}

	addBucket := func(key, label string) {
		if _, ok := buckets[key]; ok {
			return
		}
		buckets[key] = &SalesSummaryBucket{Bucket: key, Label: label}
		order = append(order, key)
	}

	// prefill buckets so charts have stable x-axis
	switch period {
	case PeriodDaily:
		cur := time.Date(from.Year(), from.Month(), from.Day(), 0, 0, 0, 0, loc)
		end := time.Date(from.Year(), from.Month(), from.Day(), 23, 0, 0, 0, loc)
		for !cur.After(end) {
			k, l := bucketKeyAndLabel(cur, period, loc)
			addBucket(k, l)
			cur = cur.Add(time.Hour)
		}
	case PeriodWeekly, PeriodMonthly:
		cur := time.Date(from.Year(), from.Month(), from.Day(), 0, 0, 0, 0, loc)
		endDay := time.Date(to.Year(), to.Month(), to.Day(), 0, 0, 0, 0, loc)
		for !cur.After(endDay) {
			k, l := bucketKeyAndLabel(cur, period, loc)
			addBucket(k, l)
			cur = cur.AddDate(0, 0, 1)
		}
	case PeriodYearly:
		cur := time.Date(from.Year(), from.Month(), 1, 0, 0, 0, 0, loc)
		endMonth := time.Date(to.Year(), to.Month(), 1, 0, 0, 0, 0, loc)
		for !cur.After(endMonth) {
			k, l := bucketKeyAndLabel(cur, period, loc)
			addBucket(k, l)
			cur = cur.AddDate(0, 1, 0)
		}
	}

	for _, r := range rows {
		k, l := bucketKeyAndLabel(r.At, period, loc)
		if _, ok := buckets[k]; !ok {
			addBucket(k, l)
		}
		b := buckets[k]
		b.GrossSales = round2(b.GrossSales + r.Gross)
		b.DiscountTotal = round2(b.DiscountTotal + r.Discount)
		b.NetSales = round2(b.NetSales + r.Net)
		b.TaxTotal = round2(b.TaxTotal + r.Tax)
		b.GrandTotal = round2(b.NetSales + b.TaxTotal)
		b.TransactionCount += r.TxCount
	}

	out := make([]SalesSummaryBucket, 0, len(order))
	for _, k := range order {
		out = append(out, *buckets[k])
	}
	return out
}

func aggregateSalesRows(rows []salesRow) (gross, discount, net, tax float64, count int64) {
	for _, r := range rows {
		gross += r.Gross
		discount += r.Discount
		net += r.Net
		tax += r.Tax
		count += r.TxCount
	}
	return round2(gross), round2(discount), round2(net), round2(tax), count
}

func aggregateTaxComponents(rows []salesRow) []SalesTaxComponent {
	totals := map[string]*SalesTaxComponent{}
	for _, r := range rows {
		if len(r.Breakdown) == 0 {
			continue
		}
		breakdowns, err := DecodeStoredTaxBreakdowns(r.Breakdown)
		if err != nil {
			continue
		}
		sign := r.Sign
		if sign == 0 {
			sign = 1
		}
		for _, b := range breakdowns {
			if b == nil {
				continue
			}
			// prefer components if present
			if len(b.Components) > 0 {
				for _, c := range b.Components {
					code := strings.TrimSpace(c.Code)
					if code == "" {
						code = strings.TrimSpace(c.ComplianceCode)
					}
					if code == "" {
						code = "TAX"
					}
					name := strings.TrimSpace(c.Name)
					if name == "" {
						name = code
					}
					amt := round2(c.TaxAmount * sign)
					if amt == 0 {
						continue
					}
					if _, ok := totals[code]; !ok {
						totals[code] = &SalesTaxComponent{Code: code, Name: name}
					}
					totals[code].Amount = round2(totals[code].Amount + amt)
				}
			} else {
				code := strings.TrimSpace(b.TaxCategoryCode)
				if code == "" {
					code = "TAX"
				}
				amt := round2(b.TotalTax * sign)
				if amt == 0 {
					continue
				}
				if _, ok := totals[code]; !ok {
					totals[code] = &SalesTaxComponent{Code: code, Name: code}
				}
				totals[code].Amount = round2(totals[code].Amount + amt)
			}
		}
	}
	out := make([]SalesTaxComponent, 0, len(totals))
	for _, v := range totals {
		out = append(out, *v)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Code < out[j].Code })
	return out
}

func aggregatePayments(rows []paymentRow) []PaymentMethodTotal {
	totals := map[string]*PaymentMethodTotal{}
	for _, r := range rows {
		m := strings.TrimSpace(strings.ToLower(r.Method))
		if m == "" {
			m = "unknown"
		}
		if _, ok := totals[m]; !ok {
			totals[m] = &PaymentMethodTotal{Method: m}
		}
		totals[m].Amount = round2(totals[m].Amount + r.Amount)
		totals[m].Count++
	}
	out := make([]PaymentMethodTotal, 0, len(totals))
	for _, v := range totals {
		out = append(out, *v)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Amount > out[j].Amount })
	return out
}

func computeDeltaPct(current, previous float64) *float64 {
	if previous == 0 {
		if current == 0 {
			v := 0.0
			return &v
		}
		v := 100.0
		return &v
	}
	v := round2(((current - previous) / math.Abs(previous)) * 100)
	return &v
}

func loadPOSSalesRows(ctx context.Context, pool *pgxpool.Pool, orgID int32, from, to time.Time, storeID int32) ([]salesRow, error) {
	rows, err := pool.Query(ctx, `
		SELECT pt.transaction_date,
		       COALESCE(pt.subtotal,0)::float8,
		       COALESCE(pt.discount_amount,0)::float8,
		       COALESCE(pt.tax_amount,0)::float8,
		       COALESCE(pt.total_amount,0)::float8,
		       COALESCE(ptl.tax_breakdown, '[]'::jsonb)
		FROM pos_transactions pt
		JOIN stores s ON s.id = pt.store_id
		LEFT JOIN LATERAL (
			SELECT jsonb_agg(COALESCE(l.tax_breakdown, '[]'::jsonb)) AS tax_breakdown
			FROM pos_transaction_lines l
			WHERE l.transaction_id = pt.id
		) ptl ON true
		WHERE s.organization_id = $1
		  AND COALESCE(pt.status,'') = 'completed'
		  AND pt.voided_at IS NULL
		  AND LOWER(COALESCE(pt.transaction_type,'')) NOT IN ('void','return','refund')
		  AND pt.transaction_date >= $2
		  AND pt.transaction_date <= $3
		  AND ($4::int = 0 OR pt.store_id = $4::int)
		ORDER BY pt.transaction_date ASC`,
		orgID, from, to, storeID)
	if err != nil {
		return nil, fmt.Errorf("load pos sales rows: %w", err)
	}
	defer rows.Close()
	out := []salesRow{}
	for rows.Next() {
		var r salesRow
		var gross, discount, tax, total float64
		var raw []byte
		if err := rows.Scan(&r.At, &gross, &discount, &tax, &total, &raw); err != nil {
			return nil, err
		}
		r.Gross = gross
		r.Discount = discount
		r.Tax = tax
		r.Net = round2(gross - discount)
		if r.Net < 0 {
			r.Net = 0
		}
		r.TxCount = 1
		r.Breakdown = flattenBreakdownArray(raw)
		r.Sign = 1
		out = append(out, r)
	}
	return out, rows.Err()
}

func loadPOSSalesReturnRows(ctx context.Context, pool *pgxpool.Pool, orgID int32, from, to time.Time, storeID int32) ([]salesRow, error) {
	// Deduct completed/approved sales returns.
	rows, err := pool.Query(ctx, `
		SELECT sr.return_date,
		       COALESCE(sr.subtotal,0)::float8,
		       0::float8,
		       COALESCE(sr.tax_amount,0)::float8,
		       COALESCE(sr.total_refund_amount,0)::float8
		FROM sales_returns sr
		JOIN stores s ON s.id = sr.store_id
		WHERE s.organization_id = $1
		  AND COALESCE(sr.status,'') IN ('approved','completed')
		  AND sr.return_date >= $2
		  AND sr.return_date <= $3
		  AND ($4::int = 0 OR sr.store_id = $4::int)
		ORDER BY sr.return_date ASC`,
		orgID, from, to, storeID)
	if err != nil {
		// Table may not exist in some tenant DBs; treat as empty.
		return []salesRow{}, nil
	}
	defer rows.Close()
	out := []salesRow{}
	for rows.Next() {
		var r salesRow
		var gross, discount, tax, total float64
		if err := rows.Scan(&r.At, &gross, &discount, &tax, &total); err != nil {
			return nil, err
		}
		_ = total
		r.Gross = -gross
		r.Discount = 0
		r.Tax = -tax
		r.Net = round2(-(gross - discount))
		r.TxCount = -1 // deduct from transaction count
		r.Sign = -1
		out = append(out, r)
	}
	return out, rows.Err()
}

func loadInvoiceSalesRows(ctx context.Context, pool *pgxpool.Pool, orgID int32, from, to time.Time, storeID int32) ([]salesRow, error) {
	// Format date bounds in the boundary's own location (tenant timezone) so
	// local-calendar invoice_date comparisons don't shift across UTC midnight.
	fromDate := from.Format("2006-01-02")
	toDate := to.Format("2006-01-02")
	rows, err := pool.Query(ctx, `
		SELECT i.invoice_date::timestamp,
		       i.invoice_type::text,
		       COALESCE(i.subtotal,0)::float8,
		       COALESCE(i.discount_amount,0)::float8,
		       COALESCE(i.tax_amount,0)::float8,
		       COALESCE((SELECT jsonb_agg(COALESCE(il.tax_breakdown,'[]'::jsonb)) FROM invoice_lines il WHERE il.invoice_id = i.id), '[]'::jsonb)
		FROM invoices i
		WHERE i.organization_id = $1
		  AND i.invoice_type IN ('standard','credit_note','debit_note')
		  AND i.invoice_status NOT IN ('draft','cancelled')
		  AND i.invoice_date >= $2::date
		  AND i.invoice_date <= $3::date
		  AND ($4::int = 0 OR i.store_id = $4::int)
		ORDER BY i.invoice_date ASC, i.invoice_number ASC`,
		orgID, fromDate, toDate, storeID)
	if err != nil {
		return nil, fmt.Errorf("load invoice sales rows: %w", err)
	}
	defer rows.Close()
	out := []salesRow{}
	for rows.Next() {
		var r salesRow
		var docType string
		var gross, discount, tax float64
		var raw []byte
		if err := rows.Scan(&r.At, &docType, &gross, &discount, &tax, &raw); err != nil {
			return nil, err
		}
		sign := 1.0
		if strings.ToLower(docType) == "credit_note" {
			sign = -1.0
		}
		r.Gross = round2(gross * sign)
		r.Discount = round2(discount * sign)
		r.Tax = round2(tax * sign)
		r.Net = round2((gross - discount) * sign)
		r.TxCount = 1
		r.Breakdown = flattenBreakdownArray(raw)
		r.Sign = sign
		out = append(out, r)
	}
	return out, rows.Err()
}

func flattenBreakdownArray(raw []byte) []byte {
	// raw may be a jsonb_agg of arrays (array of tax_breakdown arrays) or null.
	if len(raw) == 0 || string(raw) == "null" {
		return []byte("[]")
	}
	// If it looks like [[...],[...]] flatten one level.
	s := strings.TrimSpace(string(raw))
	if strings.HasPrefix(s, "[[") {
		// naive flatten: remove outer [ and inner ] boundaries
		// Better: parse generically.
		var nested []json.RawMessage
		if err := json.Unmarshal(raw, &nested); err == nil {
			flat := make([]json.RawMessage, 0, len(nested))
			for _, item := range nested {
				itemStr := strings.TrimSpace(string(item))
				if strings.HasPrefix(itemStr, "[") {
					var inner []json.RawMessage
					if err := json.Unmarshal(item, &inner); err == nil {
						flat = append(flat, inner...)
						continue
					}
				}
				if itemStr != "" && itemStr != "null" && itemStr != "[]" {
					flat = append(flat, item)
				}
			}
			b, err := json.Marshal(flat)
			if err == nil {
				return b
			}
		}
	}
	return raw
}

func loadPOSPaymentRows(ctx context.Context, pool *pgxpool.Pool, orgID int32, from, to time.Time, storeID int32) ([]paymentRow, error) {
	rows, err := pool.Query(ctx, `
		SELECT COALESCE(pp.payment_method,'unknown'), COALESCE(pp.amount,0)::float8
		FROM pos_payments pp
		JOIN pos_transactions pt ON pt.id = pp.transaction_id
		JOIN stores s ON s.id = pt.store_id
		WHERE s.organization_id = $1
		  AND COALESCE(pt.status,'') = 'completed'
		  AND pt.voided_at IS NULL
		  AND LOWER(COALESCE(pt.transaction_type,'')) NOT IN ('void','return','refund')
		  AND COALESCE(pp.status,'completed') NOT IN ('failed','voided','refunded')
		  AND pt.transaction_date >= $2
		  AND pt.transaction_date <= $3
		  AND ($4::int = 0 OR pt.store_id = $4::int)`,
		orgID, from, to, storeID)
	if err != nil {
		return nil, fmt.Errorf("load pos payment rows: %w", err)
	}
	defer rows.Close()
	out := []paymentRow{}
	for rows.Next() {
		var r paymentRow
		if err := rows.Scan(&r.Method, &r.Amount); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func loadInvoicePaymentRows(ctx context.Context, pool *pgxpool.Pool, orgID int32, from, to time.Time, storeID int32) ([]paymentRow, error) {
	fromDate := from.Format("2006-01-02")
	toDate := to.Format("2006-01-02")
	rows, err := pool.Query(ctx, `
		SELECT COALESCE(ip.payment_method,'unknown'), COALESCE(ip.amount,0)::float8
		FROM invoice_payments ip
		JOIN invoices i ON i.id = ip.invoice_id
		WHERE i.organization_id = $1
		  AND i.invoice_status NOT IN ('draft','cancelled')
		  AND i.invoice_type IN ('standard','debit_note')
		  AND i.invoice_date >= $2::date
		  AND i.invoice_date <= $3::date
		  AND ($4::int = 0 OR i.store_id = $4::int)`,
		orgID, fromDate, toDate, storeID)
	if err != nil {
		// invoice_payments table may vary; degrade gracefully
		return []paymentRow{}, nil
	}
	defer rows.Close()
	out := []paymentRow{}
	for rows.Next() {
		var r paymentRow
		if err := rows.Scan(&r.Method, &r.Amount); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func reportLocation(org *ComplianceOrgContext) *time.Location {
	if org != nil {
		switch strings.ToUpper(strings.TrimSpace(org.CountryCode)) {
		case "PK":
			if loc, err := time.LoadLocation("Asia/Karachi"); err == nil {
				return loc
			}
		case "SA":
			if loc, err := time.LoadLocation("Asia/Riyadh"); err == nil {
				return loc
			}
		}
	}
	return time.UTC
}

func GetSalesSummaryReport(ctx context.Context, pool *pgxpool.Pool, filter SalesSummaryFilter) (*SalesSummaryReport, error) {
	if pool == nil {
		return nil, fmt.Errorf("%w: tenant database unavailable", ErrBusinessReportValidation)
	}
	if err := filter.Validate(); err != nil {
		return nil, err
	}
	org, err := LoadComplianceOrgContext(ctx, pool, filter.OrganizationID)
	if err != nil {
		return nil, err
	}
	loc := reportLocation(org)
	now := time.Now().UTC()
	from, to := normalizePeriodDatesIn(now, filter.Period, filter.DateFrom, filter.DateTo, loc)

	rows, err := collectSalesRows(ctx, pool, filter.OrganizationID, from, to, filter.StoreID)
	if err != nil {
		return nil, err
	}
	payRows, err := collectPaymentRows(ctx, pool, filter.OrganizationID, from, to, filter.StoreID)
	if err != nil {
		return nil, err
	}

	gross, discount, net, tax, count := aggregateSalesRows(rows)
	avg := 0.0
	if count > 0 {
		avg = round2(net / float64(count))
	}

	// prior period delta
	prevFrom, prevTo := previousPeriod(from, to)
	prevRows, err := collectSalesRows(ctx, pool, filter.OrganizationID, prevFrom, prevTo, filter.StoreID)
	if err != nil {
		return nil, err
	}
	_, _, prevNet, _, _ := aggregateSalesRows(prevRows)

	report := &SalesSummaryReport{
		Period:       string(filter.Period),
		DateFrom:     from.Format("2006-01-02"), // tenant-local calendar date
		DateTo:       to.Format("2006-01-02"),
		StoreID:      filter.StoreID,
		CurrencyCode: complianceCurrency(org),
		KPIs: SalesSummaryKPIs{
			GrossSales:          gross,
			DiscountTotal:       discount,
			NetSales:            net,
			TaxTotal:            tax,
			GrandTotal:          round2(net + tax),
			TransactionCount:    count,
			AverageBasket:       avg,
			PriorPeriodDeltaPct: computeDeltaPct(net, prevNet),
		},
		TaxComponents:          aggregateTaxComponents(rows),
		PaymentMethodBreakdown: aggregatePayments(payRows),
		Series:                 buildSeries(rows, from, to, filter.Period),
	}
	return report, nil
}

func collectSalesRows(ctx context.Context, pool *pgxpool.Pool, orgID int32, from, to time.Time, storeID int32) ([]salesRow, error) {
	posRows, err := loadPOSSalesRows(ctx, pool, orgID, from, to, storeID)
	if err != nil {
		return nil, err
	}
	retRows, err := loadPOSSalesReturnRows(ctx, pool, orgID, from, to, storeID)
	if err != nil {
		return nil, err
	}
	invRows, err := loadInvoiceSalesRows(ctx, pool, orgID, from, to, storeID)
	if err != nil {
		return nil, err
	}
	all := make([]salesRow, 0, len(posRows)+len(retRows)+len(invRows))
	all = append(all, posRows...)
	all = append(all, retRows...)
	all = append(all, invRows...)
	sort.Slice(all, func(i, j int) bool { return all[i].At.Before(all[j].At) })
	return all, nil
}

func collectPaymentRows(ctx context.Context, pool *pgxpool.Pool, orgID int32, from, to time.Time, storeID int32) ([]paymentRow, error) {
	pos, err := loadPOSPaymentRows(ctx, pool, orgID, from, to, storeID)
	if err != nil {
		return nil, err
	}
	inv, err := loadInvoicePaymentRows(ctx, pool, orgID, from, to, storeID)
	if err != nil {
		return nil, err
	}
	out := make([]paymentRow, 0, len(pos)+len(inv))
	out = append(out, pos...)
	out = append(out, inv...)
	return out, nil
}
