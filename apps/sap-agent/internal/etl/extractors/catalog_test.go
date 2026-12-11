package extractors

import (
	"errors"
	"testing"
	"time"

	"github.com/NasTecSol/nembus-sap/mappings"
)

func TestSAPDeltaParams(t *testing.T) {
	since := time.Date(2026, 11, 11, 12, 54, 27, 750000000, time.Local)
	dateStr, timeInt, dateTimeStr := sapDeltaParams(since)

	if dateStr != "2026-11-11" {
		t.Fatalf("sinceDate: got %q want %q", dateStr, "2026-11-11")
	}
	if timeInt != 125427 {
		t.Fatalf("sinceTime: got %d want %d", timeInt, 125427)
	}
	if dateTimeStr != "2026-11-11T12:54:27" {
		t.Fatalf("sinceDateTime: got %q want %q", dateTimeStr, "2026-11-11T12:54:27")
	}

	_, zeroTime, zeroDateTime := sapDeltaParams(time.Time{})
	if zeroTime != 0 {
		t.Fatalf("zero time sinceTime: got %d want 0", zeroTime)
	}
	if len(zeroDateTime) != len("2006-01-02T00:00:00") || zeroDateTime[10:] != "T00:00:00" {
		t.Fatalf("zero time sinceDateTime: got %q want T00:00:00 suffix", zeroDateTime)
	}

	// Verify sapDeltaParams preserves SAP server's own timezone (does NOT shift to host time.Local).
	riyadh := time.FixedZone("AST", 3*3600)
	sapClock := time.Date(2026, 11, 27, 12, 15, 30, 0, riyadh)
	d, tm, dt := sapDeltaParams(sapClock)
	if d != "2026-11-27" || tm != 121530 || dt != "2026-11-27T12:15:30" {
		t.Fatalf("expected SAP +03:00 wall-clock preserved, got date=%q time=%d dt=%q", d, tm, dt)
	}

	naiveUTC := time.Date(2026, 11, 27, 12, 15, 30, 0, time.UTC)
	d, tm, dt = sapDeltaParams(naiveUTC)
	if d != "2026-11-27" || tm != 121530 || dt != "2026-11-27T12:15:30" {
		t.Fatalf("expected naive UTC wall-clock preserved without .Local() shift, got date=%q time=%d dt=%q", d, tm, dt)
	}
}

func TestMergePriceListItems(t *testing.T) {
	base := []mappings.CanonicalPriceListItem{
		{PriceListCode: "PL-1", ProductSKU: "SKU-1", UOMCode: "PCS", Price: 10.0, Metadata: map[string]interface{}{"source": "sap_itm1"}},
		{PriceListCode: "PL-2", ProductSKU: "SKU-1", UOMCode: "PCS", Price: 12.0, Metadata: map[string]interface{}{"source": "sap_itm1"}},
	}
	uom := []mappings.CanonicalPriceListItem{
		{PriceListCode: "PL-1", ProductSKU: "SKU-1", UOMCode: "PCS", Price: 9.5, Metadata: map[string]interface{}{"source": "sap_itm9"}},
		{PriceListCode: "PL-1", ProductSKU: "SKU-1", UOMCode: "BOX", Price: 105.0, Metadata: map[string]interface{}{"source": "sap_itm9"}},
	}

	merged := mergePriceListItems(base, uom)
	if len(merged) != 3 {
		t.Fatalf("expected 3 merged items, got %d: %+v", len(merged), merged)
	}

	got := make(map[string]mappings.CanonicalPriceListItem)
	for _, it := range merged {
		got[it.PriceListCode+"|"+it.UOMCode] = it
	}
	if it, ok := got["PL-1|PCS"]; !ok || it.Price != 9.5 || it.Metadata["source"] != "sap_itm9" {
		t.Fatalf("expected ITM9 override for PL-1|PCS at 9.5, got %+v", it)
	}
	if it, ok := got["PL-1|BOX"]; !ok || it.Price != 105.0 || it.Metadata["source"] != "sap_itm9" {
		t.Fatalf("expected ITM9 row for PL-1|BOX at 105.0, got %+v", it)
	}
	if it, ok := got["PL-2|PCS"]; !ok || it.Price != 12.0 || it.Metadata["source"] != "sap_itm1" {
		t.Fatalf("expected ITM1 row for PL-2|PCS at 12.0, got %+v", it)
	}
}

func TestMergePriceListItems_PreservesITM9AutoReduceBy(t *testing.T) {
	base := []mappings.CanonicalPriceListItem{
		{
			PriceListCode: "PL-2",
			ProductSKU:    "SKU-2",
			UOMCode:       "PACK",
			Price:         30.0,
			Metadata:      map[string]interface{}{"source": "sap_itm1"},
		},
	}
	uom := []mappings.CanonicalPriceListItem{
		(&mappings.SAPPriceListItem{
			ItemCode:  "SKU-2",
			PriceList: 2,
			Price:     40.0,
			Currency:  "SAR",
			UomEntry:  3,
			UomCode:   "PACK",
			Source:    "sap_itm9",
			Auto:      "Y",
			ReduceBy:  -33.3333,
		}).ToCanonical(),
	}

	merged := mergePriceListItems(base, uom)
	if len(merged) != 1 {
		t.Fatalf("expected 1 merged item, got %d: %+v", len(merged), merged)
	}
	it := merged[0]
	if it.Price != 40.0 {
		t.Fatalf("expected ITM9 Auto='Y' override price 40.0, got %f", it.Price)
	}
	if it.Metadata["source"] != "sap_itm9" || it.Metadata["sap_auto"] != "Y" || it.Metadata["sap_reduce_by"] != -33.3333 {
		t.Fatalf("expected ITM9 Auto='Y' metadata with sap_reduce_by=-33.3333, got %+v", it.Metadata)
	}
}

func TestIsMissingSAPObjectError(t *testing.T) {
	if !isMissingSAPObjectError(errors.New("mssql: Invalid object name 'OUGP'.")) {
		t.Fatalf("expected true for SQL Server Invalid object name error")
	}
	if isMissingSAPObjectError(errors.New("mssql: The SELECT permission was denied on the object 'OUGP'")) {
		t.Fatalf("expected false for permission error")
	}
	if isMissingSAPObjectError(errors.New("context deadline exceeded")) {
		t.Fatalf("expected false for timeout error")
	}
}
