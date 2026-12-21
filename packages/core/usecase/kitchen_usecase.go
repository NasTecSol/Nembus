package usecase

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

// KitchenUseCase owns every kitchen database interaction (stations, menu-item
// routing, station tasks and print jobs) so HTTP handlers stay free of SQL.
type KitchenUseCase struct {
	repo *repository.Queries
}

func NewKitchenUseCase() *KitchenUseCase { return &KitchenUseCase{} }

func (uc *KitchenUseCase) SetRepository(repo *repository.Queries) { uc.repo = repo }

func (uc *KitchenUseCase) repoOrErr() *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	return nil
}

type kitchenRoute struct {
	ID             uuid.UUID
	OutputMode     string
	OutputDeviceID string
	Name           string
}

// ---------------- Stations ----------------

func (uc *KitchenUseCase) ListStations(ctx context.Context, storeID int32) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	stations, err := uc.repo.ListKitchenStations(ctx, storeID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to fetch kitchen stations", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "kitchen stations fetched", stations)
}

func (uc *KitchenUseCase) CreateStation(ctx context.Context, arg repository.CreateKitchenStationParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	id, err := uc.repo.CreateKitchenStation(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeCreated, "kitchen station created", map[string]interface{}{"id": id})
}

func (uc *KitchenUseCase) UpdateStation(ctx context.Context, arg repository.UpdateKitchenStationParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if err := uc.repo.UpdateKitchenStation(ctx, arg); err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, "kitchen station updated", nil)
}

// ---------------- Menu item routing ----------------

func (uc *KitchenUseCase) SetMenuItemRoutes(ctx context.Context, pool *pgxpool.Pool, storeID, menuItemID int32, stationIDs []uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if pool == nil {
		return utils.NewResponse(utils.CodeError, "tenant database not available", nil)
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	defer tx.Rollback(ctx)
	txRepo := uc.repo.WithTx(tx)

	owner, err := txRepo.GetMenuItemStoreID(ctx, menuItemID)
	if err != nil || owner != storeID {
		return utils.NewResponse(utils.CodeNotFound, "menu item not found in store", nil)
	}
	if err := txRepo.DeactivateMenuItemKitchenStations(ctx, repository.DeactivateMenuItemKitchenStationsParams{StoreID: storeID, MenuItemID: menuItemID}); err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	for _, stationID := range stationIDs {
		exists, err := txRepo.ActiveKitchenStationExists(ctx, repository.ActiveKitchenStationExistsParams{ID: stationID, StoreID: storeID})
		if err != nil || !exists {
			return utils.NewResponse(utils.CodeBadReq, "every assigned station must be active and belong to the store", nil)
		}
		if err := txRepo.UpsertMenuItemKitchenStation(ctx, repository.UpsertMenuItemKitchenStationParams{StoreID: storeID, StationID: stationID, MenuItemID: menuItemID}); err != nil {
			return utils.NewResponse(utils.CodeError, err.Error(), nil)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, "menu item kitchen routing updated", nil)
}

func (uc *KitchenUseCase) GetMenuItemRoutes(ctx context.Context, menuItemID int32) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	items, err := uc.repo.ListMenuItemKitchenStations(ctx, menuItemID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	if items == nil {
		items = []repository.ListMenuItemKitchenStationsRow{}
	}
	return utils.NewResponse(utils.CodeOK, "menu item kitchen routes fetched", items)
}

// ---------------- Order submission ----------------

func (uc *KitchenUseCase) SubmitOrder(ctx context.Context, pool *pgxpool.Pool, orderID, submissionID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if pool == nil {
		return utils.NewResponse(utils.CodeError, "tenant database not available", nil)
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	defer tx.Rollback(ctx)
	txRepo := uc.repo.WithTx(tx)

	order, err := txRepo.GetRestaurantOrderForKitchen(ctx, orderID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "restaurant order not found", nil)
	}
	lines, err := txRepo.ListRestaurantOrderLinesForKitchen(ctx, orderID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	if len(lines) == 0 {
		return utils.NewResponse(utils.CodeBadReq, "order has no items to send", nil)
	}
	for _, line := range lines {
		routes, err := txRepo.ListActiveKitchenRoutesForMenuItem(ctx, repository.ListActiveKitchenRoutesForMenuItemParams{StoreID: order.StoreID, MenuItemID: line.MenuItemID})
		if err != nil {
			return utils.NewResponse(utils.CodeError, err.Error(), nil)
		}
		stations := make([]kitchenRoute, 0, len(routes))
		for _, r := range routes {
			stations = append(stations, kitchenRoute{ID: r.ID, OutputMode: r.OutputMode, OutputDeviceID: r.OutputDeviceID, Name: r.Name})
		}
		if len(stations) == 0 {
			general, err := txRepo.GetGeneralKitchenStation(ctx, order.StoreID)
			if err != nil {
				return utils.NewResponse(utils.CodeConflict, "menu item has no active kitchen station assignment", nil)
			}
			stations = []kitchenRoute{{ID: general.ID, OutputMode: general.OutputMode, OutputDeviceID: general.OutputDeviceID, Name: general.Name}}
		}

		mods := line.ModifiersSnapshot
		if len(mods) == 0 {
			mods = json.RawMessage("[]")
		}
		combo := line.ComboComponentsSnapshot
		if len(combo) == 0 {
			combo = json.RawMessage("[]")
		}
		notes := textPtr(line.Notes)
		snapshot, _ := json.Marshal(map[string]interface{}{
			"name":             line.ItemName,
			"notes":            notes,
			"modifiers":        json.RawMessage(mods),
			"combo_components": json.RawMessage(combo),
			"order_number":     order.OrderNumber,
		})

		for _, station := range stations {
			matches, err := txRepo.LatestKitchenTaskMatches(ctx, repository.LatestKitchenTaskMatchesParams{
				OrderItemID: line.ID,
				StationID:   station.ID,
				Column3:     line.Quantity,
				Column4:     snapshot,
			})
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return utils.NewResponse(utils.CodeError, err.Error(), nil)
			}
			if err == nil && matches.Valid && matches.Bool {
				continue
			}
			affected, err := txRepo.InsertKitchenStationTask(ctx, repository.InsertKitchenStationTaskParams{
				StoreID:      order.StoreID,
				OrderID:      orderID,
				OrderItemID:  line.ID,
				StationID:    station.ID,
				SubmissionID: submissionID,
				ItemSnapshot: snapshot,
				Column7:      line.Quantity,
			})
			if err != nil {
				return utils.NewResponse(utils.CodeError, err.Error(), nil)
			}
			if affected == 0 {
				continue
			}
			taskID, err := txRepo.GetKitchenTaskID(ctx, repository.GetKitchenTaskIDParams{OrderItemID: line.ID, StationID: station.ID, SubmissionID: submissionID})
			if err != nil {
				return utils.NewResponse(utils.CodeError, err.Error(), nil)
			}
			if err := txRepo.InsertKitchenTaskEvent(ctx, repository.InsertKitchenTaskEventParams{StoreID: order.StoreID, TaskID: taskID, ToStatus: "queued"}); err != nil {
				return utils.NewResponse(utils.CodeError, err.Error(), nil)
			}
			if station.OutputMode == "printer" || station.OutputMode == "both" {
				payload, _ := json.Marshal(map[string]interface{}{
					"order_id":         orderID,
					"order_number":     order.OrderNumber,
					"order_type":       order.OrderType,
					"table_name":       order.TableName,
					"task_id":          taskID,
					"station_id":       station.ID,
					"station_name":     station.Name,
					"item_name":        line.ItemName,
					"quantity":         line.Quantity,
					"notes":            notes,
					"modifiers":        json.RawMessage(mods),
					"combo_components": json.RawMessage(combo),
					"created_at":       time.Now().UTC(),
				})
				device := station.OutputDeviceID
				jobStatus := "pending"
				lastErr := pgtype.Text{}
				if device == "" {
					jobStatus = "failed"
					lastErr = pgtype.Text{String: "No print device assigned to this station.", Valid: true}
				}
				key := submissionID.String() + ":" + line.ID.String() + ":" + station.ID.String()
				if err := txRepo.InsertKitchenPrintJob(ctx, repository.InsertKitchenPrintJobParams{
					StoreID:        order.StoreID,
					TaskID:         taskID,
					StationID:      station.ID,
					DeviceID:       device,
					IdempotencyKey: key,
					Payload:        payload,
					Status:         jobStatus,
					LastError:      lastErr,
				}); err != nil {
					return utils.NewResponse(utils.CodeError, err.Error(), nil)
				}
			}
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeCreated, "order submitted to kitchen", map[string]interface{}{"order_id": orderID, "submission_id": submissionID})
}

// ---------------- Station sessions & tasks ----------------

// ActiveStationStore resolves the store of an active station for pairing-code creation.
func (uc *KitchenUseCase) ActiveStationStore(ctx context.Context, stationID uuid.UUID) (int32, *repository.Response) {
	if resp := uc.repoOrErr(); resp != nil {
		return 0, resp
	}
	storeID, err := uc.repo.GetActiveKitchenStationStore(ctx, stationID)
	if err != nil {
		return 0, utils.NewResponse(utils.CodeNotFound, "active station not found", nil)
	}
	return storeID, nil
}

func (uc *KitchenUseCase) ListStationTasks(ctx context.Context, stationID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	items, err := uc.repo.ListKitchenStationTasks(ctx, stationID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	if items == nil {
		items = []repository.ListKitchenStationTasksRow{}
	}
	return utils.NewResponse(utils.CodeOK, "station tasks fetched", items)
}

// UpdateTaskStatus advances a station task with optimistic locking and keeps the
// parent restaurant order status in sync inside one use-case-owned transaction.
func (uc *KitchenUseCase) UpdateTaskStatus(ctx context.Context, pool *pgxpool.Pool, taskID uuid.UUID, status string, version int32, notes, deviceID string, userID *int32, displayStationID *uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if pool == nil {
		return utils.NewResponse(utils.CodeError, "tenant database not available", nil)
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	defer tx.Rollback(ctx)
	txRepo := uc.repo.WithTx(tx)

	task, err := txRepo.GetKitchenTaskForUpdate(ctx, repository.GetKitchenTaskForUpdateParams{ID: taskID, Version: version})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeConflict, "task changed on another device; refresh and retry", nil)
		}
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	if displayStationID != nil && *displayStationID != task.StationID {
		return utils.NewResponse(utils.CodeForbidden, "task belongs to a different station", nil)
	}
	if !validKitchenTransition(task.Status, status) {
		return utils.NewResponse(utils.CodeConflict, "invalid kitchen task status transition", nil)
	}
	if err := txRepo.UpdateKitchenTaskStatus(ctx, repository.UpdateKitchenTaskStatusParams{ID: taskID, Column2: status}); err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	orderID, err := txRepo.GetKitchenTaskOrderID(ctx, taskID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	counts, err := txRepo.GetKitchenOrderTaskCounts(ctx, orderID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	orderStatus := "pending"
	if counts.Preparing > 0 || counts.Queued > 0 {
		if counts.Preparing > 0 {
			orderStatus = "preparing"
		}
	} else if counts.Ready > 0 {
		orderStatus = "ready"
	} else if counts.Active == 0 && counts.Total > 0 && counts.Cancelled == counts.Total {
		orderStatus = "cancelled"
	} else if counts.Active == 0 {
		orderStatus = "served"
	}
	if _, err := txRepo.UpdateRestaurantOrderStatus(ctx, repository.UpdateRestaurantOrderStatusParams{ID: orderID, Status: orderStatus}); err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	if err := txRepo.InsertKitchenTaskStatusEvent(ctx, repository.InsertKitchenTaskStatusEventParams{
		StoreID:         task.StoreID,
		TaskID:          taskID,
		FromStatus:      pgtype.Text{String: task.Status, Valid: true},
		ToStatus:        status,
		ChangedByUserID: int4Ptr(userID),
		Column6:         deviceID,
		Column7:         notes,
	}); err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	if err := tx.Commit(ctx); err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, "station task status updated", map[string]interface{}{"status": status, "version": version + 1})
}

// ---------------- Print jobs ----------------

func (uc *KitchenUseCase) ClaimPrintJob(ctx context.Context, deviceID string) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	job, err := uc.repo.ClaimKitchenPrintJob(ctx, deviceID)
	if errors.Is(err, pgx.ErrNoRows) {
		return utils.NewResponse(utils.CodeOK, "no kitchen print jobs", nil)
	}
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, "kitchen print job claimed", job)
}

func (uc *KitchenUseCase) ListStationPrintJobs(ctx context.Context, stationID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	items, err := uc.repo.ListKitchenStationPrintJobs(ctx, stationID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	if items == nil {
		items = []repository.ListKitchenStationPrintJobsRow{}
	}
	return utils.NewResponse(utils.CodeOK, "station print jobs fetched", items)
}

func (uc *KitchenUseCase) CompletePrintJob(ctx context.Context, id uuid.UUID, deviceID, status, errMsg string) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	affected, err := uc.repo.CompleteKitchenPrintJob(ctx, repository.CompleteKitchenPrintJobParams{ID: id, DeviceID: deviceID, Column3: status, Column4: errMsg})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	if affected == 0 {
		return utils.NewResponse(utils.CodeConflict, "print job is no longer claimed by this device", nil)
	}
	return utils.NewResponse(utils.CodeOK, "kitchen print job updated", nil)
}

func (uc *KitchenUseCase) RetryPrintJob(ctx context.Context, id uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	affected, err := uc.repo.RetryKitchenPrintJob(ctx, id)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	if affected == 0 {
		return utils.NewResponse(utils.CodeConflict, "only a failed print job can be retried", nil)
	}
	return utils.NewResponse(utils.CodeOK, "print job queued for retry", nil)
}

func (uc *KitchenUseCase) ReprintJob(ctx context.Context, id uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	jobID, err := uc.repo.ReprintKitchenPrintJob(ctx, repository.ReprintKitchenPrintJobParams{ID: id, Column2: uuid.NewString()})
	if errors.Is(err, pgx.ErrNoRows) {
		return utils.NewResponse(utils.CodeConflict, "only a completed print job can be explicitly reprinted", nil)
	}
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeCreated, "explicit reprint queued; this may produce a duplicate ticket", map[string]interface{}{"id": jobID, "duplicate_warning": true})
}

// ---------------- Helpers ----------------

func textPtr(t pgtype.Text) *string {
	if !t.Valid {
		return nil
	}
	v := t.String
	return &v
}

func int4Ptr(v *int32) pgtype.Int4 {
	if v == nil {
		return pgtype.Int4{}
	}
	return pgtype.Int4{Int32: *v, Valid: true}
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
