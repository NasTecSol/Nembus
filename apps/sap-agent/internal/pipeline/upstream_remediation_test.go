package pipeline

import (
	"context"
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/NasTecSol/nembus-sap-agent/internal/sap"
)

func TestComputeSAPBaseQuantity_NonBaseSalesUoM(t *testing.T) {
	uomEntry := 5
	ugpEntry := 2
	docLine := sap.SAPDocumentLine{
		ItemCode: "INV01332",
		Quantity: 2, // 2 cartons
	}
	applySAPUoM(&docLine, &uomEntry, &ugpEntry, 12, false)
	if docLine.Quantity != 2 {
		t.Fatalf("expected sales UoM docLine.Quantity=2, got %.3f", docLine.Quantity)
	}
	baseQty := computeSAPBaseQuantity(&docLine, 2, 12, false)
	if baseQty != 24 {
		t.Fatalf("expected base UoM quantity=24 for bin allocation, got %.3f", baseQty)
	}
}

func TestComputeSAPBaseQuantity_ManualBaseUnitsNoDoubleMultiply(t *testing.T) {
	ugpManual := -1
	docLine := sap.SAPDocumentLine{
		ItemCode: "INV01332",
		Quantity: 2,
	}
	applySAPUoM(&docLine, nil, &ugpManual, 12, false)
	if docLine.UseBaseUnits != "tYES" || docLine.Quantity != 24 {
		t.Fatalf("expected applySAPUoM to convert manual UoM to 24 base units, got qty=%.3f UseBaseUnits=%q", docLine.Quantity, docLine.UseBaseUnits)
	}
	baseQty := computeSAPBaseQuantity(&docLine, 2, 12, false)
	if baseQty != 24 {
		t.Fatalf("expected baseQty=24 without double-multiplying, got %.3f", baseQty)
	}
}

func TestQuarantineRequiresManualRetryPastSixHours(t *testing.T) {
	u := &UpstreamSync{failedRetries: make(map[string]retryEntry)}
	now := time.Date(2026, 12, 2, 6, 0, 0, 0, time.UTC)
	permErr := &sap.APIError{
		StatusCode: http.StatusBadRequest,
		Code:       -5002,
		Message:    "Item number is missing",
	}

	u.recordRetryFailure("tx:perm", now, permErr)
	u.recordRetryFailure("tx:perm", now.Add(time.Minute), permErr)
	if !u.recordRetryFailure("tx:perm", now.Add(6*time.Minute), permErr) {
		t.Fatalf("expected quarantine on 3rd permanent failure")
	}

	// Even 24 hours later (past 6h), quarantined item must stay quarantined until manual retry.
	skip, _, quarantined := u.shouldBackoff("tx:perm", now.Add(24*time.Hour))
	if !skip || !quarantined {
		t.Fatalf("expected item to remain quarantined past 6h, got skip=%v quarantined=%v", skip, quarantined)
	}

	// Manual operator retry clears quarantine.
	u.clearRetry("tx:perm")
	skip, _, quarantined = u.shouldBackoff("tx:perm", now.Add(24*time.Hour))
	if skip || quarantined {
		t.Fatalf("expected clearRetry to release quarantine, got skip=%v quarantined=%v", skip, quarantined)
	}
}

type stubBinStockClient struct {
	SAPClient
	binManaged bool
	binStock   float64
}

func (s *stubBinStockClient) CheckItemBinStock(_ context.Context, _, _ string) (bool, float64, error) {
	return s.binManaged, s.binStock, nil
}

func TestCheckApprovedBinStockDefersWhenShort(t *testing.T) {
	u := &UpstreamSync{
		sapClient: &stubBinStockClient{binManaged: true, binStock: 0},
	}
	err := u.checkApprovedBinStock(context.Background(), "INV00028", "01", 1)
	if !errors.Is(err, errWaitingForSAPStock) {
		t.Fatalf("expected errWaitingForSAPStock, got %v", err)
	}

	u.sapClient = &stubBinStockClient{binManaged: true, binStock: 5}
	if err := u.checkApprovedBinStock(context.Background(), "INV00028", "01", 1); err != nil {
		t.Fatalf("expected nil when bin stock covers required qty, got %v", err)
	}
}
