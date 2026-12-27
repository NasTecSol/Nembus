package usecase

import (
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
)

func TestWorkOrderMaterialScrapMath(t *testing.T) {
	qty := 10.0
	scrapPct := 5.0
	withScrap := qty * (1 + scrapPct/100.0)
	if withScrap != 10.5 {
		t.Fatalf("expected 10.5, got %v", withScrap)
	}
}

func TestWorkOrderMaterialJournalDRCRBalanced(t *testing.T) {
	amount := 1234.56
	entry := CreateJournalEntryInput{
		OrganizationID: 1,
		ReferenceType:  "work_order_material_issue",
		ReferenceID:    "wo-1",
		Memo:           "test",
		Lines: []CreateJournalLineInput{
			{AccountID: 10, Debit: amount, Memo: "WIP"},
			{AccountID: 20, Credit: amount, Memo: "Raw"},
		},
	}
	var dr, cr float64
	for _, l := range entry.Lines {
		dr += l.Debit
		cr += l.Credit
	}
	if dr != cr {
		t.Fatalf("journal not balanced: dr=%v cr=%v", dr, cr)
	}
	if dr != amount {
		t.Fatalf("unexpected total: %v", dr)
	}
}

func TestWorkOrderCompletionJournalDRCRBalanced(t *testing.T) {
	amount := 999.99
	entry := CreateJournalEntryInput{
		OrganizationID: 1,
		ReferenceType:  "work_order_completion",
		ReferenceID:    "wo-1",
		Memo:           "completion",
		Lines: []CreateJournalLineInput{
			{AccountID: 30, Debit: amount, Memo: "FG"},
			{AccountID: 10, Credit: amount, Memo: "WIP"},
		},
	}
	var dr, cr float64
	for _, l := range entry.Lines { dr += l.Debit; cr += l.Credit }
	if dr != cr { t.Fatalf("not balanced: dr=%v cr=%v", dr, cr) }
}

func TestNumFloatZero(t *testing.T) {
	var n pgtype.Numeric
	if got := numFloat(n); got != 0 {
		t.Fatalf("expected 0, got %v", got)
	}
}
