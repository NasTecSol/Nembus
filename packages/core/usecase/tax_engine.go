package usecase

import (
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strings"
)

// TaxComponentInput describes one tax component in a stacked tax group.
// Rate is a percentage (e.g. 18.0 for 18%). Parallel-only base means every
// component computes against the net line base regardless of sequence.
type TaxComponentInput struct {
	Code        string  `json:"code"`
	Name        string  `json:"name"`
	RatePercent float64 `json:"rate_percent"`
	Sequence    int     `json:"sequence"`
	IsInclusive bool    `json:"is_inclusive"`
	// AppliesOn is accepted for forward-compatibility; Phase 1 locked rule is
	// "base" (parallel). "base_plus_previous" is computed but callers should
	// only use "base" for statutory SA/PK stacks.
	AppliesOn string `json:"applies_on,omitempty"` // "base" (default) | "base_plus_previous"
	// GLRoleKey identifies the liability/receivable account role for this component
	// (e.g. "vat_payable", "further_tax_payable", "wht_payable").
	GLRoleKey      string `json:"gl_role_key,omitempty"`
	ComplianceCode string `json:"compliance_code,omitempty"`
}

// TaxComponentResult is the computed amount for one component.
type TaxComponentResult struct {
	Code           string  `json:"code"`
	Name           string  `json:"name"`
	RatePercent    float64 `json:"rate_percent"`
	AppliesOn      string  `json:"applies_on"`
	GLRoleKey      string  `json:"gl_role_key,omitempty"`
	ComplianceCode string  `json:"compliance_code,omitempty"`
	TaxAmount      float64 `json:"tax_amount"`       // signed positive for output tax
	TaxAmountCents int64   `json:"tax_amount_cents"` // exact integer cents
	Sequence       int     `json:"sequence"`
}

// TaxBreakdownLine is the immutable per-line tax breakdown persisted as JSONB.
type TaxBreakdownLine struct {
	TaxCategoryCode string               `json:"tax_category_code,omitempty"`
	IsInclusive     bool                 `json:"is_inclusive"`
	NetBase         float64              `json:"net_base"`
	NetBaseCents    int64                `json:"net_base_cents"`
	GrossAmount     float64              `json:"gross_amount"`
	GrossCents      int64                `json:"gross_cents"`
	TotalTax        float64              `json:"total_tax"`
	TotalTaxCents   int64                `json:"total_tax_cents"`
	Components      []TaxComponentResult `json:"components"`
	// WHT is additive (computed on invoice/line total, not part of gross/net split).
	WHT *TaxComponentResult `json:"wht,omitempty"`
}

// Cents converts a currency amount to integer cents with deterministic rounding.
func Cents(v float64) int64 {
	// Round half-up style via math.Round; amounts are expected non-negative for tax.
	return int64(math.Round(v * 100))
}

// CentsToFloat converts integer cents to a 2-decimal float.
func CentsToFloat(c int64) float64 { return float64(c) / 100.0 }

func round2(v float64) float64 { return math.Round(v*100) / 100 }

// ValidateRate ensures a rate is sane.
func ValidateRate(rate float64) error {
	if math.IsNaN(rate) || math.IsInf(rate, 0) || rate < 0 || rate > 10000 {
		return fmt.Errorf("invalid tax rate: %v", rate)
	}
	return nil
}

// CalculateLineTax computes a parallel-stacked tax breakdown for a single line.
//
// Locked Phase 1 rules:
//   - Parallel-only base: every component computes on net line base (applies_on="base").
//   - Exclusive: net is given; tax = net * rate/100; gross = net + totalTax.
//   - Inclusive: gross is given; net is back-calculated from sum of inclusive rates;
//     each component is computed on net then penny remainder is reconciled so
//     net + sum(componentTax) == gross (deterministic, remainder to largest-rate component).
//   - WHT is NOT handled here (use CalculateWHT, additive on total).
func CalculateLineTax(netOrGross float64, isInclusive bool, taxCategoryCode string, components []TaxComponentInput) (*TaxBreakdownLine, error) {
	if math.IsNaN(netOrGross) || math.IsInf(netOrGross, 0) || netOrGross < 0 {
		return nil, fmt.Errorf("invalid line amount: %v", netOrGross)
	}
	// Normalize and validate components.
	norm := make([]TaxComponentInput, 0, len(components))
	for _, c := range components {
		if err := ValidateRate(c.RatePercent); err != nil {
			return nil, fmt.Errorf("component %q: %w", c.Code, err)
		}
		cc := c
		cc.AppliesOn = strings.TrimSpace(strings.ToLower(cc.AppliesOn))
		if cc.AppliesOn == "" {
			cc.AppliesOn = "base"
		}
		if cc.AppliesOn != "base" && cc.AppliesOn != "base_plus_previous" {
			return nil, fmt.Errorf("component %q: invalid applies_on %q", c.Code, c.AppliesOn)
		}
		norm = append(norm, cc)
	}
	sort.SliceStable(norm, func(i, j int) bool {
		if norm[i].Sequence != norm[j].Sequence {
			return norm[i].Sequence < norm[j].Sequence
		}
		return norm[i].Code < norm[j].Code
	})

	// Sum rates for inclusive back-calculation (only base-applicable components).
	var sumRate float64
	for _, c := range norm {
		if c.AppliesOn == "base" {
			sumRate += c.RatePercent
		} else {
			// base_plus_previous is rare; for inclusive back-calc we approximate by
			// summing rates only for base components (Phase 1 stacks are parallel/base).
			sumRate += c.RatePercent
		}
	}

	var netCents, grossCents int64
	if isInclusive {
		grossCents = Cents(netOrGross)
		if sumRate == 0 {
			netCents = grossCents
		} else {
			// net = gross / (1 + sumRate/100)
			netCents = int64(math.Round(float64(grossCents) * 10000 / (10000 + sumRate*100)))
		}
	} else {
		netCents = Cents(netOrGross)
		// gross computed after component taxes
	}

	results := make([]TaxComponentResult, 0, len(norm))
	var totalTaxCents int64
	// For base_plus_previous support (defensive), track running base.
	runningBaseCents := netCents
	for _, c := range norm {
		baseCents := netCents
		if c.AppliesOn == "base_plus_previous" {
			baseCents = runningBaseCents
		}
		// tax = base * rate/100, in cents
		taxCents := int64(math.Round(float64(baseCents) * c.RatePercent / 100.0))
		res := TaxComponentResult{
			Code:           c.Code,
			Name:           c.Name,
			RatePercent:    c.RatePercent,
			AppliesOn:      c.AppliesOn,
			GLRoleKey:      strings.TrimSpace(c.GLRoleKey),
			ComplianceCode: strings.TrimSpace(c.ComplianceCode),
			TaxAmountCents: taxCents,
			TaxAmount:      CentsToFloat(taxCents),
			Sequence:       c.Sequence,
		}
		results = append(results, res)
		totalTaxCents += taxCents
		if c.AppliesOn == "base_plus_previous" {
			runningBaseCents += taxCents
		}
	}

	if isInclusive {
		// Deterministic penny-remainder reconciliation: net + sum(tax) must equal gross.
		wantTotalTax := grossCents - netCents
		diff := wantTotalTax - totalTaxCents
		if diff != 0 && len(results) > 0 {
			// Assign remainder to the largest-rate component (deterministic tie: first max).
			idx := 0
			for i := 1; i < len(results); i++ {
				if results[i].RatePercent > results[idx].RatePercent ||
					(results[i].RatePercent == results[idx].RatePercent && results[i].Sequence < results[idx].Sequence) {
					idx = i
				}
			}
			results[idx].TaxAmountCents += diff
			results[idx].TaxAmount = CentsToFloat(results[idx].TaxAmountCents)
			totalTaxCents += diff
		}
		// Recompute net from reconciled totals to keep invariant exact.
		netCents = grossCents - totalTaxCents
	} else {
		grossCents = netCents + totalTaxCents
	}

	return &TaxBreakdownLine{
		TaxCategoryCode: strings.TrimSpace(taxCategoryCode),
		IsInclusive:     isInclusive,
		NetBase:         CentsToFloat(netCents),
		NetBaseCents:    netCents,
		GrossAmount:     CentsToFloat(grossCents),
		GrossCents:      grossCents,
		TotalTax:        CentsToFloat(totalTaxCents),
		TotalTaxCents:   totalTaxCents,
		Components:      results,
	}, nil
}

// CalculateWHT computes additive withholding tax on an invoice/total base.
// WHT does NOT change the line gross; it is posted to a dedicated WHT GL role key
// and settled manually at payment time (Phase 1 locked rule).
func CalculateWHT(baseAmount float64, ratePercent float64, code, name, glRoleKey string) (*TaxComponentResult, error) {
	if err := ValidateRate(ratePercent); err != nil {
		return nil, fmt.Errorf("wht %q: %w", code, err)
	}
	if math.IsNaN(baseAmount) || math.IsInf(baseAmount, 0) || baseAmount < 0 {
		return nil, fmt.Errorf("invalid WHT base amount: %v", baseAmount)
	}
	cents := int64(math.Round(float64(Cents(baseAmount)) * ratePercent / 100.0))
	return &TaxComponentResult{
		Code:           strings.TrimSpace(code),
		Name:           strings.TrimSpace(name),
		RatePercent:    ratePercent,
		AppliesOn:      "base",
		GLRoleKey:      strings.TrimSpace(glRoleKey),
		TaxAmountCents: cents,
		TaxAmount:      CentsToFloat(cents),
		Sequence:       999,
	}, nil
}

// MarshalTaxBreakdown serializes a breakdown for immutable JSONB persistence.
func MarshalTaxBreakdown(b *TaxBreakdownLine) (json.RawMessage, error) {
	if b == nil {
		return json.RawMessage("[]"), nil
	}
	raw, err := json.Marshal(b)
	if err != nil {
		return nil, fmt.Errorf("marshal tax_breakdown: %w", err)
	}
	return raw, nil
}

// UnmarshalTaxBreakdown parses a persisted breakdown.
func UnmarshalTaxBreakdown(raw []byte) (*TaxBreakdownLine, error) {
	if len(raw) == 0 || string(raw) == "null" || string(raw) == "[]" || string(raw) == "{}" {
		return nil, nil
	}
	var b TaxBreakdownLine
	if err := json.Unmarshal(raw, &b); err != nil {
		return nil, fmt.Errorf("unmarshal tax_breakdown: %w", err)
	}
	return &b, nil
}

// RoleAmount is a single debit or credit amount tagged with a semantic role key.
type RoleAmount struct {
	RoleKey string
	Amount  float64 // positive
	Memo    string
}

// ResolveRoleAccount resolves a semantic system_role_key to a chart_of_accounts ID.
// Resolution is strict: missing or zero mapping is an error.
func ResolveRoleAccount(roleToAccount map[string]int32, roleKey string) (int32, error) {
	roleKey = strings.TrimSpace(roleKey)
	if roleKey == "" {
		return 0, fmt.Errorf("empty system_role_key")
	}
	id := roleToAccount[roleKey]
	if id <= 0 {
		return 0, fmt.Errorf("missing GL account mapping for system_role_key %q", roleKey)
	}
	return id, nil
}

// BuildBalancedJournalFromRoleAmounts builds balanced journal lines from semantic role-key amounts.
// It aggregates amounts by (accountID, side, memo) is NOT done to preserve per-component audit lines;
// instead it aggregates by (accountID, side) only when memo is identical to keep lines deterministic.
// Returns error if any role key is unresolved or the result is unbalanced.
func BuildBalancedJournalFromRoleAmounts(roleToAccount map[string]int32, debits []RoleAmount, credits []RoleAmount) ([]CreateJournalLineInput, error) {
	lines := make([]CreateJournalLineInput, 0, len(debits)+len(credits))
	add := func(sideDebit bool, items []RoleAmount) error {
		for _, it := range items {
			cents, err := amountToCents(it.Amount)
			if err != nil {
				return fmt.Errorf("%s: %w", it.RoleKey, err)
			}
			if cents == 0 {
				continue
			}
			accID, err := ResolveRoleAccount(roleToAccount, it.RoleKey)
			if err != nil {
				return err
			}
			line := CreateJournalLineInput{AccountID: accID, Memo: strings.TrimSpace(it.Memo)}
			if sideDebit {
				line.Debit = round2(it.Amount)
			} else {
				line.Credit = round2(it.Amount)
			}
			lines = append(lines, line)
		}
		return nil
	}
	if err := add(true, debits); err != nil {
		return nil, err
	}
	if err := add(false, credits); err != nil {
		return nil, err
	}
	if _, _, err := ValidateJournalLines(lines); err != nil {
		return nil, err
	}
	return lines, nil
}

// AggregateTaxComponentsByRole sums component tax cents by GL role key.
// Components without a GLRoleKey are rejected (strict role-key resolution).
func AggregateTaxComponentsByRole(breakdowns []*TaxBreakdownLine) (map[string]int64, error) {
	totals := map[string]int64{}
	for _, b := range breakdowns {
		if b == nil {
			continue
		}
		for _, c := range b.Components {
			if c.TaxAmountCents == 0 {
				continue
			}
			role := strings.TrimSpace(c.GLRoleKey)
			if role == "" {
				return nil, fmt.Errorf("tax component %q missing gl_role_key", c.Code)
			}
			totals[role] += c.TaxAmountCents
		}
		if b.WHT != nil && b.WHT.TaxAmountCents != 0 {
			role := strings.TrimSpace(b.WHT.GLRoleKey)
			if role == "" {
				return nil, fmt.Errorf("wht component %q missing gl_role_key", b.WHT.Code)
			}
			// WHT is tracked separately; caller decides posting side. We still aggregate.
			totals[role] += b.WHT.TaxAmountCents
		}
	}
	return totals, nil
}

// BuildSalesTaxJournalLines builds a balanced sales/invoice journal entry:
//
//	DR  receivableRole (gross)          = net + total output tax
//	CR  revenueRole    (net)            = net base
//	CR  <tax role>     (per component)  = component tax (separate line per role)
//
// taxComponentsByRole is a map of system_role_key -> amount (positive) for output taxes.
// This enforces strict role-key resolution and DR==CR in integer cents.
func BuildSalesTaxJournalLines(roleToAccount map[string]int32, receivableRole, revenueRole string, netAmount float64, taxComponentsByRole map[string]int64, memo string) ([]CreateJournalLineInput, error) {
	netCents, err := amountToCents(netAmount)
	if err != nil {
		return nil, fmt.Errorf("net amount: %w", err)
	}
	if netCents == 0 && len(taxComponentsByRole) == 0 {
		return nil, fmt.Errorf("sales journal requires non-zero net or tax")
	}
	// Deterministic order for tax roles.
	taxRoles := make([]string, 0, len(taxComponentsByRole))
	var totalTaxCents int64
	for role, cents := range taxComponentsByRole {
		if cents == 0 {
			continue
		}
		if cents < 0 {
			return nil, fmt.Errorf("negative tax amount for role %q", role)
		}
		taxRoles = append(taxRoles, role)
		totalTaxCents += cents
	}
	sort.Strings(taxRoles)

	grossCents := netCents + totalTaxCents
	debits := []RoleAmount{{RoleKey: receivableRole, Amount: CentsToFloat(grossCents), Memo: memo}}
	credits := []RoleAmount{}
	if netCents > 0 {
		credits = append(credits, RoleAmount{RoleKey: revenueRole, Amount: CentsToFloat(netCents), Memo: memo})
	}
	for _, role := range taxRoles {
		credits = append(credits, RoleAmount{RoleKey: role, Amount: CentsToFloat(taxComponentsByRole[role]), Memo: fmt.Sprintf("%s (%s)", memo, role)})
	}
	return BuildBalancedJournalFromRoleAmounts(roleToAccount, debits, credits)
}

// BuildPurchaseTaxJournalLines builds a balanced purchase/bill journal entry:
//
//	DR  expenseOrInventoryRole (net)    = net base
//	DR  <tax role> (per component)      = recoverable/input tax component
//	CR  payableRole (gross)             = net + total input tax
//
// For additive WHT on AP (supplier withholding), pass whtRole+whtCents as a separate
// credit component (reduces AP) and do NOT include it in taxComponentsByRole; instead
// use BuildPurchaseTaxJournalLinesWithWHT.
func BuildPurchaseTaxJournalLines(roleToAccount map[string]int32, payableRole, expenseRole string, netAmount float64, taxComponentsByRole map[string]int64, memo string) ([]CreateJournalLineInput, error) {
	netCents, err := amountToCents(netAmount)
	if err != nil {
		return nil, fmt.Errorf("net amount: %w", err)
	}
	taxRoles := make([]string, 0, len(taxComponentsByRole))
	var totalTaxCents int64
	for role, cents := range taxComponentsByRole {
		if cents == 0 {
			continue
		}
		if cents < 0 {
			return nil, fmt.Errorf("negative tax amount for role %q", role)
		}
		taxRoles = append(taxRoles, role)
		totalTaxCents += cents
	}
	sort.Strings(taxRoles)

	grossCents := netCents + totalTaxCents
	debits := []RoleAmount{}
	if netCents > 0 {
		debits = append(debits, RoleAmount{RoleKey: expenseRole, Amount: CentsToFloat(netCents), Memo: memo})
	}
	for _, role := range taxRoles {
		debits = append(debits, RoleAmount{RoleKey: role, Amount: CentsToFloat(taxComponentsByRole[role]), Memo: fmt.Sprintf("%s (%s)", memo, role)})
	}
	credits := []RoleAmount{{RoleKey: payableRole, Amount: CentsToFloat(grossCents), Memo: memo}}
	return BuildBalancedJournalFromRoleAmounts(roleToAccount, debits, credits)
}

// BuildPurchaseTaxJournalLinesWithWHT builds a purchase journal where WHT is additive
// withholding on the invoice total (reduces payable, credits WHT payable):
//
//	DR  expense/inventory (net)
//	DR  input tax components (recoverable, e.g. VAT input) [optional]
//	CR  accounts_payable (gross - wht)
//	CR  wht_payable (wht)
//
// gross = net + inputTax; payable = gross - wht; DR == CR enforced.
func BuildPurchaseTaxJournalLinesWithWHT(roleToAccount map[string]int32, payableRole, expenseRole, whtPayableRole string, netAmount float64, inputTaxByRole map[string]int64, whtCents int64, memo string) ([]CreateJournalLineInput, error) {
	netCents, err := amountToCents(netAmount)
	if err != nil {
		return nil, fmt.Errorf("net amount: %w", err)
	}
	if whtCents < 0 {
		return nil, fmt.Errorf("negative wht amount")
	}
	taxRoles := make([]string, 0, len(inputTaxByRole))
	var totalInputTax int64
	for role, cents := range inputTaxByRole {
		if cents == 0 {
			continue
		}
		if cents < 0 {
			return nil, fmt.Errorf("negative tax amount for role %q", role)
		}
		taxRoles = append(taxRoles, role)
		totalInputTax += cents
	}
	sort.Strings(taxRoles)

	gross := netCents + totalInputTax
	if whtCents > gross {
		return nil, fmt.Errorf("wht exceeds gross invoice amount")
	}
	payable := gross - whtCents

	debits := []RoleAmount{}
	if netCents > 0 {
		debits = append(debits, RoleAmount{RoleKey: expenseRole, Amount: CentsToFloat(netCents), Memo: memo})
	}
	for _, role := range taxRoles {
		debits = append(debits, RoleAmount{RoleKey: role, Amount: CentsToFloat(inputTaxByRole[role]), Memo: fmt.Sprintf("%s (%s)", memo, role)})
	}
	credits := []RoleAmount{}
	if payable > 0 {
		credits = append(credits, RoleAmount{RoleKey: payableRole, Amount: CentsToFloat(payable), Memo: memo})
	}
	if whtCents > 0 {
		credits = append(credits, RoleAmount{RoleKey: whtPayableRole, Amount: CentsToFloat(whtCents), Memo: fmt.Sprintf("%s (wht)", memo)})
	}
	return BuildBalancedJournalFromRoleAmounts(roleToAccount, debits, credits)
}
