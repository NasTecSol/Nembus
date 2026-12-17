package usecase

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

type JournalEntriesUseCase struct{}

func NewJournalEntriesUseCase() *JournalEntriesUseCase {
	return &JournalEntriesUseCase{}
}

func parsePostingDate(raw string) (pgtype.Date, error) {
	if strings.TrimSpace(raw) == "" {
		now := time.Now().UTC()
		return pgtype.Date{Time: time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC), Valid: true}, nil
	}
	t, err := time.Parse("2006-01-02", strings.TrimSpace(raw))
	if err != nil {
		return pgtype.Date{}, fmt.Errorf("invalid posting_date %q (expected YYYY-MM-DD)", raw)
	}
	return pgtype.Date{Time: t, Valid: true}, nil
}

func parseOptionalDate(t *time.Time) pgtype.Date {
	if t == nil {
		return pgtype.Date{}
	}
	return pgtype.Date{Time: *t, Valid: true}
}

// CreateJournalEntry validates double-entry invariants and persists header + lines atomically.
func (u *JournalEntriesUseCase) CreateJournalEntry(
	ctx context.Context,
	pool *pgxpool.Pool,
	repo *repository.Queries,
	input CreateJournalEntryInput,
) (*JournalEntryOutput, error) {
	if pool == nil || repo == nil {
		return nil, fmt.Errorf("database pool and repository are required")
	}
	if input.OrganizationID <= 0 {
		return nil, fmt.Errorf("valid organization_id is required")
	}
	if _, _, err := ValidateJournalLines(input.Lines); err != nil {
		return nil, err
	}
	postDate, err := parsePostingDate(input.PostingDate)
	if err != nil {
		return nil, err
	}

	// Verify all referenced accounts belong to this organization and are active, and validate cost centers.
	for i, line := range input.Lines {
		acc, err := repo.GetChartOfAccount(ctx, line.AccountID)
		if err != nil {
			return nil, fmt.Errorf("line %d account %d not found: %w", i+1, line.AccountID, err)
		}
		if acc.OrganizationID != input.OrganizationID || !acc.IsActive.Bool {
			return nil, fmt.Errorf("line %d account %d is inactive or belongs to another organization", i+1, line.AccountID)
		}
		if line.CostCenterID != nil && *line.CostCenterID > 0 {
			cc, err := repo.GetCostCenterByID(ctx, repository.GetCostCenterByIDParams{
				ID:             *line.CostCenterID,
				OrganizationID: input.OrganizationID,
			})
			if err != nil || !cc.IsActive.Bool {
				return nil, fmt.Errorf("line %d cost_center %d is inactive or invalid", i+1, *line.CostCenterID)
			}
		}
	}

	entryNumber := strings.TrimSpace(input.EntryNumber)
	if entryNumber == "" {
		now := time.Now().UTC()
		entryNumber = fmt.Sprintf("JE-%s-%05d", now.Format("20060102"), now.UnixNano()%100000)
	}
	refType := strings.TrimSpace(input.ReferenceType)
	if refType == "" {
		refType = "manual"
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("begin journal transaction: %w", err)
	}
	defer tx.Rollback(ctx)
	qtx := repo.WithTx(tx)

	header, err := qtx.CreateJournalEntry(ctx, repository.CreateJournalEntryParams{
		OrganizationID: input.OrganizationID,
		EntryNumber:    entryNumber,
		PostingDate:    postDate,
		ReferenceType:  refType,
		ReferenceID:    strings.TrimSpace(input.ReferenceID),
		Memo:           pgtype.Text{String: input.Memo, Valid: input.Memo != ""},
	})
	if err != nil {
		return nil, fmt.Errorf("create journal entry header: %w", err)
	}

	for _, line := range input.Lines {
		var ccID pgtype.Int4
		if line.CostCenterID != nil && *line.CostCenterID > 0 {
			ccID = pgtype.Int4{Int32: *line.CostCenterID, Valid: true}
		}
		if _, err := qtx.CreateJournalLine(ctx, repository.CreateJournalLineParams{
			JournalID:    header.ID,
			AccountID:    line.AccountID,
			CostCenterID: ccID,
			Debit:        floatToNumeric(line.Debit),
			Credit:       floatToNumeric(line.Credit),
			Memo:         pgtype.Text{String: line.Memo, Valid: line.Memo != ""},
		}); err != nil {
			return nil, fmt.Errorf("create journal line: %w", err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit journal transaction: %w", err)
	}
	return u.GetJournalEntry(ctx, repo, input.OrganizationID, header.ID)
}

// PostShiftCloseJournal posts POS shift close totals idempotently using org/store GL mappings.
func (u *JournalEntriesUseCase) PostShiftCloseJournal(
	ctx context.Context,
	pool *pgxpool.Pool,
	repo *repository.Queries,
	input ShiftCloseJournalInput,
) (*JournalEntryOutput, error) {
	if repo == nil {
		return nil, fmt.Errorf("repository is required")
	}
	if input.OrganizationID <= 0 || strings.TrimSpace(input.ShiftID) == "" {
		return nil, fmt.Errorf("organization_id and shift_id are required")
	}

	existing, err := repo.GetJournalEntryByReference(ctx, repository.GetJournalEntryByReferenceParams{
		OrganizationID: input.OrganizationID,
		ReferenceType:  "pos_shift_close",
		ReferenceID:    strings.TrimSpace(input.ShiftID),
	})
	if err == nil {
		return u.GetJournalEntry(ctx, repo, input.OrganizationID, existing.ID)
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, fmt.Errorf("check existing shift journal: %w", err)
	}

	rawMappings, err := repo.ListGlAccountMappingsByOrganization(ctx, input.OrganizationID)
	if err != nil {
		return nil, fmt.Errorf("load GL mappings: %w", err)
	}
	mappingByKey := make(map[string]int32, len(rawMappings))
	for _, m := range rawMappings {
		if !m.StoreID.Valid {
			mappingByKey[m.MappingType] = m.GlAccountID
		}
	}
	if input.StoreID != nil && *input.StoreID > 0 {
		for _, m := range rawMappings {
			if m.StoreID.Valid && m.StoreID.Int32 == *input.StoreID {
				mappingByKey[m.MappingType] = m.GlAccountID
			}
		}
	}

	lines, err := BuildShiftCloseLines(mappingByKey, input.CashTotal, input.CardTotal, input.NetSales, input.VATTotal)
	if err != nil {
		return nil, err
	}
	memo := strings.TrimSpace(input.Memo)
	if memo == "" {
		memo = fmt.Sprintf("POS Shift Close %s", strings.TrimSpace(input.ShiftID))
	}
	return u.CreateJournalEntry(ctx, pool, repo, CreateJournalEntryInput{
		OrganizationID: input.OrganizationID,
		PostingDate:    input.PostingDate,
		ReferenceType:  "pos_shift_close",
		ReferenceID:    strings.TrimSpace(input.ShiftID),
		Memo:           memo,
		Lines:          lines,
	})
}

func (u *JournalEntriesUseCase) hydrateJournalEntry(ctx context.Context, repo *repository.Queries, entry repository.JournalEntry) (*JournalEntryOutput, error) {
	rows, err := repo.ListJournalLinesByJournalID(ctx, entry.ID)
	if err != nil {
		return nil, fmt.Errorf("list journal lines: %w", err)
	}
	outLines := make([]JournalLineOutput, 0, len(rows))
	var totalDebit, totalCredit float64
	for _, r := range rows {
		d := journalNumericToFloat(r.Debit)
		c := journalNumericToFloat(r.Credit)
		totalDebit += d
		totalCredit += c
		var ccPtr *int32
		if r.CostCenterID.Valid {
			v := r.CostCenterID.Int32
			ccPtr = &v
		}
		outLines = append(outLines, JournalLineOutput{
			ID:           r.ID,
			JournalID:    r.JournalID,
			AccountID:    r.AccountID,
			AccountCode:  r.AccountCode,
			AccountName:  r.AccountName,
			AccountType:  r.AccountType,
			CostCenterID: ccPtr,
			Debit:        d,
			Credit:       c,
			Memo:         r.Memo.String,
		})
	}
	postingStr := ""
	if entry.PostingDate.Valid {
		postingStr = entry.PostingDate.Time.Format("2006-01-02")
	}
	createdStr := ""
	if entry.CreatedAt.Valid {
		createdStr = entry.CreatedAt.Time.UTC().Format(time.RFC3339)
	}
	return &JournalEntryOutput{
		ID:             entry.ID,
		OrganizationID: entry.OrganizationID,
		EntryNumber:    entry.EntryNumber,
		PostingDate:    postingStr,
		ReferenceType:  entry.ReferenceType,
		ReferenceID:    entry.ReferenceID,
		Memo:           entry.Memo.String,
		CreatedAt:      createdStr,
		TotalDebit:     math.Round(totalDebit*100) / 100,
		TotalCredit:    math.Round(totalCredit*100) / 100,
		Lines:          outLines,
	}, nil
}

func (u *JournalEntriesUseCase) ListJournalEntries(
	ctx context.Context,
	repo *repository.Queries,
	orgID int32,
	refType string,
	dateFrom, dateTo *time.Time,
	limit, offset int32,
) ([]JournalEntryOutput, error) {
	if repo == nil || orgID <= 0 {
		return nil, fmt.Errorf("repository and valid organization_id are required")
	}
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	entries, err := repo.ListJournalEntriesByOrg(ctx, repository.ListJournalEntriesByOrgParams{
		OrganizationID: orgID,
		Limit:          limit,
		Offset:         offset,
		ReferenceType:  pgtype.Text{String: strings.TrimSpace(refType), Valid: strings.TrimSpace(refType) != ""},
		DateFrom:       parseOptionalDate(dateFrom),
		DateTo:         parseOptionalDate(dateTo),
	})
	if err != nil {
		return nil, fmt.Errorf("list journal entries: %w", err)
	}
	out := make([]JournalEntryOutput, 0, len(entries))
	for _, e := range entries {
		hydrated, err := u.hydrateJournalEntry(ctx, repo, e)
		if err != nil {
			return nil, err
		}
		out = append(out, *hydrated)
	}
	return out, nil
}

func (u *JournalEntriesUseCase) GetJournalEntry(
	ctx context.Context,
	repo *repository.Queries,
	orgID int32,
	entryID int64,
) (*JournalEntryOutput, error) {
	if repo == nil || orgID <= 0 || entryID <= 0 {
		return nil, fmt.Errorf("repository, organization_id, and entry_id are required")
	}
	entry, err := repo.GetJournalEntryByID(ctx, repository.GetJournalEntryByIDParams{
		ID:             entryID,
		OrganizationID: orgID,
	})
	if err != nil {
		return nil, err
	}
	return u.hydrateJournalEntry(ctx, repo, entry)
}

func (u *JournalEntriesUseCase) GetTrialBalance(
	ctx context.Context,
	repo *repository.Queries,
	orgID int32,
	dateFrom, dateTo *time.Time,
) (*TrialBalanceOutput, error) {
	if repo == nil || orgID <= 0 {
		return nil, fmt.Errorf("repository and valid organization_id are required")
	}
	rawRows, err := repo.GetTrialBalanceByOrg(ctx, repository.GetTrialBalanceByOrgParams{
		OrganizationID: orgID,
		DateFrom:       parseOptionalDate(dateFrom),
		DateTo:         parseOptionalDate(dateTo),
	})
	if err != nil {
		return nil, fmt.Errorf("get trial balance: %w", err)
	}
	rows := make([]TrialBalanceRow, 0, len(rawRows))
	var grandDebit, grandCredit float64
	for _, r := range rawRows {
		d := journalNumericToFloat(r.TotalDebit)
		c := journalNumericToFloat(r.TotalCredit)
		grandDebit += d
		grandCredit += c
		var parentPtr *int32
		if r.ParentAccountID.Valid {
			v := r.ParentAccountID.Int32
			parentPtr = &v
		}
		rows = append(rows, TrialBalanceRow{
			AccountID:       r.ID,
			AccountCode:     r.AccountCode,
			AccountName:     r.AccountName,
			AccountType:     r.AccountType,
			ParentAccountID: parentPtr,
			IsActive:        r.IsActive.Bool,
			TotalDebit:      d,
			TotalCredit:     c,
			NetBalance:      math.Round((d-c)*100) / 100,
		})
	}
	grandDebit = math.Round(grandDebit*100) / 100
	grandCredit = math.Round(grandCredit*100) / 100
	fromStr, toStr := "", ""
	if dateFrom != nil {
		fromStr = dateFrom.Format("2006-01-02")
	}
	if dateTo != nil {
		toStr = dateTo.Format("2006-01-02")
	}
	return &TrialBalanceOutput{
		OrganizationID:   orgID,
		DateFrom:         fromStr,
		DateTo:           toStr,
		Rows:             rows,
		GrandTotalDebit:  grandDebit,
		GrandTotalCredit: grandCredit,
		IsBalanced:       math.Abs(grandDebit-grandCredit) < 0.005,
	}, nil
}
