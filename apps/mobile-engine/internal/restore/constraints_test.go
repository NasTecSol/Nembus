package restore

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"
)

type fakeExecutor struct {
	calls   []string
	handler func(callIdx int, sql string) (pgconn.CommandTag, error)
}

func (f *fakeExecutor) Exec(_ context.Context, sql string, _ ...any) (pgconn.CommandTag, error) {
	idx := len(f.calls)
	f.calls = append(f.calls, sql)
	return f.handler(idx, sql)
}

func TestExecuteRestoreStatementRepairsBusinessPartnerCurrencyFK(t *testing.T) {
	stmt := `ALTER TABLE ONLY public.business_partners ADD CONSTRAINT business_partners_currency_code_fkey FOREIGN KEY (currency_code) REFERENCES public.currencies(code) ON UPDATE CASCADE ON DELETE SET NULL;`

	exec := &fakeExecutor{
		handler: func(callIdx int, sql string) (pgconn.CommandTag, error) {
			if callIdx == 0 {
				return pgconn.CommandTag{}, &pgconn.PgError{
					Code:           "23503",
					SchemaName:     "public",
					TableName:      "business_partners",
					ConstraintName: "business_partners_currency_code_fkey",
					Message:        `insert or update on table "business_partners" violates foreign key constraint "business_partners_currency_code_fkey"`,
				}
			}
			if strings.Contains(sql, "UPDATE public.business_partners") {
				return pgconn.NewCommandTag("UPDATE 2"), nil
			}
			return pgconn.CommandTag{}, nil
		},
	}

	if err := executeRestoreStatement(context.Background(), exec, stmt); err != nil {
		t.Fatalf("expected repair and retry to succeed, got error: %v", err)
	}

	if len(exec.calls) != 5 {
		t.Fatalf("expected 5 SQL calls (initial ALTER, SET, UPDATE, RESET, retry ALTER), got %d: %v", len(exec.calls), exec.calls)
	}
	if exec.calls[1] != "SET nembus.suppress_change_log = 'true'" {
		t.Fatalf("expected suppress_change_log SET, got %q", exec.calls[1])
	}
	if !strings.Contains(exec.calls[2], "UPDATE public.business_partners AS partner") {
		t.Fatalf("expected business_partners repair UPDATE, got %q", exec.calls[2])
	}
	if exec.calls[3] != "RESET nembus.suppress_change_log" {
		t.Fatalf("expected suppress_change_log RESET, got %q", exec.calls[3])
	}
	if exec.calls[4] != stmt {
		t.Fatalf("expected retry of original ALTER TABLE, got %q", exec.calls[4])
	}
}

func TestExecuteRestoreStatementRepairsMenuItemVariantFK(t *testing.T) {
	stmt := `ALTER TABLE ONLY public.menu_items ADD CONSTRAINT menu_items_product_variant_id_fkey FOREIGN KEY (product_variant_id) REFERENCES public.product_variants(id) ON DELETE SET NULL;`

	exec := &fakeExecutor{
		handler: func(callIdx int, sql string) (pgconn.CommandTag, error) {
			if callIdx == 0 {
				return pgconn.CommandTag{}, &pgconn.PgError{
					Code:           "23503",
					SchemaName:     "public",
					TableName:      "menu_items",
					ConstraintName: "menu_items_product_variant_id_fkey",
				}
			}
			if strings.Contains(sql, "UPDATE public.menu_items") {
				return pgconn.NewCommandTag("UPDATE 1"), nil
			}
			return pgconn.CommandTag{}, nil
		},
	}

	if err := executeRestoreStatement(context.Background(), exec, stmt); err != nil {
		t.Fatalf("expected menu_items repair to succeed, got error: %v", err)
	}
	if len(exec.calls) != 5 {
		t.Fatalf("expected 5 SQL calls, got %d", len(exec.calls))
	}
}

func TestExecuteRestoreStatementDoesNotRepairUnknownFK(t *testing.T) {
	stmt := `ALTER TABLE ONLY public.orders ADD CONSTRAINT orders_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customers(id);`
	fkErr := &pgconn.PgError{
		Code:           "23503",
		SchemaName:     "public",
		TableName:      "orders",
		ConstraintName: "orders_customer_id_fkey",
	}

	exec := &fakeExecutor{
		handler: func(_ int, _ string) (pgconn.CommandTag, error) {
			return pgconn.CommandTag{}, fkErr
		},
	}

	err := executeRestoreStatement(context.Background(), exec, stmt)
	if !errors.Is(err, fkErr) {
		t.Fatalf("expected original error for unknown FK, got %v", err)
	}
	if len(exec.calls) != 1 {
		t.Fatalf("expected 1 SQL call for unknown FK, got %d", len(exec.calls))
	}
}
