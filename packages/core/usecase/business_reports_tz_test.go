package usecase

import (
	"testing"
	"time"
)

func TestNormalizePeriodDatesIn_TenantTimezoneBoundary(t *testing.T) {
	karachi, err := time.LoadLocation("Asia/Karachi")
	if err != nil { t.Fatalf("load karachi: %v", err) }
	riyadh, err := time.LoadLocation("Asia/Riyadh")
	if err != nil { t.Fatalf("load riyadh: %v", err) }

	// Date string parsed as UTC midnight (handler behavior) for 2026-12-01.
	date := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)

	fromPK, toPK := normalizePeriodDatesIn(time.Now().UTC(), PeriodDaily, date, date, karachi)
	// Expect local-day bounds in Karachi (+05:00) => UTC 2025-11-30 19:00:00Z .. 2026-12-01 18:59:59.999Z
	wantFromPK := time.Date(2026, 12, 1, 0, 0, 0, 0, karachi)
	wantToPK := time.Date(2026, 12, 1, 23, 59, 59, 999999999, karachi)
	if !fromPK.Equal(wantFromPK) { t.Fatalf("pk from=%v want=%v", fromPK, wantFromPK) }
	if !toPK.Equal(wantToPK) { t.Fatalf("pk to=%v want=%v", toPK, wantToPK) }

	// A sale at 23:30 Karachi on 2026-12-01 is 18:30 UTC same day; it must fall inside the PK local day window.
	salePK := time.Date(2026, 12, 1, 23, 30, 0, 0, karachi)
	if salePK.Before(fromPK) || salePK.After(toPK) { t.Fatalf("pk late-night sale outside window: %v not in [%v,%v]", salePK, fromPK, toPK) }

	fromSA, toSA := normalizePeriodDatesIn(time.Now().UTC(), PeriodDaily, date, date, riyadh)
	wantFromSA := time.Date(2026, 12, 1, 0, 0, 0, 0, riyadh)
	wantToSA := time.Date(2026, 12, 1, 23, 59, 59, 999999999, riyadh)
	if !fromSA.Equal(wantFromSA) { t.Fatalf("sa from=%v want=%v", fromSA, wantFromSA) }
	if !toSA.Equal(wantToSA) { t.Fatalf("sa to=%v want=%v", toSA, wantToSA) }

	saleSA := time.Date(2026, 12, 1, 23, 30, 0, 0, riyadh)
	if saleSA.Before(fromSA) || saleSA.After(toSA) { t.Fatalf("sa late-night sale outside window: %v not in [%v,%v]", saleSA, fromSA, toSA) }

	// Karachi (+05:00) midnight occurs 2h earlier in UTC than Riyadh (+03:00).
	if fromSA.Sub(fromPK) != 2*time.Hour { t.Fatalf("expected 2h offset (SA-PK) between day starts, got %v", fromSA.Sub(fromPK)) }
}

func TestReportLocation_CountryMapping(t *testing.T) {
	pk := reportLocation(&ComplianceOrgContext{CountryCode: "PK"})
	if pk.String() != "Asia/Karachi" { t.Fatalf("pk tz=%s", pk.String()) }
	sa := reportLocation(&ComplianceOrgContext{CountryCode: "SA"})
	if sa.String() != "Asia/Riyadh" { t.Fatalf("sa tz=%s", sa.String()) }
	other := reportLocation(&ComplianceOrgContext{CountryCode: "US"})
	if other.String() != "UTC" { t.Fatalf("default tz=%s", other.String()) }
	nilOrg := reportLocation(nil)
	if nilOrg.String() != "UTC" { t.Fatalf("nil tz=%s", nilOrg.String()) }
}
