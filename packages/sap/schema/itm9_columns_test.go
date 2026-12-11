package schema

import (
	"strings"
	"testing"
)

// ITM9 on SAP B1 has no "Auto" or "ReduceBy" columns: the flag is AutoUpdate and
// "Reduce By %" is stored in Factor. A wrong column silently drops all ITM9 rows.
func TestITM9QueriesUseRealColumns(t *testing.T) {
	queries := map[string]string{
		"QueryPriceListUoMItems":        QueryPriceListUoMItems,
		"QueryPriceListUoMItemsDelta":   QueryPriceListUoMItemsDelta,
		"QuerySellingPriceListUoMItems": QuerySellingPriceListUoMItems,
	}
	for name, q := range queries {
		for _, bad := range []string{"i.Auto,", "i.Auto)", "i.Auto ", "i.ReduceBy"} {
			if strings.Contains(q, bad) {
				t.Errorf("%s references non-existent ITM9 column %q", name, bad)
			}
		}
		for _, want := range []string{"i.AutoUpdate", "i.Factor"} {
			if !strings.Contains(q, want) {
				t.Errorf("%s must reference ITM9 column %q", name, want)
			}
		}
	}
}
