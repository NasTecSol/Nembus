package restore

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"

	"github.com/jackc/pgx/v5/pgconn"
)

type statementExecutor interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
}

// executeRestoreStatement executes a single DDL/SQL statement from a plain
// pg_dump stream. If adding a known optional foreign key fails with SQLSTATE
// 23503 due to orphaned cloud rows, it clears only the dangling references
// (suppressing change_log triggers) and retries the constraint creation so
// local rows are preserved and the foreign key is still created and validated.
func executeRestoreStatement(ctx context.Context, conn statementExecutor, stmt string) error {
	_, err := conn.Exec(ctx, stmt)
	if err == nil {
		return nil
	}
	var pgErr *pgconn.PgError
	normalized := strings.Join(strings.Fields(strings.ToUpper(stmt)), " ")
	if !errors.As(err, &pgErr) || pgErr.Code != "23503" ||
		!strings.HasPrefix(normalized, "ALTER TABLE ") {
		return err
	}
	isPublic := pgErr.SchemaName == "" || pgErr.SchemaName == "public"

	if isPublic && pgErr.TableName == "menu_items" &&
		pgErr.ConstraintName == "menu_items_product_variant_id_fkey" &&
		strings.Contains(normalized, " ON DELETE SET NULL") {
		repaired, repairErr := executeRestoreRepair(ctx, conn, `
UPDATE public.menu_items AS item
SET product_variant_id = NULL
WHERE item.product_variant_id IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM public.product_variants AS variant
      WHERE variant.id = item.product_variant_id
  );`)
		if repairErr != nil {
			return fmt.Errorf("repair orphaned menu variant links before validating foreign key: %w", repairErr)
		}
		log.Printf("[restore] Cleared %d missing product variant links in local menu items; menu rows preserved", repaired.RowsAffected())
		_, err = conn.Exec(ctx, stmt)
		return err
	}

	if isPublic && pgErr.TableName == "business_partners" &&
		pgErr.ConstraintName == "business_partners_currency_code_fkey" {
		repaired, repairErr := executeRestoreRepair(ctx, conn, `
UPDATE public.business_partners AS partner
SET currency_code = NULL
WHERE partner.currency_code IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM public.currencies AS currency
      WHERE currency.code = partner.currency_code
  );`)
		if repairErr != nil {
			return fmt.Errorf("repair orphaned partner currency codes before validating foreign key: %w", repairErr)
		}
		log.Printf("[restore] Cleared %d missing currency references in local business partners; partner rows preserved", repaired.RowsAffected())
		_, err = conn.Exec(ctx, stmt)
		return err
	}

	return err
}

// executeRestoreRepair temporarily suppresses change-log triggers. During a
// pg_dump restore, application triggers can be present before change_log is,
// and clone-only repair updates should not be written to the restored log.
func executeRestoreRepair(ctx context.Context, conn statementExecutor, sql string) (pgconn.CommandTag, error) {
	if _, err := conn.Exec(ctx, "SET nembus.suppress_change_log = 'true'"); err != nil {
		return pgconn.CommandTag{}, fmt.Errorf("suppress change-log triggers for restore repair: %w", err)
	}
	repaired, repairErr := conn.Exec(ctx, sql)
	_, resetErr := conn.Exec(ctx, "RESET nembus.suppress_change_log")
	if repairErr != nil {
		if resetErr != nil {
			return repaired, errors.Join(repairErr, fmt.Errorf("reset change-log suppression after restore repair: %w", resetErr))
		}
		return repaired, repairErr
	}
	if resetErr != nil {
		return repaired, fmt.Errorf("reset change-log suppression after restore repair: %w", resetErr)
	}
	return repaired, nil
}
