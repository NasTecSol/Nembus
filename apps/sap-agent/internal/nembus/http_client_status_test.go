package nembus

import "testing"

func TestParseTransactionRow_AllowsRefundedStatuses(t *testing.T) {
	c := &HTTPClient{}
	for _, status := range []string{"completed", "partially_refunded", "refunded"} {
		row := map[string]any{
			"id":                 "11111111-1111-1111-1111-111111111111",
			"transaction_number": "TXN-ORD-TERM01-20261202-0001",
			"status":             status,
			"store_id":           float64(1),
			"total_amount":       float64(100),
		}
		tx, ok := c.parseTransactionRow(row, 1)
		if !ok || tx.TransactionNumber != "TXN-ORD-TERM01-20261202-0001" {
			t.Fatalf("expected status %q to be accepted for SAP upstream posting", status)
		}
	}

	// Non-completed draft/voided statuses must still be skipped.
	for _, status := range []string{"draft", "voided", "cancelled"} {
		row := map[string]any{
			"id":                 "11111111-1111-1111-1111-111111111111",
			"transaction_number": "TXN-ORD-TERM01-20261202-0002",
			"status":             status,
		}
		if _, ok := c.parseTransactionRow(row, 1); ok {
			t.Fatalf("expected status %q to be rejected", status)
		}
	}
}
