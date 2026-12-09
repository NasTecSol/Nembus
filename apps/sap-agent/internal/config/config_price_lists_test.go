package config

import (
	"reflect"
	"testing"
)

func TestSellingPriceListNumsAndValidation(t *testing.T) {
	cfg := DefaultConfig()
	if cfg.DefaultPriceListNum != 0 {
		t.Fatalf("expected DefaultPriceListNum to default to 0 (not PL-1), got %d", cfg.DefaultPriceListNum)
	}

	cfg.PriceListMappings = map[int64]string{
		1: "base",
		2: "retail",
		3: "purchase",
		4: "wholesale",
		5: "promotional",
	}
	got := cfg.SellingPriceListNums()
	want := []int64{2, 4, 5}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("SellingPriceListNums() = %v, want %v", got, want)
	}

	cfg.DefaultPriceListNum = 1
	if err := cfg.ValidatePriceListConfig(); err == nil {
		t.Fatal("expected error when DefaultPriceListNum points to a 'base' list")
	}

	cfg.DefaultPriceListNum = 3
	if err := cfg.ValidatePriceListConfig(); err == nil {
		t.Fatal("expected error when DefaultPriceListNum points to a 'purchase' list")
	}

	cfg.DefaultPriceListNum = 99
	if err := cfg.ValidatePriceListConfig(); err == nil {
		t.Fatal("expected error when DefaultPriceListNum is unclassified while mappings are present")
	}

	cfg.DefaultPriceListNum = 2
	if err := cfg.ValidatePriceListConfig(); err != nil {
		t.Fatalf("expected valid config when DefaultPriceListNum points to 'retail', got: %v", err)
	}

	cfg.PriceListMappings[9] = "invalid_type"
	if err := cfg.ValidatePriceListConfig(); err == nil {
		t.Fatal("expected error for invalid price_list_type")
	}
}
