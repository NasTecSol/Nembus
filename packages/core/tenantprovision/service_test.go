package tenantprovision

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/tenantcatalog"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestValidateSlugAndReservedDenylist(t *testing.T) {
	for _, bad := range []string{"nastecsol", "NASTECSOL", "postgres", "master", "template0", "template1", "admin", "root"} {
		err := ValidateSlug(bad)
		if !errors.Is(err, ErrReservedSlug) {
			t.Fatalf("expected ErrReservedSlug for %q, got %v", bad, err)
		}
	}
	for _, invalid := range []string{"", "a", "-bad", "bad-", "Bad_Slug", "has space"} {
		err := ValidateSlug(invalid)
		if !errors.Is(err, ErrValidation) {
			t.Fatalf("expected ErrValidation for %q, got %v", invalid, err)
		}
	}
	if err := ValidateSlug("demo-retail"); err != nil {
		t.Fatalf("expected demo-retail valid, got %v", err)
	}
	if err := ValidateDemoSlug("acme-corp"); !errors.Is(err, ErrValidation) {
		t.Fatalf("expected ErrValidation for non-demo slug, got %v", err)
	}
	if err := ValidateDemoSlug("nastecsol"); !errors.Is(err, ErrReservedSlug) {
		t.Fatalf("expected ErrReservedSlug for nastecsol in demo check, got %v", err)
	}
}

func TestSanitizeErrorStripsConnStringsAndSecrets(t *testing.T) {
	raw := errors.New(`atlas failed connecting to postgres://admin:SuperSecret123@10.0.0.5:5432/nembus_x?sslmode=disable password=topsecret`)
	san := SanitizeError(raw)
	if strings.Contains(san, "SuperSecret123") || strings.Contains(san, "10.0.0.5") || strings.Contains(san, "topsecret") {
		t.Fatalf("SanitizeError leaked sensitive data: %s", san)
	}
	if !strings.Contains(san, "postgres://[REDACTED]") {
		t.Fatalf("expected redacted DSN marker, got: %s", san)
	}
}

func TestGenerateOneTimePasswordRandomNotDerivable(t *testing.T) {
	p1, err := GenerateOneTimePassword(18)
	if err != nil {
		t.Fatal(err)
	}
	p2, err := GenerateOneTimePassword(18)
	if err != nil {
		t.Fatal(err)
	}
	if len(p1) < 16 || p1 == p2 {
		t.Fatalf("expected unique >=16 char passwords, got %q and %q", p1, p2)
	}
	if strings.Contains(strings.ToLower(p1), "changeme") {
		t.Fatalf("password must never be predictable: %q", p1)
	}
}

func TestIntegrationLifecycleResumeResetConflictAndFunctionalSmoke(t *testing.T) {
	masterURL := os.Getenv("TEST_MASTER_DB_URL")
	if masterURL == "" {
		t.Skip("set TEST_MASTER_DB_URL to run local Postgres integration test")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, masterURL)
	if err != nil {
		t.Fatalf("connect master: %v", err)
	}
	defer pool.Close()
	if err := ValidateLocalhostPool(pool); err != nil {
		t.Fatalf("refusing non-localhost test DB: %v", err)
	}

	migDir, err := filepath.Abs("../db/migrations")
	if err != nil {
		t.Fatal(err)
	}
	svc := &Service{
		MasterPool:    pool,
		MasterRepo:    repository.New(pool),
		MigrationsDir: migDir,
	}

	// 1. Publish release & confirm idempotent re-run
	rel1, err := svc.PublishRelease(ctx, "integration-test")
	if err != nil {
		t.Fatalf("PublishRelease #1: %v", err)
	}
	rel2, err := svc.PublishRelease(ctx, "integration-test")
	if err != nil {
		t.Fatalf("PublishRelease #2: %v", err)
	}
	if !rel2.AlreadyPublished || rel1.ContentHash != rel2.ContentHash {
		t.Fatalf("expected idempotent publish: rel1=%+v rel2=%+v", rel1, rel2)
	}

	templates, err := svc.ListTemplatesFromMaster(ctx)
	if err != nil || len(templates) != len(tenantcatalog.OrderedProfileCodes()) {
		t.Fatalf("expected %d templates from master DB, got len=%d err=%v", len(tenantcatalog.OrderedProfileCodes()), len(templates), err)
	}

	// 2. Reserved slug nastecsol must be rejected
	if _, err := svc.EnqueueJob(ctx, Request{
		TenantName:    "Nastecsol",
		Slug:          "nastecsol",
		Profile:       tenantcatalog.ProfileRetail,
		AdminUsername: "admin",
	}, "test"); !errors.Is(err, ErrReservedSlug) {
		t.Fatalf("expected ErrReservedSlug for nastecsol, got %v", err)
	}

	// 3. Kill-mid-run -> retry resumes cleanly
	slug := "demo-test-resume"
	// Clean any prior leftover from aborted test
	_ = svc.dropDatabase(ctx, svc.databaseName(slug))
	_, _ = pool.Exec(ctx, `DELETE FROM tenants WHERE slug = $1`, slug)
	_, _ = pool.Exec(ctx, `DELETE FROM provision_jobs WHERE slug = $1`, slug)

	svc.InjectFailAfterStep = "catalog_applied"
	job, err := svc.EnqueueJob(ctx, Request{
		TenantName:    "Demo Resume Test",
		Slug:          slug,
		Profile:       tenantcatalog.ProfileRetail,
		Stores:        []StoreInput{{Name: "Main", Code: "MAIN", StoreType: "retail"}},
		AdminUsername: "admin",
		AdminEmail:    "admin@demo-test-resume.local",
		PolicyPreset:  "standard",
	}, "test")
	if err != nil {
		t.Fatalf("EnqueueJob: %v", err)
	}
	if err := svc.ExecuteJob(ctx, job.ID); err == nil {
		t.Fatal("expected injected mid-run failure")
	}
	failedJob, err := svc.GetJob(ctx, job.ID, false)
	if err != nil || failedJob.Status != "failed" {
		t.Fatalf("expected failed status, got %+v err=%v", failedJob, err)
	}

	// Resume without re-failing
	svc.InjectFailAfterStep = ""
	if _, err := svc.RetryJob(ctx, job.ID); err != nil {
		t.Fatalf("RetryJob: %v", err)
	}
	if err := svc.ExecuteJob(ctx, job.ID); err != nil {
		t.Fatalf("ExecuteJob resume: %v", err)
	}

	// 4. One-time password revealed ONCE, then wiped
	done1, err := svc.GetJob(ctx, job.ID, true)
	if err != nil || done1.Status != "active" || done1.OneTimeAdminPassword == "" {
		t.Fatalf("expected active job with one-time password, got status=%s pw_len=%d err=%v", done1.Status, len(done1.OneTimeAdminPassword), err)
	}
	done2, err := svc.GetJob(ctx, job.ID, true)
	if err != nil || done2.OneTimeAdminPassword != "" {
		t.Fatalf("expected one-time password wiped on second read, got len=%d", len(done2.OneTimeAdminPassword))
	}

	// 5. Existing slug -> ErrSlugAlreadyExists (409), data untouched
	if _, err := svc.EnqueueJob(ctx, Request{
		TenantName:    "Duplicate",
		Slug:          slug,
		Profile:       tenantcatalog.ProfileRetail,
		AdminUsername: "admin",
	}, "test"); !errors.Is(err, ErrSlugAlreadyExists) {
		t.Fatalf("expected ErrSlugAlreadyExists (409), got %v", err)
	}

	// 6. Verify tenant cross-domain integrity
	vRep, err := svc.VerifyTenant(ctx, slug)
	if err != nil || !vRep.Passed {
		t.Fatalf("VerifyTenant failed: rep=%+v err=%v", vRep, err)
	}

	// 7. Functional smoke on provisioned tenant: UOM conversion + notification delivery + approval request
	tConnStr, err := svc.buildTenantConnStr(svc.databaseName(slug))
	if err != nil {
		t.Fatal(err)
	}
	tPool, err := pgxpool.New(ctx, tConnStr)
	if err != nil {
		t.Fatal(err)
	}
	var convFactor float64
	if err := tPool.QueryRow(ctx, `
		SELECT c.conversion_factor
		FROM product_uom_conversions c
		JOIN products p ON p.id = c.product_id
		WHERE p.sku = 'SEED-PLAIN' LIMIT 1`).Scan(&convFactor); err != nil || convFactor != 12 {
		t.Fatalf("expected SEED-PLAIN BOX->EA conversion factor 12, got %v err=%v", convFactor, err)
	}
	var orgID, adminID int32
	_ = tPool.QueryRow(ctx, `SELECT id FROM organizations LIMIT 1`).Scan(&orgID)
	_ = tPool.QueryRow(ctx, `SELECT id FROM users WHERE username = 'admin' LIMIT 1`).Scan(&adminID)

	// Trigger approval_request against seeded discount approval_policy
	var appReqID int64
	if err := tPool.QueryRow(ctx, `
		INSERT INTO approval_requests (organization_id, domain, action, entity_type, status, requested_by, required_permission, summary, payload, metadata)
		SELECT organization_id, domain, action, 'pos_discount', 'pending', $1, required_permission, 'Functional smoke discount > 20%', '{"discount_pct":25}'::jsonb, '{}'::jsonb
		FROM approval_policies WHERE domain = 'discount' AND is_enabled = true LIMIT 1
		RETURNING id`, adminID).Scan(&appReqID); err != nil || appReqID <= 0 {
		t.Fatalf("functional smoke approval_request failed: id=%d err=%v", appReqID, err)
	}

	// Trigger notification_event + in_app delivery row
	var evtID string
	if err := tPool.QueryRow(ctx, `
		INSERT INTO notification_events (organization_id, event_type_id, entity_type, entity_id, idempotency_key, payload, status)
		VALUES ($1, 'approval.requested', 'approval_request', $2, 'smoke-evt-1', '{"domain":"discount"}'::jsonb, 'dispatched')
		RETURNING id::text`, orgID, "1").Scan(&evtID); err != nil {
		t.Fatalf("functional smoke notification_event failed: %v", err)
	}
	var delivID string
	if err := tPool.QueryRow(ctx, `
		INSERT INTO notification_deliveries (event_id, channel_type, recipient, status)
		VALUES ($1::uuid, 'in_app', 'admin', 'sent')
		RETURNING id::text`, evtID).Scan(&delivID); err != nil || delivID == "" {
		t.Fatalf("functional smoke notification_delivery failed: %v", err)
	}
	tPool.Close()

	// 8. Reset job -> drops DB, leaves zero orphan DB
	if err := svc.ResetJob(ctx, job.ID); err != nil {
		t.Fatalf("ResetJob: %v", err)
	}
	adminConn, err := pgx.Connect(ctx, svc.adminConnURL())
	if err != nil {
		t.Fatal(err)
	}
	defer adminConn.Close(ctx)
	var dbStillExists bool
	_ = adminConn.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pg_database WHERE datname = $1)`, svc.databaseName(slug)).Scan(&dbStillExists)
	if dbStillExists {
		t.Fatalf("expected ResetJob to drop %s, but DB still exists (orphan!)", svc.databaseName(slug))
	}
}
