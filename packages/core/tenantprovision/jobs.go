package tenantprovision

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/tenantcatalog"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var jobStepsOrdered = []string{
	"db_created",
	"migrated",
	"catalog_applied",
	"org_store_admin",
	"master_data",
	"verified",
	"active",
}

type JobStepStatus struct {
	StepName     string     `json:"step_name"`
	StepOrder    int        `json:"step_order"`
	Status       string     `json:"status"`
	ErrorMessage string     `json:"error_message,omitempty"`
	StartedAt    *time.Time `json:"started_at,omitempty"`
	FinishedAt   *time.Time `json:"finished_at,omitempty"`
}

type JobStatus struct {
	ID                   string          `json:"job_id"`
	Slug                 string          `json:"slug"`
	TemplateCode         string          `json:"template_code"`
	ReleaseVersion       int32           `json:"release_version"`
	DatabaseName         string          `json:"database_name"`
	Status               string          `json:"status"`
	CurrentStep          string          `json:"current_step"`
	ErrorMessage         string          `json:"error_message,omitempty"`
	Attempts             int             `json:"attempts"`
	Steps                []JobStepStatus `json:"steps"`
	Result               *Result         `json:"result,omitempty"`
	OneTimeAdminPassword string          `json:"one_time_admin_password,omitempty"`
	PasswordAvailable    bool            `json:"password_available"`
	CreatedAt            time.Time       `json:"created_at"`
	UpdatedAt            time.Time       `json:"updated_at"`
}

// StartWorker launches the background goroutine that claims and executes queued provision jobs.
func (s *Service) StartWorker(ctx context.Context) {
	if s.jobSignal == nil {
		s.jobSignal = make(chan struct{}, 16)
	}
	go func() {
		ticker := time.NewTicker(2 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-s.jobSignal:
				s.processNextJob(ctx)
			case <-ticker.C:
				s.requeueStaleJobs(ctx)
				s.processNextJob(ctx)
			}
		}
	}()
}

func (s *Service) signalWorker() {
	if s.jobSignal == nil {
		return
	}
	select {
	case s.jobSignal <- struct{}{}:
	default:
	}
}

func (s *Service) requeueStaleJobs(ctx context.Context) {
	if s.MasterPool == nil {
		return
	}
	_, _ = s.MasterPool.Exec(ctx, `
		UPDATE provision_jobs
		SET status = 'queued', locked_by = '', updated_at = NOW()
		WHERE status = 'running' AND heartbeat_at < NOW() - INTERVAL '2 minutes'`)
}

func (s *Service) processNextJob(ctx context.Context) {
	if s.MasterPool == nil {
		return
	}
	var jobID uuid.UUID
	err := s.MasterPool.QueryRow(ctx, `
		UPDATE provision_jobs
		SET status = 'running', attempts = attempts + 1, locked_by = 'cloud-worker', heartbeat_at = NOW(), updated_at = NOW()
		WHERE id = (
			SELECT id FROM provision_jobs
			WHERE status = 'queued'
			ORDER BY created_at ASC
			FOR UPDATE SKIP LOCKED
			LIMIT 1
		)
		RETURNING id`).Scan(&jobID)
	if err != nil {
		return
	}
	if err := s.ExecuteJob(ctx, jobID.String()); err != nil {
		log.Printf("[tenantprovision] job %s failed: %s", jobID.String(), SanitizeError(err))
	}
}

// EnqueueJob validates the request, enforces reserved/existing slug checks (409),
// verifies the published template in master DB, creates the job + step rows, and signals the worker.
func (s *Service) EnqueueJob(ctx context.Context, req Request, createdBy string) (*JobStatus, error) {
	if err := validateRequest(req); err != nil {
		return nil, err
	}
	if s.MasterPool == nil {
		return nil, fmt.Errorf("%w: master pool required", ErrValidation)
	}
	req.Slug = strings.ToLower(strings.TrimSpace(req.Slug))
	if createdBy == "" {
		createdBy = "system"
	}

	// Verify template exists in master DB (published release required)
	lt, err := s.LoadPublishedTemplate(ctx, req.Profile)
	if err != nil {
		return nil, err
	}

	// Enforce 409 if slug already exists in tenants
	var exists bool
	if err := s.MasterPool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM tenants WHERE slug = $1)`, req.Slug).Scan(&exists); err != nil {
		return nil, fmt.Errorf("check existing tenant: %s", SanitizeError(err))
	}
	if exists {
		return nil, fmt.Errorf("%w: %q", ErrSlugAlreadyExists, req.Slug)
	}

	// Check active job for slug
	var activeJob bool
	if err := s.MasterPool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM provision_jobs WHERE slug = $1 AND status IN ('queued','running'))`, req.Slug).Scan(&activeJob); err == nil && activeJob {
		return nil, fmt.Errorf("%w: %q", ErrJobAlreadyActive, req.Slug)
	}

	dbName := s.databaseName(req.Slug)
	reqJSON, _ := json.Marshal(req)

	tx, err := s.MasterPool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	var jobID uuid.UUID
	err = tx.QueryRow(ctx, `
		INSERT INTO provision_jobs (slug, template_code, release_version, database_name, status, current_step, request_payload, created_by)
		VALUES ($1,$2,$3,$4,'queued','queued',$5::jsonb,$6)
		RETURNING id`,
		req.Slug, string(req.Profile), lt.ReleaseVersion, dbName, reqJSON, createdBy,
	).Scan(&jobID)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "uq_provision_jobs_active_slug") {
			return nil, fmt.Errorf("%w: %q", ErrJobAlreadyActive, req.Slug)
		}
		return nil, fmt.Errorf("insert provision_job: %s", SanitizeError(err))
	}

	for i, stepName := range jobStepsOrdered {
		_, err = tx.Exec(ctx, `
			INSERT INTO provision_job_steps (job_id, step_name, step_order, status)
			VALUES ($1,$2,$3,'pending')`,
			jobID, stepName, i+1,
		)
		if err != nil {
			return nil, fmt.Errorf("insert job step %s: %s", stepName, SanitizeError(err))
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	s.signalWorker()
	return s.GetJob(ctx, jobID.String(), false)
}

// GetJob returns job status + ordered steps. When revealPassword is true and the job is active,
// the one-time admin password is returned ONCE and immediately wiped from master DB.
func (s *Service) GetJob(ctx context.Context, jobID string, revealPassword bool) (*JobStatus, error) {
	uid, err := uuid.Parse(strings.TrimSpace(jobID))
	if err != nil {
		return nil, fmt.Errorf("%w: invalid job_id", ErrValidation)
	}
	var st JobStatus
	var resRaw []byte
	var otpEnc string
	var pwViewed *time.Time
	err = s.MasterPool.QueryRow(ctx, `
		SELECT id::text, slug, template_code, release_version, database_name, status, current_step,
		       error_message, attempts, result_payload, one_time_password_enc, password_viewed_at, created_at, updated_at
		FROM provision_jobs
		WHERE id = $1`, uid,
	).Scan(
		&st.ID, &st.Slug, &st.TemplateCode, &st.ReleaseVersion, &st.DatabaseName, &st.Status, &st.CurrentStep,
		&st.ErrorMessage, &st.Attempts, &resRaw, &otpEnc, &pwViewed, &st.CreatedAt, &st.UpdatedAt,
	)
	if err != nil {
		if err == pgx.ErrNoRows {
			return nil, fmt.Errorf("%w: job %s", ErrNotFound, jobID)
		}
		return nil, fmt.Errorf("query job: %s", SanitizeError(err))
	}

	if len(resRaw) > 2 {
		var r Result
		if json.Unmarshal(resRaw, &r) == nil && r.Slug != "" {
			st.Result = &r
		}
	}
	st.PasswordAvailable = otpEnc != "" && pwViewed == nil

	if revealPassword && st.Status == "active" && otpEnc != "" && pwViewed == nil {
		var claimedEnc string
		err := s.MasterPool.QueryRow(ctx, `
			UPDATE provision_jobs
			SET one_time_password_enc = '', password_viewed_at = NOW(), updated_at = NOW()
			WHERE id = $1 AND one_time_password_enc <> '' AND password_viewed_at IS NULL
			RETURNING $2`, uid, otpEnc,
		).Scan(&claimedEnc)
		if err == nil && claimedEnc != "" {
			st.OneTimeAdminPassword = decodeOneTimePassword(claimedEnc)
			st.PasswordAvailable = false
		}
	}

	rows, err := s.MasterPool.Query(ctx, `
		SELECT step_name, step_order, status, error_message, started_at, finished_at
		FROM provision_job_steps
		WHERE job_id = $1
		ORDER BY step_order ASC`, uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var sRow JobStepStatus
		if err := rows.Scan(&sRow.StepName, &sRow.StepOrder, &sRow.Status, &sRow.ErrorMessage, &sRow.StartedAt, &sRow.FinishedAt); err != nil {
			return nil, err
		}
		st.Steps = append(st.Steps, sRow)
	}
	return &st, rows.Err()
}

// RetryJob resets a failed job back to queued so it resumes from the first non-done step.
func (s *Service) RetryJob(ctx context.Context, jobID string) (*JobStatus, error) {
	uid, err := uuid.Parse(strings.TrimSpace(jobID))
	if err != nil {
		return nil, fmt.Errorf("%w: invalid job_id", ErrValidation)
	}
	tag, err := s.MasterPool.Exec(ctx, `
		UPDATE provision_jobs
		SET status = 'queued', error_message = '', locked_by = '', updated_at = NOW()
		WHERE id = $1 AND status = 'failed'`, uid)
	if err != nil {
		return nil, fmt.Errorf("retry job: %s", SanitizeError(err))
	}
	if tag.RowsAffected() == 0 {
		return nil, fmt.Errorf("%w: job not found or not in failed state", ErrValidation)
	}
	_, _ = s.MasterPool.Exec(ctx, `
		UPDATE provision_job_steps
		SET status = 'pending', error_message = ''
		WHERE job_id = $1 AND status = 'failed'`, uid)
	s.signalWorker()
	return s.GetJob(ctx, jobID, false)
}

// ResetJob drops ONLY the database owned by this provision job (never reserved slugs) and marks it cancelled.
func (s *Service) ResetJob(ctx context.Context, jobID string) error {
	uid, err := uuid.Parse(strings.TrimSpace(jobID))
	if err != nil {
		return fmt.Errorf("%w: invalid job_id", ErrValidation)
	}
	var slug, dbName, status string
	err = s.MasterPool.QueryRow(ctx, `SELECT slug, database_name, status FROM provision_jobs WHERE id = $1`, uid).Scan(&slug, &dbName, &status)
	if err != nil {
		if err == pgx.ErrNoRows {
			return fmt.Errorf("%w: job %s", ErrNotFound, jobID)
		}
		return err
	}
	if IsReservedSlug(slug) {
		return fmt.Errorf("%w: cannot reset reserved slug %q", ErrReservedSlug, slug)
	}
	if err := s.dropDatabase(ctx, dbName); err != nil {
		return err
	}
	_, _ = s.MasterPool.Exec(ctx, `DELETE FROM tenants WHERE slug = $1`, slug)
	_, err = s.MasterPool.Exec(ctx, `
		UPDATE provision_jobs
		SET status = 'cancelled', error_message = 'reset by operator', one_time_password_enc = '', updated_at = NOW()
		WHERE id = $1`, uid)
	return err
}

// ExecuteJob runs all remaining non-done steps of a job idempotently under a Postgres advisory lock on slug.
func (s *Service) ExecuteJob(ctx context.Context, jobID string) error {
	uid, err := uuid.Parse(strings.TrimSpace(jobID))
	if err != nil {
		return fmt.Errorf("%w: invalid job_id", ErrValidation)
	}

	var slug, dbName string
	var reqRaw []byte
	var existingOTP string
	err = s.MasterPool.QueryRow(ctx, `
		SELECT slug, database_name, request_payload, one_time_password_enc
		FROM provision_jobs WHERE id = $1`, uid,
	).Scan(&slug, &dbName, &reqRaw, &existingOTP)
	if err != nil {
		return fmt.Errorf("load job: %s", SanitizeError(err))
	}
	if IsReservedSlug(slug) {
		return fmt.Errorf("%w: %q", ErrReservedSlug, slug)
	}

	var req Request
	if err := json.Unmarshal(reqRaw, &req); err != nil {
		return fmt.Errorf("unmarshal job request: %w", err)
	}

	// Acquire Postgres advisory lock on slug to prevent concurrent provisioning of same slug.
	lockConn, err := s.MasterPool.Acquire(ctx)
	if err != nil {
		return fmt.Errorf("acquire lock conn: %s", SanitizeError(err))
	}
	defer lockConn.Release()
	if _, err := lockConn.Exec(ctx, `SELECT pg_advisory_lock(hashtext($1))`, "nembus_provision_"+slug); err != nil {
		return fmt.Errorf("advisory lock: %s", SanitizeError(err))
	}
	defer func() {
		_, _ = lockConn.Exec(context.Background(), `SELECT pg_advisory_unlock(hashtext($1))`, "nembus_provision_"+slug)
	}()

	_, _ = s.MasterPool.Exec(ctx, `UPDATE provision_jobs SET status = 'running', heartbeat_at = NOW(), updated_at = NOW() WHERE id = $1`, uid)

	// Load published template from master DB
	lt, err := s.LoadPublishedTemplate(ctx, req.Profile)
	if err != nil {
		s.failJob(ctx, uid, "queued", err)
		return err
	}
	locale := resolveLocalePack(req)

	stepDone := func(name string) bool {
		var st string
		_ = s.MasterPool.QueryRow(ctx, `SELECT status FROM provision_job_steps WHERE job_id = $1 AND step_name = $2`, uid, name).Scan(&st)
		return st == "done"
	}
	markStep := func(name, status string, stepErr error) {
		errStr := SanitizeError(stepErr)
		switch status {
		case "running":
			_, _ = s.MasterPool.Exec(ctx, `UPDATE provision_job_steps SET status='running', started_at=NOW(), error_message='' WHERE job_id=$1 AND step_name=$2`, uid, name)
			_, _ = s.MasterPool.Exec(ctx, `UPDATE provision_jobs SET current_step=$2, heartbeat_at=NOW(), updated_at=NOW() WHERE id=$1`, uid, name)
		case "done":
			_, _ = s.MasterPool.Exec(ctx, `UPDATE provision_job_steps SET status='done', finished_at=NOW(), error_message='' WHERE job_id=$1 AND step_name=$2`, uid, name)
			_, _ = s.MasterPool.Exec(ctx, `UPDATE provision_jobs SET current_step=$2, heartbeat_at=NOW(), updated_at=NOW() WHERE id=$1`, uid, name)
		case "failed":
			_, _ = s.MasterPool.Exec(ctx, `UPDATE provision_job_steps SET status='failed', finished_at=NOW(), error_message=$3 WHERE job_id=$1 AND step_name=$2`, uid, name, errStr)
			s.failJob(ctx, uid, name, stepErr)
		}
	}

	connStr, err := s.buildTenantConnStr(dbName)
	if err != nil {
		markStep("db_created", "failed", err)
		return err
	}

	// Step 1: db_created
	if !stepDone("db_created") {
		markStep("db_created", "running", nil)
		if err := s.createDatabase(ctx, dbName); err != nil {
			markStep("db_created", "failed", err)
			return err
		}
		markStep("db_created", "done", nil)
		if s.InjectFailAfterStep == "db_created" {
			err := fmt.Errorf("injected mid-run failure after db_created")
			markStep("migrated", "failed", err)
			return err
		}
	}

	// Step 2: migrated
	if !stepDone("migrated") {
		markStep("migrated", "running", nil)
		if err := s.applyAtlasMigrations(ctx, connStr); err != nil {
			markStep("migrated", "failed", err)
			return err
		}
		markStep("migrated", "done", nil)
		if s.InjectFailAfterStep == "migrated" {
			err := fmt.Errorf("injected mid-run failure after migrated")
			markStep("catalog_applied", "failed", err)
			return err
		}
	}

	tenantPool, err := pgxpool.New(ctx, connStr)
	if err != nil {
		err = fmt.Errorf("connect tenant db: %s", SanitizeError(err))
		s.failJob(ctx, uid, "catalog_applied", err)
		return err
	}
	defer tenantPool.Close()

	// Step 3: catalog_applied (from master release!)
	if !stepDone("catalog_applied") {
		markStep("catalog_applied", "running", nil)
		mods := SliceModulesFromRelease(lt, req.EnableZATCA, req.EnableSAP)
		perms := lt.Snapshot.Permissions
		roleTpls := lt.DomainDefaults.RoleTemplates
		if !req.EnableSAP {
			// Strict SAP isolation: non-SAP tenants get zero SAP modules/permissions/role grants.
			filteredMods := make([]tenantcatalog.GoldenModule, 0, len(mods))
			for _, m := range mods {
				if !tenantcatalog.IsSAPModule(m.Code) {
					filteredMods = append(filteredMods, m)
				}
			}
			mods = filteredMods
			filteredPerms := make([]tenantcatalog.PermissionTemplate, 0, len(perms))
			for _, p := range perms {
				if !tenantcatalog.IsSAPPermissionCode(p.Code) {
					filteredPerms = append(filteredPerms, p)
				}
			}
			perms = filteredPerms
			roleTpls = tenantcatalog.StripSAPPermissionsFromRoleTemplates(roleTpls)
		}
		if len(mods) == 0 {
			err := fmt.Errorf("template %s yielded zero modules", lt.TemplateCode)
			markStep("catalog_applied", "failed", err)
			return err
		}
		if err := s.applyCatalogFromRelease(ctx, tenantPool, mods, perms, roleTpls, false, lt.ReleaseVersion); err != nil {
			markStep("catalog_applied", "failed", err)
			return err
		}
		markStep("catalog_applied", "done", nil)
		if s.InjectFailAfterStep == "catalog_applied" {
			err := fmt.Errorf("injected mid-run failure after catalog_applied")
			markStep("org_store_admin", "failed", err)
			return err
		}
	}

	// Step 4: org_store_admin
	var orgID int32
	var storeIDs []int32
	var adminID int32
	var oneTimePw string
	if existingOTP != "" {
		oneTimePw = decodeOneTimePassword(existingOTP)
	}
	if !stepDone("org_store_admin") {
		markStep("org_store_admin", "running", nil)
		orgID, err = s.createOrganization(ctx, tenantPool, req, lt, locale)
		if err != nil {
			markStep("org_store_admin", "failed", err)
			return err
		}
		storeIDs, err = s.createStores(ctx, tenantPool, orgID, req, locale)
		if err != nil {
			markStep("org_store_admin", "failed", err)
			return err
		}
		if oneTimePw == "" {
			oneTimePw, err = GenerateOneTimePassword(18)
			if err != nil {
				markStep("org_store_admin", "failed", err)
				return err
			}
			_, _ = s.MasterPool.Exec(ctx, `UPDATE provision_jobs SET one_time_password_enc = $2 WHERE id = $1`, uid, encodeOneTimePassword(oneTimePw))
		}
		adminID, err = s.createAdminUser(ctx, tenantPool, orgID, req, oneTimePw)
		if err != nil {
			markStep("org_store_admin", "failed", err)
			return err
		}
		markStep("org_store_admin", "done", nil)
		if s.InjectFailAfterStep == "org_store_admin" {
			err := fmt.Errorf("injected mid-run failure after org_store_admin")
			markStep("master_data", "failed", err)
			return err
		}
	} else {
		// Rehydrate orgID / storeIDs / adminID for resume
		_ = tenantPool.QueryRow(ctx, `SELECT id FROM organizations ORDER BY id ASC LIMIT 1`).Scan(&orgID)
		rows, _ := tenantPool.Query(ctx, `SELECT id FROM stores WHERE organization_id = $1 ORDER BY id ASC`, orgID)
		if rows != nil {
			for rows.Next() {
				var sid int32
				if rows.Scan(&sid) == nil {
					storeIDs = append(storeIDs, sid)
				}
			}
			rows.Close()
		}
		_ = tenantPool.QueryRow(ctx, `SELECT id FROM users WHERE username = $1 LIMIT 1`, req.AdminUsername).Scan(&adminID)
	}

	var sapAgentKey string
	// Step 5: master_data (all §2A domains + products + price lists + customer)
	if !stepDone("master_data") {
		markStep("master_data", "running", nil)
		k, err := s.seedAllDomains(ctx, tenantPool, orgID, storeIDs, lt, req, locale)
		if err != nil {
			markStep("master_data", "failed", err)
			return err
		}
		sapAgentKey = k
		markStep("master_data", "done", nil)
		if s.InjectFailAfterStep == "master_data" {
			err := fmt.Errorf("injected mid-run failure after master_data")
			markStep("verified", "failed", err)
			return err
		}
	}

	// Step 6: verified (in-flight cross-domain integrity check)
	if !stepDone("verified") {
		markStep("verified", "running", nil)
		rep, err := s.verifyTenantPool(ctx, tenantPool, slug, lt.ReleaseVersion, lt.ReleaseHash)
		if err != nil || !rep.Passed {
			if err == nil {
				err = fmt.Errorf("tenant verification failed: %s", strings.Join(rep.Errors, "; "))
			}
			markStep("verified", "failed", err)
			return err
		}
		markStep("verified", "done", nil)
	}

	// Step 7: active (register master tenants row + finalize job)
	markStep("active", "running", nil)
	var tenantID string
	err = s.MasterPool.QueryRow(ctx, `SELECT id::text FROM tenants WHERE slug = $1`, req.Slug).Scan(&tenantID)
	if err == pgx.ErrNoRows {
		tenantID, err = s.upsertMasterTenantRow(ctx, req, connStr, orgID, lt)
		if err != nil {
			markStep("active", "failed", err)
			return err
		}
	} else if err != nil {
		markStep("active", "failed", err)
		return err
	}

	res := &Result{
		TenantID:           tenantID,
		Slug:               req.Slug,
		Database:           dbName,
		OrganizationID:     orgID,
		AdminUserID:        adminID,
		AdminUsername:      req.AdminUsername,
		MustChangePassword: true,
		CatalogVersion:     lt.ReleaseVersion,
		CatalogHash:        lt.ReleaseHash,
		Template:           string(lt.TemplateCode),
	}
	if req.EnableSAP {
		snippet := map[string]any{
			"tenant_slug":        req.Slug,
			"cloud_url":          "http://localhost:3000",
			"migrator_user":      "sap_migrator_" + strings.ReplaceAll(req.Slug, "-", "_"),
			"agent_manifest_url": "/api/v1/sap/agent/sync-manifest",
			"control_panel_url":  "/api/v1/sap/control-panel/sync-scope",
			"note":               "Configure SAP Business One Service Layer credentials locally; never commit secrets.",
		}
		if strings.TrimSpace(sapAgentKey) != "" {
			snippet["agent_id"] = "default-agent"
			snippet["agent_api_key"] = sapAgentKey
			snippet["agent_api_key_hint"] = "store securely; shown once"
		}
		res.SAPAgentSnippet = snippet
	}
	resJSON, _ := json.Marshal(res)
	markStep("active", "done", nil)
	_, err = s.MasterPool.Exec(ctx, `
		UPDATE provision_jobs
		SET status = 'active', current_step = 'active', error_message = '', result_payload = $2::jsonb, locked_by = '', updated_at = NOW()
		WHERE id = $1`, uid, resJSON)
	return err
}

func (s *Service) failJob(ctx context.Context, uid uuid.UUID, step string, err error) {
	_, _ = s.MasterPool.Exec(ctx, `
		UPDATE provision_jobs
		SET status = 'failed', current_step = $2, error_message = $3, locked_by = '', updated_at = NOW()
		WHERE id = $1`, uid, step, SanitizeError(err))
}
