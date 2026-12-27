package usecase

import (
	"context"
	"encoding/json"
	"fmt"
	"net/netip"
	"strconv"
	"strings"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

type CartUseCase struct {
	repo     *repository.Queries
	pool     *pgxpool.Pool
	zatcaCfg *ZatcaConfig
}

func (uc *CartUseCase) SetZatcaConfig(cfg *ZatcaConfig) { uc.zatcaCfg = cfg }

func NewCartUseCase() *CartUseCase {
	return &CartUseCase{}
}

func (uc *CartUseCase) SetRepository(repo *repository.Queries) {
	uc.repo = repo
}

// WithRepository returns a request-scoped use case bound to repo. Pool and ZATCA
// configuration are immutable and shared; repository state is not.
func (uc *CartUseCase) WithRepository(repo *repository.Queries) *CartUseCase {
	cp := *uc
	cp.repo = repo
	return &cp
}

func (uc *CartUseCase) SetPool(pool *pgxpool.Pool) {
	uc.pool = pool
}

func (uc *CartUseCase) repoOrErr() *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	return nil
}

// CartOutput is the response shape for cart APIs with JSONB fields marshaled as JSON.
type CartOutput struct {
	ID                 uuid.UUID             `json:"id"`
	CartNumber         string                `json:"cart_number"`
	OrganizationID     int32                 `json:"organization_id"`
	StoreID            pgtype.Int4           `json:"store_id"`
	CustomerID         pgtype.UUID           `json:"customer_id"`
	GuestIdentifier    pgtype.Text           `json:"guest_identifier"`
	GuestEmail         pgtype.Text           `json:"guest_email"`
	GuestPhone         pgtype.Text           `json:"guest_phone"`
	CartStatus         repository.CartStatus `json:"cart_status"`
	CartType           repository.CartType   `json:"cart_type"`
	Channel            pgtype.Text           `json:"channel"`
	PaymentMethod      pgtype.Text           `json:"payment_method"`
	PaymentGateway     pgtype.Text           `json:"payment_gateway"`
	DeviceInfo         json.RawMessage       `json:"device_info"`
	CreatedByUserID    pgtype.Int4           `json:"created_by_user_id"`
	CashierID          pgtype.Int4           `json:"cashier_id"`
	PosTerminalID      pgtype.Int4           `json:"pos_terminal_id"`
	Subtotal           pgtype.Numeric        `json:"subtotal"`
	DiscountAmount     pgtype.Numeric        `json:"discount_amount"`
	TaxAmount          pgtype.Numeric        `json:"tax_amount"`
	ShippingAmount     pgtype.Numeric        `json:"shipping_amount"`
	TotalAmount        pgtype.Numeric        `json:"total_amount"`
	CouponCode         pgtype.Text           `json:"coupon_code"`
	DiscountCode       pgtype.Text           `json:"discount_code"`
	PromotionalCredits pgtype.Numeric        `json:"promotional_credits"`
	ShippingAddress    json.RawMessage       `json:"shipping_address"`
	BillingAddress     json.RawMessage       `json:"billing_address"`
	ShippingMethod     pgtype.Text           `json:"shipping_method"`
	ConvertedToOrderID pgtype.UUID           `json:"converted_to_order_id"`
	ConvertedAt        pgtype.Timestamp      `json:"converted_at"`
	LastActivityAt     pgtype.Timestamp      `json:"last_activity_at"`
	ExpiresAt          pgtype.Timestamp      `json:"expires_at"`
	CreatedAt          pgtype.Timestamp      `json:"created_at"`
	UpdatedAt          pgtype.Timestamp      `json:"updated_at"`
	Metadata           json.RawMessage       `json:"metadata"`
	Notes              pgtype.Text           `json:"notes"`
}

type CartItemOutput struct {
	ID                   uuid.UUID        `json:"id"`
	CartID               uuid.UUID        `json:"cart_id"`
	OrganizationID       int32            `json:"organization_id"`
	ProductID            int32            `json:"product_id"`
	ProductVariantID     pgtype.Int4      `json:"product_variant_id"`
	Quantity             pgtype.Numeric   `json:"quantity"`
	UomID                pgtype.Int4      `json:"uom_id"`
	UnitPrice            pgtype.Numeric   `json:"unit_price"`
	DiscountAmount       pgtype.Numeric   `json:"discount_amount"`
	TaxAmount            pgtype.Numeric   `json:"tax_amount"`
	LineTotal            pgtype.Numeric   `json:"line_total"`
	PriceListID          pgtype.Int4      `json:"price_list_id"`
	TaxCategoryID        pgtype.Int4      `json:"tax_category_id"`
	BatchNumber          pgtype.Text      `json:"batch_number"`
	SerialNumber         pgtype.Text      `json:"serial_number"`
	CustomizationDetails json.RawMessage  `json:"customization_details"`
	Notes                pgtype.Text      `json:"notes"`
	Metadata             json.RawMessage  `json:"metadata"`
	AddedAt              pgtype.Timestamp `json:"added_at"`
	UpdatedAt            pgtype.Timestamp `json:"updated_at"`
}

type ListCartItemsOutput struct {
	ID                   uuid.UUID        `json:"id"`
	CartID               uuid.UUID        `json:"cart_id"`
	OrganizationID       int32            `json:"organization_id"`
	ProductID            int32            `json:"product_id"`
	ProductVariantID     pgtype.Int4      `json:"product_variant_id"`
	Quantity             pgtype.Numeric   `json:"quantity"`
	UomID                pgtype.Int4      `json:"uom_id"`
	UnitPrice            pgtype.Numeric   `json:"unit_price"`
	DiscountAmount       pgtype.Numeric   `json:"discount_amount"`
	TaxAmount            pgtype.Numeric   `json:"tax_amount"`
	LineTotal            pgtype.Numeric   `json:"line_total"`
	PriceListID          pgtype.Int4      `json:"price_list_id"`
	TaxCategoryID        pgtype.Int4      `json:"tax_category_id"`
	BatchNumber          pgtype.Text      `json:"batch_number"`
	SerialNumber         pgtype.Text      `json:"serial_number"`
	CustomizationDetails json.RawMessage  `json:"customization_details"`
	Notes                pgtype.Text      `json:"notes"`
	Metadata             json.RawMessage  `json:"metadata"`
	AddedAt              pgtype.Timestamp `json:"added_at"`
	UpdatedAt            pgtype.Timestamp `json:"updated_at"`
	ProductName          string           `json:"product_name"`
	ProductSku           string           `json:"product_sku"`
}

type CartActivityLogOutput struct {
	ID                int64            `json:"id"`
	CartID            uuid.UUID        `json:"cart_id"`
	OrganizationID    int32            `json:"organization_id"`
	ActivityType      string           `json:"activity_type"`
	Description       pgtype.Text      `json:"description"`
	PerformedByUserID pgtype.Int4      `json:"performed_by_user_id"`
	IpAddress         *netip.Addr      `json:"ip_address"`
	UserAgent         pgtype.Text      `json:"user_agent"`
	OldValue          json.RawMessage  `json:"old_value"`
	NewValue          json.RawMessage  `json:"new_value"`
	CreatedAt         pgtype.Timestamp `json:"created_at"`
}

type ListAbandonedCartOutput struct {
	ID                 uuid.UUID             `json:"id"`
	CartNumber         string                `json:"cart_number"`
	OrganizationID     int32                 `json:"organization_id"`
	StoreID            pgtype.Int4           `json:"store_id"`
	CustomerID         pgtype.UUID           `json:"customer_id"`
	GuestIdentifier    pgtype.Text           `json:"guest_identifier"`
	GuestEmail         pgtype.Text           `json:"guest_email"`
	GuestPhone         pgtype.Text           `json:"guest_phone"`
	CartStatus         repository.CartStatus `json:"cart_status"`
	CartType           repository.CartType   `json:"cart_type"`
	Channel            pgtype.Text           `json:"channel"`
	PaymentMethod      pgtype.Text           `json:"payment_method"`
	PaymentGateway     pgtype.Text           `json:"payment_gateway"`
	DeviceInfo         json.RawMessage       `json:"device_info"`
	CreatedByUserID    pgtype.Int4           `json:"created_by_user_id"`
	CashierID          pgtype.Int4           `json:"cashier_id"`
	PosTerminalID      pgtype.Int4           `json:"pos_terminal_id"`
	Subtotal           pgtype.Numeric        `json:"subtotal"`
	DiscountAmount     pgtype.Numeric        `json:"discount_amount"`
	TaxAmount          pgtype.Numeric        `json:"tax_amount"`
	ShippingAmount     pgtype.Numeric        `json:"shipping_amount"`
	TotalAmount        pgtype.Numeric        `json:"total_amount"`
	CouponCode         pgtype.Text           `json:"coupon_code"`
	DiscountCode       pgtype.Text           `json:"discount_code"`
	PromotionalCredits pgtype.Numeric        `json:"promotional_credits"`
	ShippingAddress    json.RawMessage       `json:"shipping_address"`
	BillingAddress     json.RawMessage       `json:"billing_address"`
	ShippingMethod     pgtype.Text           `json:"shipping_method"`
	ConvertedToOrderID pgtype.UUID           `json:"converted_to_order_id"`
	ConvertedAt        pgtype.Timestamp      `json:"converted_at"`
	LastActivityAt     pgtype.Timestamp      `json:"last_activity_at"`
	ExpiresAt          pgtype.Timestamp      `json:"expires_at"`
	CreatedAt          pgtype.Timestamp      `json:"created_at"`
	UpdatedAt          pgtype.Timestamp      `json:"updated_at"`
	Metadata           json.RawMessage       `json:"metadata"`
	Notes              pgtype.Text           `json:"notes"`
	ItemCount          int64                 `json:"item_count"`
	CartValue          pgtype.Numeric        `json:"cart_value"`
}

func cartToOutput(c repository.Cart) CartOutput {
	return CartOutput{
		ID:                 c.ID,
		CartNumber:         c.CartNumber,
		OrganizationID:     c.OrganizationID,
		StoreID:            c.StoreID,
		CustomerID:         c.CustomerID,
		GuestIdentifier:    c.GuestIdentifier,
		GuestEmail:         c.GuestEmail,
		GuestPhone:         c.GuestPhone,
		CartStatus:         c.CartStatus,
		CartType:           c.CartType,
		Channel:            c.Channel,
		PaymentMethod:      c.PaymentMethod,
		PaymentGateway:     c.PaymentGateway,
		DeviceInfo:         utils.BytesToJSONRawMessage(c.DeviceInfo),
		CreatedByUserID:    c.CreatedByUserID,
		CashierID:          c.CashierID,
		PosTerminalID:      c.PosTerminalID,
		Subtotal:           c.Subtotal,
		DiscountAmount:     c.DiscountAmount,
		TaxAmount:          c.TaxAmount,
		ShippingAmount:     c.ShippingAmount,
		TotalAmount:        c.TotalAmount,
		CouponCode:         c.CouponCode,
		DiscountCode:       c.DiscountCode,
		PromotionalCredits: c.PromotionalCredits,
		ShippingAddress:    utils.BytesToJSONRawMessage(c.ShippingAddress),
		BillingAddress:     utils.BytesToJSONRawMessage(c.BillingAddress),
		ShippingMethod:     c.ShippingMethod,
		ConvertedToOrderID: c.ConvertedToOrderID,
		ConvertedAt:        c.ConvertedAt,
		LastActivityAt:     c.LastActivityAt,
		ExpiresAt:          c.ExpiresAt,
		CreatedAt:          c.CreatedAt,
		UpdatedAt:          c.UpdatedAt,
		Metadata:           utils.BytesToJSONRawMessage(c.Metadata),
		Notes:              c.Notes,
	}
}

func cartItemToOutput(i repository.CartItem) CartItemOutput {
	return CartItemOutput{
		ID:                   i.ID,
		CartID:               i.CartID,
		OrganizationID:       i.OrganizationID,
		ProductID:            i.ProductID,
		ProductVariantID:     i.ProductVariantID,
		Quantity:             i.Quantity,
		UomID:                i.UomID,
		UnitPrice:            i.UnitPrice,
		DiscountAmount:       i.DiscountAmount,
		TaxAmount:            i.TaxAmount,
		LineTotal:            i.LineTotal,
		PriceListID:          i.PriceListID,
		TaxCategoryID:        i.TaxCategoryID,
		BatchNumber:          i.BatchNumber,
		SerialNumber:         i.SerialNumber,
		CustomizationDetails: utils.BytesToJSONRawMessage(i.CustomizationDetails),
		Notes:                i.Notes,
		Metadata:             utils.BytesToJSONRawMessage(i.Metadata),
		AddedAt:              i.AddedAt,
		UpdatedAt:            i.UpdatedAt,
	}
}

func listCartItemsToOutput(rows []repository.ListCartItemsRow) []ListCartItemsOutput {
	out := make([]ListCartItemsOutput, 0, len(rows))
	for _, r := range rows {
		out = append(out, ListCartItemsOutput{
			ID:                   r.ID,
			CartID:               r.CartID,
			OrganizationID:       r.OrganizationID,
			ProductID:            r.ProductID,
			ProductVariantID:     r.ProductVariantID,
			Quantity:             r.Quantity,
			UomID:                r.UomID,
			UnitPrice:            r.UnitPrice,
			DiscountAmount:       r.DiscountAmount,
			TaxAmount:            r.TaxAmount,
			LineTotal:            r.LineTotal,
			PriceListID:          r.PriceListID,
			TaxCategoryID:        r.TaxCategoryID,
			BatchNumber:          r.BatchNumber,
			SerialNumber:         r.SerialNumber,
			CustomizationDetails: utils.BytesToJSONRawMessage(r.CustomizationDetails),
			Notes:                r.Notes,
			Metadata:             utils.BytesToJSONRawMessage(r.Metadata),
			AddedAt:              r.AddedAt,
			UpdatedAt:            r.UpdatedAt,
			ProductName:          r.ProductName,
			ProductSku:           r.ProductSku,
		})
	}
	return out
}

func cartActivityToOutput(a repository.CartActivityLog) CartActivityLogOutput {
	return CartActivityLogOutput{
		ID:                a.ID,
		CartID:            a.CartID,
		OrganizationID:    a.OrganizationID,
		ActivityType:      a.ActivityType,
		Description:       a.Description,
		PerformedByUserID: a.PerformedByUserID,
		IpAddress:         a.IpAddress,
		UserAgent:         a.UserAgent,
		OldValue:          utils.BytesToJSONRawMessage(a.OldValue),
		NewValue:          utils.BytesToJSONRawMessage(a.NewValue),
		CreatedAt:         a.CreatedAt,
	}
}

func abandonedCartToOutput(c repository.ListAbandonedCartsRow) ListAbandonedCartOutput {
	return ListAbandonedCartOutput{
		ID:                 c.ID,
		CartNumber:         c.CartNumber,
		OrganizationID:     c.OrganizationID,
		StoreID:            c.StoreID,
		CustomerID:         c.CustomerID,
		GuestIdentifier:    c.GuestIdentifier,
		GuestEmail:         c.GuestEmail,
		GuestPhone:         c.GuestPhone,
		CartStatus:         c.CartStatus,
		CartType:           c.CartType,
		Channel:            c.Channel,
		PaymentMethod:      c.PaymentMethod,
		PaymentGateway:     c.PaymentGateway,
		DeviceInfo:         utils.BytesToJSONRawMessage(c.DeviceInfo),
		CreatedByUserID:    c.CreatedByUserID,
		CashierID:          c.CashierID,
		PosTerminalID:      c.PosTerminalID,
		Subtotal:           c.Subtotal,
		DiscountAmount:     c.DiscountAmount,
		TaxAmount:          c.TaxAmount,
		ShippingAmount:     c.ShippingAmount,
		TotalAmount:        c.TotalAmount,
		CouponCode:         c.CouponCode,
		DiscountCode:       c.DiscountCode,
		PromotionalCredits: c.PromotionalCredits,
		ShippingAddress:    utils.BytesToJSONRawMessage(c.ShippingAddress),
		BillingAddress:     utils.BytesToJSONRawMessage(c.BillingAddress),
		ShippingMethod:     c.ShippingMethod,
		ConvertedToOrderID: c.ConvertedToOrderID,
		ConvertedAt:        c.ConvertedAt,
		LastActivityAt:     c.LastActivityAt,
		ExpiresAt:          c.ExpiresAt,
		CreatedAt:          c.CreatedAt,
		UpdatedAt:          c.UpdatedAt,
		Metadata:           utils.BytesToJSONRawMessage(c.Metadata),
		Notes:              c.Notes,
		ItemCount:          c.ItemCount,
		CartValue:          c.CartValue,
	}
}

func cartsToOutput(carts []repository.Cart) []CartOutput {
	out := make([]CartOutput, 0, len(carts))
	for _, c := range carts {
		out = append(out, cartToOutput(c))
	}
	return out
}

func abandonedCartsToOutput(carts []repository.ListAbandonedCartsRow) []ListAbandonedCartOutput {
	out := make([]ListAbandonedCartOutput, 0, len(carts))
	for _, c := range carts {
		out = append(out, abandonedCartToOutput(c))
	}
	return out
}

func cartActivitiesToOutput(rows []repository.CartActivityLog) []CartActivityLogOutput {
	out := make([]CartActivityLogOutput, 0, len(rows))
	for _, r := range rows {
		out = append(out, cartActivityToOutput(r))
	}
	return out
}

// GetCart retrieves a cart by its ID.
func (uc *CartUseCase) GetCart(ctx context.Context, cartID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}

	cart, err := uc.repo.GetCartByID(ctx, cartID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "cart not found", nil)
	}

	items, err := uc.repo.ListCartItems(ctx, cartID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to fetch cart items", nil)
	}

	result := map[string]interface{}{
		"cart":  cartToOutput(cart),
		"items": listCartItemsToOutput(items),
	}

	return utils.NewResponse(utils.CodeOK, "cart fetched successfully", result)
}

func (uc *CartUseCase) CreateCart(ctx context.Context, arg repository.CreateCartParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	cart, err := uc.repo.CreateCart(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to create cart", err.Error())
	}
	return utils.NewResponse(utils.CodeCreated, "cart created successfully", cartToOutput(cart))
}

// CreateNewCart is a convenience helper that builds CreateCartParams from
// common inputs, generates a cart number, and calls the repository CreateCart.
func (uc *CartUseCase) CreateNewCart(ctx context.Context, organizationID int32, storeID pgtype.Int4, customerID pgtype.UUID, guestIdentifier string, guestEmail string, guestPhone string, paymentMethod string, paymentGateway string, createdByUserID pgtype.Int4, cashierID pgtype.Int4, posTerminalID pgtype.Int4, metadata []byte, notes string) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}

	arg := repository.CreateCartParams{
		CartNumber:      fmt.Sprintf("CART-%s", uuid.NewString()),
		OrganizationID:  organizationID,
		StoreID:         storeID,
		CustomerID:      customerID,
		GuestIdentifier: pgtype.Text{String: guestIdentifier, Valid: guestIdentifier != ""},
		GuestEmail:      pgtype.Text{String: guestEmail, Valid: guestEmail != ""},
		GuestPhone:      pgtype.Text{String: guestPhone, Valid: guestPhone != ""},
		CartStatus:      repository.CartStatusActive,
		CartType:        repository.CartTypeStandard,
		Channel:         pgtype.Text{Valid: false},
		PaymentMethod:   pgtype.Text{String: paymentMethod, Valid: paymentMethod != ""},
		PaymentGateway:  pgtype.Text{String: paymentGateway, Valid: paymentGateway != ""},
		DeviceInfo:      nil,
		CreatedByUserID: createdByUserID,
		CashierID:       cashierID,
		PosTerminalID:   posTerminalID,
		ShippingAddress: nil,
		BillingAddress:  nil,
		ShippingMethod:  pgtype.Text{Valid: false},
		CouponCode:      pgtype.Text{Valid: false},
		DiscountCode:    pgtype.Text{Valid: false},
		ExpiresAt:       pgtype.Timestamp{},
		Notes:           pgtype.Text{String: notes, Valid: notes != ""},
		Metadata:        metadata,
	}

	cart, err := uc.repo.CreateCart(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to create cart", err.Error())
	}
	return utils.NewResponse(utils.CodeCreated, "cart created successfully", cartToOutput(cart))
}

func (uc *CartUseCase) GetCartByNumber(ctx context.Context, cartNumber string) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	cart, err := uc.repo.GetCartByNumber(ctx, cartNumber)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "cart not found", nil)
	}
	items, err := uc.repo.ListCartItems(ctx, cart.ID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to fetch cart items", nil)
	}
	return utils.NewResponse(utils.CodeOK, "cart fetched successfully", map[string]interface{}{
		"cart":  cartToOutput(cart),
		"items": listCartItemsToOutput(items),
	})
}

func (uc *CartUseCase) GetActiveCartByCustomer(ctx context.Context, arg repository.GetCartByCustomerParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	cart, err := uc.repo.GetCartByCustomer(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "active cart not found", nil)
	}
	items, err := uc.repo.ListCartItems(ctx, cart.ID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to fetch cart items", nil)
	}
	return utils.NewResponse(utils.CodeOK, "cart fetched successfully", map[string]interface{}{
		"cart":  cartToOutput(cart),
		"items": listCartItemsToOutput(items),
	})
}

func (uc *CartUseCase) GetActiveCartByGuestIdentifier(ctx context.Context, arg repository.GetCartByGuestIdentifierParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	cart, err := uc.repo.GetCartByGuestIdentifier(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "active cart not found", nil)
	}
	items, err := uc.repo.ListCartItems(ctx, cart.ID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to fetch cart items", nil)
	}
	return utils.NewResponse(utils.CodeOK, "cart fetched successfully", map[string]interface{}{
		"cart":  cartToOutput(cart),
		"items": listCartItemsToOutput(items),
	})
}

func (uc *CartUseCase) ListActiveCarts(ctx context.Context, arg repository.ListActiveCartsParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	carts, err := uc.repo.ListActiveCarts(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to list active carts", nil)
	}
	return utils.NewResponse(utils.CodeOK, "active carts listed", cartsToOutput(carts))
}

func (uc *CartUseCase) ListDraftCartsByCashier(ctx context.Context, arg repository.ListDraftCartsByCashierParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	carts, err := uc.repo.ListDraftCartsByCashier(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to list draft carts by cashier", nil)
	}
	return utils.NewResponse(utils.CodeOK, "draft carts listed successfully", cartsToOutput(carts))
}

func (uc *CartUseCase) ListAbandonedCarts(ctx context.Context, arg repository.ListAbandonedCartsParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	carts, err := uc.repo.ListAbandonedCarts(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to list abandoned carts", nil)
	}
	return utils.NewResponse(utils.CodeOK, "abandoned carts listed", abandonedCartsToOutput(carts))
}

func (uc *CartUseCase) UpdateCart(ctx context.Context, arg repository.UpdateCartParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	cart, err := uc.repo.UpdateCart(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to update cart", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "cart updated successfully", cartToOutput(cart))
}

func (uc *CartUseCase) UpdateCartStatus(ctx context.Context, arg repository.UpdateCartStatusParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	cart, err := uc.repo.UpdateCartStatus(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to update cart status", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "cart status updated", cartToOutput(cart))
}

func (uc *CartUseCase) UpdateCartCustomer(ctx context.Context, arg repository.UpdateCartCustomerParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	cart, err := uc.repo.UpdateCartCustomer(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to update cart customer", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "cart customer updated", cartToOutput(cart))
}

func (uc *CartUseCase) DeleteCart(ctx context.Context, cartID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if err := uc.repo.DeleteCart(ctx, cartID); err != nil {
		return utils.NewResponse(utils.CodeError, "failed to delete cart", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "cart deleted", nil)
}

func (uc *CartUseCase) ExpireAbandonedCarts(ctx context.Context, storeID pgtype.Int4) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if err := uc.repo.ExpireAbandonedCarts(ctx, storeID); err != nil {
		return utils.NewResponse(utils.CodeError, "failed to expire carts", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "carts expired", nil)
}

func (uc *CartUseCase) ListCartItems(ctx context.Context, cartID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	items, err := uc.repo.ListCartItems(ctx, cartID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to list cart items", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "cart items listed", listCartItemsToOutput(items))
}

func (uc *CartUseCase) CreateCartItem(ctx context.Context, arg repository.CreateCartItemParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	item, err := uc.repo.CreateCartItem(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to create cart item", err.Error())
	}
	_, _ = uc.repo.RecalculateCartTotals(ctx, arg.CartID)
	return utils.NewResponse(utils.CodeCreated, "cart item created", cartItemToOutput(item))
}

func (uc *CartUseCase) GetCartItem(ctx context.Context, itemID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	item, err := uc.repo.GetCartItem(ctx, itemID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "cart item not found", nil)
	}
	return utils.NewResponse(utils.CodeOK, "cart item fetched", cartItemToOutput(item))
}

func (uc *CartUseCase) GetCartItemByProduct(ctx context.Context, arg repository.GetCartItemByProductParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	item, err := uc.repo.GetCartItemByProduct(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "cart item not found", nil)
	}
	return utils.NewResponse(utils.CodeOK, "cart item fetched", cartItemToOutput(item))
}

func isSellingPriceListType(t string) bool {
	switch strings.ToLower(strings.TrimSpace(t)) {
	case "retail", "wholesale", "promotional":
		return true
	default:
		return false
	}
}

func hasManagerDiscountApproval(metadata []byte) bool {
	if len(metadata) == 0 {
		return false
	}
	var m map[string]any
	if err := json.Unmarshal(metadata, &m); err != nil {
		return false
	}
	if approved, ok := m["manager_override_approved"].(bool); ok && approved {
		return true
	}
	if approverID, ok := m["manager_approved_by"].(float64); ok && approverID > 0 {
		return true
	}
	return false
}

func (uc *CartUseCase) UpdateCartItem(ctx context.Context, arg repository.UpdateCartItemParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	// Rule 2: Manual line discount below cost_price requires manager approval.
	if arg.DiscountAmount.Valid {
		discF, _ := arg.DiscountAmount.Float64Value()
		if discF.Valid && discF.Float64 > 0 {
			existing, err := uc.repo.GetCartItem(ctx, arg.ID)
			if err != nil {
				return utils.NewResponse(utils.CodeNotFound, "cart item not found", nil)
			}
			product, pErr := uc.repo.GetProduct(ctx, existing.ProductID)
			if pErr == nil && product.CostPrice.Valid {
				costF, _ := product.CostPrice.Float64Value()
				if costF.Valid && costF.Float64 > 0 {
					unitPriceF := 0.0
					if arg.UnitPrice.Valid {
						if f, _ := arg.UnitPrice.Float64Value(); f.Valid {
							unitPriceF = f.Float64
						}
					} else if existing.UnitPrice.Valid {
						if f, _ := existing.UnitPrice.Float64Value(); f.Valid {
							unitPriceF = f.Float64
						}
					}
					qtyF := 1.0
					if arg.Quantity.Valid {
						if f, _ := arg.Quantity.Float64Value(); f.Valid && f.Float64 > 0 {
							qtyF = f.Float64
						}
					} else if existing.Quantity.Valid {
						if f, _ := existing.Quantity.Float64Value(); f.Valid && f.Float64 > 0 {
							qtyF = f.Float64
						}
					}
					effectiveUnitPrice := unitPriceF - (discF.Float64 / qtyF)
					if effectiveUnitPrice < costF.Float64 && !hasManagerDiscountApproval(arg.Metadata) {
						return utils.NewResponse(
							utils.CodeForbidden,
							fmt.Sprintf("manual discount reduces unit price (%.2f) below cost price (%.2f); manager approval is required", effectiveUnitPrice, costF.Float64),
							map[string]any{
								"requires_manager_approval": true,
								"effective_unit_price":      effectiveUnitPrice,
								"cost_price":                costF.Float64,
							},
						)
					}
				}
			}
		}
	}
	item, err := uc.repo.UpdateCartItem(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to update cart item", err.Error())
	}
	_, _ = uc.repo.RecalculateCartTotals(ctx, item.CartID)
	return utils.NewResponse(utils.CodeOK, "cart item updated", cartItemToOutput(item))
}

func (uc *CartUseCase) UpdateCartItemQuantity(ctx context.Context, arg repository.UpdateCartItemQuantityParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	existing, err := uc.repo.GetCartItem(ctx, arg.ID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "cart item not found", nil)
	}

	var currentQty float64
	if existing.Quantity.Valid {
		f, _ := existing.Quantity.Float64Value()
		currentQty = f.Float64
	}
	var delta float64
	if arg.Quantity.Valid {
		f, _ := arg.Quantity.Float64Value()
		delta = f.Float64
	}

	if currentQty+delta <= 0 {
		if err := uc.repo.DeleteCartItem(ctx, arg.ID); err != nil {
			return utils.NewResponse(utils.CodeError, "failed to delete cart item", err.Error())
		}
		_, _ = uc.repo.RecalculateCartTotals(ctx, existing.CartID)
		return utils.NewResponse(utils.CodeOK, "cart item removed as quantity reached 0", nil)
	}

	item, err := uc.repo.UpdateCartItemQuantity(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to update cart item quantity", err.Error())
	}
	_, _ = uc.repo.RecalculateCartTotals(ctx, item.CartID)
	return utils.NewResponse(utils.CodeOK, "cart item quantity updated", cartItemToOutput(item))
}

func (uc *CartUseCase) DeleteCartItem(ctx context.Context, itemID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	item, err := uc.repo.GetCartItem(ctx, itemID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "cart item not found", nil)
	}
	if err := uc.repo.DeleteCartItem(ctx, itemID); err != nil {
		return utils.NewResponse(utils.CodeError, "failed to delete cart item", err.Error())
	}
	_, _ = uc.repo.RecalculateCartTotals(ctx, item.CartID)
	return utils.NewResponse(utils.CodeOK, "cart item deleted", nil)
}

func (uc *CartUseCase) ClearCartItems(ctx context.Context, cartID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if err := uc.repo.ClearCartItems(ctx, cartID); err != nil {
		return utils.NewResponse(utils.CodeError, "failed to clear cart items", err.Error())
	}
	_, _ = uc.repo.RecalculateCartTotals(ctx, cartID)
	return utils.NewResponse(utils.CodeOK, "cart items cleared", nil)
}

func (uc *CartUseCase) GetCartItemCount(ctx context.Context, cartID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	row, err := uc.repo.GetCartItemCount(ctx, cartID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to get cart item count", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "cart item count fetched", row)
}

func (uc *CartUseCase) GetCartTotals(ctx context.Context, cartID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	row, err := uc.repo.GetCartTotals(ctx, cartID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to get cart totals", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "cart totals fetched", row)
}

func (uc *CartUseCase) CreateCartActivity(ctx context.Context, arg repository.CreateCartActivityParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	logRow, err := uc.repo.CreateCartActivity(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to create cart activity", err.Error())
	}
	return utils.NewResponse(utils.CodeCreated, "cart activity created", cartActivityToOutput(logRow))
}

func (uc *CartUseCase) ListCartActivities(ctx context.Context, arg repository.ListCartActivitiesParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	rows, err := uc.repo.ListCartActivities(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to list cart activities", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "cart activities listed", cartActivitiesToOutput(rows))
}

func (uc *CartUseCase) ApplyCouponToCart(ctx context.Context, arg repository.ApplyCouponToCartParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	cart, err := uc.repo.ApplyCouponToCart(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to apply coupon", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "coupon applied", cartToOutput(cart))
}

func (uc *CartUseCase) RecalculateCartTotals(ctx context.Context, cartID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	cart, err := uc.repo.RecalculateCartTotals(ctx, cartID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to recalculate totals", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "cart totals recalculated", cartToOutput(cart))
}

func (uc *CartUseCase) MergeGuestCartToCustomer(ctx context.Context, arg repository.MergeGuestCartToCustomerParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if err := uc.repo.MergeGuestCartToCustomer(ctx, arg); err != nil {
		return utils.NewResponse(utils.CodeError, "failed to merge carts", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "carts merged", nil)
}

// AddToCart adds an item to the cart.
func (uc *CartUseCase) AddToCart(ctx context.Context, cartID uuid.UUID, orgID int32, productID int32, productVariantID *int32, qty float64, uomID int32, priceListID int32, batchNumber *string) *repository.Response {
	return uc.AddToCartWithOptions(ctx, cartID, orgID, productID, productVariantID, qty, uomID, priceListID, batchNumber, nil, nil)
}

// AddToCartWithOptions adds an item to the cart with optional specification
// customization. When customization_details (or spec_template_id) are provided
// the payload is validated against the product's active spec template link,
// snapshotted into customization_details and, when the template link defines an
// addon_service_product_id, a linked addon cart line is attached.
func (uc *CartUseCase) AddToCartWithOptions(ctx context.Context, cartID uuid.UUID, orgID int32, productID int32, productVariantID *int32, qty float64, uomID int32, priceListID int32, batchNumber *string, customizationDetails json.RawMessage, specTemplateID *uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}

	// 1. Check if product exists
	product, err := uc.repo.GetProduct(ctx, productID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "product not found", nil)
	}

	// 1b. Validate customization_details / spec_template_id against linked spec templates.
	var specRes *SpecResolution
	hasCustomization := len(bytesTrimJSON(customizationDetails)) > 0
	if hasCustomization || specTemplateID != nil {
		resolved, specErr := ResolveProductSpec(ctx, uc.repo, orgID, productID, productVariantID, specTemplateID, customizationDetails)
		if specErr != nil {
			return utils.NewResponse(utils.CodeBadReq, "invalid customization_details: "+specErr.Error(), nil)
		}
		if resolved == nil && hasCustomization {
			return utils.NewResponse(utils.CodeBadReq, "product has no active spec template link for customization_details", nil)
		}
		specRes = resolved
	}
	customizationSnapshot := cartSpecSnapshot(customizationDetails, specRes)

	// 2. Convert quantity to pgtype.Numeric for query
	qtyNumeric := pgtype.Numeric{}
	if err := qtyNumeric.Scan(fmt.Sprintf("%.2f", qty)); err != nil {
		return utils.NewResponse(utils.CodeError, "invalid quantity", nil)
	}

	// Prepare variant parameter: treat nil or <= 0 as invalid (NULL variant)
	var variantParam pgtype.Int4

	if productVariantID != nil && *productVariantID > 0 {
		variantParam = pgtype.Int4{
			Int32: *productVariantID,
			Valid: true,
		}
	} else {
		variantParam = pgtype.Int4{
			Valid: false,
		}
	}

	// 2b. Rule 2: Only active selling price lists (retail, wholesale, promotional) may be used in Cart/POS.
	pl, plErr := uc.repo.GetPriceList(ctx, priceListID)
	if plErr != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("price list %d not found", priceListID), nil)
	}
	if !pl.IsActive.Bool || !isSellingPriceListType(pl.PriceListType.String) {
		return utils.NewResponse(
			utils.CodeError,
			fmt.Sprintf("price list %q (%s) is not an active selling price list (retail, wholesale, or promotional)", pl.Code, pl.PriceListType.String),
			nil,
		)
	}

	// 3. Rule 1: Get exact active price for (product, price_list, uom).
	// Never fall back to BaseUomID when a pack/carton UoM has no active price.
	productPrice, err := uc.repo.GetProductPriceForList(ctx, repository.GetProductPriceForListParams{
		ProductID:        productID,
		PriceListID:      priceListID,
		UomID:            pgtype.Int4{Int32: uomID, Valid: true},
		ProductVariantID: variantParam,
		Quantity:         qtyNumeric,
	})
	if err != nil {
		return utils.NewResponse(
			utils.CodeError,
			fmt.Sprintf("no selling price configured for the requested unit on price list %q", pl.Code),
			nil,
		)
	}

	// 4. Calculate line total (quantity * unit price)
	// Convert Numeric to string, parse as float64, multiply, convert back
	var priceFloat, qtyFloat float64

	// Get price value
	if val, err := productPrice.Price.Value(); err == nil {
		if str, ok := val.(string); ok {
			priceFloat, _ = strconv.ParseFloat(str, 64)
		} else {
			priceFloat, _ = strconv.ParseFloat(fmt.Sprintf("%v", val), 64)
		}
	} else {
		// Fallback: try to get as string directly
		priceStr := fmt.Sprintf("%v", productPrice.Price)
		priceFloat, _ = strconv.ParseFloat(priceStr, 64)
	}

	// Get quantity value
	if val, err := qtyNumeric.Value(); err == nil {
		if str, ok := val.(string); ok {
			qtyFloat, _ = strconv.ParseFloat(str, 64)
		} else {
			qtyFloat, _ = strconv.ParseFloat(fmt.Sprintf("%v", val), 64)
		}
	} else {
		// Fallback: use the original qty float64
		qtyFloat = qty
	}

	lineTotalFloat := priceFloat * qtyFloat

	// 5. Calculate tax amount if tax category exists
	var taxAmountFloat float64
	var taxAmount pgtype.Numeric
	taxAmount = pgtype.Numeric{Valid: false} // Default to no tax

	if product.TaxCategoryID.Valid {
		// Get tax category to get tax rate
		taxCategory, err := uc.repo.GetTaxCategory(ctx, product.TaxCategoryID.Int32)
		if err == nil && taxCategory.IsActive.Bool {
			// Get tax rate as float64
			var taxRateFloat float64
			if val, err := taxCategory.TaxRate.Value(); err == nil {
				if str, ok := val.(string); ok {
					taxRateFloat, _ = strconv.ParseFloat(str, 64)
				} else {
					taxRateFloat, _ = strconv.ParseFloat(fmt.Sprintf("%v", val), 64)
				}
			}

			// Calculate tax amount based on whether tax is inclusive or exclusive
			if taxCategory.IsInclusive.Bool {
				// Tax is included in price: tax = line_total * (tax_rate / (100 + tax_rate))
				taxAmountFloat = lineTotalFloat * (taxRateFloat / (100 + taxRateFloat))
			} else {
				// Tax is added on top: tax = line_total * (tax_rate / 100)
				taxAmountFloat = lineTotalFloat * (taxRateFloat / 100)
				// Update line total to include tax
				lineTotalFloat = lineTotalFloat + taxAmountFloat
			}

			// Convert tax amount to pgtype.Numeric
			taxAmount = pgtype.Numeric{}
			if err := taxAmount.Scan(fmt.Sprintf("%.2f", taxAmountFloat)); err != nil {
				return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to convert tax amount: %v", err), nil)
			}
		}
	}

	// Convert final line total to pgtype.Numeric
	lineTotal := pgtype.Numeric{}
	if err := lineTotal.Scan(fmt.Sprintf("%.2f", lineTotalFloat)); err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to convert line total: %v", err), nil)
	}

	var batchNumText pgtype.Text
	if batchNumber != nil && *batchNumber != "" {
		batchNumText = pgtype.Text{String: *batchNumber, Valid: true}
	}

	cartItem, err := uc.repo.CreateCartItem(ctx, repository.CreateCartItemParams{
		CartID:           cartID,
		OrganizationID:   orgID,
		ProductID:        productID,
		ProductVariantID: productPrice.ProductVariantID, // already pgtype.Int4
		Quantity:         qtyNumeric,
		UomID:            productPrice.UomID, // already pgtype.Int4
		UnitPrice:        productPrice.Price,
		TaxAmount:        taxAmount,
		LineTotal:        lineTotal,
		PriceListID:          pgtype.Int4{Int32: productPrice.PriceListID, Valid: true},
		TaxCategoryID:        pgtype.Int4{Int32: product.TaxCategoryID.Int32, Valid: product.TaxCategoryID.Valid},
		BatchNumber:          batchNumText,
		CustomizationDetails: customizationSnapshot,
	})

	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to add item: %v", err), nil)
	}

	// 5b. Attach the spec template's addon service product as its own cart line.
	var addonItemID *uuid.UUID
	var addonProductID *int32
	if specRes != nil && specRes.AddonServiceProductID != nil && *specRes.AddonServiceProductID > 0 && *specRes.AddonServiceProductID != productID {
		if addonID, aErr := uc.attachSpecAddonLine(ctx, cartID, orgID, productID, cartItem.ID, *specRes.AddonServiceProductID, qtyNumeric, qty, priceListID, specRes); aErr == nil && addonID != nil {
			addonItemID = addonID
			addonProductID = specRes.AddonServiceProductID
		}
	}

	// 6. Recalculate cart totals
	_, _ = uc.repo.RecalculateCartTotals(ctx, cartID)

	respData := map[string]interface{}{
		"item_id":            cartItem.ID,
		"product_name":       product.Name,
		"quantity":           qty,
		"uom_id":             cartItem.UomID.Int32,       // UOM used
		"price_list_id":      cartItem.PriceListID.Int32, // price list used
		"unit_price":         cartItem.UnitPrice,         // unit price
		"tax_amount":         cartItem.TaxAmount,         // tax amount
		"line_total":         cartItem.LineTotal,         // line total (includes tax if exclusive)
		"product_variant_id": cartItem.ProductVariantID.Int32, // variant if any
	}
	if specRes != nil {
		respData["spec_template_id"] = specRes.SpecTemplateID
		respData["spec_template_code"] = specRes.TemplateCode
		respData["price_adjustment"] = specRes.PriceAdjustment
		respData["lead_time_days"] = specRes.LeadTimeDays
	}
	if addonItemID != nil && addonProductID != nil {
		respData["addon_item_id"] = *addonItemID
		respData["addon_service_product_id"] = *addonProductID
		if specRes.AddonSKU != "" {
			respData["addon_sku"] = specRes.AddonSKU
		}
	}

	return utils.NewResponse(utils.CodeOK, "item added to cart", respData)
}

// attachSpecAddonLine creates an addon service cart line for a spec template
// with addon_service_product_id. Pricing falls back to zero when the addon
// service product has no active price in the cart's price list.
func (uc *CartUseCase) attachSpecAddonLine(
	ctx context.Context,
	cartID uuid.UUID,
	orgID int32,
	parentProductID int32,
	parentItemID uuid.UUID,
	addonProductID int32,
	qtyNumeric pgtype.Numeric,
	qty float64,
	priceListID int32,
	specRes *SpecResolution,
) (*uuid.UUID, error) {
	addonProduct, err := uc.repo.GetProduct(ctx, addonProductID)
	if err != nil || addonProduct.OrganizationID != orgID {
		return nil, fmt.Errorf("addon service product %d not found in organization", addonProductID)
	}
	if qty <= 0 {
		qty = 1
	}
	unitPrice := floatToNumeric(0)
	lineTotal := floatToNumeric(0)
	uomID := addonProduct.BaseUomID
	var variantID pgtype.Int4
	if pPrice, pErr := uc.repo.GetProductPriceForList(ctx, repository.GetProductPriceForListParams{
		ProductID:        addonProductID,
		PriceListID:      priceListID,
		UomID:            addonProduct.BaseUomID,
		ProductVariantID: pgtype.Int4{},
		Quantity:         qtyNumeric,
	}); pErr == nil {
		unitPrice = pPrice.Price
		uomID = pPrice.UomID
		variantID = pPrice.ProductVariantID
		lineTotal = floatToNumeric(specNumericFloat(pPrice.Price) * qty)
	}
	metaBytes, _ := json.Marshal(map[string]any{
		"addon_for_product_id": parentProductID,
		"addon_for_item_id":    parentItemID.String(),
		"spec_template_id":     specRes.SpecTemplateID.String(),
		"spec_template_code":   specRes.TemplateCode,
	})
	customBytes, _ := json.Marshal(map[string]any{
		"addon":              true,
		"parent_product_id":  parentProductID,
		"spec_template_id":   specRes.SpecTemplateID.String(),
		"spec_template_code": specRes.TemplateCode,
	})
	addonItem, err := uc.repo.CreateCartItem(ctx, repository.CreateCartItemParams{
		CartID:               cartID,
		OrganizationID:       orgID,
		ProductID:            addonProductID,
		ProductVariantID:     variantID,
		Quantity:             qtyNumeric,
		UomID:                uomID,
		UnitPrice:            unitPrice,
		TaxAmount:            floatToNumeric(0),
		LineTotal:            lineTotal,
		PriceListID:          pgtype.Int4{Int32: priceListID, Valid: true},
		CustomizationDetails: customBytes,
		Metadata:             metaBytes,
	})
	if err != nil {
		return nil, err
	}
	return &addonItem.ID, nil
}

// ConvertToOrder converts a cart to an order.
func (uc *CartUseCase) ConvertToOrder(ctx context.Context, cartID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	// 1. Get Cart using generated method
	cart, err := uc.repo.GetCartByID(ctx, cartID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "cart not found", nil)
	}

	if cart.CartStatus == repository.CartStatusConverted {
		return utils.NewResponse(utils.CodeBadReq, "cart already converted", nil)
	}

	// 2. Fetch items using generated method
	items, err := uc.repo.ListCartItems(ctx, cartID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to fetch cart items", nil)
	}

	activeRepo := uc.repo
	var tx pgx.Tx
	var corrID string
	if pool := resolvePoolFromContext(ctx, uc.pool); pool != nil {
		startedTx, txErr := pool.Begin(ctx)
		if txErr != nil {
			return utils.NewResponse(utils.CodeError, "failed to begin cart conversion transaction: "+txErr.Error(), nil)
		}
		tx = startedTx
		defer func() { _ = tx.Rollback(ctx) }()
		corrID = uuid.NewString()
		_, _ = tx.Exec(ctx, "SELECT set_config('nembus.correlation_id', $1, true)", corrID)
		activeRepo = uc.repo.WithTx(tx)
	}

	// 3. Convert Cart to Order Header using the new generated business logic query
	termCode := LookupTerminalCode(ctx, activeRepo, cart.PosTerminalID.Int32, "")
	orderNumber := GenerateTerminalDocNumber("ORD", termCode)
	convertedCart, err := activeRepo.ConvertCartToOrder(ctx, repository.ConvertCartToOrderParams{
		ID:          cartID,
		OrderNumber: orderNumber,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, "conversion failed: "+err.Error(), nil)
	}

	orderID := convertedCart.ConvertedToOrderID

	// 4. Create Order Lines with all fields from cart_items
	createdLineIDs := make([]uuid.UUID, 0, len(items))
	for i, item := range items {
		// Calculate discount percentage if discount exists
		var discountPercentage pgtype.Numeric
		discountPercentage = pgtype.Numeric{Valid: false}
		if item.DiscountAmount.Valid {
			// Get unit price and quantity as floats for calculation
			var unitPriceFloat, qtyFloat, discountFloat float64
			if val, err := item.UnitPrice.Value(); err == nil {
				if str, ok := val.(string); ok {
					unitPriceFloat, _ = strconv.ParseFloat(str, 64)
				}
			}
			if val, err := item.Quantity.Value(); err == nil {
				if str, ok := val.(string); ok {
					qtyFloat, _ = strconv.ParseFloat(str, 64)
				}
			}
			if val, err := item.DiscountAmount.Value(); err == nil {
				if str, ok := val.(string); ok {
					discountFloat, _ = strconv.ParseFloat(str, 64)
				}
			}

			if unitPriceFloat > 0 && qtyFloat > 0 {
				subtotalBeforeDiscount := unitPriceFloat * qtyFloat
				if subtotalBeforeDiscount > 0 {
					percent := (discountFloat / subtotalBeforeDiscount) * 100
					discountPercentage = pgtype.Numeric{}
					if err := discountPercentage.Scan(fmt.Sprintf("%.2f", percent)); err != nil {
						discountPercentage = pgtype.Numeric{Valid: false}
					} else {
						discountPercentage.Valid = true
					}
				}
			}
		}

		// Get tax rate from tax category if available
		var taxRate pgtype.Numeric
		taxRate = pgtype.Numeric{Valid: false}
		if item.TaxCategoryID.Valid {
			taxCategory, err := activeRepo.GetTaxCategory(ctx, item.TaxCategoryID.Int32)
			if err == nil {
				taxRate = taxCategory.TaxRate
			}
		}

		// Convert serial_number to serial_numbers array
		var serialNumbers []string
		if item.SerialNumber.Valid && item.SerialNumber.String != "" {
			serialNumbers = []string{item.SerialNumber.String}
		}

		// Prepare batch number
		var batchNumber pgtype.Text
		if item.BatchNumber.Valid {
			batchNumber = item.BatchNumber
		} else {
			batchNumber = pgtype.Text{Valid: false}
		}

		arg := repository.CreateSalesOrderLineV2Params{
			SalesOrderID:         orderID,
			OrganizationID:       cart.OrganizationID,
			LineNumber:           int32(i + 1),
			ProductID:            item.ProductID,
			ProductVariantID:     item.ProductVariantID,
			ProductName:          item.ProductName, // From ListCartItems JOIN
			ProductSku:           pgtype.Text{String: item.ProductSku, Valid: true},
			QuantityOrdered:      item.Quantity,
			UomID:                item.UomID,
			UnitPrice:            item.UnitPrice,
			DiscountAmount:       item.DiscountAmount,
			DiscountPercentage:   discountPercentage,
			TaxAmount:            item.TaxAmount,
			LineTotal:            item.LineTotal,
			TaxCategoryID:        item.TaxCategoryID,
			TaxRate:              taxRate,
			BatchNumber:          batchNumber,
			SerialNumbers:        serialNumbers,
			CustomizationDetails: item.CustomizationDetails,
			LineStatus:           pgtype.Text{String: "pending", Valid: true},
			Notes:                item.Notes,
			Metadata:             item.Metadata,
		}

		createdLine, err := activeRepo.CreateSalesOrderLineV2(ctx, arg)
		if err != nil {
			return utils.NewResponse(utils.CodeError, "order created but a line could not be saved; repair the order before ZATCA generation", map[string]interface{}{"order_id": orderID, "error": err.Error()})
		}
		createdLineIDs = append(createdLineIDs, createdLine.ID)
	}

	// 4b. Production / specs hooks:
	//   - create work orders for spec-linked lines (and evaluate mixed-order hold/release)
	//   - reserve ready stock for non-production lines via stock_reservations
	if len(items) > 0 {
		var createdWOs []repository.WorkOrder
		var woErr error
		if spErr := runInSavepoint(ctx, tx, "sp_cart_work_orders", func() error {
			createdWOs, woErr = CreateFromSalesOrder(ctx, activeRepo, cart.OrganizationID, cart.StoreID, orderID, cart.CreatedByUserID)
			return woErr
		}); spErr != nil {
			woErr = spErr
		}
		if woErr != nil {
			if isUndefinedTableError(woErr) {
				fmt.Printf("Warning: manufacturing tables not migrated for order %s; skipping work order creation: %v\n", orderID.String(), woErr)
			} else {
				return utils.NewResponse(utils.CodeBadReq, "failed to create production work orders: "+woErr.Error(), nil)
			}
		}

		productionLineIDs := make(map[uuid.UUID]bool, len(createdWOs))
		for _, wo := range createdWOs {
			if wo.SalesOrderLineID.Valid {
				productionLineIDs[wo.SalesOrderLineID.Bytes] = true
			}
		}
		if cart.StoreID.Valid && cart.StoreID.Int32 > 0 {
			if rErr := runInSavepoint(ctx, tx, "sp_cart_reserve_stock", func() error {
				for i, item := range items {
					if i >= len(createdLineIDs) {
						break
					}
					lineID := createdLineIDs[i]
					if productionLineIDs[lineID] {
						continue
					}
					qty := specNumericFloat(item.Quantity)
					if qty <= 0 {
						qty = 1
					}
					resNo := fmt.Sprintf("RES-%s-%d", orderNumber, i+1)
					if len(resNo) > 50 {
						resNo = resNo[:50]
					}
					resMeta, _ := json.Marshal(map[string]any{
						"sales_order_id":    orderID.String(),
						"sales_order_line_id": lineID.String(),
						"product_id":        item.ProductID,
					})
					if _, srErr := activeRepo.CreateStockReservation(ctx, repository.CreateStockReservationParams{
						ReservationNumber: resNo,
						ProductID:         item.ProductID,
						ProductVariantID:  item.ProductVariantID,
						StoreID:           cart.StoreID.Int32,
						ReferenceType:     "sales_order",
						ReferenceID:       orderID.String(),
						QuantityReserved:  floatToNumeric(qty),
						ReservedBy:        cart.CreatedByUserID,
						Notes:             pgtype.Text{String: "Ready stock reserved on cart checkout", Valid: true},
						Metadata:          resMeta,
					}); srErr != nil {
						return srErr
					}
				}
				return nil
			}); rErr != nil {
				fmt.Printf("Warning: failed to reserve ready stock for order %s: %v\n", orderID.String(), rErr)
			}
		}
	}
	var qrCode, zatcaUUID, zatcaError string
	var enabled bool
	var enableErr error
	if uc.zatcaCfg != nil {
		enabled, enableErr = OrganizationZatcaEnabledByID(ctx, activeRepo, cart.OrganizationID)
	}
	if uc.zatcaCfg != nil && enableErr != nil {
		zatcaError = enableErr.Error()
	}
	if uc.zatcaCfg != nil && enableErr == nil && enabled {
		_ = runInSavepoint(ctx, tx, "sp_cart_zatca_sign", func() error {
			zatcaUC := NewZatcaUseCase(uc.zatcaCfg)
			zatcaUC.SetRepository(activeRepo)
			entry, err := zatcaUC.EnsureSalesOrderDocument(ctx, orderID)
			if err != nil {
				zatcaError = err.Error()
				return err
			}
			qrCode = entry.QrCodeBase64.String
			zatcaUUID = entry.ZatcaUuid.String()
			return nil
		})
	}

	var posTxnID *uuid.UUID

	// 5. If sales_channel is 'pos', sync to POS transaction and record payment when cart was settled.
	// WhatsApp receipts are enqueued on cloud after upstream gRPC sync only.
	if cart.Channel.Valid && strings.EqualFold(strings.TrimSpace(cart.Channel.String), "pos") {
		_ = runInSavepoint(ctx, tx, "sp_cart_pos_txn", func() error {
			posTxn, err := activeRepo.CreateTransactionFromOrder(ctx, orderID)
			if err != nil {
				fmt.Printf("Warning: failed to create POS transaction: %s\n", err.Error())
				return err
			}
			posTxnID = &posTxn.ID
			err = activeRepo.SyncTransactionLinesFromOrder(ctx, repository.SyncTransactionLinesFromOrderParams{
				TransactionID: posTxn.ID,
				SalesOrderID:  orderID,
			})
			if err != nil {
				fmt.Printf("Warning: failed to sync POS transaction lines: %s\n", err.Error())
				return err
			}
			// Only record pos_payments & session cash balance at checkout if the order is already paid.
			// Normal POS orders are paid on the Checkout screen via PUT /api/orders/:id/payment-status.
			order, err := activeRepo.GetSalesOrderV2(ctx, orderID)
			if err == nil && order.TotalAmount.Valid && order.PaymentStatus == repository.PaymentStatusPaid {
				paymentMethod := "cash"
				if order.PaymentMethod.Valid && order.PaymentMethod.String != "" {
					paymentMethod = order.PaymentMethod.String
				}
				var gateway pgtype.Text
				if order.PaymentGateway.Valid {
					gateway = order.PaymentGateway
				}
				_ = activeRepo.AddPaymentToTransaction(ctx, repository.AddPaymentToTransactionParams{
					TransactionID:   posTxn.ID,
					PaymentMethod:   paymentMethod,
					PaymentGateway:  gateway,
					Amount:          order.TotalAmount,
					ReferenceNumber: pgtype.Text{},
					Metadata:        order.Metadata,
				})
				// Session expected_balance updated for cash payments
				if strings.EqualFold(strings.TrimSpace(paymentMethod), "cash") && posTxn.CashierSessionID != uuid.Nil {
					_ = activeRepo.UpdateSessionExpectedBalance(ctx, repository.UpdateSessionExpectedBalanceParams{
						ID:              posTxn.CashierSessionID,
						ExpectedBalance: order.TotalAmount,
					})
				}
			}
			return nil
		})
	}

	if tx != nil {
		if posTxnID != nil {
			enqueuePOSCheckoutOutboxTx(ctx, tx, corrID, posTxnID.String(), orderID, &cartID)
		}
		if err := tx.Commit(ctx); err != nil {
			return utils.NewResponse(utils.CodeError, "failed to commit cart conversion transaction: "+err.Error(), nil)
		}
	}

	respData := map[string]interface{}{
		"order_id":     orderID,
		"order_number": orderNumber,
		"qr_code":      qrCode,
		"zatca_uuid":   zatcaUUID,
		"zatca_error":  zatcaError,
	}
	if posTxnID != nil {
		respData["pos_transaction_id"] = *posTxnID
		respData["transaction_id"] = *posTxnID
	}

	return utils.NewResponse(utils.CodeCreated, "order created from cart", respData)
}

// ReopenCart reopens a converted cart back into an active cart if its order is pending.
func (uc *CartUseCase) ReopenCart(ctx context.Context, cartID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}

	cart, err := uc.repo.ReopenCart(ctx, cartID)
	if err != nil {
		// sqlc returns pgx.ErrNoRows (or sql.ErrNoRows depending on driver) if the UPDATE affects 0 rows
		if err.Error() == "no rows in result set" || strings.Contains(err.Error(), "no rows") {
			return utils.NewResponse(utils.CodeBadReq, "cannot reopen cart: order is not pending, already fulfilled, or cart is already active", nil)
		}
		return utils.NewResponse(utils.CodeError, "failed to reopen cart: "+err.Error(), nil)
	}

	return utils.NewResponse(utils.CodeOK, "cart reopened successfully", cartToOutput(cart))
}
