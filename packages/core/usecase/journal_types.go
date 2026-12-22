package usecase

import (
	"fmt"
	"math"

	"github.com/jackc/pgx/v5/pgtype"
)

type CreateJournalLineInput struct {
	AccountID    int32   `json:"account_id"`
	CostCenterID *int32  `json:"cost_center_id"`
	Debit        float64 `json:"debit"`
	Credit       float64 `json:"credit"`
	Memo         string  `json:"memo"`
}

type CreateJournalEntryInput struct {
	OrganizationID int32                    `json:"organization_id"`
	EntryNumber    string                   `json:"entry_number"`
	PostingDate    string                   `json:"posting_date"`
	ReferenceType  string                   `json:"reference_type"`
	ReferenceID    string                   `json:"reference_id"`
	Memo           string                   `json:"memo"`
	Lines          []CreateJournalLineInput `json:"lines"`
}

type JournalLineOutput struct {
	ID           int64   `json:"id"`
	JournalID    int64   `json:"journal_id"`
	AccountID    int32   `json:"account_id"`
	AccountCode  string  `json:"account_code"`
	AccountName  string  `json:"account_name"`
	AccountType  string  `json:"account_type"`
	CostCenterID *int32  `json:"cost_center_id"`
	Debit        float64 `json:"debit"`
	Credit       float64 `json:"credit"`
	Memo         string  `json:"memo"`
}

type JournalEntryOutput struct {
	ID             int64               `json:"id"`
	OrganizationID int32               `json:"organization_id"`
	EntryNumber    string              `json:"entry_number"`
	PostingDate    string              `json:"posting_date"`
	ReferenceType  string              `json:"reference_type"`
	ReferenceID    string              `json:"reference_id"`
	Memo           string              `json:"memo"`
	CreatedAt      string              `json:"created_at"`
	TotalDebit     float64             `json:"total_debit"`
	TotalCredit    float64             `json:"total_credit"`
	Lines          []JournalLineOutput `json:"lines"`
}

type ShiftCloseJournalInput struct {
	OrganizationID int32   `json:"organization_id"`
	ShiftID        string  `json:"shift_id"`
	StoreID        *int32  `json:"store_id"`
	PostingDate    string  `json:"posting_date"`
	CashTotal      float64 `json:"cash_total"`
	CardTotal      float64 `json:"card_total"`
	NetSales       float64 `json:"net_sales"`
	VATTotal       float64 `json:"vat_total"`
	Memo           string  `json:"memo"`
}

type TrialBalanceRow struct {
	AccountID       int32   `json:"account_id"`
	AccountCode     string  `json:"account_code"`
	AccountName     string  `json:"account_name"`
	AccountType     string  `json:"account_type"`
	ParentAccountID *int32  `json:"parent_account_id"`
	IsActive        bool    `json:"is_active"`
	TotalDebit      float64 `json:"total_debit"`
	TotalCredit     float64 `json:"total_credit"`
	NetBalance      float64 `json:"net_balance"`
}

type TrialBalanceOutput struct {
	OrganizationID   int32             `json:"organization_id"`
	DateFrom         string            `json:"date_from"`
	DateTo           string            `json:"date_to"`
	Rows             []TrialBalanceRow `json:"rows"`
	GrandTotalDebit  float64           `json:"grand_total_debit"`
	GrandTotalCredit float64           `json:"grand_total_credit"`
	IsBalanced       bool              `json:"is_balanced"`
}

func amountToCents(v float64) (int64, error) {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return 0, fmt.Errorf("invalid amount: %v", v)
	}
	if v < 0 {
		return 0, fmt.Errorf("negative amount not allowed: %.2f", v)
	}
	return int64(math.Round(v * 100)), nil
}

func floatToNumeric(v float64) pgtype.Numeric {
	var n pgtype.Numeric
	_ = n.Scan(fmt.Sprintf("%.2f", v))
	return n
}

func journalNumericToFloat(n pgtype.Numeric) float64 {
	f, err := n.Float64Value()
	if err != nil || !f.Valid {
		return 0
	}
	return f.Float64
}

// ValidateJournalLines enforces SAP FI-GL double-entry rules in exact integer cents.
func ValidateJournalLines(lines []CreateJournalLineInput) (int64, int64, error) {
	if len(lines) < 2 {
		return 0, 0, fmt.Errorf("journal entry requires at least 2 lines")
	}
	var totalDebit, totalCredit int64
	for i, line := range lines {
		if line.AccountID <= 0 {
			return 0, 0, fmt.Errorf("line %d: valid account_id is required", i+1)
		}
		d, err := amountToCents(line.Debit)
		if err != nil {
			return 0, 0, fmt.Errorf("line %d debit: %w", i+1, err)
		}
		c, err := amountToCents(line.Credit)
		if err != nil {
			return 0, 0, fmt.Errorf("line %d credit: %w", i+1, err)
		}
		if d > 0 && c > 0 {
			return 0, 0, fmt.Errorf("line %d: cannot have both debit and credit", i+1)
		}
		if d == 0 && c == 0 {
			return 0, 0, fmt.Errorf("line %d: must have either debit or credit", i+1)
		}
		totalDebit += d
		totalCredit += c
	}
	if totalDebit == 0 || totalDebit != totalCredit {
		return 0, 0, fmt.Errorf("journal entry must balance (debit=%.2f credit=%.2f)", float64(totalDebit)/100, float64(totalCredit)/100)
	}
	return totalDebit, totalCredit, nil
}

// BuildShiftCloseLines maps POS shift close totals into balanced GL journal lines.
func BuildShiftCloseLines(mappings map[string]int32, cashTotal, cardTotal, netSales, vatTotal float64) ([]CreateJournalLineInput, error) {
	type spec struct {
		key     string
		amount  float64
		isDebit bool
		memo    string
	}
	specs := []spec{
		{key: "cash", amount: cashTotal, isDebit: true, memo: "POS shift cash tender"},
		{key: "card_clearing", amount: cardTotal, isDebit: true, memo: "POS shift card clearing"},
		{key: "sales_revenue", amount: netSales, isDebit: false, memo: "POS shift net sales revenue"},
		{key: "vat_payable", amount: vatTotal, isDebit: false, memo: "POS shift output VAT"},
	}

	var lines []CreateJournalLineInput
	for _, s := range specs {
		cents, err := amountToCents(s.amount)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", s.key, err)
		}
		if cents == 0 {
			continue
		}
		accID := mappings[s.key]
		if accID <= 0 {
			return nil, fmt.Errorf("missing GL mapping for %q", s.key)
		}
		line := CreateJournalLineInput{AccountID: accID, Memo: s.memo}
		if s.isDebit {
			line.Debit = s.amount
		} else {
			line.Credit = s.amount
		}
		lines = append(lines, line)
	}
	if _, _, err := ValidateJournalLines(lines); err != nil {
		return nil, err
	}
	return lines, nil
}
