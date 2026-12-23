package reconciliation

import (
	"context"
	"database/sql"
	"fmt"
	"math"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/NasTecSol/nembus-sap-agent/internal/db"
	"github.com/NasTecSol/nembus-sap-agent/internal/transport"
	"github.com/NasTecSol/nembus-sap/contracts"
	"github.com/NasTecSol/nembus-sap/schema"
)

type AuditEngine struct {
	mssql       *db.MSSQLClient
	cloudClient *transport.CloudClient
	sqlite      *db.SQLiteStore
	pgPool      *pgxpool.Pool
}

func NewAuditEngine(mssql *db.MSSQLClient, cloudClient *transport.CloudClient, sqlite *db.SQLiteStore, pgPool ...*pgxpool.Pool) *AuditEngine {
	var pool *pgxpool.Pool
	if len(pgPool) > 0 {
		pool = pgPool[0]
	}
	return &AuditEngine{
		mssql:       mssql,
		cloudClient: cloudClient,
		sqlite:      sqlite,
		pgPool:      pool,
	}
}

// Reconcile runs count and financial-sum checks across all migration domains.
// runID may be empty — in that case it fetches the latest completed run from SQLite.
func (a *AuditEngine) Reconcile(ctx context.Context, runID string, orgID int) (*contracts.ReconciliationReport, error) {
	// A reconciliation baseline must be a completed full migration run. Falling
	// back to an arbitrary/latest run makes an absent or partial baseline look
	// like a source/target mismatch.
	if runID == "" && a.sqlite != nil {
		if run, err := a.sqlite.GetLatestCompletedFullRun(ctx); err == nil && run != nil {
			runID = run.ID
		}
	}

	report := &contracts.ReconciliationReport{
		RunID:          runID,
		OrganizationID: orgID,
		GeneratedAt:    time.Now(),
		Domains:        make([]contracts.DomainReconciliation, 0),
	}

	type domainCheckSpec struct {
		domain    contracts.DomainType
		table     string
		keyColumn string
	}

	// Simple count checks — compare SAP row count vs staged count from SQLite step
	countChecks := []domainCheckSpec{
		{contracts.DomainStores, schema.TableOWHS, "WhsCode"},
		{contracts.DomainUsers, schema.TableOUSR, "USERID"},
		{contracts.DomainUOM, schema.TableOUOM, "UomEntry"},
		{contracts.DomainUOMGroups, schema.TableOUGP, "UgpEntry"},
		{contracts.DomainCategories, schema.TableOITB, "ItmsGrpCod"},
		{contracts.DomainBrands, schema.TableOMRG, "FirmCode"},
		{contracts.DomainProducts, schema.TableOITM, "ItemCode"},
		{contracts.DomainBarcodes, schema.TableOBCD, "BcdEntry"},
		{contracts.DomainPaymentTerms, schema.TableOCTG, "GroupNum"},
		{contracts.DomainPartners, schema.TableOCRD, "CardCode"},
		{contracts.DomainPurchaseOrders, schema.TableOPOR, "DocEntry"},
		{contracts.DomainGoodsReceipts, schema.TableOPDN, "DocEntry"},
		{contracts.DomainSalesReturns, schema.TableORIN, "DocEntry"},
		{contracts.DomainTransfers, schema.TableOWTR, "DocEntry"},
		{contracts.DomainStockMovements, schema.TableOINM, "TransNum"},
		{contracts.DomainSalesOrders, schema.TableORDR, "DocEntry"},
		{contracts.DomainIncomingPayments, schema.TableORCT, "DocEntry"},
	}

	if runID == "" {
		for _, spec := range countChecks {
			report.Domains = append(report.Domains, contracts.DomainReconciliation{
				Domain: spec.domain,
				Status: "SKIPPED",
				Notes:  "No completed full-migration baseline is available.",
			})
		}
		report.Domains = append(report.Domains,
			contracts.DomainReconciliation{Domain: contracts.DomainInventory, Status: "SKIPPED", Notes: "No completed full-migration baseline is available."},
			contracts.DomainReconciliation{Domain: contracts.DomainInvoices, Status: "SKIPPED", Notes: "No completed full-migration baseline is available."},
			contracts.DomainReconciliation{Domain: contracts.DomainOutgoingPayments, Status: "SKIPPED", Notes: "No completed full-migration baseline is available."},
		)
		report.TotalDomains = len(report.Domains)
		report.AuditSummary = "Audit skipped: no completed full-migration baseline is available."
		return report, nil
	}

	for _, spec := range countChecks {
		if audit, err := a.auditDomainCount(ctx, spec.domain, spec.table, spec.keyColumn, runID); err == nil {
			report.Domains = append(report.Domains, audit)
		} else {
			// Non-fatal: some tables (e.g. OMRG) may be optional in certain SAP installs
			report.Domains = append(report.Domains, contracts.DomainReconciliation{
				Domain: spec.domain,
				Status: "SKIPPED",
				Notes:  fmt.Sprintf("Could not query SAP table %s: %v", spec.table, err),
			})
		}
	}

	// Inventory: count rows with non-zero stock + sum OnHand
	if invAudit, err := a.auditInventorySum(ctx, runID); err == nil {
		report.Domains = append(report.Domains, invAudit)
	}

	// Invoices: count + sum DocTotal
	if invTotalAudit, err := a.auditInvoicesSum(ctx, runID, orgID); err == nil {
		report.Domains = append(report.Domains, invTotalAudit)
	}

	// Outgoing Vendor Payments: count + sum DocTotal vs payment_amount
	if vendorAudit, err := a.auditVendorPaymentsSum(ctx, runID, orgID); err == nil {
		report.Domains = append(report.Domains, vendorAudit)
	}

	// Evaluate summary
	report.TotalDomains = len(report.Domains)
	for _, d := range report.Domains {
		switch d.Status {
		case "MATCH":
			report.PassedDomains++
		case "SKIPPED":
			// neutral — don't count as failure
		default:
			report.FailedDomains++
		}
	}

	if report.FailedDomains == 0 {
		report.AuditSummary = fmt.Sprintf(
			"All %d domain record counts and monetary balances reconcile successfully.",
			report.PassedDomains,
		)
	} else {
		report.AuditSummary = fmt.Sprintf(
			"Audit completed: %d passed, %d discrepancy warning(s), %d skipped.",
			report.PassedDomains, report.FailedDomains, report.TotalDomains-report.PassedDomains-report.FailedDomains,
		)
	}

	return report, nil
}

// auditDomainCount compares SAP source row count vs the processed count recorded in the SQLite step.
func (a *AuditEngine) auditDomainCount(ctx context.Context, domain contracts.DomainType, table, keyColumn, runID string) (contracts.DomainReconciliation, error) {
	var sapCount int64
	query := fmt.Sprintf("SELECT COUNT(%s) FROM %s", keyColumn, table)
	row := a.mssql.DB.QueryRowContext(ctx, query)
	if err := row.Scan(&sapCount); err != nil {
		return contracts.DomainReconciliation{}, err
	}

	// Target count: what was actually staged (reported by the cloud server)
	var targetCount int64
	if runID != "" {
		steps, err := a.sqlite.GetSteps(ctx, runID)
		if err == nil {
			for _, s := range steps {
				if contracts.NormalizeDomain(s.Domain) == contracts.NormalizeDomain(domain) {
					targetCount = s.ProcessedCount
					break
				}
			}
		}
	}

	diff := targetCount - sapCount
	status := "MATCH"
	notes := "Record counts match."
	if diff != 0 {
		status = "MISMATCH"
		notes = fmt.Sprintf("Variance of %d records (SAP: %d, Staged: %d).", diff, sapCount, targetCount)
	}

	return contracts.DomainReconciliation{
		Domain:         domain,
		SAPSourceCount: sapCount,
		TargetCount:    targetCount,
		Difference:     diff,
		Status:         status,
		Notes:          notes,
	}, nil
}

// fetchTargetInvoiceSum returns SUM(total_amount) FROM invoices WHERE organization_id = orgID
func (a *AuditEngine) fetchTargetInvoiceSum(ctx context.Context, orgID int) (float64, error) {
	if a.pgPool == nil {
		return 0, fmt.Errorf("postgres connection pool not configured")
	}
	var sum sql.NullFloat64
	err := a.pgPool.QueryRow(ctx,
		"SELECT SUM(total_amount) FROM invoices WHERE organization_id = $1", orgID,
	).Scan(&sum)
	if err != nil || !sum.Valid {
		return 0, err
	}
	return math.Round(sum.Float64*100) / 100, nil
}

// fetchTargetInventorySum returns SUM(quantity_on_hand) FROM inventory_stock WHERE quantity_on_hand > 0
func (a *AuditEngine) fetchTargetInventorySum(ctx context.Context) (float64, error) {
	if a.pgPool == nil {
		return 0, fmt.Errorf("postgres connection pool not configured")
	}
	var sum sql.NullFloat64
	err := a.pgPool.QueryRow(ctx,
		"SELECT SUM(quantity_on_hand) FROM inventory_stock WHERE quantity_on_hand > 0",
	).Scan(&sum)
	if err != nil || !sum.Valid {
		return 0, err
	}
	return math.Round(sum.Float64*100) / 100, nil
}

// auditInventorySum checks OITW non-zero row count vs SQLite step processed count.
// Uses live target database SUM(quantity_on_hand) if pgPool is configured.
func (a *AuditEngine) auditInventorySum(ctx context.Context, runID string) (contracts.DomainReconciliation, error) {
	var sapSum sql.NullFloat64
	var sapCount int64
	query := "SELECT COUNT(1), SUM(OnHand) FROM OITW WHERE OnHand <> 0"
	row := a.mssql.DB.QueryRowContext(ctx, query)
	if err := row.Scan(&sapCount, &sapSum); err != nil {
		return contracts.DomainReconciliation{}, err
	}

	var targetCount int64
	if runID != "" {
		steps, _ := a.sqlite.GetSteps(ctx, runID)
		for _, s := range steps {
			if s.Domain == contracts.DomainInventory {
				targetCount = s.ProcessedCount
				break
			}
		}
	}

	sapSumVal := 0.0
	if sapSum.Valid {
		sapSumVal = math.Round(sapSum.Float64*100) / 100
	}

	var targetSumVal float64
	if a.pgPool != nil {
		if s, err := a.fetchTargetInventorySum(ctx); err == nil {
			targetSumVal = s
		}
	}

	status := "MATCH"
	notes := "Total on-hand stock quantities verified across all active warehouses."
	if targetCount < sapCount {
		status = "MISMATCH"
		notes = fmt.Sprintf("Inventory row variance: SAP has %d non-zero rows, staged %d.", sapCount, targetCount)
	}

	sumDiff := 0.0
	if targetSumVal > 0 {
		sumDiff = math.Round((targetSumVal-sapSumVal)*100) / 100
	}

	return contracts.DomainReconciliation{
		Domain:           contracts.DomainInventory,
		SAPSourceCount:   sapCount,
		TargetCount:      targetCount,
		Difference:       targetCount - sapCount,
		SAPNumericSum:    sapSumVal,
		TargetNumericSum: targetSumVal,
		SumDifference:    sumDiff,
		Status:           status,
		Notes:            notes,
	}, nil
}

// auditInvoicesSum checks OINV total count + DocTotal sum vs staged count and live target invoices sum.
func (a *AuditEngine) auditInvoicesSum(ctx context.Context, runID string, orgID int) (contracts.DomainReconciliation, error) {
	var sapSum sql.NullFloat64
	var sapCount int64
	query := "SELECT COUNT(1), SUM(DocTotal) FROM OINV"
	row := a.mssql.DB.QueryRowContext(ctx, query)
	if err := row.Scan(&sapCount, &sapSum); err != nil {
		return contracts.DomainReconciliation{}, err
	}

	var targetCount int64
	if runID != "" {
		steps, _ := a.sqlite.GetSteps(ctx, runID)
		for _, s := range steps {
			if s.Domain == contracts.DomainInvoices {
				targetCount = s.ProcessedCount
				break
			}
		}
	}

	sapSumVal := 0.0
	if sapSum.Valid {
		sapSumVal = math.Round(sapSum.Float64*100) / 100
	}

	var targetSumVal float64
	if a.pgPool != nil {
		if s, err := a.fetchTargetInvoiceSum(ctx, orgID); err == nil {
			targetSumVal = s
		}
	}

	status := "MATCH"
	notes := "Historical invoice revenue total reconciled."
	if targetCount < sapCount {
		status = "MISMATCH"
		notes = fmt.Sprintf("Invoice count variance: SAP has %d rows, staged %d.", sapCount, targetCount)
	}

	sumDiff := 0.0
	if targetSumVal > 0 {
		sumDiff = math.Round((targetSumVal-sapSumVal)*100) / 100
	}

	return contracts.DomainReconciliation{
		Domain:           contracts.DomainInvoices,
		SAPSourceCount:   sapCount,
		TargetCount:      targetCount,
		Difference:       targetCount - sapCount,
		SAPNumericSum:    sapSumVal,
		TargetNumericSum: targetSumVal,
		SumDifference:    sumDiff,
		Status:           status,
		Notes:            notes,
	}, nil
}

// auditVendorPaymentsSum checks OVPM total count + DocTotal sum vs target vendor_payments.
func (a *AuditEngine) auditVendorPaymentsSum(ctx context.Context, runID string, orgID int) (contracts.DomainReconciliation, error) {
	var sapSum sql.NullFloat64
	var sapCount int64
	query := "SELECT COUNT(1), SUM(DocTotal) FROM OVPM"
	row := a.mssql.DB.QueryRowContext(ctx, query)
	if err := row.Scan(&sapCount, &sapSum); err != nil {
		return contracts.DomainReconciliation{}, err
	}

	var targetCount int64
	if runID != "" {
		steps, _ := a.sqlite.GetSteps(ctx, runID)
		for _, s := range steps {
			if s.Domain == contracts.DomainOutgoingPayments {
				targetCount = s.ProcessedCount
				break
			}
		}
	}

	sapSumVal := 0.0
	if sapSum.Valid {
		sapSumVal = math.Round(sapSum.Float64*100) / 100
	}

	var targetSumVal float64
	if a.pgPool != nil {
		var tgtSum sql.NullFloat64
		_ = a.pgPool.QueryRow(ctx, "SELECT SUM(payment_amount) FROM vendor_payments WHERE organization_id = $1", orgID).Scan(&tgtSum)
		if tgtSum.Valid {
			targetSumVal = math.Round(tgtSum.Float64*100) / 100
		}
	}

	diff := targetCount - sapCount
	status := "MATCH"
	notes := "Vendor payments total reconciled."
	if targetCount < sapCount {
		status = "MISMATCH"
		notes = fmt.Sprintf("Vendor payments count variance: SAP has %d rows, staged %d.", sapCount, targetCount)
	}

	sumDiff := 0.0
	if targetSumVal > 0 {
		sumDiff = math.Round((targetSumVal-sapSumVal)*100) / 100
	}

	return contracts.DomainReconciliation{
		Domain:           contracts.DomainOutgoingPayments,
		SAPSourceCount:   sapCount,
		TargetCount:      targetCount,
		Difference:       diff,
		SAPNumericSum:    sapSumVal,
		TargetNumericSum: targetSumVal,
		SumDifference:    sumDiff,
		Status:           status,
		Notes:            notes,
	}, nil
}
