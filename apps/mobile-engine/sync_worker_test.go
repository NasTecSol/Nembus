package mobileengine

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/NasTecSol/nembus-core/grpc/syncpb"
	"github.com/NasTecSol/nembus-mobile-engine/internal/offline"
	"github.com/gin-gonic/gin"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
)

type testSyncGRPCServer struct {
	syncpb.UnimplementedSyncServiceServer

	mu            sync.Mutex
	requiredToken string
	received      []*syncpb.SyncEvent
	authHeaders   []string
	pushAttempts  int
}

func (s *testSyncGRPCServer) StreamPush(stream syncpb.SyncService_StreamPushServer) error {
	s.mu.Lock()
	s.pushAttempts++
	required := s.requiredToken
	s.mu.Unlock()

	var authHeader, syncTok string
	if md, ok := metadata.FromIncomingContext(stream.Context()); ok {
		if vals := md.Get("authorization"); len(vals) > 0 {
			authHeader = vals[0]
		}
		if vals := md.Get(syncpb.SyncTokenMetadataKey); len(vals) > 0 {
			syncTok = vals[0]
		}
	}

	s.mu.Lock()
	s.authHeaders = append(s.authHeaders, authHeader)
	s.mu.Unlock()

	if required != "" && syncTok != required && authHeader != "Bearer "+required {
		return status.Error(codes.Unauthenticated, "token expired")
	}

	for {
		ev, err := stream.Recv()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}

		sum := sha256.Sum256(ev.PayloadJson)
		shaHex := hex.EncodeToString(sum[:])

		s.mu.Lock()
		s.received = append(s.received, ev)
		s.mu.Unlock()

		ack := &syncpb.SyncAck{
			Id:         ev.Id,
			OutboxUuid: ev.OutboxUuid,
			EntityType: ev.EntityType,
			EntityKey:  ev.EntityKey,
			Success:    ev.Sha256 == shaHex,
			Sha256:     shaHex,
		}
		if !ack.Success {
			ack.ErrorMessage = "sha256 mismatch"
		}
		if err := stream.Send(ack); err != nil {
			return err
		}
	}
}

func (s *testSyncGRPCServer) snapshot() (received []*syncpb.SyncEvent, attempts int, headers []string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	received = append([]*syncpb.SyncEvent(nil), s.received...)
	headers = append([]string(nil), s.authHeaders...)
	return received, s.pushAttempts, headers
}

func startTestSyncGRPCServer(t *testing.T, requiredToken string) (string, *testSyncGRPCServer) {
	t.Helper()
	lis, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen 127.0.0.1:0: %v", err)
	}
	srv := grpc.NewServer()
	mock := &testSyncGRPCServer{requiredToken: requiredToken}
	syncpb.RegisterSyncServiceServer(srv, mock)

	go func() {
		_ = srv.Serve(lis)
	}()
	t.Cleanup(func() {
		srv.Stop()
		_ = lis.Close()
	})
	return lis.Addr().String(), mock
}

func newTestSyncEngine(t *testing.T, grpcAddr string) (*EngineInstance, *gin.Engine) {
	t.Helper()
	gin.SetMode(gin.TestMode)

	db := openTestSQLiteWithMigrations(t)
	ctx, cancel := context.WithCancel(context.Background())

	inst := &EngineInstance{
		ctx:        ctx,
		cancel:     cancel,
		db:         db,
		grpcAddr:   grpcAddr,
		localToken: "test-local-token",
		running:    true,
	}

	router := gin.New()
	api := router.Group("/api")
	inst.registerSyncRoutes(api)

	t.Cleanup(func() {
		cancel()
		cleanupSyncWorker(inst)
		inst.wg.Wait()
	})

	return inst, router
}

func decodeSyncStatusResponse(t *testing.T, body []byte) (int, string, SyncStatus) {
	t.Helper()
	var resp struct {
		Code    int        `json:"code"`
		Message string     `json:"message"`
		Data    SyncStatus `json:"data"`
	}
	if err := json.Unmarshal(body, &resp); err != nil {
		t.Fatalf("decode sync status response %q: %v", string(body), err)
	}
	return resp.Code, resp.Message, resp.Data
}

func makeFakeOfflineJWT(t *testing.T) string {
	t.Helper()
	hdr := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"HS256","typ":"JWT"}`))
	payload := base64.RawURLEncoding.EncodeToString([]byte(`{"sub":"1","offline":true,"exp":9999999999}`))
	sig := base64.RawURLEncoding.EncodeToString([]byte(`dummy-sig`))
	return hdr + "." + payload + "." + sig
}

func makeFakeCloudJWT(t *testing.T, tag string) string {
	t.Helper()
	hdr := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"HS256","typ":"JWT"}`))
	payload := base64.RawURLEncoding.EncodeToString([]byte(`{"sub":"` + tag + `","exp":9999999999}`))
	sig := base64.RawURLEncoding.EncodeToString([]byte(`sig-` + tag))
	return hdr + "." + payload + "." + sig
}

func TestSyncWorker_StreamPushDrainsOutboxAndUpdatesStatus(t *testing.T) {
	validJWT := makeFakeCloudJWT(t, "valid-cloud-jwt-123")
	grpcAddr, mockSrv := startTestSyncGRPCServer(t, validJWT)
	inst, router := newTestSyncEngine(t, grpcAddr)
	db := inst.dbConn()

	// Seed pending outbox records (customers + cashier_sessions).
	if err := offline.EnqueueOutboxRecord(db, "customers", "101", "INSERT", map[string]interface{}{
		"id":              101,
		"organization_id": 1,
		"customer_code":   "CUST-101",
		"name":            "Acme Walk-In",
		"is_active":       true,
	}, 10, "corr-cust-101"); err != nil {
		t.Fatalf("enqueue customer: %v", err)
	}
	if err := offline.EnqueueOutboxRecord(db, "cashier_sessions", "201", "INSERT", map[string]interface{}{
		"id":              201,
		"cashier_id":      1,
		"pos_terminal_id": 1,
		"session_number":  "SES-201",
		"opening_time":    "2026-12-05T08:00:00Z",
		"opening_balance": 500.0,
		"status":          "open",
	}, 20, "corr-ses-201"); err != nil {
		t.Fatalf("enqueue cashier_session: %v", err)
	}

	// Verify initial GET /api/mobile/sync/status shows 2 pending, 0 synced.
	recStatus0 := httptest.NewRecorder()
	reqStatus0 := httptest.NewRequest(http.MethodGet, "/api/mobile/sync/status", nil)
	router.ServeHTTP(recStatus0, reqStatus0)
	if recStatus0.Code != http.StatusOK {
		t.Fatalf("expected 200 on initial status, got %d: %s", recStatus0.Code, recStatus0.Body.String())
	}
	_, _, st0 := decodeSyncStatusResponse(t, recStatus0.Body.Bytes())
	if st0.Pending != 2 || st0.Synced != 0 || st0.PausedForAuth {
		t.Fatalf("unexpected initial status: %+v", st0)
	}

	// Trigger POST /api/mobile/sync/now with tenant_slug and valid Bearer JWT.
	recSync := httptest.NewRecorder()
	reqSync := httptest.NewRequest(http.MethodPost, "/api/mobile/sync/now", bytes.NewBufferString(`{"tenant_slug":"acme-pos"}`))
	reqSync.Header.Set("Content-Type", "application/json")
	reqSync.Header.Set("Authorization", "Bearer "+validJWT)
	router.ServeHTTP(recSync, reqSync)

	if recSync.Code != http.StatusOK {
		t.Fatalf("expected 200 from POST /api/mobile/sync/now, got %d: %s", recSync.Code, recSync.Body.String())
	}
	code, _, syncData := decodeSyncStatusResponse(t, recSync.Body.Bytes())
	if code != http.StatusOK {
		t.Fatalf("expected code=200 in body, got %d", code)
	}
	if syncData.Pending != 0 || syncData.Synced != 2 || syncData.Failed != 0 || syncData.PausedForAuth {
		t.Fatalf("unexpected sync response status: %+v", syncData)
	}
	if syncData.LastSyncAt == "" {
		t.Fatalf("expected non-empty last_sync_at after successful sync")
	}

	// Verify gRPC server received both items with proper tenant slug and auth header.
	received, _, headers := mockSrv.snapshot()
	if len(received) != 2 {
		t.Fatalf("expected 2 gRPC StreamPush events, got %d", len(received))
	}
	for _, ev := range received {
		if ev.TenantSlug != "acme-pos" {
			t.Errorf("expected TenantSlug 'acme-pos', got %q", ev.TenantSlug)
		}
	}
	if len(headers) == 0 || headers[0] != "Bearer "+validJWT {
		t.Errorf("expected gRPC authorization metadata 'Bearer %s', got %v", validJWT, headers)
	}

	// Verify GET /api/mobile/sync/status reflects live SQLite counts (pending=0, synced=2, paused_for_auth=false).
	recStatus1 := httptest.NewRecorder()
	reqStatus1 := httptest.NewRequest(http.MethodGet, "/api/mobile/sync/status", nil)
	router.ServeHTTP(recStatus1, reqStatus1)
	if recStatus1.Code != http.StatusOK {
		t.Fatalf("expected 200 on post-sync status, got %d: %s", recStatus1.Code, recStatus1.Body.String())
	}
	_, _, st1 := decodeSyncStatusResponse(t, recStatus1.Body.Bytes())
	if st1.Pending != 0 || st1.Synced != 2 || st1.Failed != 0 || st1.PausedForAuth {
		t.Fatalf("unexpected post-sync status: %+v", st1)
	}
}

func TestSyncWorker_UnauthenticatedPausesAndResumesWithFreshJWT(t *testing.T) {
	expiredJWT := makeFakeCloudJWT(t, "expired-jwt-000")
	freshJWT := makeFakeCloudJWT(t, "fresh-cloud-jwt-456")
	grpcAddr, mockSrv := startTestSyncGRPCServer(t, freshJWT)
	inst, router := newTestSyncEngine(t, grpcAddr)
	db := inst.dbConn()

	// Seed 2 pending outbox records.
	if err := offline.EnqueueOutboxRecord(db, "customers", "301", "INSERT", map[string]interface{}{
		"id":              301,
		"organization_id": 1,
		"customer_code":   "CUST-301",
		"name":            "Paused Customer",
		"is_active":       true,
	}, 10, "corr-301"); err != nil {
		t.Fatalf("enqueue customer: %v", err)
	}
	if err := offline.EnqueueOutboxRecord(db, "cashier_sessions", "401", "INSERT", map[string]interface{}{
		"id":              401,
		"cashier_id":      1,
		"pos_terminal_id": 1,
		"session_number":  "SES-401",
		"opening_time":    "2026-12-05T09:00:00Z",
		"opening_balance": 250.0,
		"status":          "open",
	}, 20, "corr-401"); err != nil {
		t.Fatalf("enqueue cashier_session: %v", err)
	}

	// Step 1: Call POST /api/mobile/sync/now with an expired JWT -> upstream returns codes.Unauthenticated.
	rec401 := httptest.NewRecorder()
	req401 := httptest.NewRequest(http.MethodPost, "/api/mobile/sync/now", bytes.NewBufferString(`{"tenant_slug":"riyadh-store"}`))
	req401.Header.Set("Content-Type", "application/json")
	req401.Header.Set("Authorization", "Bearer "+expiredJWT)
	router.ServeHTTP(rec401, req401)

	if rec401.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 when upstream returns codes.Unauthenticated, got %d: %s", rec401.Code, rec401.Body.String())
	}
	_, _, st401 := decodeSyncStatusResponse(t, rec401.Body.Bytes())
	if !st401.PausedForAuth {
		t.Fatalf("expected paused_for_auth=true after 401, got %+v", st401)
	}
	if st401.Status != "paused_for_auth" {
		t.Fatalf("expected status='paused_for_auth', got %q", st401.Status)
	}
	if st401.Pending != 2 || st401.Synced != 0 || st401.Failed != 0 {
		t.Fatalf("expected items to remain pending (not dropped/failed) on 401, got %+v", st401)
	}

	// Verify SQLite items still have status='pending' and retry_count=0.
	var pendingCount, totalRetries int
	if err := db.QueryRow(`SELECT COUNT(*), COALESCE(SUM(retry_count), 0) FROM sync_queue WHERE status = 'pending'`).Scan(&pendingCount, &totalRetries); err != nil {
		t.Fatalf("query sync_queue: %v", err)
	}
	if pendingCount != 2 || totalRetries != 0 {
		t.Fatalf("expected 2 pending items with 0 retries after Unauthenticated, got pending=%d retries=%d", pendingCount, totalRetries)
	}

	_, attemptsAfter401, _ := mockSrv.snapshot()

	// Step 2: Background trigger while paused must NOT retry against Cloud.
	inst.TriggerSyncAsync()
	time.Sleep(80 * time.Millisecond)
	_, attemptsWhilePaused, _ := mockSrv.snapshot()
	if attemptsWhilePaused != attemptsAfter401 {
		t.Fatalf("expected background worker to stay paused for auth; attempts grew from %d to %d", attemptsAfter401, attemptsWhilePaused)
	}

	// Step 3: Supplying an offline JWT must NOT clear paused_for_auth.
	recOffline := httptest.NewRecorder()
	reqOffline := httptest.NewRequest(http.MethodPost, "/api/mobile/sync/now", bytes.NewBufferString(`{"tenant_slug":"riyadh-store"}`))
	reqOffline.Header.Set("Content-Type", "application/json")
	reqOffline.Header.Set("Authorization", "Bearer "+makeFakeOfflineJWT(t))
	router.ServeHTTP(recOffline, reqOffline)
	if recOffline.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 when supplying offline JWT while paused, got %d: %s", recOffline.Code, recOffline.Body.String())
	}
	_, _, stOffline := decodeSyncStatusResponse(t, recOffline.Body.Bytes())
	if !stOffline.PausedForAuth {
		t.Fatalf("expected paused_for_auth to remain true after offline JWT, got %+v", stOffline)
	}

	// Step 3b: Re-sending the SAME rejected expired JWT must NOT clear paused_for_auth or hit Cloud.
	recStale := httptest.NewRecorder()
	reqStale := httptest.NewRequest(http.MethodPost, "/api/mobile/sync/now", bytes.NewBufferString(`{"tenant_slug":"riyadh-store"}`))
	reqStale.Header.Set("Content-Type", "application/json")
	reqStale.Header.Set("Authorization", "Bearer "+expiredJWT)
	router.ServeHTTP(recStale, reqStale)
	if recStale.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 when re-sending rejected expired JWT while paused, got %d: %s", recStale.Code, recStale.Body.String())
	}
	_, _, stStale := decodeSyncStatusResponse(t, recStale.Body.Bytes())
	if !stStale.PausedForAuth {
		t.Fatalf("expected paused_for_auth to remain true after re-sending rejected expired JWT, got %+v", stStale)
	}
	_, attemptsAfterStale, _ := mockSrv.snapshot()
	if attemptsAfterStale != attemptsAfter401 {
		t.Fatalf("expected no upstream gRPC call when re-sending rejected JWT; attempts grew from %d to %d", attemptsAfter401, attemptsAfterStale)
	}

	// Step 4: Supply a fresh Cloud JWT on the next POST /api/mobile/sync/now -> clears paused_for_auth and drains queue.
	recResume := httptest.NewRecorder()
	reqResume := httptest.NewRequest(http.MethodPost, "/api/mobile/sync/now", bytes.NewBufferString(`{"tenant_slug":"riyadh-store"}`))
	reqResume.Header.Set("Content-Type", "application/json")
	reqResume.Header.Set("Authorization", "Bearer "+freshJWT)
	router.ServeHTTP(recResume, reqResume)

	if recResume.Code != http.StatusOK {
		t.Fatalf("expected 200 after providing fresh JWT, got %d: %s", recResume.Code, recResume.Body.String())
	}
	_, _, stResume := decodeSyncStatusResponse(t, recResume.Body.Bytes())
	if stResume.PausedForAuth {
		t.Fatalf("expected paused_for_auth=false after fresh JWT, got %+v", stResume)
	}
	if stResume.Pending != 0 || stResume.Synced != 2 || stResume.Failed != 0 {
		t.Fatalf("expected queue drained (pending=0, synced=2, failed=0), got %+v", stResume)
	}
	if strings.TrimSpace(stResume.LastError) != "" {
		t.Fatalf("expected last_error cleared after successful resume, got %q", stResume.LastError)
	}

	received, _, _ := mockSrv.snapshot()
	if len(received) != 2 {
		t.Fatalf("expected 2 events delivered after resume, got %d", len(received))
	}
}

func TestSyncWorker_TriggerSyncAsyncCoalescesAndDrains(t *testing.T) {
	asyncJWT := makeFakeCloudJWT(t, "async-cloud-jwt-789")
	grpcAddr, mockSrv := startTestSyncGRPCServer(t, asyncJWT)
	inst, _ := newTestSyncEngine(t, grpcAddr)
	db := inst.dbConn()

	if err := offline.EnqueueOutboxRecord(db, "customers", "501", "INSERT", map[string]interface{}{
		"id":              501,
		"organization_id": 1,
		"customer_code":   "CUST-501",
		"name":            "Async Customer",
		"is_active":       true,
	}, 10, "corr-501"); err != nil {
		t.Fatalf("enqueue customer: %v", err)
	}

	inst.SetSyncAuthToken(asyncJWT)
	for i := 0; i < 10; i++ {
		inst.TriggerSyncAsync()
	}

	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		received, _, _ := mockSrv.snapshot()
		if len(received) == 1 {
			break
		}
		time.Sleep(25 * time.Millisecond)
	}

	received, _, _ := mockSrv.snapshot()
	if len(received) != 1 {
		t.Fatalf("expected 1 async pushed event, got %d", len(received))
	}

	w := getOrCreateSyncWorker(inst)
	st := w.Status(context.Background())
	if st.Pending != 0 || st.Synced != 1 || st.PausedForAuth {
		t.Fatalf("unexpected status after async drain: %+v", st)
	}
}
