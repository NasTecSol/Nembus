package handler

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type KitchenHandler struct{}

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

func NewKitchenHandler() *KitchenHandler { return &KitchenHandler{} }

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
	p := kitchenPool(c)
	if p == nil {
		return
	}
	storeID, err := strconv.ParseInt(c.Param("store_id"), 10, 32)
	if err != nil {
		kitchenError(c, http.StatusBadRequest, "invalid store_id")
		return
	}
	rows, err := p.Query(c, `SELECT id, store_id, code, name, output_mode, output_device_id, is_active, display_order, metadata, created_at, updated_at FROM kitchen_stations WHERE store_id=$1 ORDER BY display_order, name`, storeID)
	if err != nil {
		kitchenError(c, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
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
	items := make([]station, 0)
	for rows.Next() {
		var v station
		if err := rows.Scan(&v.ID, &v.StoreID, &v.Code, &v.Name, &v.OutputMode, &v.OutputDeviceID, &v.IsActive, &v.DisplayOrder, &v.Metadata, &v.CreatedAt, &v.UpdatedAt); err != nil {
			kitchenError(c, 500, err.Error())
			return
		}
		items = append(items, v)
	}
	if err := rows.Err(); err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "kitchen stations fetched", items))
}

func (h *KitchenHandler) CreateStation(c *gin.Context) {
	p := kitchenPool(c)
	if p == nil {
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
	var id uuid.UUID
	err = p.QueryRow(c, `INSERT INTO kitchen_stations(store_id,code,name,output_mode,output_device_id,is_active,display_order) VALUES($1,$2,$3,$4,NULLIF($5,''),$6,$7) RETURNING id`, storeID, in.Code, in.Name, in.OutputMode, in.OutputDevice, active, in.DisplayOrder).Scan(&id)
	if err != nil {
		kitchenError(c, 400, err.Error())
		return
	}
	c.JSON(http.StatusCreated, utils.NewResponse(utils.CodeCreated, "kitchen station created", gin.H{"id": id}))
}

func (h *KitchenHandler) UpdateStation(c *gin.Context) {
	p := kitchenPool(c)
	if p == nil {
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
	_, err = p.Exec(c, `UPDATE kitchen_stations SET name=$2,output_mode=$3,output_device_id=NULLIF($4,''),is_active=$5,display_order=$6,updated_at=NOW() WHERE id=$1`, id, in.Name, in.OutputMode, in.OutputDevice, active, in.DisplayOrder)
	if err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "kitchen station updated", nil))
}

func (h *KitchenHandler) SetMenuItemRoutes(c *gin.Context) {
	p := kitchenPool(c)
	if p == nil {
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
	tx, err := p.Begin(c)
	if err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	defer tx.Rollback(c)
	var owner int32
	if err := tx.QueryRow(c, `SELECT store_id FROM menu_items WHERE id=$1`, menuItemID).Scan(&owner); err != nil || owner != int32(storeID) {
		kitchenError(c, 404, "menu item not found in store")
		return
	}
	if _, err := tx.Exec(c, `UPDATE kitchen_station_menu_items SET is_active=false WHERE store_id=$1 AND menu_item_id=$2`, storeID, menuItemID); err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	for _, stationID := range in.StationIDs {
		var exists bool
		if err := tx.QueryRow(c, `SELECT EXISTS(SELECT 1 FROM kitchen_stations WHERE id=$1 AND store_id=$2 AND is_active)`, stationID, storeID).Scan(&exists); err != nil || !exists {
			kitchenError(c, 400, "every assigned station must be active and belong to the store")
			return
		}
		if _, err := tx.Exec(c, `INSERT INTO kitchen_station_menu_items(store_id,station_id,menu_item_id,is_active) VALUES($1,$2,$3,true) ON CONFLICT(station_id,menu_item_id) DO UPDATE SET is_active=true`, storeID, stationID, menuItemID); err != nil {
			kitchenError(c, 500, err.Error())
			return
		}
	}
	if err := tx.Commit(c); err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "menu item kitchen routing updated", nil))
}

func (h *KitchenHandler) GetMenuItemRoutes(c *gin.Context) {
	p := kitchenPool(c)
	if p == nil {
		return
	}
	menuItemID, err := strconv.ParseInt(c.Param("menu_item_id"), 10, 32)
	if err != nil {
		kitchenError(c, 400, "invalid menu_item_id")
		return
	}
	rows, err := p.Query(c, `SELECT ks.id,ks.code,ks.name,ks.output_mode FROM kitchen_station_menu_items r JOIN kitchen_stations ks ON ks.id=r.station_id WHERE r.menu_item_id=$1 AND r.is_active AND ks.is_active ORDER BY ks.display_order,ks.name`, menuItemID)
	if err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	defer rows.Close()
	var items []gin.H
	for rows.Next() {
		var id uuid.UUID
		var code, name, mode string
		if err := rows.Scan(&id, &code, &name, &mode); err != nil {
			kitchenError(c, 500, err.Error())
			return
		}
		items = append(items, gin.H{"id": id, "code": code, "name": name, "output_mode": mode})
	}
	if items == nil {
		items = []gin.H{}
	}
	c.JSON(200, utils.NewResponse(utils.CodeOK, "menu item kitchen routes fetched", items))
}

func (h *KitchenHandler) SubmitOrder(c *gin.Context) {
	p := kitchenPool(c)
	if p == nil {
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
	tx, err := p.Begin(c)
	if err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	defer tx.Rollback(c)
	var storeID int32
	var orderNo, orderType, tableName string
	if err := tx.QueryRow(c, `SELECT ro.store_id,ro.order_number,COALESCE(ro.order_type,''),COALESCE(rt.table_name,rt.table_number,'') FROM restaurant_orders ro LEFT JOIN restaurant_tables rt ON rt.id=ro.table_id WHERE ro.id=$1 FOR UPDATE OF ro`, orderID).Scan(&storeID, &orderNo, &orderType, &tableName); err != nil {
		kitchenError(c, 404, "restaurant order not found")
		return
	}
	type orderLine struct {
		ID         uuid.UUID
		MenuItemID int32
		Name       string
		Quantity   float64
		Notes      *string
		Modifiers  json.RawMessage
		Combo      json.RawMessage
	}
	rows, err := tx.Query(c, `SELECT roi.id,roi.menu_item_id,COALESCE(roi.menu_item_name,mi.name),roi.quantity,roi.notes,roi.modifiers_snapshot,roi.combo_components_snapshot FROM restaurant_order_items roi JOIN menu_items mi ON mi.id=roi.menu_item_id WHERE roi.order_id=$1 ORDER BY roi.line_number NULLS LAST,roi.created_at,roi.id`, orderID)
	if err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	lines := make([]orderLine, 0)
	for rows.Next() {
		var line orderLine
		if err := rows.Scan(&line.ID, &line.MenuItemID, &line.Name, &line.Quantity, &line.Notes, &line.Modifiers, &line.Combo); err != nil {
			rows.Close()
			kitchenError(c, 500, err.Error())
			return
		}
		lines = append(lines, line)
	}
	rows.Close()
	if len(lines) == 0 {
		kitchenError(c, 400, "order has no items to send")
		return
	}
	for _, line := range lines {
		routes, err := tx.Query(c, `SELECT ks.id,ks.output_mode,COALESCE(ks.output_device_id,''),ks.name FROM kitchen_station_menu_items r JOIN kitchen_stations ks ON ks.id=r.station_id WHERE r.store_id=$1 AND r.menu_item_id=$2 AND r.is_active AND ks.is_active ORDER BY ks.display_order,ks.name`, storeID, line.MenuItemID)
		if err != nil {
			kitchenError(c, 500, err.Error())
			return
		}
		type route struct {
			ID                 uuid.UUID
			Name, Mode, Device string
		}
		var stations []route
		for routes.Next() {
			var s route
			if err := routes.Scan(&s.ID, &s.Mode, &s.Device, &s.Name); err != nil {
				routes.Close()
				kitchenError(c, 500, err.Error())
				return
			}
			stations = append(stations, s)
		}
		routes.Close()
		if len(stations) == 0 {
			var s route
			err = tx.QueryRow(c, `SELECT id,output_mode,COALESCE(output_device_id,''),name FROM kitchen_stations WHERE store_id=$1 AND code='GENERAL' AND is_active`, storeID).Scan(&s.ID, &s.Mode, &s.Device, &s.Name)
			if err != nil {
				kitchenError(c, 409, "menu item has no active kitchen station assignment")
				return
			}
			stations = []route{s}
		}
		mods := line.Modifiers
		if len(mods) == 0 {
			mods = json.RawMessage("[]")
		}
		combo := line.Combo
		if len(combo) == 0 {
			combo = json.RawMessage("[]")
		}
		snapshot, _ := json.Marshal(gin.H{"name": line.Name, "notes": line.Notes, "modifiers": json.RawMessage(mods), "combo_components": json.RawMessage(combo), "order_number": orderNo})
		for _, station := range stations {
			var unchanged bool
			if err := tx.QueryRow(c, `SELECT EXISTS (SELECT 1 FROM (SELECT quantity,item_snapshot FROM kitchen_station_tasks WHERE order_item_id=$1 AND station_id=$2 ORDER BY created_at DESC LIMIT 1) latest WHERE latest.quantity=$3 AND latest.item_snapshot=$4::jsonb)`, line.ID, station.ID, line.Quantity, snapshot).Scan(&unchanged); err != nil {
				kitchenError(c, 500, err.Error())
				return
			}
			if unchanged {
				continue
			}
			var taskID uuid.UUID
			tag, err := tx.Exec(c, `INSERT INTO kitchen_station_tasks(store_id,order_id,order_item_id,station_id,submission_id,item_snapshot,quantity) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(order_item_id,station_id,submission_id) DO NOTHING`, storeID, orderID, line.ID, station.ID, in.SubmissionID, snapshot, line.Quantity)
			if err != nil {
				kitchenError(c, 500, err.Error())
				return
			}
			if tag.RowsAffected() == 0 {
				continue
			}
			if err := tx.QueryRow(c, `SELECT id FROM kitchen_station_tasks WHERE order_item_id=$1 AND station_id=$2 AND submission_id=$3`, line.ID, station.ID, in.SubmissionID).Scan(&taskID); err != nil {
				kitchenError(c, 500, err.Error())
				return
			}
			if _, err := tx.Exec(c, `INSERT INTO kitchen_station_task_events(store_id,task_id,to_status) VALUES($1,$2,'queued')`, storeID, taskID); err != nil {
				kitchenError(c, 500, err.Error())
				return
			}
			if station.Mode == "printer" || station.Mode == "both" {
				payload, _ := json.Marshal(gin.H{"order_id": orderID, "order_number": orderNo, "order_type": orderType, "table_name": tableName, "task_id": taskID, "station_id": station.ID, "station_name": station.Name, "item_name": line.Name, "quantity": line.Quantity, "notes": line.Notes, "modifiers": json.RawMessage(mods), "combo_components": json.RawMessage(combo), "created_at": time.Now().UTC()})
				device := station.Device
				jobStatus := "pending"
				var lastErr any
				if device == "" {
					jobStatus = "failed"
					lastErr = "No print device assigned to this station."
				}
				key := in.SubmissionID.String() + ":" + line.ID.String() + ":" + station.ID.String()
				if _, err := tx.Exec(c, `INSERT INTO kitchen_print_jobs(store_id,task_id,station_id,device_id,idempotency_key,payload,status,last_error) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(idempotency_key) DO NOTHING`, storeID, taskID, station.ID, device, key, payload, jobStatus, lastErr); err != nil {
					kitchenError(c, 500, err.Error())
					return
				}
			}
		}
	}
	if err := tx.Commit(c); err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	c.JSON(http.StatusCreated, utils.NewResponse(utils.CodeCreated, "order submitted to kitchen", gin.H{"order_id": orderID, "submission_id": in.SubmissionID}))
}

func (h *KitchenHandler) ListStationTasks(c *gin.Context) {
	p := kitchenPool(c)
	if p == nil {
		return
	}
	stationID, err := uuid.Parse(c.Param("station_id"))
	if err != nil {
		kitchenError(c, 400, "invalid station_id")
		return
	}
	rows, err := p.Query(c, `SELECT t.id,t.store_id,t.order_id,t.order_item_id,t.station_id,t.submission_id,t.item_snapshot,t.quantity,t.status,t.version,t.queued_at,t.started_at,t.ready_at,t.served_at,t.cancelled_at,t.created_at,t.updated_at,o.order_number,o.order_type,o.table_id,COALESCE(rt.table_name,rt.table_number,'') FROM kitchen_station_tasks t JOIN restaurant_orders o ON o.id=t.order_id LEFT JOIN restaurant_tables rt ON rt.id=o.table_id WHERE t.station_id=$1 AND t.status NOT IN ('served','cancelled') ORDER BY t.queued_at,t.id`, stationID)
	if err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	defer rows.Close()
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
	items := make([]task, 0)
	for rows.Next() {
		var v task
		if err := rows.Scan(&v.ID, &v.StoreID, &v.OrderID, &v.OrderItemID, &v.StationID, &v.SubmissionID, &v.ItemSnapshot, &v.Quantity, &v.Status, &v.Version, &v.QueuedAt, &v.StartedAt, &v.ReadyAt, &v.ServedAt, &v.CancelledAt, &v.CreatedAt, &v.UpdatedAt, &v.OrderNumber, &v.OrderType, &v.TableID, &v.TableName); err != nil {
			kitchenError(c, 500, err.Error())
			return
		}
		items = append(items, v)
	}
	c.JSON(200, utils.NewResponse(utils.CodeOK, "station tasks fetched", items))
}

// CreatePairCode creates a short-lived, one-use pairing code. The code is exchanged
// for a station-scoped JWT and is never itself an API credential.
func (h *KitchenHandler) CreatePairCode(c *gin.Context) {
	p := kitchenPool(c)
	if p == nil {
		return
	}
	stationID, err := uuid.Parse(c.Param("station_id"))
	if err != nil {
		kitchenError(c, 400, "invalid station_id")
		return
	}
	var pair kitchenPairing
	err = p.QueryRow(c, `SELECT store_id FROM kitchen_stations WHERE id=$1 AND is_active`, stationID).Scan(&pair.StoreID)
	if err != nil {
		kitchenError(c, 404, "active station not found")
		return
	}
	pair.StationID = stationID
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
	p := kitchenPool(c)
	if p == nil {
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
	tx, err := p.Begin(c)
	if err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	defer tx.Rollback(c)
	var storeID int32
	var stationID uuid.UUID
	var prev string
	err = tx.QueryRow(c, `SELECT store_id,station_id,status FROM kitchen_station_tasks WHERE id=$1 AND version=$2 FOR UPDATE`, taskID, in.Version).Scan(&storeID, &stationID, &prev)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			kitchenError(c, http.StatusConflict, "task changed on another device; refresh and retry")
		} else {
			kitchenError(c, 500, err.Error())
		}
		return
	}
	if strings.HasPrefix(c.FullPath(), "/api/kitchen/display/") {
		claims, _ := c.Get(string(middleware.ClaimsKey))
		m, _ := claims.(jwt.MapClaims)
		claimStation, _ := m["station_id"].(string)
		if claimStation != stationID.String() {
			kitchenError(c, http.StatusForbidden, "task belongs to a different station")
			return
		}
	}
	if !validKitchenTransition(prev, in.Status) {
		kitchenError(c, http.StatusConflict, "invalid kitchen task status transition")
		return
	}
	if _, err = tx.Exec(c, `UPDATE kitchen_station_tasks SET status=$2::varchar,version=version+1,started_at=CASE WHEN $2::varchar='preparing' THEN COALESCE(started_at,NOW()) ELSE started_at END,ready_at=CASE WHEN $2::varchar='ready' THEN NOW() ELSE ready_at END,served_at=CASE WHEN $2::varchar='served' THEN NOW() ELSE served_at END,cancelled_at=CASE WHEN $2::varchar='cancelled' THEN NOW() ELSE cancelled_at END,updated_at=NOW() WHERE id=$1`, taskID, in.Status); err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	var orderID uuid.UUID
	if err = tx.QueryRow(c, `SELECT order_id FROM kitchen_station_tasks WHERE id=$1`, taskID).Scan(&orderID); err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	var queued, preparing, ready, active, total, cancelled int
	if err = tx.QueryRow(c, `SELECT COUNT(*) FILTER (WHERE status='queued'), COUNT(*) FILTER (WHERE status='preparing'), COUNT(*) FILTER (WHERE status='ready'), COUNT(*) FILTER (WHERE status NOT IN ('served','cancelled')), COUNT(*), COUNT(*) FILTER (WHERE status='cancelled') FROM kitchen_station_tasks WHERE order_id=$1`, orderID).Scan(&queued, &preparing, &ready, &active, &total, &cancelled); err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	orderStatus := "pending"
	if preparing > 0 || queued > 0 {
		if preparing > 0 {
			orderStatus = "preparing"
		}
	} else if ready > 0 {
		orderStatus = "ready"
	} else if active == 0 && total > 0 && cancelled == total {
		orderStatus = "cancelled"
	} else if active == 0 {
		orderStatus = "served"
	}
	if _, err = tx.Exec(c, `UPDATE restaurant_orders SET status=$2,updated_at=NOW() WHERE id=$1`, orderID, orderStatus); err != nil {
		kitchenError(c, 500, err.Error())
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
	if _, err := tx.Exec(c, `INSERT INTO kitchen_station_task_events(store_id,task_id,from_status,to_status,changed_by_user_id,device_id,notes) VALUES($1,$2,$3,$4,$5,NULLIF($6,''),NULLIF($7,''))`, storeID, taskID, prev, in.Status, userID, c.GetHeader("X-Device-ID"), in.Notes); err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	if err := tx.Commit(c); err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	c.JSON(200, utils.NewResponse(utils.CodeOK, "station task status updated", gin.H{"status": in.Status, "version": in.Version + 1}))
}

func (h *KitchenHandler) ClaimPrintJob(c *gin.Context) {
	p := kitchenPool(c)
	if p == nil {
		return
	}
	var in struct {
		DeviceID string `json:"device_id"`
	}
	if err := c.ShouldBindJSON(&in); err != nil || strings.TrimSpace(in.DeviceID) == "" {
		kitchenError(c, 400, "device_id is required")
		return
	}
	var jobID uuid.UUID
	var storeID int32
	var taskID, stationID uuid.UUID
	var payload json.RawMessage
	err := p.QueryRow(c, `WITH next_job AS (SELECT id FROM kitchen_print_jobs WHERE device_id=$1 AND (status='pending' OR (status='printing' AND claimed_at < NOW()-INTERVAL '10 minutes')) ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1) UPDATE kitchen_print_jobs j SET status='printing',attempts=attempts+1,claimed_at=NOW(),updated_at=NOW() FROM next_job n WHERE j.id=n.id RETURNING j.id,j.store_id,j.task_id,j.station_id,j.payload`, in.DeviceID).Scan(&jobID, &storeID, &taskID, &stationID, &payload)
	if errors.Is(err, pgx.ErrNoRows) {
		c.JSON(200, utils.NewResponse(utils.CodeOK, "no kitchen print jobs", nil))
		return
	}
	if err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	c.JSON(200, utils.NewResponse(utils.CodeOK, "kitchen print job claimed", gin.H{"id": jobID, "store_id": storeID, "task_id": taskID, "station_id": stationID, "payload": payload}))
}

func (h *KitchenHandler) ListStationPrintJobs(c *gin.Context) {
	p := kitchenPool(c)
	if p == nil {
		return
	}
	stationID, err := uuid.Parse(c.Param("station_id"))
	if err != nil {
		kitchenError(c, 400, "invalid station_id")
		return
	}
	rows, err := p.Query(c, `SELECT id,task_id,device_id,status,attempts,last_error,payload,created_at,printed_at FROM kitchen_print_jobs WHERE station_id=$1 ORDER BY created_at DESC LIMIT 100`, stationID)
	if err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	defer rows.Close()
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
	items := make([]printJob, 0)
	for rows.Next() {
		var item printJob
		if err := rows.Scan(&item.ID, &item.TaskID, &item.DeviceID, &item.Status, &item.Attempts, &item.LastError, &item.Payload, &item.CreatedAt, &item.PrintedAt); err != nil {
			kitchenError(c, 500, err.Error())
			return
		}
		items = append(items, item)
	}
	c.JSON(200, utils.NewResponse(utils.CodeOK, "station print jobs fetched", items))
}

func (h *KitchenHandler) CompletePrintJob(c *gin.Context) {
	p := kitchenPool(c)
	if p == nil {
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
	tag, err := p.Exec(c, `UPDATE kitchen_print_jobs SET status=$3::varchar,last_error=NULLIF($4,''),printed_at=CASE WHEN $3::varchar='printed' THEN NOW() ELSE printed_at END,updated_at=NOW() WHERE id=$1 AND device_id=$2 AND status='printing'`, id, in.DeviceID, in.Status, in.Error)
	if err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	if tag.RowsAffected() == 0 {
		kitchenError(c, 409, "print job is no longer claimed by this device")
		return
	}
	c.JSON(200, utils.NewResponse(utils.CodeOK, "kitchen print job updated", nil))
}

func (h *KitchenHandler) RetryPrintJob(c *gin.Context) {
	p := kitchenPool(c)
	if p == nil {
		return
	}
	id, err := uuid.Parse(c.Param("job_id"))
	if err != nil {
		kitchenError(c, 400, "invalid job_id")
		return
	}
	tag, err := p.Exec(c, `UPDATE kitchen_print_jobs SET status='pending',last_error=NULL,updated_at=NOW() WHERE id=$1 AND status='failed'`, id)
	if err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	if tag.RowsAffected() == 0 {
		kitchenError(c, 409, "only a failed print job can be retried")
		return
	}
	c.JSON(200, utils.NewResponse(utils.CodeOK, "print job queued for retry", nil))
}

func (h *KitchenHandler) ReprintJob(c *gin.Context) {
	p := kitchenPool(c)
	if p == nil {
		return
	}
	id, err := uuid.Parse(c.Param("job_id"))
	if err != nil {
		kitchenError(c, 400, "invalid job_id")
		return
	}
	newID := uuid.NewString()
	var jobID uuid.UUID
	err = p.QueryRow(c, `INSERT INTO kitchen_print_jobs(store_id,task_id,station_id,device_id,idempotency_key,payload,status) SELECT store_id,task_id,station_id,device_id,$2 || ':' || id::text,payload,'pending' FROM kitchen_print_jobs WHERE id=$1 AND status='printed' RETURNING id`, id, newID).Scan(&jobID)
	if errors.Is(err, pgx.ErrNoRows) {
		kitchenError(c, 409, "only a completed print job can be explicitly reprinted")
		return
	}
	if err != nil {
		kitchenError(c, 500, err.Error())
		return
	}
	c.JSON(http.StatusCreated, utils.NewResponse(utils.CodeCreated, "explicit reprint queued; this may produce a duplicate ticket", gin.H{"id": jobID, "duplicate_warning": true}))
}

func validKitchenOutput(v string) bool { return v == "display" || v == "printer" || v == "both" }
func validKitchenTaskStatus(v string) bool {
	return v == "queued" || v == "preparing" || v == "ready" || v == "served" || v == "cancelled"
}
func validKitchenTransition(from, to string) bool {
	switch from {
	case "queued":
		return to == "preparing" || to == "cancelled"
	case "preparing":
		return to == "ready" || to == "cancelled"
	case "ready":
		return to == "served" || to == "cancelled"
	default:
		return false
	}
}
