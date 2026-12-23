package usecase

import "testing"

func TestValidateJournalLines(t *testing.T) {
	tests := []struct {
		name    string
		lines   []CreateJournalLineInput
		wantErr bool
	}{
		{
			name: "balanced 2-line entry",
			lines: []CreateJournalLineInput{
				{AccountID: 1, Debit: 115.00},
				{AccountID: 2, Credit: 115.00},
			},
		},
		{
			name: "balanced 3-line rounding edge",
			lines: []CreateJournalLineInput{
				{AccountID: 1, Debit: 115.00},
				{AccountID: 2, Credit: 100.00},
				{AccountID: 3, Credit: 15.00},
			},
		},
		{
			name:    "too few lines",
			lines:   []CreateJournalLineInput{{AccountID: 1, Debit: 100}},
			wantErr: true,
		},
		{
			name: "unbalanced debit and credit",
			lines: []CreateJournalLineInput{
				{AccountID: 1, Debit: 100},
				{AccountID: 2, Credit: 99.99},
			},
			wantErr: true,
		},
		{
			name: "negative amount",
			lines: []CreateJournalLineInput{
				{AccountID: 1, Debit: -10},
				{AccountID: 2, Credit: -10},
			},
			wantErr: true,
		},
		{
			name: "line has both debit and credit",
			lines: []CreateJournalLineInput{
				{AccountID: 1, Debit: 100, Credit: 50},
				{AccountID: 2, Credit: 50},
			},
			wantErr: true,
		},
		{
			name: "zero line rejected",
			lines: []CreateJournalLineInput{
				{AccountID: 1, Debit: 0, Credit: 0},
				{AccountID: 2, Debit: 100},
				{AccountID: 3, Credit: 100},
			},
			wantErr: true,
		},
		{
			name: "invalid account id",
			lines: []CreateJournalLineInput{
				{AccountID: 0, Debit: 10},
				{AccountID: 2, Credit: 10},
			},
			wantErr: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			d, c, err := ValidateJournalLines(tt.lines)
			if (err != nil) != tt.wantErr {
				t.Fatalf("ValidateJournalLines() error = %v, wantErr %v", err, tt.wantErr)
			}
			if !tt.wantErr && (d == 0 || d != c) {
				t.Fatalf("expected balanced non-zero cents, got debit=%d credit=%d", d, c)
			}
		})
	}
}

func TestBuildShiftCloseLines(t *testing.T) {
	mappings := map[string]int32{
		"cash":          101,
		"card_clearing": 102,
		"sales_revenue": 401,
		"vat_payable":   201,
	}

	tests := []struct {
		name      string
		mappings  map[string]int32
		cash      float64
		card      float64
		netSales  float64
		vat       float64
		wantLines int
		wantErr   bool
	}{
		{
			name:      "SAR 15% VAT cash and card shift close",
			mappings:  mappings,
			cash:      575.00,
			card:      575.00,
			netSales:  1000.00,
			vat:       150.00,
			wantLines: 4,
		},
		{
			name:      "cash-only shift skips zero card line",
			mappings:  mappings,
			cash:      115.00,
			card:      0,
			netSales:  100.00,
			vat:       15.00,
			wantLines: 3,
		},
		{
			name:     "missing required GL mapping fails",
			mappings: map[string]int32{"cash": 101, "sales_revenue": 401},
			cash:     115.00,
			netSales: 100.00,
			vat:      15.00,
			wantErr:  true,
		},
		{
			name:     "unbalanced shift close rejected",
			mappings: mappings,
			cash:     100.00,
			netSales: 100.00,
			vat:      15.00,
			wantErr:  true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			lines, err := BuildShiftCloseLines(tt.mappings, tt.cash, tt.card, tt.netSales, tt.vat)
			if (err != nil) != tt.wantErr {
				t.Fatalf("BuildShiftCloseLines() error = %v, wantErr %v", err, tt.wantErr)
			}
			if !tt.wantErr && len(lines) != tt.wantLines {
				t.Fatalf("expected %d lines, got %d", tt.wantLines, len(lines))
			}
		})
	}
}
