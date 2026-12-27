package usecase

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

// CustomerOutput is the response shape for customer APIs
type CustomerOutput struct {
	ID                 uuid.UUID        `json:"id"`
	OrganizationID     int32            `json:"organization_id"`
	CustomerCode       string           `json:"customer_code"`
	Name               string           `json:"name"`
	Email              pgtype.Text      `json:"email"`
	Phone              pgtype.Text      `json:"phone"`
	Address            pgtype.Text      `json:"address"`
	CustomerType       pgtype.Text      `json:"customer_type"`
	PriceListID        pgtype.Int4      `json:"price_list_id"`
	CreditLimit        pgtype.Numeric   `json:"credit_limit"`
	OutstandingBalance pgtype.Numeric   `json:"outstanding_balance"`
	LoyaltyPoints      pgtype.Numeric   `json:"loyalty_points"`
	LoyaltyTier        string           `json:"loyalty_tier"`
	NextTierThreshold  float64          `json:"next_tier_threshold"`
	IsActive           pgtype.Bool      `json:"is_active"`
	Metadata           json.RawMessage  `json:"metadata"`
	CreatedAt          pgtype.Timestamp `json:"created_at"`
	UpdatedAt          pgtype.Timestamp `json:"updated_at"`
}

func CalculateTierAndThreshold(pts float64) (string, float64) {
	if pts < 500 {
		return "bronze", 500.0
	} else if pts < 1000 {
		return "silver", 1000.0
	}
	return "gold", 1000.0
}

func customerToOutput(c repository.Customer) CustomerOutput {
	pts := numericToFloat(c.LoyaltyPoints)
	tier, nextThreshold := CalculateTierAndThreshold(pts)
	if c.LoyaltyTier.Valid && c.LoyaltyTier.String != "" {
		tier = c.LoyaltyTier.String
	}

	return CustomerOutput{
		ID:                 c.ID,
		OrganizationID:     c.OrganizationID,
		CustomerCode:       c.CustomerCode,
		Name:               c.Name,
		Email:              c.Email,
		Phone:              c.Phone,
		Address:            c.Address,
		CustomerType:       c.CustomerType,
		PriceListID:        c.PriceListID,
		CreditLimit:        c.CreditLimit,
		OutstandingBalance: c.OutstandingBalance,
		LoyaltyPoints:      c.LoyaltyPoints,
		LoyaltyTier:        tier,
		NextTierThreshold:  nextThreshold,
		IsActive:           c.IsActive,
		Metadata:           utils.BytesToJSONRawMessage(c.Metadata),
		CreatedAt:          c.CreatedAt,
		UpdatedAt:          c.UpdatedAt,
	}
}

type CustomerUseCase struct {
	repo *repository.Queries
}

func NewCustomerUseCase() *CustomerUseCase {
	return &CustomerUseCase{}
}

func (uc *CustomerUseCase) SetRepository(repo *repository.Queries) {
	uc.repo = repo
}

func zeroNumeric() pgtype.Numeric {
	var n pgtype.Numeric
	_ = n.Scan("0")
	return n
}

func (uc *CustomerUseCase) CreateCustomer(
	ctx context.Context,
	organizationID int32,
	customerCode string,
	name string,
	email *string,
	phone *string,
	address *string,
	customerType *string,
	priceListID *int32,
	creditLimit *pgtype.Numeric,
	outstandingBalance *pgtype.Numeric,
	isActive *bool,
	metadata []byte,
) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	if organizationID == 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil)
	}
	if IsWeakOrEmptyDocNumber(customerCode) {
		termCode := "POS"
		if len(metadata) > 0 {
			var metaMap map[string]interface{}
			if json.Unmarshal(metadata, &metaMap) == nil {
				if tc, ok := metaMap["terminal_code"].(string); ok && strings.TrimSpace(tc) != "" {
					termCode = tc
				}
			}
		}
		customerCode = GenerateTerminalDocNumber("CUST", termCode)
	}
	if name == "" {
		return utils.NewResponse(utils.CodeBadReq, "name is required", nil)
	}

	_, err := uc.repo.GetCustomerByCode(ctx, repository.GetCustomerByCodeParams{
		OrganizationID: organizationID,
		CustomerCode:   customerCode,
	})
	if err == nil {
		return utils.NewResponse(utils.CodeBadReq, "customer code already exists", nil)
	}

	emailVal := pgtype.Text{Valid: false}
	if email != nil && *email != "" {
		emailVal = pgtype.Text{String: *email, Valid: true}
	}

	phoneVal := pgtype.Text{Valid: false}
	if phone != nil && *phone != "" {
		phoneVal = pgtype.Text{String: *phone, Valid: true}
	}

	addressVal := pgtype.Text{Valid: false}
	if address != nil && *address != "" {
		addressVal = pgtype.Text{String: *address, Valid: true}
	}

	customerTypeVal := pgtype.Text{String: "regular", Valid: true}
	if customerType != nil && *customerType != "" {
		customerTypeVal = pgtype.Text{String: *customerType, Valid: true}
	}

	priceListVal := pgtype.Int4{Valid: false}
	if priceListID != nil {
		priceListVal = pgtype.Int4{Int32: *priceListID, Valid: true}
	}

	creditLimitVal := zeroNumeric()
	if creditLimit != nil {
		creditLimitVal = *creditLimit
	}

	outstandingBalanceVal := zeroNumeric()
	if outstandingBalance != nil {
		outstandingBalanceVal = *outstandingBalance
	}

	isActiveVal := pgtype.Bool{Bool: true, Valid: true}
	if isActive != nil {
		isActiveVal = pgtype.Bool{Bool: *isActive, Valid: true}
	}

	metaBytes := []byte("{}")
	if metadata != nil {
		metaBytes = metadata
	}

	customer, err := uc.repo.CreateCustomer(ctx, repository.CreateCustomerParams{
		OrganizationID:     organizationID,
		CustomerCode:       customerCode,
		Name:               name,
		Email:              emailVal,
		Phone:              phoneVal,
		Address:            addressVal,
		CustomerType:       customerTypeVal,
		PriceListID:        priceListVal,
		CreditLimit:        creditLimitVal,
		OutstandingBalance: outstandingBalanceVal,
		IsActive:           isActiveVal,
		Metadata:           metaBytes,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	if phoneVal.Valid && strings.TrimSpace(phoneVal.String) != "" {
		payloadMap := map[string]interface{}{
			"customer_id":     customer.ID,
			"customer_code":   customer.CustomerCode,
			"customer_name":   customer.Name,
			"customer_phone":  phoneVal.String,
			"organization_id": customer.OrganizationID,
		}
		if emailVal.Valid && strings.TrimSpace(emailVal.String) != "" {
			payloadMap["customer_email"] = emailVal.String
		}
		payloadBytes, _ := json.Marshal(payloadMap)
		_, _ = uc.repo.EnqueueNotificationEvent(ctx, repository.EnqueueNotificationEventParams{
			OrganizationID: customer.OrganizationID,
			EventTypeID:    "customer.created",
			EntityType:     "customer",
			EntityID:       customer.ID.String(),
			IdempotencyKey: fmt.Sprintf("customer-created-%s", customer.ID.String()),
			Payload:        payloadBytes,
		})
	}

	return utils.NewResponse(utils.CodeCreated, "customer created successfully", customerToOutput(customer))
}

// CreateCustomerInput carries the customer fields accepted by the create
// endpoints.
type CreateCustomerInput struct {
	OrganizationID     int32
	CustomerCode       string
	Name               string
	Email              *string
	Phone              *string
	Address            *string
	CustomerType       *string
	PriceListID        *int32
	CreditLimit        *pgtype.Numeric
	OutstandingBalance *pgtype.Numeric
	IsActive           *bool
	Metadata           []byte
}

// CreateCustomerLocal creates a customer in a POS-local transaction: it
// validates the terminal configuration, writes the customer and enqueues the
// sync-queue record atomically. The HTTP handler never touches the database.
func (uc *CustomerUseCase) CreateCustomerLocal(ctx context.Context, pool *pgxpool.Pool, in CreateCustomerInput) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	if pool == nil {
		return utils.NewResponse(utils.CodeError, "tenant database not available", nil)
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	defer tx.Rollback(ctx)

	var terminalID int64
	if err := tx.QueryRow(ctx, `SELECT pos_terminal_id FROM local_device_config
		WHERE pos_terminal_id > 0 ORDER BY id DESC LIMIT 1`).Scan(&terminalID); err != nil {
		return utils.NewResponse(utils.CodeError, "POS terminal must be configured before creating a customer: "+err.Error(), nil)
	}

	localUC := &CustomerUseCase{repo: uc.repo.WithTx(tx)}
	resp := localUC.CreateCustomer(ctx, in.OrganizationID, in.CustomerCode, in.Name, in.Email, in.Phone, in.Address, in.CustomerType, in.PriceListID, in.CreditLimit, in.OutstandingBalance, in.IsActive, in.Metadata)
	if resp.StatusCode >= 400 {
		return resp
	}
	customer, ok := resp.Data.(CustomerOutput)
	if !ok {
		return utils.NewResponse(utils.CodeError, "customer creation returned no ID", nil)
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO sync_queue (entity_type, entity_id, action, payload, status, priority)
		SELECT 'customers', customers.id::text, 'INSERT', row_to_json(customers)::jsonb, 'pending', 10
		FROM customers WHERE id = $1::uuid`, customer.ID.String()); err != nil {
		return utils.NewResponse(utils.CodeError, "customer sync queue failed: "+err.Error(), nil)
	}
	if err := tx.Commit(ctx); err != nil {
		return utils.NewResponse(utils.CodeError, "customer commit failed: "+err.Error(), nil)
	}
	return resp
}

func (uc *CustomerUseCase) GetCustomerByID(ctx context.Context, id string) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	customerID, err := uuid.Parse(strings.TrimSpace(id))
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, "invalid customer id", nil)
	}

	customer, err := uc.repo.GetCustomer(ctx, customerID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "customer not found", nil)
	}

	return utils.NewResponse(utils.CodeOK, "customer fetched successfully", customerToOutput(customer))
}

func (uc *CustomerUseCase) GetCustomerByCode(ctx context.Context, organizationID int32, code string) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	if organizationID == 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil)
	}
	if code == "" {
		return utils.NewResponse(utils.CodeBadReq, "customer code is required", nil)
	}

	customer, err := uc.repo.GetCustomerByCode(ctx, repository.GetCustomerByCodeParams{
		OrganizationID: organizationID,
		CustomerCode:   code,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "customer not found", nil)
	}

	return utils.NewResponse(utils.CodeOK, "customer fetched successfully", customerToOutput(customer))
}

func (uc *CustomerUseCase) ListCustomers(ctx context.Context, organizationID int32) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	if organizationID == 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil)
	}

	customers, err := uc.repo.ListCustomers(ctx, organizationID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	out := make([]CustomerOutput, len(customers))
	for i := range customers {
		out[i] = customerToOutput(customers[i])
	}

	return utils.NewResponse(utils.CodeOK, "customers fetched successfully", out)
}

// CustomerListFilter carries the optional filters for customer list queries.
// HasBalance: -1 = any, 1 = has outstanding balance, 0 = no outstanding balance.
type CustomerListFilter struct {
	OrganizationID int32
	HasBalance     int32
	OriginChannel  string
	Search         string
	Page           int32
	Limit          int32
}

func (uc *CustomerUseCase) ListCustomersFiltered(ctx context.Context, filter CustomerListFilter) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	if filter.Limit <= 0 {
		filter.Limit = 30
	}
	if filter.Page <= 0 {
		filter.Page = 1
	}
	offset := (filter.Page - 1) * filter.Limit

	customers, err := uc.repo.ListCustomersFiltered(ctx, repository.ListCustomersFilteredParams{
		Column1: filter.OrganizationID,
		Column2: filter.HasBalance,
		Column3: filter.OriginChannel,
		Column4: filter.Search,
		Limit:   filter.Limit,
		Offset:  offset,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	out := make([]CustomerOutput, len(customers))
	for i := range customers {
		out[i] = customerToOutput(customers[i])
	}

	return utils.NewResponse(utils.CodeOK, "customers fetched successfully", out)
}

func (uc *CustomerUseCase) ListActiveCustomers(ctx context.Context, organizationID int32) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	if organizationID == 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil)
	}

	customers, err := uc.repo.ListActiveCustomers(ctx, organizationID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	out := make([]CustomerOutput, len(customers))
	for i := range customers {
		out[i] = customerToOutput(customers[i])
	}

	return utils.NewResponse(utils.CodeOK, "active customers fetched successfully", out)
}

func (uc *CustomerUseCase) ListCustomersByType(ctx context.Context, organizationID int32, customerType string) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	if organizationID == 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil)
	}
	if customerType == "" {
		return utils.NewResponse(utils.CodeBadReq, "customer_type is required", nil)
	}

	customers, err := uc.repo.ListCustomersByType(ctx, repository.ListCustomersByTypeParams{
		OrganizationID: organizationID,
		CustomerType:   pgtype.Text{String: customerType, Valid: true},
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	out := make([]CustomerOutput, len(customers))
	for i := range customers {
		out[i] = customerToOutput(customers[i])
	}

	return utils.NewResponse(utils.CodeOK, "customers fetched successfully", out)
}

func (uc *CustomerUseCase) SearchCustomers(ctx context.Context, organizationID int32, q string, limit int32) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	if organizationID == 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil)
	}
	if q == "" {
		return utils.NewResponse(utils.CodeBadReq, "search query is required", nil)
	}
	if limit <= 0 {
		limit = 10
	}

	customers, err := uc.repo.SearchCustomers(ctx, repository.SearchCustomersParams{
		OrganizationID: organizationID,
		Name:           "%" + q + "%",
		Limit:          limit,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	out := make([]CustomerOutput, len(customers))
	for i := range customers {
		out[i] = customerToOutput(customers[i])
	}

	return utils.NewResponse(utils.CodeOK, "customers fetched successfully", out)
}

func (uc *CustomerUseCase) UpdateCustomer(
	ctx context.Context,
	id string,
	name *string,
	email *string,
	phone *string,
	address *string,
	customerType *string,
	priceListID *int32,
	creditLimit *pgtype.Numeric,
	isActive *bool,
	metadata []byte,
) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	customerID, err := uuid.Parse(strings.TrimSpace(id))
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, "invalid customer id", nil)
	}

	current, err := uc.repo.GetCustomer(ctx, customerID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "customer not found", nil)
	}

	params := repository.UpdateCustomerParams{
		ID: customerID,
	}

	if name != nil && *name != "" {
		params.Name = *name
	} else {
		params.Name = current.Name
	}

	if email != nil {
		if *email == "" {
			params.Email = pgtype.Text{Valid: false}
		} else {
			params.Email = pgtype.Text{String: *email, Valid: true}
		}
	} else {
		params.Email = current.Email
	}

	if phone != nil {
		if *phone == "" {
			params.Phone = pgtype.Text{Valid: false}
		} else {
			params.Phone = pgtype.Text{String: *phone, Valid: true}
		}
	} else {
		params.Phone = current.Phone
	}

	if address != nil {
		if *address == "" {
			params.Address = pgtype.Text{Valid: false}
		} else {
			params.Address = pgtype.Text{String: *address, Valid: true}
		}
	} else {
		params.Address = current.Address
	}

	if customerType != nil && *customerType != "" {
		params.CustomerType = pgtype.Text{String: *customerType, Valid: true}
	} else {
		params.CustomerType = current.CustomerType
	}

	if priceListID != nil {
		params.PriceListID = pgtype.Int4{Int32: *priceListID, Valid: true}
	} else {
		params.PriceListID = current.PriceListID
	}

	if creditLimit != nil {
		params.CreditLimit = *creditLimit
	} else {
		params.CreditLimit = current.CreditLimit
	}

	if isActive != nil {
		params.IsActive = pgtype.Bool{Bool: *isActive, Valid: true}
	} else {
		params.IsActive = current.IsActive
	}

	if metadata != nil {
		params.Metadata = metadata
	} else {
		params.Metadata = current.Metadata
	}

	customer, err := uc.repo.UpdateCustomer(ctx, params)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	return utils.NewResponse(utils.CodeOK, "customer updated successfully", customerToOutput(customer))
}

func (uc *CustomerUseCase) ToggleCustomerActive(ctx context.Context, id string, isActive bool) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	customerID, err := uuid.Parse(strings.TrimSpace(id))
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, "invalid customer id", nil)
	}

	customer, err := uc.repo.ToggleCustomerActive(ctx, repository.ToggleCustomerActiveParams{
		ID:       customerID,
		IsActive: pgtype.Bool{Bool: isActive, Valid: true},
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	return utils.NewResponse(utils.CodeOK, "customer status updated successfully", customerToOutput(customer))
}

func (uc *CustomerUseCase) UpdateCustomerBalance(ctx context.Context, id string, amount pgtype.Numeric) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	customerID, err := uuid.Parse(strings.TrimSpace(id))
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, "invalid customer id", nil)
	}

	customer, err := uc.repo.UpdateCustomerBalance(ctx, repository.UpdateCustomerBalanceParams{
		ID:                 customerID,
		OutstandingBalance: amount,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	return utils.NewResponse(utils.CodeOK, "customer balance updated successfully", customerToOutput(customer))
}

func (uc *CustomerUseCase) DeleteCustomer(ctx context.Context, id string) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	customerID, err := uuid.Parse(strings.TrimSpace(id))
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, "invalid customer id", nil)
	}

	err = uc.repo.DeleteCustomer(ctx, customerID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	return utils.NewResponse(utils.CodeOK, "customer deleted successfully", nil)
}

func (uc *CustomerUseCase) GetCustomersWithOutstandingBalance(ctx context.Context, organizationID int32) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	if organizationID == 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil)
	}

	customers, err := uc.repo.GetCustomersWithOutstandingBalance(ctx, organizationID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	out := make([]CustomerOutput, len(customers))
	for i := range customers {
		out[i] = customerToOutput(customers[i])
	}

	return utils.NewResponse(utils.CodeOK, "customers fetched successfully", out)
}

func (uc *CustomerUseCase) GetCustomerCreditStatus(ctx context.Context, id string) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	customerID, err := uuid.Parse(strings.TrimSpace(id))
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, "invalid customer id", nil)
	}

	data, err := uc.repo.GetCustomerCreditStatus(ctx, customerID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "customer not found", nil)
	}

	return utils.NewResponse(utils.CodeOK, "customer credit status fetched successfully", data)
}
