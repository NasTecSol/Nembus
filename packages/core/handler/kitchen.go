package handler

import (
	"encoding/json"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

type KitchenHandler struct {
	useCase *usecase.KitchenUseCase
}

type kitchenPairing struct {
	Tenant    string
	StoreID   int32
	StationID uuid.UUID
	ExpiresAt time.Time
}

var kitchenPairings = struct {
	sync.Mutex
	codes map[string]kitchenPairing
}{codes: make(map[string]kitchenPairing)}

func NewKitchenHandler(uc *usecase.KitchenUseCase) *KitchenHandler {
	return &KitchenHandler{useCase: uc}
}

func kitchenRepo(c *gin.Context, uc *usecase.KitchenUseCase) bool {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok || repo == nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "repository not found in context", nil))
		c.Abort()
		return false
	}
	uc.SetRepository(repo)
	return true
}

func kitchenPool(c *gin.Context) *pgxpool.Pool {
	p, ok := c.Request.Context().Value(middleware.PoolKey).(*pgxpool.Pool)
	if !ok || p == nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "tenant database not available", nil))
		return nil
	}
	return p
}

func kitchenError(c *gin.Context, status int, message string) {
	c.JSON(status, utils.NewResponse(status, message, nil))
}

type kitchenStationInput struct {
	Code         string `json:"code"`
	Name         string `json:"name"`
	OutputMode   string `json:"output_mode"`
	OutputDevice string `json:"output_device_id"`
	DisplayOrder int32  `json:"display_order"`
	IsActive     *bool  `json:"is_active"`
}

func (h *KitchenHandler) ListStations(c *gin.Context) {
	if !kitchenRepo(c, h.useCase) {
		return
	}
	storeID, err := strconv.ParseInt(c.Param("store_id"), 10, 32)
	if err != nil {
		kitchenError(c, http.StatusBadRequest, "invalid store_id")
		return
	}
	resp := h.useCase.ListStations(c.Request.Context(), int32(storeID))
	if resp.StatusCode != utils.CodeOK {
		c.JSON(resp.StatusCode, resp)
		return
	}
	type station struct {
		ID             uuid.UUID       `json:"id"`
		StoreID        int32           `json:"store_id"`
		Code           string          `json:"code"`
		Name           string          `json:"name"`
		OutputMode     string          `json:"output_mode"`
		OutputDeviceID *string         `json:"output_device_id"`
		IsActive       bool            `json:"is_active"`
		DisplayOrder   int32           `json:"display_order"`
		Metadata       json.RawMessage `json:"metadata"`
		CreatedAt      time.Time       `json:"created_at"`
		UpdatedAt      time.Time       `json:"updated_at"`
	}
	rows := resp.Data.([]repository.KitchenStation)
	items := make([]station, 0, len(rows))
	for _, v := range rows {
		items = append(items, station{
			ID: v.ID, StoreID: v.StoreID, Code: v.Code, Name: v.Name, OutputMode: v.OutputMode,
			OutputDeviceID: optionalText(v.OutputDeviceID), IsActive: v.IsActive, DisplayOrder: v.DisplayOrder,
			Metadata: v.Metadata, CreatedAt: v.CreatedAt.Time, UpdatedAt: v.UpdatedAt.Time,
		})
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "kitchen stations fetched", items))
}

func (h *KitchenHandler) CreateStation(c *gin.Context) {
	if !kitchenRepo(c, h.useCase) {
		return
	}
	storeID, err := strconv.ParseInt(c.Param("store_id"), 10, 32)
	if err != nil {
		kitchenError(c, 400, "invalid store_id")
		return
	}
	var in kitchenStationInput
	if err := c.ShouldBindJSON(&in); err != nil {
		kitchenError(c, 400, err.Error())
		return
	}
	in.Code, in.Name, in.OutputMode = strings.ToUpper(strings.TrimSpace(in.Code)), strings.TrimSpace(in.Name), strings.ToLower(strings.TrimSpace(in.OutputMode))
	if in.Code == "" || in.Name == "" {
		kitchenError(c, 400, "code and name are required")
		return
	}
	if in.OutputMode == "" {
		in.OutputMode = "display"
	}
	if !validKitchenOutput(in.OutputMode) {
		kitchenError(c, 400, "output_mode must be display, printer, or both")
		return
	}
	if (in.OutputMode == "printer" || in.OutputMode == "both") && strings.TrimSpace(in.OutputDevice) == "" {
		kitchenError(c, 400, "output_device_id is required for printer and combined stations")
		return
	}
	active := true
	if in.IsActive != nil {
		active = *in.IsActive
	}
	resp := h.useCase.CreateStation(c.Request.Context(), repository.CreateKitchenStationParams{
		StoreID:      int32(storeID),
		Code:         in.Code,
		Name:         in.Name,
		OutputMode:   in.OutputMode,
		Column5:      in.OutputDevice,
		IsActive:     active,
		DisplayOrder: in.DisplayOrder,
	})
	c.JSON(resp.StatusCode, resp)
}

func (h *KitchenHandler) UpdateStation(c *gin.Context) {
	if !kitchenRepo(c, h.useCase) {
		return
	}
	id, err := uuid.Parse(c.Param("station_id"))
	if err != nil {
		kitchenError(c, 400, "invalid station_id")
		return
	}
	var in kitchenStationInput
	if err := c.ShouldBindJSON(&in); err != nil {
		kitchenError(c, 400, err.Error())
		return
	}
	in.Name, in.OutputMode = strings.TrimSpace(in.Name), strings.ToLower(strings.TrimSpace(in.OutputMode))
	if in.Name == "" || !validKitchenOutput(in.OutputMode) {
		kitchenError(c, 400, "name and a valid output_mode are required")
		return
	}
	if (in.OutputMode == "printer" || in.OutputMode == "both") && strings.TrimSpace(in.OutputDevice) == "" {
		kitchenError(c, 400, "output_device_id is required for printer and combined stations")
		return
	}
	active := true
	if in.IsActive != nil {
		active = *in.IsActive
	}
	resp := h.useCase.UpdateStation(c.Request.Context(), repository.UpdateKitchenStationParams{
		ID:           id,
		Name:         in.Name,
		OutputMode:   in.OutputMode,
		Column4:      in.OutputDevice,
		IsActive:     active,
		DisplayOrder: in.DisplayOrder,
	})
	c.JSON(resp.StatusCode, resp)
}

func (h *KitchenHandler) SetMenuItemRoutes(c *gin.Context) {
	if !kitchenRepo(c, h.useCase) {
		return
	}
	storeID, err := strconv.ParseInt(c.Param("store_id"), 10, 32)
	if err != nil {
		kitchenError(c, 400, "invalid store_id")
		return
	}
	menuItemID, err := strconv.ParseInt(c.Param("menu_item_id"), 10, 32)
	if err != nil {
		kitchenError(c, 400, "invalid menu_item_id")
		return
	}
	var in struct {
		StationIDs []uuid.UUID `json:"station_ids"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		kitchenError(c, 400, err.Error())
		return
	}
	if len(in.StationIDs) == 0 {
		kitchenError(c, 400, "assign at least one kitchen station")
		return
	}
	p := kitchenPool(c)
	if p == nil {
		return
	}
	resp := h.useCase.SetMenuItemRoutes(c.Request.Context(), p, int32(storeID), int32(menuItemID), in.StationIDs)
	c.JSON(resp.StatusCode, resp)
}

func (h *KitchenHandler) GetMenuItemRoutes(c *gin.Context) {
	if !kitchenRepo(c, h.useCase) {
		return
	}
	menuItemID, err := strconv.ParseInt(c.Param("menu_item_id"), 10, 32)
	if err != nil {
		kitchenError(c, 400, "invalid menu_item_id")
		return
	}
	resp := h.useCase.GetMenuItemRoutes(c.Request.Context(), int32(menuItemID))
	c.JSON(resp.StatusCode, resp)
}

func (h *KitchenHandler) SubmitOrder(c *gin.Context) {
	if !kitchenRepo(c, h.useCase) {
		return
	}
	orderID, err := uuid.Parse(c.Param("order_id"))
	if err != nil {
		kitchenError(c, 400, "invalid order_id")
		return
	}
	var in struct {
		SubmissionID uuid.UUID `json:"submission_id"`
	}
	if err := c.ShouldBindJSON(&in); err != nil || in.SubmissionID == uuid.Nil {
		kitchenError(c, 400, "submission_id must be a UUID")
		return
	}
	p := kitchenPool(c)
	if p == nil {
		return
	}
	resp := h.useCase.SubmitOrder(c.Request.Context(), p, orderID, in.SubmissionID)
	c.JSON(resp.StatusCode, resp)
}

func (h *KitchenHandler) ListStationTasks(c *gin.Context) {
	if !kitchenRepo(c, h.useCase) {
		return
	}
	stationID, err := uuid.Parse(c.Param("station_id"))
	if err != nil {
		kitchenError(c, 400, "invalid station_id")
		return
	}
	resp := h.useCase.ListStationTasks(c.Request.Context(), stationID)
	if resp.StatusCode != utils.CodeOK {
		c.JSON(resp.StatusCode, resp)
		return
	}
	type task struct {
		ID           uuid.UUID       `json:"id"`
		StoreID      int32           `json:"store_id"`
		OrderID      uuid.UUID       `json:"order_id"`
		OrderItemID  uuid.UUID       `json:"order_item_id"`
		StationID    uuid.UUID       `json:"station_id"`
		SubmissionID uuid.UUID       `json:"submission_id"`
		ItemSnapshot json.RawMessage `json:"item_snapshot"`
		Quantity     float64         `json:"quantity"`
		Status       string          `json:"status"`
		Version      int32           `json:"version"`
		QueuedAt     time.Time       `json:"queued_at"`
		StartedAt    *time.Time      `json:"started_at"`
		ReadyAt      *time.Time      `json:"ready_at"`
		ServedAt     *time.Time      `json:"served_at"`
		CancelledAt  *time.Time      `json:"cancelled_at"`
		CreatedAt    time.Time       `json:"created_at"`
		UpdatedAt    time.Time       `json:"updated_at"`
		OrderNumber  string          `json:"order_number"`
		OrderType    string          `json:"order_type"`
		TableID      *int32          `json:"table_id"`
		TableName    string          `json:"table_name"`
	}
	rows := resp.Data.([]repository.ListKitchenStationTasksRow)
	items := make([]task, 0, len(rows))
	for _, v := range rows {
		items = append(items, task{
			ID: v.ID, StoreID: v.StoreID, OrderID: v.OrderID, OrderItemID: v.OrderItemID,
			StationID: v.StationID, SubmissionID: v.SubmissionID, ItemSnapshot: v.ItemSnapshot,
			Quantity: v.Quantity, Status: v.Status, Version: v.Version,
			QueuedAt: v.QueuedAt.Time, StartedAt: optionalTime(v.StartedAt), ReadyAt: optionalTime(v.ReadyAt),
			ServedAt: optionalTime(v.ServedAt), CancelledAt: optionalTime(v.CancelledAt),
			CreatedAt: v.CreatedAt.Time, UpdatedAt: v.UpdatedAt.Time,
			OrderNumber: v.OrderNumber, OrderType: v.OrderType, TableID: optionalInt32(v.TableID), TableName: v.TableName,
		})
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "station tasks fetched", items))
}

// CreatePairCode creates a short-lived, one-use pairing code. The code is exchanged
// for a station-scoped JWT and is never itself an API credential.
func (h *KitchenHandler) CreatePairCode(c *gin.Context) {
	if !kitchenRepo(c, h.useCase) {
		return
	}
	stationID, err := uuid.Parse(c.Param("station_id"))
	if err != nil {
		kitchenError(c, 400, "invalid station_id")
		return
	}
	storeID, respErr := h.useCase.ActiveStationStore(c.Request.Context(), stationID)
	if respErr != nil {
		c.JSON(respErr.StatusCode, respErr)
		return
	}
	pair := kitchenPairing{StationID: stationID, StoreID: storeID}
	pair.Tenant, _ = c.Request.Context().Value(middleware.TenantSlugKey).(string)
	if pair.Tenant == "" {
		kitchenError(c, 400, "tenant context missing")
		return
	}
	pair.ExpiresAt = time.Now().Add(2 * time.Minute)
	code := strings.ToUpper(strings.ReplaceAll(uuid.NewString(), "-", "")[:8])
	kitchenPairings.Lock()
	kitchenPairings.codes[code] = pair
	for key, value := range kitchenPairings.codes {
		if time.Now().After(value.ExpiresAt) {
			delete(kitchenPairings.codes, key)
		}
	}
	kitchenPairings.Unlock()
	c.JSON(200, utils.NewResponse(utils.CodeOK, "pairing code created", gin.H{"code": code, "expires_at": pair.ExpiresAt}))
}

func (h *KitchenHandler) ExchangePairCode(c *gin.Context) {
	var in struct {
		Code string `json:"code"`
	}
	if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.Code) == "" {
		kitchenError(c, 400, "code is required")
		return
	}
	kitchenPairings.Lock()
	pair, ok := kitchenPairings.codes[strings.ToUpper(strings.TrimSpace(in.Code))]
	delete(kitchenPairings.codes, strings.ToUpper(strings.TrimSpace(in.Code)))
	kitchenPairings.Unlock()
	if !ok || time.Now().After(pair.ExpiresAt) {
		kitchenError(c, 401, "pairing code is invalid or expired")
		return
	}
	secret := os.Getenv("JWT_SECRET")
	if secret == "" {
		kitchenError(c, 500, "JWT_SECRET not configured")
		return
	}
	now := time.Now()
	claims := jwt.MapClaims{"iss": "nembus-kitchen", "sub": pair.StationID.String(), "token_use": "kitchen_station", "tenant_id": pair.Tenant, "store_id": pair.StoreID, "station_id": pair.StationID.String(), "iat": now.Unix(), "exp": now.Add(4 * time.Hour).Unix(), "jti": uuid.NewString()}
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(secret))
	if err != nil {
		kitchenError(c, 500, "could not issue station session")
		return
	}
	c.JSON(200, utils.NewResponse(utils.CodeOK, "station paired", gin.H{"access_token": token, "expires_at": now.Add(4 * time.Hour), "store_id": pair.StoreID, "station_id": pair.StationID}))
}

func (h *KitchenHandler) ListDisplayTasks(c *gin.Context) {
	claims, _ := c.Get(string(middleware.ClaimsKey))
	m, _ := claims.(jwt.MapClaims)
	stationID, _ := m["station_id"].(string)
	parsed, err := uuid.Parse(stationID)
	if err != nil {
		kitchenError(c, 401, "invalid station session")
		return
	}
	c.Params = append(c.Params, gin.Param{Key: "station_id", Value: parsed.String()})
	h.ListStationTasks(c)
}

func (h *KitchenHandler) UpdateTaskStatus(c *gin.Context) {
	if !kitchenRepo(c, h.useCase) {
		return
	}
	taskID, err := uuid.Parse(c.Param("task_id"))
	if err != nil {
		kitchenError(c, 400, "invalid task_id")
		return
	}
	var in struct {
		Status  string `json:"status"`
		Version int32  `json:"version"`
		Notes   string `json:"notes"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		kitchenError(c, 400, err.Error())
		return
	}
	in.Status = strings.ToLower(strings.TrimSpace(in.Status))
	if in.Version < 1 || !validKitchenTaskStatus(in.Status) {
		kitchenError(c, 400, "status and current version are required")
		return
	}
	p := kitchenPool(c)
	if p == nil {
		return
	}
	var userID *int32
	if raw, ok := c.Get(string(middleware.UserIDKey)); ok {
		if s, ok := raw.(string); ok {
			if n, e := strconv.ParseInt(s, 10, 32); e == nil {
				v := int32(n)
				userID = &v
			}
		}
	}
	var displayStationID *uuid.UUID
	if strings.HasPrefix(c.FullPath(), "/api/kitchen/display/") {
		claims, _ := c.Get(string(middleware.ClaimsKey))
		m, _ := claims.(jwt.MapClaims)
		claimStation, _ := m["station_id"].(string)
		parsed, err := uuid.Parse(claimStation)
		if err != nil {
			kitchenError(c, http.StatusForbidden, "task belongs to a different station")
			return
		}
		displayStationID = &parsed
	}
	resp := h.useCase.UpdateTaskStatus(c.Request.Context(), p, taskID, in.Status, in.Version, in.Notes, c.GetHeader("X-Device-ID"), userID, displayStationID)
	c.JSON(resp.StatusCode, resp)
}

func (h *KitchenHandler) ClaimPrintJob(c *gin.Context) {
	if !kitchenRepo(c, h.useCase) {
		return
	}
	var in struct {
		DeviceID string `json:"device_id"`
	}
	if err := c.ShouldBindJSON(&in); err != nil || strings.TrimSpace(in.DeviceID) == "" {
		kitchenError(c, 400, "device_id is required")
		return
	}
	resp := h.useCase.ClaimPrintJob(c.Request.Context(), in.DeviceID)
	c.JSON(resp.StatusCode, resp)
}

func (h *KitchenHandler) ListStationPrintJobs(c *gin.Context) {
	if !kitchenRepo(c, h.useCase) {
		return
	}
	stationID, err := uuid.Parse(c.Param("station_id"))
	if err != nil {
		kitchenError(c, 400, "invalid station_id")
		return
	}
	resp := h.useCase.ListStationPrintJobs(c.Request.Context(), stationID)
	if resp.StatusCode != utils.CodeOK {
		c.JSON(resp.StatusCode, resp)
		return
	}
	type printJob struct {
		ID        uuid.UUID       `json:"id"`
		TaskID    uuid.UUID       `json:"task_id"`
		DeviceID  string          `json:"device_id"`
		Status    string          `json:"status"`
		Attempts  int32           `json:"attempts"`
		LastError *string         `json:"last_error"`
		Payload   json.RawMessage `json:"payload"`
		CreatedAt time.Time       `json:"created_at"`
		PrintedAt *time.Time      `json:"printed_at"`
	}
	rows := resp.Data.([]repository.ListKitchenStationPrintJobsRow)
	items := make([]printJob, 0, len(rows))
	for _, v := range rows {
		items = append(items, printJob{
			ID: v.ID, TaskID: v.TaskID, DeviceID: v.DeviceID, Status: v.Status, Attempts: v.Attempts,
			LastError: optionalText(v.LastError), Payload: v.Payload,
			CreatedAt: v.CreatedAt.Time, PrintedAt: optionalTime(v.PrintedAt),
		})
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "station print jobs fetched", items))
}

func (h *KitchenHandler) CompletePrintJob(c *gin.Context) {
	if !kitchenRepo(c, h.useCase) {
		return
	}
	id, err := uuid.Parse(c.Param("job_id"))
	if err != nil {
		kitchenError(c, 400, "invalid job_id")
		return
	}
	var in struct {
		DeviceID string `json:"device_id"`
		Status   string `json:"status"`
		Error    string `json:"error"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		kitchenError(c, 400, err.Error())
		return
	}
	if in.Status != "printed" && in.Status != "failed" {
		kitchenError(c, 400, "status must be printed or failed")
		return
	}
	resp := h.useCase.CompletePrintJob(c.Request.Context(), id, in.DeviceID, in.Status, in.Error)
	c.JSON(resp.StatusCode, resp)
}

func (h *KitchenHandler) RetryPrintJob(c *gin.Context) {
	if !kitchenRepo(c, h.useCase) {
		return
	}
	id, err := uuid.Parse(c.Param("job_id"))
	if err != nil {
		kitchenError(c, 400, "invalid job_id")
		return
	}
	resp := h.useCase.RetryPrintJob(c.Request.Context(), id)
	c.JSON(resp.StatusCode, resp)
}

func (h *KitchenHandler) ReprintJob(c *gin.Context) {
	if !kitchenRepo(c, h.useCase) {
		return
	}
	id, err := uuid.Parse(c.Param("job_id"))
	if err != nil {
		kitchenError(c, 400, "invalid job_id")
		return
	}
	resp := h.useCase.ReprintJob(c.Request.Context(), id)
	c.JSON(resp.StatusCode, resp)
}

func validKitchenOutput(v string) bool { return v == "display" || v == "printer" || v == "both" }
func validKitchenTaskStatus(v string) bool {
	return v == "queued" || v == "preparing" || v == "ready" || v == "served" || v == "cancelled"
}

// optionalText/optionalTime/optionalInt32 convert nullable sqlc columns back to
// pointer JSON fields so the API contract stays stable.
func optionalText(t pgtype.Text) *string {
	if !t.Valid {
		return nil
	}
	v := t.String
	return &v
}

func optionalTime(t pgtype.Timestamp) *time.Time {
	if !t.Valid {
		return nil
	}
	v := t.Time
	return &v
}

func optionalInt32(v pgtype.Int4) *int32 {
	if !v.Valid {
		return nil
	}
	x := v.Int32
	return &x
}
