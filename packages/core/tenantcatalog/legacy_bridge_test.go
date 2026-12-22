package tenantcatalog

import "testing"

func TestMapLegacyModule(t *testing.T) {
	cases := []struct {
		in   string
		want string
		ok   bool
	}{
		{"GOODS_RECEIPT", "purchasing", true},
		{"purchase_orders", "purchasing", true},
		{"PROMO_DISCOUNT", "promotions", true},
		{"RESTAURANT", "restaurant", true},
		{"SALE", "sales", true},
		{"sales_orders", "sales", true},
		{"inventory", "inventory", true},
		{"CUSTOMERS", "customers", true},
		{"unknown_module", "unknown_module", false},
	}
	for _, tc := range cases {
		got, ok := MapLegacyModule(tc.in)
		if got != tc.want || ok != tc.ok {
			t.Errorf("MapLegacyModule(%q) = (%q, %v), want (%q, %v)", tc.in, got, ok, tc.want, tc.ok)
		}
	}
}

func TestMapLegacyRole(t *testing.T) {
	cases := []struct {
		in   string
		want string
		ok   bool
	}{
		{"owner", "tenant_admin", true},
		{"store_manager", "manager", true},
		{"inventory_manager", "warehouse", true},
		{"cashier", "cashier", true},
		{"accountant", "accountant", true},
		{"super_admin", "super_admin", false},
		{"sale_cashier", "sale_cashier", false},
	}
	for _, tc := range cases {
		got, ok := MapLegacyRole(tc.in)
		if got != tc.want || ok != tc.ok {
			t.Errorf("MapLegacyRole(%q) = (%q, %v), want (%q, %v)", tc.in, got, ok, tc.want, tc.ok)
		}
	}
}

func TestLegacyMappingIsDeterministic(t *testing.T) {
	for i := 0; i < 5; i++ {
		if m, _ := MapLegacyModule("GOODS_RECEIPT"); m != "purchasing" {
			t.Fatalf("iteration %d: non-deterministic module mapping %q", i, m)
		}
		if r, _ := MapLegacyRole("owner"); r != "tenant_admin" {
			t.Fatalf("iteration %d: non-deterministic role mapping %q", i, r)
		}
	}
}
