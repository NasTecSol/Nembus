package printing

import (
	"bytes"
	"runtime"
	"strings"
	"testing"
	"unicode/utf8"
)

func TestBuildReceipt_StandardSales(t *testing.T) {
	tmpl := ReceiptTemplate{
		Header: OrgHeader{Name: "Test Store"},
	}
	data := ReceiptData{
		ReceiptNumber: "INV-1001",
		Cashier:       "John",
		Items: []LineItem{
			{Name: "Item 1", Qty: 2, Price: 10.0},
		},
		Paid: 20.0,
	}

	out := BuildReceipt(tmpl, data)
	if len(out) == 0 {
		t.Fatal("expected non-empty byte slice for standard receipt")
	}

	strOut := string(out)
	if !strings.Contains(strOut, "Item") || !strings.Contains(strOut, "Qty") {
		t.Errorf("expected standard receipt header columns 'Item' and 'Qty'")
	}
}

func TestBuildReceipt_ZReportSummary(t *testing.T) {
	tmpl := ReceiptTemplate{
		Header: OrgHeader{Name: "Test Store"},
	}
	data := ReceiptData{
		Type:              "Z-REPORT",
		ReceiptNumber:     "SESS-99",
		Cashier:           "Alice",
		OpeningBalance:    100.0,
		TotalSales:        550.0,
		ExpectedBalance:   650.0,
		ClosingBalance:    650.0,
		Variance:          0.0,
		TotalTransactions: 12,
		CashSales:         300.0,
		CardSales:         250.0,
	}

	out := BuildReceipt(tmpl, data)
	if len(out) == 0 {
		t.Fatal("expected non-empty byte slice for Z-Report")
	}

	strOut := string(out)
	if !strings.Contains(strOut, "Z-REPORT SUMMARY") {
		t.Errorf("expected 'Z-REPORT SUMMARY' in output")
	}
	if !strings.Contains(strOut, "FINANCIAL SUMMARY") {
		t.Errorf("expected 'FINANCIAL SUMMARY' section")
	}
	if !strings.Contains(strOut, "SALES BREAKDOWN") {
		t.Errorf("expected 'SALES BREAKDOWN' section")
	}
}

func TestBuildReceipt_ArabicRasterAndRunePadding(t *testing.T) {
	padded := PadRight("قهوة عربية مختصة بالحليب", 24)
	if !utf8.ValidString(padded) {
		t.Fatalf("expected valid UTF-8 after PadRight, got invalid sequence")
	}

	tmpl := ReceiptTemplate{
		Header: OrgHeader{Name: "مستودع الرياض"},
		Footer: OrgFooter{ThankYou: "شكراً لزيارتكم"},
	}
	data := ReceiptData{
		ReceiptNumber: "INV-2002",
		Cashier:       "أحمد",
		Terminal:      "T-01",
		Items: []LineItem{
			{Name: "قهوة عربية", Qty: 2, Price: 15.0},
		},
		Paid:     30.0,
		Currency: "SAR",
	}

	out := BuildReceipt(tmpl, data)
	if len(out) == 0 {
		t.Fatal("expected non-empty receipt")
	}
	if runtime.GOOS == "windows" {
		// On Windows, Arabic lines should emit ESC/POS GS v 0 raster graphics (1D 76 30 00)
		if !bytes.Contains(out, []byte{GS, 'v', '0', 0}) {
			t.Errorf("expected GS v 0 raster command for Arabic text")
		}
	}
}
