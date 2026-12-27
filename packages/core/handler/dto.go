package handler

import (
	"encoding/json"
	"time"

	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/google/uuid"
)

// UserResponse represents a user in API responses
type UserResponse struct {
	ID             int32  `json:"id" example:"1"`
	OrganizationID int32  `json:"organization_id" example:"1"`
	Username       string `json:"username" example:"johndoe"`
	Email          string `json:"email" example:"john@example.com"`
	FirstName      string `json:"first_name" example:"John"`
	LastName       string `json:"last_name" example:"Doe"`
	EmployeeCode   string `json:"employee_code,omitempty" example:"EMP001"`
	IsActive       bool   `json:"is_active" example:"true"`
	CreatedAt      string `json:"created_at" example:"2026-01-24T21:43:00Z"`
	UpdatedAt      string `json:"updated_at" example:"2026-01-24T21:43:00Z"`
}

// LoginRequest represents login request body
type LoginRequest struct {
	UserLogin string `json:"user_login" binding:"required" example:"johndoe"`
	Password  string `json:"password" binding:"required" example:"securepassword123"`
}

// LoginResponse represents login response
type LoginResponse struct {
	Token string `json:"token" example:"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."`
	Type  string `json:"type" example:"Bearer"`
}

// AuthorizeActionRequest is the body for the supervisor override endpoint.
// A cashier without a required permission asks a supervisor to authorize the action
// by providing the supervisor's own credentials + the permission code needed.
type AuthorizeActionRequest struct {
	SupervisorLogin    string `json:"supervisor_login" binding:"required" example:"supervisor_jane"`
	SupervisorPassword string `json:"supervisor_password" binding:"required" example:"securepassword123"`
	// PermissionCode is the permission the supervisor must hold (e.g. "sales_return.process")
	PermissionCode string `json:"permission_code" binding:"required" example:"sales_return.process"`
	// CashierID optionally binds the token to a specific cashier session for audit purposes
	CashierID *int32 `json:"cashier_id,omitempty" example:"5"`
}

// AuthorizeActionResponse is returned after a successful supervisor override.
// The POS sends the AuthorizationToken in the X-Authorization-Token header
// when calling the restricted endpoint.
type AuthorizeActionResponse struct {
	AuthorizationToken string `json:"authorization_token" example:"eyJhbGci..."`
	AuthorizedByUserID int32  `json:"authorized_by_user_id" example:"42"`
	AuthorizedByLogin  string `json:"authorized_by_login" example:"supervisor_jane"`
	PermissionCode     string `json:"permission_code" example:"sales_return.process"`
	ExpiresAt          string `json:"expires_at" example:"2026-09-15T13:25:00Z"`
}

// BiometricLoginRequest is the body for POST /api/auth/login/biometric.
type BiometricLoginRequest struct {
	FMDBase64 string `json:"fmd_base64" binding:"required" example:"Rk1SAA..."`
	UserLogin string `json:"user_login,omitempty" example:"cashier_jane"`
}

// BiometricLoginResponse is returned after successful biometric authentication.
type BiometricLoginResponse struct {
	StatusCode int    `json:"statusCode" example:"200"`
	Message    string `json:"message" example:"biometric login successful"`
	Data       struct {
		Token          string `json:"token" example:"eyJhbGci..."`
		UserID         int32  `json:"user_id" example:"12"`
		UserLogin      string `json:"user_login" example:"cashier_jane"`
		OrganizationID int32  `json:"organization_id" example:"1"`
		MatchedFinger  int16  `json:"matched_finger_index" example:"2"`
	} `json:"data"`
}

// BiometricAuthorizeActionRequest is the body for POST /api/auth/authorize-action/biometric.
type BiometricAuthorizeActionRequest struct {
	FMDBase64       string `json:"fmd_base64" binding:"required" example:"Rk1SAA..."`
	SupervisorLogin string `json:"supervisor_login,omitempty" example:"supervisor_jane"`
	PermissionCode  string `json:"permission_code" binding:"required" example:"pos:void_transactions"`
	CashierID       *int32 `json:"cashier_id,omitempty" example:"5"`
}

// EnrollFingerRequest enrolls a consolidated ISO FMD for a user finger.
type EnrollFingerRequest struct {
	UserID         int32    `json:"user_id" example:"12"`
	FingerIndex    int16    `json:"finger_index" example:"2"`
	FMDBase64      string   `json:"fmd_base64" example:"Rk1SAA..."`
	ViewFMDsBase64 []string `json:"view_fmds_base64,omitempty"`
	QualityScore   int16    `json:"quality_score,omitempty" example:"1"`
	ReaderSerial   string   `json:"reader_serial,omitempty" example:"5000216000000000"`
}

// EnrollFingerResponse wraps enrolled finger metadata.
type EnrollFingerResponse struct {
	StatusCode int    `json:"statusCode" example:"200"`
	Message    string `json:"message" example:"biometric fingerprint enrolled successfully"`
	Data       struct {
		ID           uuid.UUID `json:"id" example:"550e8400-e29b-41d4-a716-446655440000"`
		UserID       int32     `json:"user_id" example:"12"`
		FingerIndex  int16     `json:"finger_index" example:"2"`
		FingerName   string    `json:"finger_name" example:"Right Index"`
		QualityScore int16     `json:"quality_score" example:"1"`
		IsActive     bool      `json:"is_active" example:"true"`
	} `json:"data"`
}

// ListUserBiometricsResponse lists enrolled fingers for a user.
type ListUserBiometricsResponse struct {
	StatusCode int                              `json:"statusCode" example:"200"`
	Message    string                           `json:"message" example:"user biometrics fetched successfully"`
	Data       []usecase.EnrolledFingerSummary  `json:"data"`
}

// CreateUserRequest represents user creation request
type CreateUserRequest struct {
	FirstName    string  `json:"first_name" binding:"required" example:"John"`
	LastName     string  `json:"last_name" example:"Doe"`
	Username     string  `json:"username" binding:"required" example:"johndoe"`
	Email        string  `json:"email" binding:"required" example:"john@example.com"`
	IsActive     bool    `json:"is_active" example:"true"`
	Password     *string         `json:"password,omitempty" example:"securepassword123"`
	EmployeeCode *string         `json:"employee_code,omitempty" example:"EMP001"`
	Metadata     json.RawMessage `json:"metadata,omitempty" swaggertype:"object"`
}

// ErrorResponse represents an error response
type ErrorResponse struct {
	Error   string `json:"error" example:"Invalid request"`
	Details string `json:"details,omitempty" example:"Additional error details"`
}

// SuccessResponse represents a success response
type SuccessResponse struct {
	Message string `json:"message" example:"User created successfully"`
}

// OrganizationResponse represents an organization in API responses
type OrganizationResponse struct {
	ID                int32  `json:"id" example:"1"`
	Name              string `json:"name" example:"Acme Corporation"`
	Code              string `json:"code" example:"ACME"`
	LegalName         string `json:"legal_name,omitempty" example:"Acme Corporation Inc."`
	TaxID             string `json:"tax_id,omitempty" example:"TAX123456"`
	CurrencyCode      string `json:"currency_code" example:"USD"`
	FiscalYearVariant string `json:"fiscal_year_variant,omitempty" example:"FY"`
	DefaultTaxCategoryID *int32 `json:"default_tax_category_id" example:"1"`
	IsActive          bool   `json:"is_active" example:"true"`
	CreatedAt         string `json:"created_at" example:"2026-01-24T21:43:00Z"`
	UpdatedAt         string `json:"updated_at" example:"2026-01-24T21:43:00Z"`
}

// CreateOrganizationRequest represents organization creation request
type CreateOrganizationRequest struct {
	Name              string  `json:"name" binding:"required" example:"Acme Corporation"`
	Code              string  `json:"code" binding:"required" example:"ACME"`
	LegalName         *string `json:"legal_name,omitempty" example:"Acme Corporation Inc."`
	TaxID             *string `json:"tax_id,omitempty" example:"TAX123456"`
	CurrencyCode      *string `json:"currency_code,omitempty" example:"USD"`
	FiscalYearVariant *string `json:"fiscal_year_variant,omitempty" example:"FY"`
	IsActive          bool    `json:"is_active" example:"true"`
	DefaultTaxCategoryID json.RawMessage `json:"default_tax_category_id,omitempty"`
}

// UpdateOrganizationRequest represents organization update request
type UpdateOrganizationRequest struct {
	Name              *string `json:"name,omitempty" example:"Acme Corporation"`
	LegalName         *string `json:"legal_name,omitempty" example:"Acme Corporation Inc."`
	TaxID             *string `json:"tax_id,omitempty" example:"TAX123456"`
	CurrencyCode      *string `json:"currency_code,omitempty" example:"USD"`
	FiscalYearVariant *string `json:"fiscal_year_variant,omitempty" example:"FY"`
	IsActive          *bool   `json:"is_active,omitempty" example:"true"`
	Metadata          *json.RawMessage `json:"metadata,omitempty" swaggertype:"object"`
	DefaultTaxCategoryID json.RawMessage `json:"default_tax_category_id,omitempty"`
}

// ModuleResponse represents a module in API responses
type ModuleResponse struct {
	ID           int32  `json:"id" example:"1"`
	Name         string `json:"name" example:"Sales"`
	Code         string `json:"code" example:"SALES"`
	Description  string `json:"description,omitempty" example:"Sales management module"`
	Icon         string `json:"icon,omitempty" example:"sales-icon"`
	IsActive     bool   `json:"is_active" example:"true"`
	DisplayOrder int32  `json:"display_order" example:"1"`
	CreatedAt    string `json:"created_at" example:"2026-01-24T21:43:00Z"`
	UpdatedAt    string `json:"updated_at" example:"2026-01-24T21:43:00Z"`
}

// CreateModuleRequest represents module creation request
type CreateModuleRequest struct {
	Name         string  `json:"name" binding:"required" example:"Sales"`
	Code         string  `json:"code" binding:"required" example:"SALES"`
	Description  *string `json:"description,omitempty" example:"Sales management module"`
	Icon         *string `json:"icon,omitempty" example:"sales-icon"`
	IsActive     bool    `json:"is_active" example:"true"`
	DisplayOrder int32   `json:"display_order" example:"1"`
}

// UpdateModuleRequest represents module update request
type UpdateModuleRequest struct {
	Name         *string `json:"name,omitempty" example:"Sales"`
	Description  *string `json:"description,omitempty" example:"Updated description"`
	Icon         *string `json:"icon,omitempty" example:"sales-icon"`
	IsActive     *bool   `json:"is_active,omitempty" example:"true"`
	DisplayOrder *int32  `json:"display_order,omitempty" example:"1"`
}

// RoleResponse represents a role in API responses
type RoleResponse struct {
	ID           int32  `json:"id" example:"1"`
	Name         string `json:"name" example:"Admin"`
	Code         string `json:"code" example:"ADMIN"`
	Description  string `json:"description,omitempty" example:"Administrator role with full access"`
	IsSystemRole bool   `json:"is_system_role" example:"false"`
	IsActive     bool   `json:"is_active" example:"true"`
	CreatedAt    string `json:"created_at" example:"2026-01-24T21:43:00Z"`
	UpdatedAt    string `json:"updated_at" example:"2026-01-24T21:43:00Z"`
}

// CreateRoleRequest represents role creation request
type CreateRoleRequest struct {
	Name         string  `json:"name" binding:"required" example:"Admin"`
	Code         string  `json:"code" binding:"required" example:"ADMIN"`
	Description  *string `json:"description,omitempty" example:"Administrator role with full access"`
	IsSystemRole bool    `json:"is_system_role" example:"false"`
	IsActive     bool    `json:"is_active" example:"true"`
}

// UpdateRoleRequest represents role update request
type UpdateRoleRequest struct {
	Name        string  `json:"name" binding:"required" example:"Admin"`
	Description *string `json:"description,omitempty" example:"Updated description"`
	IsActive    bool    `json:"is_active" example:"true"`
}

// AssignPermissionItem represents one permission assignment
type AssignPermissionItem struct {
	PermissionID int32  `json:"permission_id" example:"1"`
	Scope        string `json:"scope,omitempty" example:"read,write"`
	Metadata     string `json:"metadata,omitempty" example:"{\"level\":\"admin\"}"`
}

// AssignPermissionToRoleRequest represents assigning multiple permissions to a role
type AssignPermissionToRoleRequest struct {
	Permissions []AssignPermissionItem `json:"permissions"`
}

// RemovePermissionFromRoleRequest represents request body for bulk permission removal
type RemovePermissionFromRoleRequest struct {
	PermissionIDs []int32 `json:"permission_ids"`
}

// CreatePermissionRequest represents permission creation request
type CreatePermissionRequest []struct {
	Name        string                 `json:"name" binding:"required" example:"View Users"`
	Code        string                 `json:"code" binding:"required" example:"users.view"`
	Description *string                `json:"description,omitempty" example:"Can view user list"`
	Metadata    map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// UpdatePermissionRequest represents permission update request
type UpdatePermissionRequest struct {
	Name        *string                `json:"name,omitempty" example:"View Users"`
	Description *string                `json:"description,omitempty" example:"Updated description"`
	Metadata    map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// AssignPermissionToEntityRequest represents assigning a permission to menu/module/submenu
type AssignPermissionToEntityRequest []struct {
	PermissionID int32                  `json:"permission_id" binding:"required" example:"1"`
	Metadata     map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// UpdateRolePermissionScopeRequest represents updating role permission scope
type UpdateRolePermissionScopeRequest struct {
	Scope *string `json:"scope,omitempty" example:"read,write"`
}

// RoleNavigationResponse represents the response for GetNavigationByRoleCodeWithUserCounts
type RoleNavigationResponse struct {
	StatusCode int    `json:"statusCode"`
	Message    string `json:"message"`
	Data       struct {
		Navigation interface{} `json:"navigation"` // JSON structure returned by navigation use case
		UserCount  int         `json:"user_count"` // Number of users assigned to this role
		// Users []User `json:"users,omitempty"` // optional, if you want to include full user list
	} `json:"data"`
}

// / MenuResponse represents a menu in API responses
type MenuResponse struct {
	ID           int32   `json:"id" example:"1"`
	ModuleID     int32   `json:"module_id" example:"1"`
	ParentMenuID *int32  `json:"parent_menu_id,omitempty" example:"2"`
	Name         string  `json:"name" example:"Dashboard"`
	Code         string  `json:"code" example:"DASHBOARD"`
	RoutePath    *string `json:"route_path,omitempty" example:"/dashboard"`
	Icon         *string `json:"icon,omitempty" example:"dashboard-icon"`
	DisplayOrder *int32  `json:"display_order,omitempty" example:"1"`
	IsActive     bool    `json:"is_active" example:"true"`
	Metadata     string  `json:"metadata,omitempty" example:"{\"color\":\"blue\"}"`

	CreatedAt string `json:"created_at" example:"2026-01-24T21:43:00Z"`
	UpdatedAt string `json:"updated_at" example:"2026-01-24T21:43:00Z"`
}

// CreateMenuRequest represents menu creation request
type CreateMenuRequest struct {
	ModuleID     int32   `json:"module_id" binding:"required" example:"1"`
	ParentMenuID *int32  `json:"parent_menu_id,omitempty" example:"2"`
	Name         string  `json:"name" binding:"required" example:"Dashboard"`
	Code         string  `json:"code" binding:"required" example:"DASHBOARD"`
	RoutePath    *string `json:"route_path,omitempty" example:"/dashboard"`
	Icon         *string `json:"icon,omitempty" example:"dashboard-icon"`
	DisplayOrder *int32  `json:"display_order,omitempty" example:"1"`
	IsActive     bool    `json:"is_active" example:"true"`
	Metadata     string  `json:"metadata,omitempty" example:"{\"color\":\"blue\"}"`
}

// UpdateMenuRequest represents menu update request
type UpdateMenuRequest struct {
	ParentMenuID *int32  `json:"parent_menu_id,omitempty" example:"2"`
	Name         string  `json:"name" example:"Dashboard"`
	RoutePath    *string `json:"route_path,omitempty" example:"/dashboard"`
	Icon         *string `json:"icon,omitempty" example:"dashboard-icon"`
	DisplayOrder *int32  `json:"display_order,omitempty" example:"1"`
	IsActive     bool    `json:"is_active" example:"true"`
	Metadata     string  `json:"metadata,omitempty" example:"{\"color\":\"blue\"}"`
}

// ToggleMenuActiveRequest represents request body to toggle menu active status
type ToggleMenuActiveRequest struct {
	IsActive bool `json:"is_active" example:"true"`
}

// ListMenusResponse represents a list of menus
type ListMenusResponse struct {
	Menus []MenuResponse `json:"menus"`
}

// GetMenuByCodeResponse represents response for GetMenuByCode
type GetMenuByCodeResponse struct {
	Menu MenuResponse `json:"menu"`
}

// ListMenusByParentResponse represents response for listing menus by parent
type ListMenusByParentResponse struct {
	ParentID int32          `json:"parent_id" example:"2"`
	Menus    []MenuResponse `json:"menus"`
}

// ListMenusByModuleResponse represents response for listing menus by module
type ListMenusByModuleResponse struct {
	ModuleID int32          `json:"module_id" example:"1"`
	Menus    []MenuResponse `json:"menus"`
}

// ListActiveMenusByModuleResponse represents response for listing active menus by module
type ListActiveMenusByModuleResponse struct {
	ModuleID int32          `json:"module_id" example:"1"`
	Menus    []MenuResponse `json:"menus"`
}

// SubmenuResponse represents a submenu in API responses
type SubmenuResponse struct {
	ID              int32   `json:"id" example:"1"`
	MenuID          int32   `json:"menu_id" example:"1"`
	ParentSubmenuID *int32  `json:"parent_submenu_id,omitempty" example:"2"`
	Name            string  `json:"name" example:"User Management"`
	Code            string  `json:"code" example:"USER_MANAGEMENT"`
	RoutePath       *string `json:"route_path,omitempty" example:"/users"`
	Icon            *string `json:"icon,omitempty" example:"user-icon"`
	DisplayOrder    *int32  `json:"display_order,omitempty" example:"1"`
	IsActive        bool    `json:"is_active" example:"true"`
	Metadata        string  `json:"metadata,omitempty" example:"{\"color\":\"blue\"}"`

	CreatedAt string `json:"created_at" example:"2026-01-24T21:43:00Z"`
	UpdatedAt string `json:"updated_at" example:"2026-01-24T21:43:00Z"`
}

// CreateSubmenuRequest represents submenu creation request
type CreateSubmenuRequest struct {
	MenuID          int32   `json:"menu_id" binding:"required" example:"1"`
	ParentSubmenuID *int32  `json:"parent_submenu_id,omitempty" example:"2"`
	Name            string  `json:"name" binding:"required" example:"User Management"`
	Code            string  `json:"code" binding:"required" example:"USER_MANAGEMENT"`
	RoutePath       *string `json:"route_path,omitempty" example:"/users"`
	Icon            *string `json:"icon,omitempty" example:"user-icon"`
	DisplayOrder    *int32  `json:"display_order,omitempty" example:"1"`
	IsActive        bool    `json:"is_active" example:"true"`
	Metadata        string  `json:"metadata,omitempty" example:"{\"color\":\"blue\"}"`
}

// UpdateSubmenuRequest represents submenu update request
type UpdateSubmenuRequest struct {
	ParentSubmenuID *int32  `json:"parent_submenu_id,omitempty" example:"2"`
	Name            string  `json:"name" example:"User Management"`
	RoutePath       *string `json:"route_path,omitempty" example:"/users"`
	Icon            *string `json:"icon,omitempty" example:"user-icon"`
	DisplayOrder    *int32  `json:"display_order,omitempty" example:"1"`
	IsActive        bool    `json:"is_active" example:"true"`
	Metadata        string  `json:"metadata,omitempty" example:"{\"color\":\"blue\"}"`
}

// ToggleSubmenuActiveRequest represents request body to toggle submenu active status
type ToggleSubmenuActiveRequest struct {
	IsActive bool `json:"is_active" example:"true"`
}

// ListSubmenusResponse represents a list of submenus
type ListSubmenusResponse struct {
	Submenus []SubmenuResponse `json:"submenus"`
}

// GetSubmenuByCodeResponse represents response for GetSubmenuByCode
type GetSubmenuByCodeResponse struct {
	Submenu SubmenuResponse `json:"submenu"`
}

// ListSubmenusByParentResponse represents response for listing submenus by parent
type ListSubmenusByParentResponse struct {
	ParentID int32             `json:"parent_id" example:"2"`
	Submenus []SubmenuResponse `json:"submenus"`
}

// ListSubmenusByMenuResponse represents response for listing submenus by menu
type ListSubmenusByMenuResponse struct {
	MenuID   int32             `json:"menu_id" example:"1"`
	Submenus []SubmenuResponse `json:"submenus"`
}

// ListActiveSubmenusByMenuResponse represents response for listing active submenus by menu
type ListActiveSubmenusByMenuResponse struct {
	MenuID   int32             `json:"menu_id" example:"1"`
	Submenus []SubmenuResponse `json:"submenus"`
}

// =====================================================
// POS module
// =====================================================

// CreatePosProductRequest represents POS "add product" request.
type CreatePosProductRequest struct {
	OrganizationID       int32   `json:"organization_id" binding:"required"`
	SKU                  string  `json:"sku" binding:"required"`
	Name                 string  `json:"name" binding:"required"`
	Description          *string `json:"description,omitempty"`
	CategoryID           *int32  `json:"category_id,omitempty"`
	BrandID              *int32  `json:"brand_id,omitempty"`
	BaseUomID            *int32  `json:"base_uom_id,omitempty"`
	ProductType          *string `json:"product_type,omitempty"`
	TaxCategoryID        *int32  `json:"tax_category_id,omitempty"`
	IsSerialized         *bool   `json:"is_serialized,omitempty"`
	IsBatchManaged       *bool   `json:"is_batch_managed,omitempty"`
	IsActive             *bool   `json:"is_active,omitempty"`
	IsSellable           *bool   `json:"is_sellable,omitempty"`
	IsPurchasable        *bool   `json:"is_purchasable,omitempty"`
	AllowDecimalQuantity *bool   `json:"allow_decimal_quantity,omitempty"`
	TrackInventory       *bool   `json:"track_inventory,omitempty"`
	Barcode              *string `json:"barcode,omitempty"`
	RetailPrice          *string `json:"retail_price,omitempty"` // decimal as string, e.g. "12.50"
}

type AddProductRequest struct {
	OrganizationID       int32   `json:"organization_id" binding:"required"`
	SKU                  string  `json:"sku" binding:"required"`
	Name                 string  `json:"name" binding:"required"`
	Description          *string `json:"description"`
	CategoryID           *int32  `json:"category_id"`
	BrandID              *int32  `json:"brand_id"`
	BaseUomID            *int32  `json:"base_uom_id"`
	ProductType          *string `json:"product_type"`
	TaxCategoryID        *int32  `json:"tax_category_id"`
	IsSerialized         *bool   `json:"is_serialized"`
	IsBatchManaged       *bool   `json:"is_batch_managed"`
	IsActive             *bool   `json:"is_active"`
	IsSellable           *bool   `json:"is_sellable"`
	IsPurchasable        *bool   `json:"is_purchasable"`
	AllowDecimalQuantity *bool   `json:"allow_decimal_quantity"`
	TrackInventory       *bool   `json:"track_inventory"`
	Barcode              *string `json:"barcode"`
	RetailPrice          *string `json:"retail_price"`
}

// CreatePOSTerminalRequest is the request body for creating a POS terminal.
type CreatePOSTerminalRequest struct {
	StoreID      int32            `json:"store_id" binding:"required"`
	TerminalCode string           `json:"terminal_code" binding:"required"`
	TerminalName *string          `json:"terminal_name,omitempty"`
	DeviceID     *string          `json:"device_id,omitempty"`
	IsActive     *bool            `json:"is_active,omitempty"`
	Metadata     *json.RawMessage `json:"metadata,omitempty"`
}

// UpdatePOSTerminalRequest is the request body for updating a POS terminal.
type UpdatePOSTerminalRequest struct {
	TerminalName *string          `json:"terminal_name,omitempty"`
	DeviceID     *string          `json:"device_id,omitempty"`
	IsActive     *bool            `json:"is_active,omitempty"`
	Metadata     *json.RawMessage `json:"metadata,omitempty"`
}

// TogglePOSTerminalActiveRequest is the request body for toggling terminal active state.
type TogglePOSTerminalActiveRequest struct {
	IsActive bool `json:"is_active"`
}

// CreateStorageLocationRequest is the request body for creating a storage location.
type CreateStorageLocationRequest struct {
	StoreID          int32   `json:"store_id" binding:"required"`
	Code             string  `json:"code" binding:"required"`
	Name             string  `json:"name" binding:"required"`
	LocationType     *string `json:"location_type,omitempty"`
	ParentLocationID *int32  `json:"parent_location_id,omitempty"`
	IsActive         *bool   `json:"is_active,omitempty"`
}

// UpdateStorageLocationRequest is the request body for updating a storage location.
type UpdateStorageLocationRequest struct {
	Name             *string `json:"name,omitempty"`
	LocationType     *string `json:"location_type,omitempty"`
	ParentLocationID *int32  `json:"parent_location_id,omitempty"`
	IsActive         *bool   `json:"is_active,omitempty"`
}

// ToggleStorageLocationActiveRequest is the request body for toggling storage location active state.
type ToggleStorageLocationActiveRequest struct {
	IsActive bool `json:"is_active"`
}

type CreateTenantRequest struct {
	TenantName string                 `json:"tenant_name" example:"Acme Corporation"`
	Slug       string                 `json:"slug" example:"acme"`
	DbConnStr  string                 `json:"db_conn_str" example:"postgres://user:pass@localhost:5432/acme_db"`
	IsActive   bool                   `json:"is_active" example:"true"`
	Settings   map[string]interface{} `json:"settings"`
}

type UpdateTenantRequest struct {
	TenantName *string                `json:"tenant_name,omitempty" example:"Acme Corp"`
	Slug       *string                `json:"slug,omitempty" example:"acme-updated"`
	DbConnStr  *string                `json:"db_conn_str,omitempty" example:"postgres://user:pass@localhost:5432/new_db"`
	IsActive   *bool                  `json:"is_active,omitempty" example:"false"`
	Settings   map[string]interface{} `json:"settings"`
}

type TenantResponse struct {
	ID         string                 `json:"id" example:"550e8400-e29b-41d4-a716-446655440000"`
	TenantName string                 `json:"tenant_name" example:"Acme Corporation"`
	Slug       string                 `json:"slug" example:"acme"`
	DbConnStr  string                 `json:"db_conn_str" example:"postgres://user:pass@localhost:5432/acme_db"`
	IsActive   bool                   `json:"is_active" example:"true"`
	Settings   map[string]interface{} `json:"settings"`
	CreatedAt  string                 `json:"created_at" example:"2025-01-01T10:00:00Z"`
	UpdatedAt  string                 `json:"updated_at" example:"2025-01-01T10:00:00Z"`
}

type AssignRoleToUserRequest struct {
	RoleID   int32                  `json:"role_id" binding:"required" example:"1"`
	StoreID  *int32                 `json:"store_id,omitempty" example:"10"` // optional
	Metadata map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// CreateStoreRequest represents request body for creating a store
type CreateStoreRequest struct {
	Name          string                 `json:"name" example:"Main Warehouse"`
	Code          string                 `json:"code" example:"MAIN_WH"`
	StoreType     *string                `json:"store_type,omitempty" example:"warehouse"`
	ParentStoreID *int32                 `json:"parent_store_id,omitempty"` // no example`
	IsWarehouse   bool                   `json:"is_warehouse" example:"true"`
	IsPOSEnabled  bool                   `json:"is_pos_enabled" example:"false"`
	Timezone      *string                `json:"timezone,omitempty" example:"Asia/Karachi"`
	IsActive      bool                   `json:"is_active" example:"true"`
	Metadata      map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// UpdateStoreRequest represents request body for updating a store
type UpdateStoreRequest struct {
	Name         *string                `json:"name,omitempty"`
	StoreType    *string                `json:"store_type,omitempty"`
	IsWarehouse  *bool                  `json:"is_warehouse,omitempty"`
	IsPOSEnabled *bool                  `json:"is_pos_enabled,omitempty"`
	Timezone     *string                `json:"timezone,omitempty"`
	IsActive     *bool                  `json:"is_active,omitempty"`
	Metadata     map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// StoreResponse represents a store object in responses
type StoreResponse struct {
	ID             int32                  `json:"id" example:"1"`
	OrganizationID int32                  `json:"organization_id" example:"1"`
	ParentStoreID  *int32                 `json:"parent_store_id,omitempty"` // no example
	Name           string                 `json:"name" example:"Main Warehouse"`
	Code           string                 `json:"code" example:"MAIN_WH"`
	StoreType      string                 `json:"store_type" example:"warehouse"`
	IsWarehouse    bool                   `json:"is_warehouse" example:"true"`
	IsPOSEnabled   bool                   `json:"is_pos_enabled" example:"false"`
	Timezone       string                 `json:"timezone" example:"Asia/Karachi"`
	IsActive       bool                   `json:"is_active" example:"true"`
	Metadata       map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
	CreatedAt      string                 `json:"created_at" example:"2026-02-04T10:15:30Z"`
	UpdatedAt      string                 `json:"updated_at" example:"2026-02-04T10:15:30Z"`
}

// UpdateUserRequest defines the request body for updating a user
type UpdateUserRequest struct {
	Email        *string                `json:"email,omitempty"`
	FirstName    *string                `json:"first_name,omitempty"`
	LastName     *string                `json:"last_name,omitempty"`
	EmployeeCode *string                `json:"employee_code,omitempty"`
	IsActive     *bool                  `json:"is_active,omitempty"`
	Metadata     map[string]interface{} `json:"metadata,omitempty"`
}

// UpdateUserPasswordRequest defines the request body for updating a user's password
type UpdateUserPasswordRequest struct {
	NewPassword string `json:"new_password" binding:"required"`
}

// GrantStoreAccessRequest defines the request body for granting store access to a user
type GrantStoreAccessRequest struct {
	StoreID   int32                  `json:"store_id" binding:"required"` // ID of the store to grant access
	IsPrimary bool                   `json:"is_primary"`                  // Whether this store should be the primary store
	Metadata  map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

type RevokeRoleRequest struct {
	RoleID int32 `json:"role_id" binding:"required" example:"1"`
}

type RevokeStoreAccessRequest struct {
	StoreID int32 `json:"store_id" binding:"required" example:"10"`
}

// =====================================================
// Restaurant Module
// =====================================================

type CreateRestaurantTableRequest struct {
	StoreID     int32  `json:"store_id" binding:"required"`
	TableNumber string `json:"table_number" binding:"required"`
	TableName   string `json:"table_name"`
	Section     string `json:"section"`
	Capacity    int32  `json:"capacity"`
	IsActive    bool   `json:"is_active"`
	Metadata    string `json:"metadata"`
}

type CreateMenuCategoryRequest struct {
	StoreID          int32  `json:"store_id" binding:"required"`
	ParentCategoryID *int32 `json:"parent_category_id"`
	Name             string `json:"name" binding:"required"`
	Code             string `json:"code" binding:"required"`
	Description      string `json:"description"`
	CategoryLevel    int32  `json:"category_level"`
	DisplayOrder     int32  `json:"display_order"`
	Icon             string `json:"icon"`
	ImageUrl         string `json:"image_url"`
	IsActive         bool   `json:"is_active"`
	Metadata         string `json:"metadata"`
}

type ComboComponentDTO struct {
	ID                   int32  `json:"id,omitempty"`
	ComponentMenuItemID  int32  `json:"component_menu_item_id" binding:"required"`
	GroupName            string `json:"group_name" binding:"required"`
	MinSelection         int32  `json:"min_selection"`
	MaxSelection         int32  `json:"max_selection"`
	PriceAdjustment      string `json:"price_adjustment"`
	DisplayOrder         int32  `json:"display_order"`
	ComponentName        string `json:"component_name,omitempty"`
	ComponentBasePrice   string `json:"component_base_price,omitempty"`
	ComponentImageUrl    string          `json:"component_image_url,omitempty"`
	ComponentIsAvailable bool            `json:"component_is_available,omitempty"`
	Metadata             json.RawMessage `json:"metadata,omitempty" swaggertype:"object"`
}

type CreateMenuItemRequest struct {
	StoreID            int32               `json:"store_id" binding:"required"`
	MenuCategoryID     int32               `json:"menu_category_id" binding:"required"`
	ProductID          *int32              `json:"product_id"`
	ProductVariantID   *int32              `json:"product_variant_id"`
	RecipeID           *int32              `json:"recipe_id"`
	Name               string              `json:"name" binding:"required"`
	ShortName          string              `json:"short_name"`
	Description        string              `json:"description"`
	ImageUrl           string              `json:"image_url"`
	BasePrice          string              `json:"base_price" binding:"required"`
	PreparationTimeMin int32               `json:"preparation_time_min"`
	TaxCategoryID      *int32              `json:"tax_category_id"`
	IsAvailable        bool                `json:"is_available"`
	IsActive           bool                `json:"is_active"`
	DisplayOrder       int32               `json:"display_order"`
	ItemType           string              `json:"item_type"`
	ComboComponents    []ComboComponentDTO `json:"combo_components"`
	Metadata           string              `json:"metadata"`
}

// ModifierGroupWithOptionsResponse represents a modifier group with its nested list of item modifiers.
type ModifierGroupWithOptionsResponse = usecase.ModifierGroupWithOptionsResponse

// ComboComponentWithDetailsResponse represents a combo component with nested details of its component item.
type ComboComponentWithDetailsResponse = usecase.ComboComponentWithDetailsResponse

// MenuItemFullDetailsResponse represents full tree structure for a menu item (standard or combo).
type MenuItemFullDetailsResponse = usecase.MenuItemFullDetailsResponse

type CreateRecipeRequest struct {
	OrganizationID     int32  `json:"organization_id" binding:"required" example:"1"`
	RecipeCode         string `json:"recipe_code" binding:"required" example:"REC-PIZZA-10"`
	RecipeName         string `json:"recipe_name" binding:"required" example:"Margherita Pizza Recipe"`
	Description        string `json:"description" example:"Standard pizza dough and cheese recipe"`
	FinishedProductID  *int32 `json:"finished_product_id,omitempty"`
	YieldQuantity      string `json:"yield_quantity" example:"1"`
	YieldUomID         *int32 `json:"yield_uom_id,omitempty" example:"1"`
	PreparationSteps   string `json:"preparation_steps" example:"Stretch dough, add sauce and cheese, bake 8 mins"`
	PreparationTimeMin int32  `json:"preparation_time_min" example:"5"`
	CookingTimeMin     int32  `json:"cooking_time_min" example:"8"`
	IsActive           bool   `json:"is_active" example:"true"`
	Metadata           string `json:"metadata" example:"{}"`
}

type CreateRecipeIngredientRequest struct {
	RecipeID         int32  `json:"recipe_id" example:"1"`
	ProductID        int32  `json:"product_id" binding:"required" example:"1"`
	ProductVariantID *int32 `json:"product_variant_id,omitempty"`
	Quantity         string `json:"quantity" binding:"required" example:"2"`
	UomID            *int32 `json:"uom_id,omitempty" example:"1"`
	IsOptional       bool   `json:"is_optional" example:"false"`
	IsByproduct      bool   `json:"is_byproduct" example:"false"`
	LineNumber       int32  `json:"line_number" example:"1"`
	Metadata         string `json:"metadata" example:"{}"`
}

type RestaurantLineItemRequest struct {
	MenuItemID           int32                                          `json:"menu_item_id" binding:"required" example:"10"`
	Quantity             float64                                        `json:"quantity" binding:"required,gt=0" example:"2"`
	UnitPrice            *float64                                       `json:"unit_price,omitempty" example:"25.00"`
	ModifierIDs          []int32                                        `json:"modifier_ids,omitempty" example:"1"`
	Modifiers            []usecase.RestaurantModifierSnapshotItem       `json:"modifiers,omitempty"`
	ComboComponentIDs    []int32                                        `json:"combo_component_ids,omitempty" example:"1"`
	ComboComponents      []usecase.RestaurantComboComponentSnapshotItem `json:"combo_components,omitempty"`
	DiscountAmount       float64                                        `json:"discount_amount,omitempty" example:"0"`
	CustomizationDetails json.RawMessage                                `json:"customization_details,omitempty" swaggertype:"object"`
	Notes                string                                         `json:"notes,omitempty" example:"Extra crispy"`
	Status               string                                         `json:"status,omitempty" example:"pending"`
	Metadata             json.RawMessage                                `json:"metadata,omitempty" swaggertype:"object"`
}

type RestaurantCreateCartRequest struct {
	CartNumber      string                      `json:"cart_number" example:""`
	OrganizationID  *int32                      `json:"organization_id,omitempty" example:"1"`
	StoreID         int32                       `json:"store_id" binding:"required" example:"6"`
	TableID         *int32                      `json:"table_id,omitempty" example:"1"`
	OrderType       string                      `json:"order_type" example:"dine_in"`
	CustomerID      *uuid.UUID                  `json:"customer_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
	GuestIdentifier string                      `json:"guest_identifier" example:"guest-abc-123"`
	GuestName       string                      `json:"guest_name" example:"Walk-in Guest"`
	GuestEmail      string                      `json:"guest_email" example:"guest@example.com"`
	GuestPhone      string                      `json:"guest_phone" example:"0500000000"`
	CartStatus      string                      `json:"cart_status" example:"active"`
	Channel         string                      `json:"channel" example:"pos"`
	PaymentMethod   string                      `json:"payment_method" example:"cash"`
	PaymentGateway  string                      `json:"payment_gateway" example:""`
	DeviceInfo      json.RawMessage             `json:"device_info" swaggertype:"object"`
	CreatedByUserID *int32                      `json:"created_by_user_id,omitempty" example:"1"`
	CashierID       *int32                      `json:"cashier_id,omitempty" example:"1"`
	PosTerminalID   *int32                      `json:"pos_terminal_id,omitempty" example:"8"`
	KioskSessionID  *uuid.UUID                  `json:"kiosk_session_id,omitempty"`
	CouponCode      string                      `json:"coupon_code" example:""`
	DiscountCode    string                      `json:"discount_code" example:""`
	DeliveryAddress json.RawMessage             `json:"delivery_address" swaggertype:"object"`
	ExpiresAt       *time.Time                  `json:"expires_at,omitempty"`
	Notes           string                      `json:"notes" example:"Table 1 order"`
	Metadata        json.RawMessage             `json:"metadata" swaggertype:"object"`
	Items           []RestaurantLineItemRequest `json:"items"`
}

type RestaurantAddToCartRequest struct {
	CartID               string                                         `json:"cart_id" example:""`
	OrganizationID       *int32                                         `json:"organization_id,omitempty" example:"1"`
	StoreID              int32                                          `json:"store_id" example:"6"`
	TableID              *int32                                         `json:"table_id,omitempty" example:"1"`
	OrderType            string                                         `json:"order_type" example:"dine_in"`
	CustomerID           *uuid.UUID                                     `json:"customer_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
	GuestIdentifier      string                                         `json:"guest_identifier" example:"guest-abc-123"`
	GuestName            string                                         `json:"guest_name" example:"Walk-in Guest"`
	GuestEmail           string                                         `json:"guest_email" example:"guest@example.com"`
	GuestPhone           string                                         `json:"guest_phone" example:"0500000000"`
	Channel              string                                         `json:"channel" example:"pos"`
	CashierID            *int32                                         `json:"cashier_id,omitempty" example:"1"`
	PosTerminalID        *int32                                         `json:"pos_terminal_id,omitempty" example:"8"`
	KioskSessionID       *uuid.UUID                                     `json:"kiosk_session_id,omitempty"`
	CreatedByUserID      *int32                                         `json:"created_by_user_id,omitempty" example:"1"`
	MenuItemID           int32                                          `json:"menu_item_id" binding:"required" example:"10"`
	Quantity             float64                                        `json:"quantity" example:"2"`
	UnitPrice            *float64                                       `json:"unit_price,omitempty" example:"25.00"`
	ModifierIDs          []int32                                        `json:"modifier_ids,omitempty" example:"1"`
	Modifiers            []usecase.RestaurantModifierSnapshotItem       `json:"modifiers,omitempty"`
	ComboComponentIDs    []int32                                        `json:"combo_component_ids,omitempty"`
	ComboComponents      []usecase.RestaurantComboComponentSnapshotItem `json:"combo_components,omitempty"`
	DiscountAmount       float64                                        `json:"discount_amount,omitempty" example:"0"`
	CustomizationDetails json.RawMessage                                `json:"customization_details,omitempty" swaggertype:"object"`
	Notes                string                                         `json:"notes,omitempty" example:"Extra crispy"`
	Metadata             json.RawMessage                                `json:"metadata,omitempty" swaggertype:"object"`
}

type RestaurantUpdateCartRequest struct {
	TableID         *int32          `json:"table_id,omitempty" example:"1"`
	OrderType       string          `json:"order_type" example:"dine_in"`
	CustomerID      *uuid.UUID      `json:"customer_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
	GuestIdentifier string          `json:"guest_identifier" example:"guest-abc-123"`
	GuestName       string          `json:"guest_name" example:"Walk-in Guest"`
	GuestEmail      string          `json:"guest_email" example:"guest@example.com"`
	GuestPhone      string          `json:"guest_phone" example:"0500000000"`
	Channel         string          `json:"channel" example:"pos"`
	PaymentMethod   string          `json:"payment_method" example:"cash"`
	PaymentGateway  string          `json:"payment_gateway" example:""`
	CouponCode      string          `json:"coupon_code" example:"PIZZA20"`
	DiscountCode    string          `json:"discount_code" example:"PIZZA20-PROMO"`
	DeliveryAddress json.RawMessage `json:"delivery_address" swaggertype:"object"`
	Notes           string          `json:"notes" example:"Updated table note"`
	Metadata        json.RawMessage `json:"metadata" swaggertype:"object"`
}

type RestaurantUpdateCartItemRequest struct {
	Quantity             float64                                        `json:"quantity" binding:"required" example:"3"`
	ModifierIDs          []int32                                        `json:"modifier_ids,omitempty" example:"1"`
	Modifiers            []usecase.RestaurantModifierSnapshotItem       `json:"modifiers,omitempty"`
	ComboComponentIDs    []int32                                        `json:"combo_component_ids,omitempty"`
	ComboComponents      []usecase.RestaurantComboComponentSnapshotItem `json:"combo_components,omitempty"`
	DiscountAmount       *float64                                       `json:"discount_amount,omitempty" example:"0"`
	CustomizationDetails json.RawMessage                                `json:"customization_details,omitempty" swaggertype:"object"`
	Notes                *string                                        `json:"notes,omitempty" example:"No onions"`
	Metadata             json.RawMessage                                `json:"metadata,omitempty" swaggertype:"object"`
}

type RestaurantMergeCartRequest struct {
	StoreID         int32     `json:"store_id" binding:"required" example:"6"`
	GuestIdentifier string    `json:"guest_identifier" binding:"required" example:"guest-abc-123"`
	CustomerID      uuid.UUID `json:"customer_id" binding:"required" example:"550e8400-e29b-41d4-a716-446655440000"`
}

type RestaurantAssignTableRequest struct {
	TableID *int32 `json:"table_id" example:"1"`
}

type ApplyRestaurantCouponRequest struct {
	CouponCode string `json:"coupon_code" binding:"required" example:"PIZZA20"`
}

type RestaurantCheckoutRequest struct {
	OrderNumber      string          `json:"order_number" example:""`
	OrderSource      string          `json:"order_source" example:"table"`
	OrderType        string          `json:"order_type" example:"dine_in"`
	TableID          *int32          `json:"table_id,omitempty" example:"1"`
	CashierID        *int32          `json:"cashier_id,omitempty" example:"1"`
	CashierSessionID *uuid.UUID      `json:"cashier_session_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
	CustomerID       *uuid.UUID      `json:"customer_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
	PosTerminalID    *int32          `json:"pos_terminal_id,omitempty" example:"8"`
	KioskSessionID   *uuid.UUID      `json:"kiosk_session_id,omitempty"`
	CreatedByUserID  *int32          `json:"created_by_user_id,omitempty" example:"1"`
	CustomerName     string          `json:"customer_name" example:"Walk-in Guest"`
	CustomerEmail    string          `json:"customer_email" example:"guest@example.com"`
	CustomerPhone    string          `json:"customer_phone" example:"0500000000"`
	DeliveryAddress  json.RawMessage `json:"delivery_address" swaggertype:"object"`
	PaymentStatus    string          `json:"payment_status" example:"unpaid"`
	PaymentMethod    string          `json:"payment_method" example:"cash"`
	PaymentGateway   string          `json:"payment_gateway" example:""`
	ReferenceNumber  string          `json:"reference_number" example:""`
	AmountPaid       float64         `json:"amount_paid" example:"0"`
	PosTransactionID *uuid.UUID      `json:"pos_transaction_id,omitempty"`
	CouponCode       string          `json:"coupon_code" example:"PIZZA20"`
	DiscountCode     string          `json:"discount_code" example:"PIZZA20-PROMO"`
	Notes            string          `json:"notes" example:"Send to kitchen first"`
	Status           string          `json:"status" example:"pending"`
	Metadata         json.RawMessage `json:"metadata" swaggertype:"object"`
}

type UpdateRestaurantOrderPaymentStatusRequest struct {
	PaymentStatus string   `json:"payment_status" binding:"required" example:"paid"`
	AmountPaid    *float64 `json:"amount_paid,omitempty" example:"46.00"`
	ChangeGiven   *float64 `json:"change_given,omitempty" example:"0.00"`
}

type CreateRestaurantOrderRequest struct {
	OrganizationID   *int32                      `json:"organization_id,omitempty" example:"1"`
	StoreID          int32                       `json:"store_id" binding:"required" example:"6"`
	TableID          *int32                      `json:"table_id,omitempty" example:"1"`
	CashierID        *int32                      `json:"cashier_id,omitempty" example:"1"`
	CashierSessionID *uuid.UUID                  `json:"cashier_session_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
	CustomerID       *uuid.UUID                  `json:"customer_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
	PosTerminalID    *int32                      `json:"pos_terminal_id,omitempty" example:"8"`
	KioskSessionID   *uuid.UUID                  `json:"kiosk_session_id,omitempty"`
	CreatedByUserID  *int32                      `json:"created_by_user_id,omitempty" example:"1"`
	SourceCartID     string                      `json:"source_cart_id,omitempty" example:""`
	OrderNumber      string                      `json:"order_number,omitempty" example:""`
	OrderSource      string                      `json:"order_source,omitempty" example:"table"`
	OrderType        string                      `json:"order_type,omitempty" example:"dine_in"`
	Status           string                      `json:"status,omitempty" example:"pending"`
	PaymentStatus    string                      `json:"payment_status,omitempty" example:"unpaid"`
	CustomerName     string                      `json:"customer_name,omitempty" example:"Walk-in Guest"`
	CustomerEmail    string                      `json:"customer_email,omitempty" example:"guest@example.com"`
	CustomerPhone    string                      `json:"customer_phone,omitempty" example:"0500000000"`
	DeliveryAddress  json.RawMessage             `json:"delivery_address,omitempty" swaggertype:"object"`
	Subtotal         string                      `json:"subtotal,omitempty" example:"40.00"`
	DiscountAmount   string                      `json:"discount_amount,omitempty" example:"0.00"`
	TaxAmount        string                      `json:"tax_amount,omitempty" example:"6.00"`
	TotalAmount      string                      `json:"total_amount,omitempty" example:"46.00"`
	AmountPaid       string                      `json:"amount_paid,omitempty" example:"0.00"`
	ChangeGiven      string                      `json:"change_given,omitempty" example:"0.00"`
	Notes            string                      `json:"notes,omitempty" example:"Table 1 order"`
	PosTransactionID *uuid.UUID                  `json:"pos_transaction_id,omitempty"`
	Metadata         string                      `json:"metadata,omitempty" example:"{}"`
	Items            []RestaurantLineItemRequest `json:"items"`
}

type CreateMenuItemModifierRequest struct {
	MenuItemID      int32  `json:"menu_item_id" binding:"required"`
	ModifierName    string `json:"modifier_name" binding:"required"`
	ModifierType    string `json:"modifier_type"`
	PriceAdjustment string `json:"price_adjustment"`
	IsActive        bool   `json:"is_active"`
	DisplayOrder    int32  `json:"display_order"`
	Metadata        string `json:"metadata"`
}

type CreateWasteLogRequest struct {
	StoreID     int32      `json:"store_id" binding:"required"`
	ProductID   *int32     `json:"product_id"`
	MenuItemID  *int32     `json:"menu_item_id"`
	RecipeID    *int32     `json:"recipe_id"`
	WasteSource string     `json:"waste_source"`
	Quantity    string     `json:"quantity" binding:"required"`
	UomID       *int32     `json:"uom_id"`
	UnitCost    string     `json:"unit_cost"`
	TotalCost   string     `json:"total_cost"`
	Reason      string     `json:"reason"`
	LoggedBy    *int32     `json:"logged_by"`
	OrderID     *uuid.UUID `json:"order_id"`
	WastedAt    string     `json:"wasted_at"`
	Metadata    string     `json:"metadata"`
}

type CreateKioskSessionRequest struct {
	PosTerminalID int32  `json:"pos_terminal_id" binding:"required"`
	StoreID       int32  `json:"store_id" binding:"required"`
	SessionToken  string `json:"session_token" binding:"required"`
	Status        string `json:"status"`
	OpenedAt      string `json:"opened_at"`
	Metadata      string `json:"metadata"`
}

type CreateOnlineOrderRequest struct {
	OrganizationID  *int32                             `json:"organization_id,omitempty" example:"1"`
	StoreID         int32                              `json:"store_id" binding:"required" example:"6"`
	TableID         *int32                             `json:"table_id,omitempty"`
	CustomerID      *uuid.UUID                         `json:"customer_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
	OrderSource     string                             `json:"order_source,omitempty" example:"online"`
	OrderType       string                             `json:"order_type,omitempty" example:"delivery"`
	CustomerName    string                             `json:"customer_name,omitempty" example:"Online Customer"`
	CustomerEmail   string                             `json:"customer_email,omitempty" example:"customer@example.com"`
	CustomerPhone   string                             `json:"customer_phone,omitempty" example:"0500000001"`
	DeliveryAddress json.RawMessage                    `json:"delivery_address,omitempty" swaggertype:"object"`
	Notes           string                             `json:"notes,omitempty" example:"Ring doorbell"`
	Items           []CreateRestaurantOrderItemRequest `json:"items" binding:"required"`
}

type UpdateStatusRequest struct {
	Status          string          `json:"status" binding:"required" example:"preparing"`
	Reason          string          `json:"reason,omitempty" example:"kitchen_started"`
	Notes           string          `json:"notes,omitempty" example:"Pizza put in oven"`
	ChangedByUserID *int32          `json:"changed_by_user_id,omitempty" example:"1"`
	Metadata        json.RawMessage `json:"metadata,omitempty" swaggertype:"object"`
}

type SettleOrderRequest struct {
	PosTransactionID *uuid.UUID      `json:"pos_transaction_id,omitempty"`
	CashierID        *int32          `json:"cashier_id,omitempty" example:"1"`
	CashierSessionID *uuid.UUID      `json:"cashier_session_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
	PosTerminalID    *int32          `json:"pos_terminal_id,omitempty" example:"8"`
	PaymentMethod    string          `json:"payment_method,omitempty" example:"cash"`
	PaymentGateway   string          `json:"payment_gateway,omitempty" example:""`
	AmountPaid       *float64        `json:"amount_paid,omitempty" example:"46.00"`
	ReferenceNumber  string          `json:"reference_number,omitempty" example:"SETTLE-001"`
	Metadata         json.RawMessage `json:"metadata,omitempty" swaggertype:"object"`
}

type CreateRestaurantOrderItemRequest struct {
	MenuItemID        int32  `json:"menu_item_id" binding:"required" example:"10"`
	Quantity          string `json:"quantity" binding:"required" example:"2"`
	UnitPrice         string `json:"unit_price" binding:"required" example:"25.00"`
	ModifiersSnapshot string `json:"modifiers_snapshot,omitempty" example:"[]"`
	ModifiersTotal    string `json:"modifiers_total,omitempty" example:"0.00"`
	DiscountAmount    string `json:"discount_amount,omitempty" example:"0.00"`
	TaxAmount         string `json:"tax_amount,omitempty" example:"7.50"`
	Subtotal          string `json:"subtotal,omitempty" example:"50.00"`
	LineNumber        int32  `json:"line_number,omitempty" example:"1"`
	Notes             string `json:"notes,omitempty" example:"Well done"`
	Status            string `json:"status,omitempty" example:"pending"`
	Metadata          string `json:"metadata,omitempty" example:"{}"`
}

// =====================================================
// Customer Module
// =====================================================

type CreateCustomerRequest struct {
	OrganizationID     int32                  `json:"organization_id" binding:"required" example:"1"`
	CustomerCode       string                 `json:"customer_code" binding:"required" example:"CUST001"`
	Name               string                 `json:"name" binding:"required" example:"Jane Doe"`
	Email              *string                `json:"email,omitempty" example:"jane@example.com"`
	Phone              *string                `json:"phone,omitempty" example:"+15551234567"`
	Address            *string                `json:"address,omitempty" example:"123 Main St"`
	CustomerType       *string                `json:"customer_type,omitempty" example:"regular"`
	PriceListID        *int32                 `json:"price_list_id,omitempty" example:"1"`
	CreditLimit        *string                `json:"credit_limit,omitempty" example:"1000.00"`
	OutstandingBalance *string                `json:"outstanding_balance,omitempty" example:"0.00"`
	IsActive           *bool                  `json:"is_active,omitempty" example:"true"`
	Metadata           map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

type UpdateCustomerRequest struct {
	Name         *string                `json:"name,omitempty" example:"Jane Doe"`
	Email        *string                `json:"email,omitempty" example:"jane@example.com"`
	Phone        *string                `json:"phone,omitempty" example:"+15551234567"`
	Address      *string                `json:"address,omitempty" example:"123 Main St"`
	CustomerType *string                `json:"customer_type,omitempty" example:"vip"`
	PriceListID  *int32                 `json:"price_list_id,omitempty" example:"2"`
	CreditLimit  *string                `json:"credit_limit,omitempty" example:"1500.00"`
	IsActive     *bool                  `json:"is_active,omitempty" example:"true"`
	Metadata     map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

type ToggleCustomerActiveRequest struct {
	IsActive *bool `json:"is_active" binding:"required" example:"true"`
}

type UpdateCustomerBalanceRequest struct {
	Amount string `json:"amount" binding:"required" example:"125.50"`
}

type CustomerResponse struct {
	ID                 int32           `json:"id" example:"1"`
	OrganizationID     int32           `json:"organization_id" example:"1"`
	CustomerCode       string          `json:"customer_code" example:"CUST001"`
	Name               string          `json:"name" example:"Jane Doe"`
	Email              string          `json:"email,omitempty" example:"jane@example.com"`
	Phone              string          `json:"phone,omitempty" example:"+15551234567"`
	Address            string          `json:"address,omitempty" example:"123 Main St"`
	CustomerType       string          `json:"customer_type,omitempty" example:"regular"`
	PriceListID        int32           `json:"price_list_id,omitempty" example:"1"`
	CreditLimit        string          `json:"credit_limit,omitempty" example:"1000.00"`
	OutstandingBalance string          `json:"outstanding_balance,omitempty" example:"125.50"`
	LoyaltyPoints      string          `json:"loyalty_points,omitempty" example:"10.00"`
	IsActive           bool            `json:"is_active" example:"true"`
	Metadata           json.RawMessage `json:"metadata,omitempty" swaggertype:"object"`
	CreatedAt          string          `json:"created_at" example:"2026-01-24T21:43:00Z"`
	UpdatedAt          string          `json:"updated_at" example:"2026-01-24T21:43:00Z"`
}

type CustomerCreditStatusResponse struct {
	ID                 int32  `json:"id" example:"1"`
	Name               string `json:"name" example:"Jane Doe"`
	CreditLimit        string `json:"credit_limit" example:"1000.00"`
	OutstandingBalance string `json:"outstanding_balance" example:"125.50"`
	AvailableCredit    string `json:"available_credit" example:"874.50"`
}

// =====================================================
// Cart + Order (Enhanced schema) DTOs
// =====================================================

// CreateCartRequest represents request body for creating a cart.
type CreateCartRequest struct {
	CartNumber      string                 `json:"cart_number" binding:"required" example:"CART-20260210-0001"`
	OrganizationID  int32                  `json:"organization_id" binding:"required" example:"1"`
	StoreID         *int32                 `json:"store_id,omitempty" example:"10"`
	CustomerID      *uuid.UUID             `json:"customer_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
		GuestIdentifier *string                `json:"guest_identifier,omitempty" example:"guest-device-abc"`
	GuestEmail      *string                `json:"guest_email,omitempty" example:"guest@example.com"`
	GuestPhone      *string                `json:"guest_phone,omitempty" example:"+15551234567"`
	CartStatus      string                 `json:"cart_status" binding:"required" example:"active"`
	CartType        string                 `json:"cart_type" binding:"required" example:"standard"`
	Channel         *string                `json:"channel,omitempty" example:"web"`
	PaymentMethod   *string                `json:"payment_method,omitempty" example:"cash"`
	PaymentGateway  *string                `json:"payment_gateway,omitempty" example:"stripe"`
	DeviceInfo      map[string]interface{} `json:"device_info,omitempty" swaggertype:"object"`
	CreatedByUserID *int32                 `json:"created_by_user_id,omitempty" example:"1"`
	CashierID       *int32                 `json:"cashier_id,omitempty" example:"1"`
	PosTerminalID   *int32                 `json:"pos_terminal_id,omitempty" example:"1"`
	ShippingAddress map[string]interface{} `json:"shipping_address,omitempty" swaggertype:"object"`
	BillingAddress  map[string]interface{} `json:"billing_address,omitempty" swaggertype:"object"`
	ShippingMethod  *string                `json:"shipping_method,omitempty" example:"standard"`
	CouponCode      *string                `json:"coupon_code,omitempty" example:"WELCOME10"`
	DiscountCode    *string                `json:"discount_code,omitempty" example:"DISC10"`
	ExpiresAt       *string                `json:"expires_at,omitempty" example:"2026-02-12T10:00:00Z"`
	Notes           *string                `json:"notes,omitempty" example:"Customer requested gift wrap"`
	Metadata        map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// UpdateCartRequest represents request body for updating a cart header totals and metadata.
// Decimal fields are accepted as strings to preserve precision, e.g. "12.50".
type UpdateCartRequest struct {
	Subtotal         string                 `json:"subtotal" binding:"required" example:"100.00"`
	DiscountAmount   string                 `json:"discount_amount" binding:"required" example:"10.00"`
	TaxAmount        string                 `json:"tax_amount" binding:"required" example:"5.00"`
	ShippingAmount   string                 `json:"shipping_amount" binding:"required" example:"0.00"`
	TotalAmount      string                 `json:"total_amount" binding:"required" example:"95.00"`
	CouponCode       *string                `json:"coupon_code,omitempty" example:"WELCOME10"`
	DiscountCode     *string                `json:"discount_code,omitempty" example:"DISC10"`
	PromotionalCreds *string                `json:"promotional_credits,omitempty" example:"0.00"`
	ShippingAddress  map[string]interface{} `json:"shipping_address,omitempty" swaggertype:"object"`
	BillingAddress   map[string]interface{} `json:"billing_address,omitempty" swaggertype:"object"`
	ShippingMethod   *string                `json:"shipping_method,omitempty" example:"standard"`
	PaymentMethod    *string                `json:"payment_method,omitempty" example:"cash"`
	PaymentGateway   *string                `json:"payment_gateway,omitempty" example:"stripe"`
	GuestEmail       *string                `json:"guest_email,omitempty" example:"guest@example.com"`
	GuestPhone       *string                `json:"guest_phone,omitempty" example:"+15551234567"`
	Notes            *string                `json:"notes,omitempty" example:"Updated by cashier"`
	Metadata         map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

type CreateNewCartRequest struct {
	OrganizationID  int32                  `json:"organization_id" binding:"required" example:"1"`
	StoreID         *int32                 `json:"store_id,omitempty" example:"2"`
	CustomerID      *uuid.UUID             `json:"customer_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
		GuestIdentifier *string                `json:"guest_identifier,omitempty" example:"guest-abc-123"`
	GuestEmail      *string                `json:"guest_email,omitempty" example:"guest@example.com"`
	GuestPhone      *string                `json:"guest_phone,omitempty" example:"+15551234567"`
	PaymentMethod   *string                `json:"payment_method,omitempty" example:"cash"`
	PaymentGateway  *string                `json:"payment_gateway,omitempty" example:"stripe"`
	CreatedByUserID *int32                 `json:"created_by_user_id,omitempty" example:"5"`
	CashierID       *int32                 `json:"cashier_id,omitempty" example:"1"`
	PosTerminalID   *int32                 `json:"pos_terminal_id,omitempty" example:"3"`
	Notes           *string                `json:"notes,omitempty" example:"Initial cart created via API"`
	Metadata        map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

type UpdateCartStatusRequest struct {
	CartStatus         string  `json:"cart_status" binding:"required" example:"active"`
	ConvertedToOrderID *string `json:"converted_to_order_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
	ConvertedAtISO8601 *string `json:"converted_at,omitempty" example:"2026-02-10T10:00:00Z"`
}

type UpdateCartCustomerRequest struct {
	CustomerID uuid.UUID `json:"customer_id" binding:"required" example:"550e8400-e29b-41d4-a716-446655440000"`
}

type AddToCartRequest struct {
	OrganizationID       int32           `json:"organization_id" binding:"required" example:"1"`
	ProductID            int32           `json:"product_id" binding:"required" example:"1001"`
	ProductVariantID     *int32          `json:"product_variant_id"` // optional
	Quantity             float64         `json:"quantity" binding:"required" example:"2"`
	UomID                int32           `json:"uom_id" binding:"required" example:"1"`
	PriceListID          int32           `json:"price_list_id" binding:"required" example:"1"`
	BatchNumber          *string         `json:"batch_number,omitempty" example:"BATCH-001"`
	SpecTemplateID       *uuid.UUID      `json:"spec_template_id,omitempty"`
	CustomizationDetails json.RawMessage `json:"customization_details,omitempty"`
}

// CartItemUpsertRequest is for directly creating cart item via SQLC CreateCartItem.
// Decimal fields are strings for precision.
type CreateCartItemRequest struct {
	OrganizationID       int32                  `json:"organization_id" binding:"required" example:"1"`
	ProductID            int32                  `json:"product_id" binding:"required" example:"1001"`
	ProductVariantID     *int32                 `json:"product_variant_id,omitempty" example:"2001"`
	Quantity             string                 `json:"quantity" binding:"required" example:"2.00"`
	UomID                *int32                 `json:"uom_id,omitempty" example:"1"`
	UnitPrice            string                 `json:"unit_price" binding:"required" example:"50.00"`
	DiscountAmount       *string                `json:"discount_amount,omitempty" example:"0.00"`
	TaxAmount            *string                `json:"tax_amount,omitempty" example:"0.00"`
	LineTotal            string                 `json:"line_total" binding:"required" example:"100.00"`
	PriceListID          *int32                 `json:"price_list_id,omitempty" example:"1"`
	TaxCategoryID        *int32                 `json:"tax_category_id,omitempty" example:"1"`
	BatchNumber          *string                `json:"batch_number,omitempty" example:"BATCH-001"`
	SerialNumber         *string                `json:"serial_number,omitempty" example:"SN-001"`
	CustomizationDetails map[string]interface{} `json:"customization_details,omitempty" swaggertype:"object"`
	Notes                *string                `json:"notes,omitempty" example:"No onions"`
	Metadata             map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

type UpdateCartItemRequest struct {
	Quantity       string                 `json:"quantity" binding:"required" example:"2.00"`
	UnitPrice      string                 `json:"unit_price" binding:"required" example:"50.00"`
	DiscountAmount string                 `json:"discount_amount" binding:"required" example:"0.00"`
	TaxAmount      string                 `json:"tax_amount" binding:"required" example:"0.00"`
	LineTotal      string                 `json:"line_total" binding:"required" example:"100.00"`
	Notes          *string                `json:"notes,omitempty" example:"updated"`
	Metadata       map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

type UpdateCartItemQuantityRequest struct {
	DeltaQuantity *string `json:"delta_quantity,omitempty" example:"1.00"`
	Quantity      *string `json:"quantity,omitempty" example:"2.00"`
}

type CreateCartActivityRequest struct {
	OrganizationID    int32                  `json:"organization_id" binding:"required" example:"1"`
	ActivityType      string                 `json:"activity_type" binding:"required" example:"item_added"`
	Description       *string                `json:"description,omitempty" example:"Added product 1001"`
	PerformedByUserID *int32                 `json:"performed_by_user_id,omitempty" example:"1"`
	IpAddress         *string                `json:"ip_address,omitempty" example:"127.0.0.1"`
	UserAgent         *string                `json:"user_agent,omitempty" example:"Mozilla/5.0"`
	OldValue          map[string]interface{} `json:"old_value,omitempty" swaggertype:"object"`
	NewValue          map[string]interface{} `json:"new_value,omitempty" swaggertype:"object"`
}

type ApplyCouponRequest struct {
	CouponCode     string `json:"coupon_code" binding:"required" example:"WELCOME10"`
	DiscountAmount string `json:"discount_amount" binding:"required" example:"10.00"`
}

type MergeGuestCartRequest struct {
	TargetCartID string `json:"target_cart_id" binding:"required" example:"550e8400-e29b-41d4-a716-446655440000"`
}

// Order DTOs
type CreateSalesOrderV2Request struct {
	OrderNumber          string                 `json:"order_number" binding:"required" example:"ORD-20260210-0001"`
	OrganizationID       int32                  `json:"organization_id" binding:"required" example:"1"`
	StoreID              *int32                 `json:"store_id,omitempty" example:"10"`
	CustomerID           *uuid.UUID             `json:"customer_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
	CustomerName         *string                `json:"customer_name,omitempty" example:"John Doe"`
	CustomerEmail        *string                `json:"customer_email,omitempty" example:"john@example.com"`
	CustomerPhone        *string                `json:"customer_phone,omitempty" example:"+15551234567"`
	OrderType            string                 `json:"order_type" binding:"required" example:"standard"`
	OrderStatus          string                 `json:"order_status" binding:"required" example:"pending"`
	PaymentStatus        string                 `json:"payment_status" binding:"required" example:"unpaid"`
	FulfillmentStatus    string                 `json:"fulfillment_status" binding:"required" example:"unfulfilled"`
	SalesChannel         *string                `json:"sales_channel,omitempty" example:"web"`
	OrderSource          *string                `json:"order_source,omitempty" example:"checkout"`
	ReferralSource       *string                `json:"referral_source,omitempty" example:"campaign-1"`
	SourceCartID         *string                `json:"source_cart_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
	CreatedByUserID      *int32                 `json:"created_by_user_id,omitempty" example:"1"`
	AssignedToUserID     *int32                 `json:"assigned_to_user_id,omitempty" example:"2"`
	OrderDate            *string                `json:"order_date,omitempty" example:"2026-02-10T10:00:00Z"`
	ExpectedDeliveryDate *string                `json:"expected_delivery_date,omitempty" example:"2026-02-12"`
	ShippingAddress      map[string]interface{} `json:"shipping_address,omitempty" swaggertype:"object"`
	BillingAddress       map[string]interface{} `json:"billing_address,omitempty" swaggertype:"object"`
	ShippingMethod       *string                `json:"shipping_method,omitempty" example:"standard"`
	PaymentMethod        *string                `json:"payment_method,omitempty" example:"cash"`
	PaymentGateway       *string                `json:"payment_gateway,omitempty" example:"stripe"`
	PaymentTerms         *string                `json:"payment_terms,omitempty" example:"net_30"`
	PaymentDueDate       *string                `json:"payment_due_date,omitempty" example:"2026-03-11"`
	PosTerminalID        *int32                 `json:"pos_terminal_id,omitempty" example:"1"`
	CashierID            *int32                 `json:"cashier_id,omitempty" example:"1"`
	IsGift               *bool                  `json:"is_gift,omitempty" example:"false"`
	GiftMessage          *string                `json:"gift_message,omitempty" example:"Happy Birthday"`
	SpecialInstructions  *string                `json:"special_instructions,omitempty" example:"Leave at door"`
	InternalNotes        *string                `json:"internal_notes,omitempty" example:"VIP"`
	Tags                 []string               `json:"tags,omitempty"`
	Priority             *string                `json:"priority,omitempty" example:"normal"`
	Metadata             map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

type UpdateSalesOrderV2Request struct {
	CustomerID           *uuid.UUID             `json:"customer_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
	CustomerName         *string                `json:"customer_name,omitempty" example:"John Doe"`
	CustomerEmail        *string                `json:"customer_email,omitempty" example:"john@example.com"`
	CustomerPhone        *string                `json:"customer_phone,omitempty" example:"+15551234567"`
	ExpectedDeliveryDate *string                `json:"expected_delivery_date,omitempty" example:"2026-02-12"`
	ShippingAddress      map[string]interface{} `json:"shipping_address,omitempty" swaggertype:"object"`
	BillingAddress       map[string]interface{} `json:"billing_address,omitempty" swaggertype:"object"`
	ShippingMethod       *string                `json:"shipping_method,omitempty" example:"standard"`
	PaymentMethod        *string                `json:"payment_method,omitempty" example:"cash"`
	PaymentGateway       *string                `json:"payment_gateway,omitempty" example:"stripe"`
	SpecialInstructions  *string                `json:"special_instructions,omitempty"`
	InternalNotes        *string                `json:"internal_notes,omitempty"`
	Tags                 []string               `json:"tags,omitempty"`
	Priority             *string                `json:"priority,omitempty" example:"normal"`
	Metadata             map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

type UpdateOrderStatusRequest struct {
	OrderStatus string `json:"order_status" binding:"required" example:"confirmed"`
}

type OrderPaymentLegRequest struct {
	PaymentID       *string                `json:"payment_id,omitempty"`
	PaymentMethod   string                 `json:"payment_method" binding:"required"`
	PaymentGateway  *string                `json:"payment_gateway,omitempty"`
	Amount          string                 `json:"amount" binding:"required"`
	ReferenceNumber *string                `json:"reference_number,omitempty"`
	RRN             *string                `json:"rrn,omitempty"`
	AuthCode        *string                `json:"auth_code,omitempty"`
	CardScheme      *string                `json:"card_scheme,omitempty"`
	MaskedPAN       *string                `json:"masked_pan,omitempty"`
	Metadata        map[string]interface{} `json:"metadata,omitempty"`
}

type UpdateOrderPaymentStatusRequest struct {
	PaymentStatus  string                   `json:"payment_status" binding:"required" example:"paid"`
	PaidAmount     string                   `json:"paid_amount" binding:"required" example:"95.00"`
	PaymentMethod  *string                  `json:"payment_method,omitempty" example:"card"`
	PaymentGateway *string                  `json:"payment_gateway,omitempty" example:"stripe"`
	AmountTendered *string                  `json:"amount_tendered,omitempty" example:"100.00"`
	ChangeGiven    *string                  `json:"change_given,omitempty" example:"5.00"`
	Payments       []OrderPaymentLegRequest `json:"payments,omitempty"`
}

type UpdateOrderFulfillmentStatusRequest struct {
	FulfillmentStatus string `json:"fulfillment_status" binding:"required" example:"fulfilled"`
}

type UpdateOrderTotalsRequest struct {
	Subtotal         string `json:"subtotal" binding:"required" example:"100.00"`
	DiscountAmount   string `json:"discount_amount" binding:"required" example:"10.00"`
	TaxAmount        string `json:"tax_amount" binding:"required" example:"5.00"`
	ShippingAmount   string `json:"shipping_amount" binding:"required" example:"0.00"`
	AdjustmentAmount string `json:"adjustment_amount" binding:"required" example:"0.00"`
	TotalAmount      string `json:"total_amount" binding:"required" example:"95.00"`
}

type UpdateOrderDeliveryRequest struct {
	ShippingCarrier    *string `json:"shipping_carrier,omitempty" example:"DHL"`
	TrackingNumber     *string `json:"tracking_number,omitempty" example:"TRACK123"`
	TrackingUrl        *string `json:"tracking_url,omitempty" example:"https://tracking.example.com/TRACK123"`
	ActualDeliveryDate *string `json:"actual_delivery_date,omitempty" example:"2026-02-15"`
}

type AssignOrderRequest struct {
	AssignedToUserID int32 `json:"assigned_to_user_id" binding:"required" example:"2"`
}

type CreateSalesOrderLineV2Request struct {
	OrganizationID     int32                  `json:"organization_id" binding:"required" example:"1"`
	LineNumber         int32                  `json:"line_number" binding:"required" example:"1"`
	ProductID          int32                  `json:"product_id" binding:"required" example:"1001"`
	ProductVariantID   *int32                 `json:"product_variant_id,omitempty" example:"2001"`
	ProductName        string                 `json:"product_name" binding:"required" example:"Burger"`
	ProductSku         *string                `json:"product_sku,omitempty" example:"SKU-001"`
	QuantityOrdered    string                 `json:"quantity_ordered" binding:"required" example:"2.00"`
	UomID              *int32                 `json:"uom_id,omitempty" example:"1"`
	UnitPrice          string                 `json:"unit_price" binding:"required" example:"50.00"`
	DiscountAmount     *string                `json:"discount_amount,omitempty" example:"0.00"`
	DiscountPercentage *string                `json:"discount_percentage,omitempty" example:"0.00"`
	TaxAmount          *string                `json:"tax_amount,omitempty" example:"0.00"`
	LineTotal          string                 `json:"line_total" binding:"required" example:"100.00"`
	TaxCategoryID      *int32                 `json:"tax_category_id,omitempty"`
	TaxRate            *string                `json:"tax_rate,omitempty" example:"0.00"`
	BatchNumber        *string                `json:"batch_number,omitempty"`
	SerialNumbers      []string               `json:"serial_numbers,omitempty"`
	ExpiryDate         *string                `json:"expiry_date,omitempty" example:"2026-12-31"`
	LineStatus         *string                `json:"line_status,omitempty" example:"pending"`
	Customization      map[string]interface{} `json:"customization_details,omitempty" swaggertype:"object"`
	UnitCost           *string                `json:"unit_cost,omitempty" example:"0.00"`
	Notes              *string                `json:"notes,omitempty"`
	Metadata           map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

type UpdateSalesOrderLineV2Request struct {
	QuantityOrdered    string                 `json:"quantity_ordered" binding:"required" example:"2.00"`
	UnitPrice          string                 `json:"unit_price" binding:"required" example:"50.00"`
	DiscountAmount     string                 `json:"discount_amount" binding:"required" example:"0.00"`
	DiscountPercentage string                 `json:"discount_percentage" binding:"required" example:"0.00"`
	TaxAmount          string                 `json:"tax_amount" binding:"required" example:"0.00"`
	LineTotal          string                 `json:"line_total" binding:"required" example:"100.00"`
	Notes              *string                `json:"notes,omitempty"`
	Metadata           map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

type UpdateOrderLineFulfillmentRequest struct {
	QuantityFulfilled string `json:"quantity_fulfilled" binding:"required" example:"1.00"`
}

type UpdateOrderLineStatusRequest struct {
	LineStatus string `json:"line_status" binding:"required" example:"fulfilled"`
}

type CreateOrderStatusHistoryRequest struct {
	OrganizationID  int32   `json:"organization_id" binding:"required" example:"1"`
	FromStatus      *string `json:"from_status,omitempty" example:"pending"`
	ToStatus        string  `json:"to_status" binding:"required" example:"confirmed"`
	Reason          *string `json:"reason,omitempty" example:"customer_confirmed"`
	Notes           *string `json:"notes,omitempty"`
	ChangedByUserID *int32  `json:"changed_by_user_id,omitempty" example:"1"`
}

type CreateOrderFulfillmentRequest struct {
	OrganizationID        int32                  `json:"organization_id" binding:"required" example:"1"`
	FulfillmentNumber     string                 `json:"fulfillment_number" binding:"required" example:"FUL-0001"`
	FulfillmentStatus     *string                `json:"fulfillment_status,omitempty" example:"created"`
	ShipmentStatus        *string                `json:"shipment_status,omitempty" example:"pending"`
	FulfillmentStoreID    *int32                 `json:"fulfillment_store_id,omitempty" example:"10"`
	ShippingCarrier       *string                `json:"shipping_carrier,omitempty" example:"DHL"`
	ShippingMethod        *string                `json:"shipping_method,omitempty" example:"standard"`
	TrackingNumber        *string                `json:"tracking_number,omitempty" example:"TRACK123"`
	TrackingUrl           *string                `json:"tracking_url,omitempty" example:"https://tracking.example.com/TRACK123"`
	EstimatedDeliveryDate *string                `json:"estimated_delivery_date,omitempty" example:"2026-02-15"`
	Notes                 *string                `json:"notes,omitempty"`
	Metadata              map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

type UpdateOrderFulfillmentRequest struct {
	FulfillmentStatus     *string                `json:"fulfillment_status,omitempty"`
	ShipmentStatus        *string                `json:"shipment_status,omitempty"`
	ShippingCarrier       *string                `json:"shipping_carrier,omitempty"`
	TrackingNumber        *string                `json:"tracking_number,omitempty"`
	TrackingUrl           *string                `json:"tracking_url,omitempty"`
	EstimatedDeliveryDate *string                `json:"estimated_delivery_date,omitempty" example:"2026-02-15"`
	ActualDeliveryDate    *string                `json:"actual_delivery_date,omitempty" example:"2026-02-16"`
	Notes                 *string                `json:"notes,omitempty"`
	Metadata              map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

type UpdateFulfillmentShipmentRequest struct {
	ShipmentStatus string `json:"shipment_status" binding:"required" example:"shipped"`
}

type UpdateFulfillmentPickPackRequest struct {
	PickedAt       *string `json:"picked_at,omitempty" example:"2026-02-10T10:00:00Z"`
	PackedAt       *string `json:"packed_at,omitempty" example:"2026-02-10T12:00:00Z"`
	PickedByUserID *int32  `json:"picked_by_user_id,omitempty" example:"1"`
	PackedByUserID *int32  `json:"packed_by_user_id,omitempty" example:"2"`
}

type CreateOrderFulfillmentItemRequest struct {
	OrderLineID       string   `json:"order_line_id" binding:"required" example:"550e8400-e29b-41d4-a716-446655440000"`
	OrganizationID    int32    `json:"organization_id" binding:"required" example:"1"`
	QuantityFulfilled string   `json:"quantity_fulfilled" binding:"required" example:"1.00"`
	BatchNumber       *string  `json:"batch_number,omitempty"`
	SerialNumbers     []string `json:"serial_numbers,omitempty"`
}

// =====================================================
// Cashier Session Module
// =====================================================

type OpenCashierSessionRequest struct {
	CashierID      int32  `json:"cashier_id" binding:"required" example:"1"`
	PosTerminalID  int32  `json:"pos_terminal_id" binding:"required" example:"1"`
	SessionNumber  string `json:"session_number" binding:"required" example:"SES-20261026-001"`
	OpeningBalance string `json:"opening_balance" binding:"required" example:"100.00"`
	SupervisorID   *int32 `json:"supervisor_id,omitempty"`
}

// RestoreOpenCashierSessionRequest restores one Cloud-confirmed open session
// into a freshly cloned POS database without opening a new session.
type RestoreOpenCashierSessionRequest struct {
	Session json.RawMessage `json:"session" binding:"required"`
}

type CloseCashierSessionRequest struct {
	ClosingBalance  string          `json:"closing_balance" binding:"required" example:"500.00"` // Physical count; server computes variance = closing_balance - expected_balance
	ExpectedBalance string          `json:"expected_balance,omitempty" example:"500.00"`         // Optional; server uses DB value for reconciliation
	Variance        string          `json:"variance,omitempty" example:"0.00"`                   // Optional; server computes at close
	ClosingNote     string          `json:"closing_note,omitempty" example:"All good"`
	ClosedBy        int64           `json:"closed_by" binding:"required" example:"1"`
	SupervisorID    *int32          `json:"supervisor_id,omitempty"`
	Metadata        json.RawMessage `json:"metadata,omitempty"`
}

// =====================================================
// Sales Return Module
// =====================================================

type ProcessReturnRequest struct {
	StoreID               int32                      `json:"store_id" binding:"required" example:"1"`
	PosTerminalID         *int32                     `json:"pos_terminal_id,omitempty" example:"1"`
	TerminalCode          string                     `json:"terminal_code,omitempty" example:"T01"`
	CashierID             *int32                     `json:"cashier_id,omitempty" example:"1"`
	SessionID             *uuid.UUID                 `json:"session_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
	OriginalTransactionID *uuid.UUID                 `json:"original_transaction_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
	CustomerID            *uuid.UUID                 `json:"customer_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
	ReturnReason          string                     `json:"return_reason" example:"Defective"`
	Subtotal              string                     `json:"subtotal" binding:"required" example:"50.00"`
	TaxAmount             string                     `json:"tax_amount" binding:"required" example:"5.00"`
	TotalRefundAmount     string                     `json:"total_refund_amount" binding:"required" example:"55.00"`
	RefundMethod          string                     `json:"refund_method" example:"cash"`
	RefundReference       string                     `json:"refund_reference,omitempty" example:"REF-001"`
	Lines                 []ProcessReturnLineRequest `json:"lines" binding:"required"`
}

type ProcessReturnLineRequest struct {
	ProductID        int32      `json:"product_id" binding:"required" example:"10"`
	ProductVariantID *int32     `json:"product_variant_id,omitempty" example:"2"`
	OriginalLineID   *uuid.UUID `json:"original_line_id,omitempty" example:"550e8400-e29b-41d4-a716-446655440000"`
	Quantity         string     `json:"quantity" binding:"required" example:"1"`
	UnitPrice        string     `json:"unit_price" binding:"required" example:"50.00"`
	RefundAmount     string     `json:"refund_amount" binding:"required" example:"50.00"`
	ReturnToStock    bool       `json:"return_to_stock" example:"true"`
	SerialNumber     *string    `json:"serial_number,omitempty"`
	BatchNumber      *string    `json:"batch_number,omitempty"`
	Condition        string     `json:"condition,omitempty" example:"resalable"`
}

// =====================================================
// Product Barcode Module
// =====================================================

type CreateProductBarcodeRequest struct {
	ProductID        int32                  `json:"product_id" binding:"required" example:"1"`
	ProductVariantID *int32                 `json:"product_variant_id,omitempty" example:"1"`
	UOMID            *int32                 `json:"uom_id,omitempty" example:"5"`
	Barcode          string                 `json:"barcode" binding:"required" example:"1234567890123"`
	BarcodeType      *string                `json:"barcode_type,omitempty" example:"EAN13"`
	IsPrimary        *bool                  `json:"is_primary,omitempty" example:"true"`
	Metadata         map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

type UpdateProductBarcodeRequest struct {
	UOMID       *int32                 `json:"uom_id,omitempty" example:"5"`
	BarcodeType *string                `json:"barcode_type,omitempty" example:"UPC"`
	IsPrimary   *bool                  `json:"is_primary,omitempty" example:"false"`
	Metadata    map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

type SetPrimaryBarcodeRequest struct {
	BarcodeID int32 `json:"barcode_id" binding:"required" example:"1"`
}

// =====================================================
// Brand Module
// =====================================================

// CreateBrandRequest represents request body for creating a brand
type CreateBrandRequest struct {
	Name     string                 `json:"name" binding:"required" example:"Nike"`
	Code     string                 `json:"code" binding:"required" example:"NIKE"`
	IsActive bool                   `json:"is_active" example:"true"`
	Metadata map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// CreateBrandWithDefaultsRequest represents request body for creating a brand with defaults
type CreateBrandWithDefaultsRequest struct {
	Name string `json:"name" binding:"required" example:"Nike"`
	Code string `json:"code" binding:"required" example:"NIKE"`
}

// UpdateBrandRequest represents request body for updating a brand
type UpdateBrandRequest struct {
	Name     *string                `json:"name,omitempty" example:"Nike Updated"`
	Code     *string                `json:"code,omitempty" example:"NIKE_V2"`
	IsActive *bool                  `json:"is_active,omitempty" example:"true"`
	Metadata map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// UpdateBrandNameRequest represents request body for updating brand name
type UpdateBrandNameRequest struct {
	Name string `json:"name" binding:"required" example:"Nike Updated"`
}

// UpdateBrandCodeRequest represents request body for updating brand code
type UpdateBrandCodeRequest struct {
	Code string `json:"code" binding:"required" example:"NIKE_V2"`
}

// UpdateBrandMetadataRequest represents request body for updating brand metadata
type UpdateBrandMetadataRequest struct {
	Metadata map[string]interface{} `json:"metadata" binding:"required" swaggertype:"object"`
}

// BulkBrandIDsRequest represents request body for bulk brand operations
type BulkBrandIDsRequest struct {
	IDs []int32 `json:"ids" binding:"required" example:"1,2,3"`
}

// BrandResponse represents a brand in API responses
type BrandResponse struct {
	ID        int32           `json:"id" example:"1"`
	Name      string          `json:"name" example:"Nike"`
	Code      string          `json:"code" example:"NIKE"`
	IsActive  bool            `json:"is_active" example:"true"`
	Metadata  json.RawMessage `json:"metadata,omitempty" swaggertype:"object"`
	CreatedAt string          `json:"created_at" example:"2026-01-24T21:43:00Z"`
	UpdatedAt string          `json:"updated_at" example:"2026-01-24T21:43:00Z"`
}

// BrandWithProductCountResponse represents a brand with product count
type BrandWithProductCountResponse struct {
	ID           int32  `json:"id" example:"1"`
	Name         string `json:"name" example:"Nike"`
	Code         string `json:"code" example:"NIKE"`
	IsActive     bool   `json:"is_active" example:"true"`
	ProductCount int64  `json:"product_count" example:"150"`
	CreatedAt    string `json:"created_at" example:"2026-01-24T21:43:00Z"`
	UpdatedAt    string `json:"updated_at" example:"2026-01-24T21:43:00Z"`
}

// BrandWithStatsResponse represents a brand with statistics
type BrandWithStatsResponse struct {
	ID            int32  `json:"id" example:"1"`
	Name          string `json:"name" example:"Nike"`
	Code          string `json:"code" example:"NIKE"`
	IsActive      bool   `json:"is_active" example:"true"`
	ProductCount  int64  `json:"product_count" example:"150"`
	CategoryCount int64  `json:"category_count" example:"5"`
	CreatedAt     string `json:"created_at" example:"2026-01-24T21:43:00Z"`
	UpdatedAt     string `json:"updated_at" example:"2026-01-24T21:43:00Z"`
}

// CountResponse represents a count response
type CountResponse struct {
	Count int64 `json:"count" example:"100"`
}

// ExistsResponse represents an existence check response
type ExistsResponse struct {
	Exists bool `json:"exists" example:"true"`
}

// MetadataResponse represents a metadata response
type MetadataResponse struct {
	ID            int32  `json:"id" example:"1"`
	Name          string `json:"name" example:"Nike"`
	Code          string `json:"code" example:"NIKE"`
	MetadataValue string `json:"metadata_value" example:"{\"country\":\"USA\"}"`
}

// =====================================================
// Cashier Module
// =====================================================

// CreateCashierRequest represents request body for creating a cashier
type CreateCashierRequest struct {
	UserID        int32                  `json:"user_id" binding:"required" example:"10"`
	StoreID       int32                  `json:"store_id" binding:"required" example:"5"`
	CashierCode   string                 `json:"cashier_code" binding:"required" example:"CASH001"`
	DrawerLimit   *string                `json:"drawer_limit,omitempty" example:"1000.00"`
	DiscountLimit *string                `json:"discount_limit,omitempty" example:"50.00"`
	IsActive      bool                   `json:"is_active" example:"true"`
	Metadata      map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// CreateCashierWithDefaultsRequest represents request body for creating a cashier with defaults
type CreateCashierWithDefaultsRequest struct {
	UserID      int32  `json:"user_id" binding:"required" example:"10"`
	StoreID     int32  `json:"store_id" binding:"required" example:"5"`
	CashierCode string `json:"cashier_code" binding:"required" example:"CASH001"`
}

// UpdateCashierRequest represents request body for updating a cashier
type UpdateCashierRequest struct {
	UserID        *int32                 `json:"user_id,omitempty" example:"10"`
	StoreID       *int32                 `json:"store_id,omitempty" example:"5"`
	CashierCode   *string                `json:"cashier_code,omitempty" example:"CASH002"`
	DrawerLimit   *string                `json:"drawer_limit,omitempty" example:"1500.00"`
	DiscountLimit *string                `json:"discount_limit,omitempty" example:"75.00"`
	IsActive      *bool                  `json:"is_active,omitempty" example:"true"`
	Metadata      map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// UpdateCashierLimitsRequest represents request body for updating cashier limits
type UpdateCashierLimitsRequest struct {
	DrawerLimit   string `json:"drawer_limit" binding:"required" example:"1000.00"`
	DiscountLimit string `json:"discount_limit" binding:"required" example:"50.00"`
}

// UpdateCashierDrawerLimitRequest represents request body for updating drawer limit
type UpdateCashierDrawerLimitRequest struct {
	DrawerLimit string `json:"drawer_limit" binding:"required" example:"1000.00"`
}

// UpdateCashierDiscountLimitRequest represents request body for updating discount limit
type UpdateCashierDiscountLimitRequest struct {
	DiscountLimit string `json:"discount_limit" binding:"required" example:"50.00"`
}

// UpdateCashierMetadataRequest represents request body for updating cashier metadata
type UpdateCashierMetadataRequest struct {
	Metadata map[string]interface{} `json:"metadata" binding:"required" swaggertype:"object"`
}

// CashierResponse represents a cashier in API responses
type CashierResponse struct {
	ID            int32           `json:"id" example:"1"`
	UserID        int32           `json:"user_id" example:"10"`
	StoreID       int32           `json:"store_id" example:"5"`
	CashierCode   string          `json:"cashier_code" example:"CASH001"`
	DrawerLimit   string          `json:"drawer_limit,omitempty" example:"1000.00"`
	DiscountLimit string          `json:"discount_limit,omitempty" example:"50.00"`
	IsActive      bool            `json:"is_active" example:"true"`
	Metadata      json.RawMessage `json:"metadata,omitempty" swaggertype:"object"`
	CreatedAt     string          `json:"created_at" example:"2026-01-24T21:43:00Z"`
}

// CashierWithLimitsResponse represents a cashier with limits and user details
type CashierWithLimitsResponse struct {
	ID            int32  `json:"id" example:"1"`
	CashierCode   string `json:"cashier_code" example:"CASH001"`
	DrawerLimit   string `json:"drawer_limit,omitempty" example:"1000.00"`
	DiscountLimit string `json:"discount_limit,omitempty" example:"50.00"`
	IsActive      bool   `json:"is_active" example:"true"`
	FirstName     string `json:"first_name" example:"John"`
	LastName      string `json:"last_name" example:"Doe"`
	Email         string `json:"email" example:"john.doe@example.com"`
	StoreName     string `json:"store_name" example:"Main Store"`
}

// CashierWithSessionsResponse represents a cashier with session information
type CashierWithSessionsResponse struct {
	ID             int32  `json:"id" example:"1"`
	CashierCode    string `json:"cashier_code" example:"CASH001"`
	FullName       string `json:"full_name" example:"John Doe"`
	DiscountLimit  string `json:"discount_limit,omitempty" example:"50.00"`
	DrawerLimit    string `json:"drawer_limit,omitempty" example:"1000.00"`
	ActiveSessions int64  `json:"active_sessions" example:"1"`
}

type CreateProductVariantRequest struct {
	ProductID         int32                  `json:"product_id" binding:"required"`
	VariantSku        string                 `json:"variant_sku" binding:"required"`
	VariantName       string                 `json:"variant_name" binding:"required"`
	VariantAttributes map[string]interface{} `json:"variant_attributes"` // optional JSON object
	IsActive          *bool                  `json:"is_active"`          // optional, default true
	Metadata          map[string]interface{} `json:"metadata"`           // optional JSON metadata
}

type BulkProductVariantRequest struct {
	ProductID int32                       `json:"product_id" binding:"required"`
	Variants  []BulkProductVariantPayload `json:"variants" binding:"required"`
}

type BulkProductVariantPayload struct {
	VariantSku        string                 `json:"variant_sku" binding:"required"`
	VariantName       string                 `json:"variant_name" binding:"required"`
	VariantAttributes map[string]interface{} `json:"variant_attributes"`
	IsActive          *bool                  `json:"is_active"`
}

type ToggleProductVariantActiveRequest struct {
	IsActive *bool `json:"is_active" binding:"required"`
}
type SearchProductVariantsParams struct {
	VariantSku string `json:"variant_sku"`
	Limit      int32  `json:"limit"`
}

// =====================================================
// Promotions / Coupons Module
// =====================================================

// CreatePromotionRequest represents request body for creating a promotion.
type CreatePromotionRequest struct {
	OrganizationID    int32                  `json:"organization_id" binding:"required" example:"1"`
	Code              string                 `json:"code" binding:"required" example:"PROMO-SUMMER20"`
	Name              string                 `json:"name" binding:"required" example:"Summer Sale 20%"`
	Description       *string                `json:"description,omitempty" example:"20% off all summer items"`
	PromotionType     string                 `json:"promotion_type" binding:"required" example:"percentage_discount"`
	ActionMetadata    map[string]interface{} `json:"action_metadata,omitempty" swaggertype:"object"`
	ValidFrom         *string                `json:"valid_from,omitempty" example:"2026-06-01T00:00:00Z"`
	ValidTo           *string                `json:"valid_to,omitempty" example:"2026-08-31T23:59:59Z"`
	ScheduleJson      map[string]interface{} `json:"schedule_json,omitempty" swaggertype:"object"`
	AppliesTo         *string                `json:"applies_to,omitempty" example:"all"`
	TargetProductIds    []int32                `json:"target_product_ids,omitempty"`
	TargetCategoryIds   []int32                `json:"target_category_ids,omitempty"`
	TargetCustomerTypes []string               `json:"target_customer_types,omitempty"`
	TargetCustomerTiers []string               `json:"target_customer_tiers,omitempty"`
	MinOrderAmount      *string                `json:"min_order_amount,omitempty" example:"500.00"`
	MinQuantity         *string                `json:"min_quantity,omitempty" example:"2"`
	CouponCode          *string                `json:"coupon_code,omitempty" example:"SUMMER20"`
	UsageLimit          *int32                 `json:"usage_limit,omitempty" example:"100"`
	UsagePerCustomer    *int32                 `json:"usage_per_customer,omitempty" example:"2"`
	DiscountValue       *string                `json:"discount_value,omitempty" example:"20.00"`
	IsStackable         *bool                  `json:"is_stackable,omitempty" example:"false"`
	IsActive            *bool                  `json:"is_active,omitempty" example:"true"`
	StoreIds            []int32                `json:"store_ids,omitempty"`
	CreatedBy           *int32                 `json:"created_by,omitempty" example:"1"`
	Metadata            map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// UpdatePromotionRequest represents request body for updating a promotion.
type UpdatePromotionRequest struct {
	Name              *string                `json:"name,omitempty" example:"Summer Sale 25%"`
	Description       *string                `json:"description,omitempty" example:"Updated description"`
	ActionMetadata    map[string]interface{} `json:"action_metadata,omitempty" swaggertype:"object"`
	ValidFrom         *string                `json:"valid_from,omitempty" example:"2026-06-01T00:00:00Z"`
	ValidTo           *string                `json:"valid_to,omitempty" example:"2026-09-30T23:59:59Z"`
	ScheduleJson      map[string]interface{} `json:"schedule_json,omitempty" swaggertype:"object"`
	AppliesTo         *string                `json:"applies_to,omitempty" example:"product"`
	TargetProductIds  []int32                `json:"target_product_ids,omitempty"`
	TargetCategoryIds []int32                `json:"target_category_ids,omitempty"`
	TargetCustomerTypes []string             `json:"target_customer_types,omitempty"`
	TargetCustomerTiers []string             `json:"target_customer_tiers,omitempty"`
	MinOrderAmount    *string                `json:"min_order_amount,omitempty" example:"500.00"`
	MinQuantity       *string                `json:"min_quantity,omitempty" example:"2"`
	CouponCode        *string                `json:"coupon_code,omitempty" example:"SUMMER25"`
	UsageLimit        *int32                 `json:"usage_limit,omitempty" example:"200"`
	UsagePerCustomer  *int32                 `json:"usage_per_customer,omitempty" example:"2"`
	DiscountValue     *string                `json:"discount_value,omitempty" example:"25.00"`
	IsStackable       *bool                  `json:"is_stackable,omitempty"`
	StoreIds          []int32                `json:"store_ids,omitempty"`
	Metadata          map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// CreateRestaurantPromotionRequest represents request body for creating a restaurant promotion.
type CreateRestaurantPromotionRequest struct {
	StoreID               int32                  `json:"store_id" binding:"required" example:"6"`
	Code                  string                 `json:"code" binding:"required" example:"RESTAURANT-PROMO-01"`
	Name                  string                 `json:"name" binding:"required" example:"Weekend Pizza Special"`
	Description           *string                `json:"description,omitempty" example:"Special discount on selected pizza menu items"`
	PromotionType         string                 `json:"promotion_type" binding:"required" example:"percentage_discount"`
	ActionMetadata        map[string]interface{} `json:"action_metadata,omitempty" swaggertype:"object"`
	ValidFrom             *string                `json:"valid_from,omitempty" example:"2026-06-01T00:00:00Z"`
	ValidTo               *string                `json:"valid_to,omitempty" example:"2026-08-31T23:59:59Z"`
	ScheduleJson          map[string]interface{} `json:"schedule_json,omitempty" swaggertype:"object"`
	AppliesTo             *string                `json:"applies_to,omitempty" example:"menu_item"`
	TargetMenuItemIds     []int32                `json:"target_menu_item_ids,omitempty"`
	TargetMenuCategoryIds []int32                `json:"target_menu_category_ids,omitempty"`
	TargetCustomerTypes   []string               `json:"target_customer_types,omitempty"`
	TargetCustomerTiers   []string               `json:"target_customer_tiers,omitempty"`
	MinOrderAmount        *string                `json:"min_order_amount,omitempty" example:"50.00"`
	MinQuantity           *string                `json:"min_quantity,omitempty" example:"1"`
	CouponCode            *string                `json:"coupon_code,omitempty" example:"PIZZA20"`
	UsageLimit            *int32                 `json:"usage_limit,omitempty" example:"100"`
	UsagePerCustomer      *int32                 `json:"usage_per_customer,omitempty" example:"2"`
	DiscountValue         *string                `json:"discount_value,omitempty" example:"20.00"`
	IsStackable           *bool                  `json:"is_stackable,omitempty" example:"false"`
	IsActive              *bool                  `json:"is_active,omitempty" example:"true"`
	CreatedBy             *int32                 `json:"created_by,omitempty" example:"1"`
	Metadata              map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// UpdateRestaurantPromotionRequest represents request body for updating a restaurant promotion.
type UpdateRestaurantPromotionRequest struct {
	Name                  *string                `json:"name,omitempty" example:"Updated Pizza Special"`
	Description           *string                `json:"description,omitempty" example:"Updated description"`
	ActionMetadata        map[string]interface{} `json:"action_metadata,omitempty" swaggertype:"object"`
	ValidFrom             *string                `json:"valid_from,omitempty" example:"2026-06-01T00:00:00Z"`
	ValidTo               *string                `json:"valid_to,omitempty" example:"2026-09-30T23:59:59Z"`
	ScheduleJson          map[string]interface{} `json:"schedule_json,omitempty" swaggertype:"object"`
	AppliesTo             *string                `json:"applies_to,omitempty" example:"menu_item"`
	TargetMenuItemIds     []int32                `json:"target_menu_item_ids,omitempty"`
	TargetMenuCategoryIds []int32                `json:"target_menu_category_ids,omitempty"`
	TargetCustomerTypes   []string               `json:"target_customer_types,omitempty"`
	TargetCustomerTiers   []string               `json:"target_customer_tiers,omitempty"`
	MinOrderAmount        *string                `json:"min_order_amount,omitempty" example:"50.00"`
	MinQuantity           *string                `json:"min_quantity,omitempty" example:"1"`
	CouponCode            *string                `json:"coupon_code,omitempty" example:"PIZZA25"`
	UsageLimit            *int32                 `json:"usage_limit,omitempty" example:"200"`
	UsagePerCustomer      *int32                 `json:"usage_per_customer,omitempty" example:"2"`
	DiscountValue         *string                `json:"discount_value,omitempty" example:"25.00"`
	IsStackable           *bool                  `json:"is_stackable,omitempty"`
	IsActive              *bool                  `json:"is_active,omitempty"`
	Metadata              map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// UpdatePromotionStatusRequest represents the request to toggle a promotion active state.
type UpdatePromotionStatusRequest struct {
	IsActive *bool `json:"is_active" binding:"required" example:"true"`
}

// PromotionCouponRequest represents the request to apply or validate a coupon code
// against a cart via the promotions module.
type PromotionCouponRequest struct {
	CartID         string `json:"cart_id" binding:"required" example:"550e8400-e29b-41d4-a716-446655440000"`
	CouponCode     string `json:"coupon_code" binding:"required" example:"SUMMER20"`
	OrganizationID int32  `json:"organization_id" binding:"required" example:"1"`
}

// PromotionResponse represents a promotion in API responses.
type PromotionResponse struct {
	ID                int32                  `json:"id" example:"1"`
	OrganizationID    int32                  `json:"organization_id" example:"1"`
	Code              string                 `json:"code" example:"PROMO-SUMMER20"`
	Name              string                 `json:"name" example:"Summer Sale 20%"`
	Description       string                 `json:"description,omitempty" example:"20% off all summer items"`
	PromotionType     string                 `json:"promotion_type" example:"percentage_discount"`
	ActionMetadata    map[string]interface{} `json:"action_metadata,omitempty" swaggertype:"object"`
	ValidFrom         string                 `json:"valid_from,omitempty" example:"2026-06-01T00:00:00Z"`
	ValidTo           string                 `json:"valid_to,omitempty" example:"2026-08-31T23:59:59Z"`
	AppliesTo         string                 `json:"applies_to,omitempty" example:"all"`
	TargetProductIds  []int32                `json:"target_product_ids,omitempty"`
	TargetCategoryIds []int32                `json:"target_category_ids,omitempty"`
	MinOrderAmount    string                 `json:"min_order_amount,omitempty" example:"500.00"`
	MinQuantity       string                 `json:"min_quantity,omitempty" example:"2"`
	CouponCode        string                 `json:"coupon_code,omitempty" example:"SUMMER20"`
	UsageLimit        int32                  `json:"usage_limit,omitempty" example:"100"`
	UsageCount        int32                  `json:"usage_count" example:"5"`
	DiscountValue     string                 `json:"discount_value,omitempty" example:"20.00"`
	IsStackable       bool                   `json:"is_stackable" example:"false"`
	IsActive          bool                   `json:"is_active" example:"true"`
	CreatedAt         string                 `json:"created_at" example:"2026-01-24T21:43:00Z"`
	UpdatedAt         string                 `json:"updated_at" example:"2026-01-24T21:43:00Z"`
}

// ── Loyalty Rules DTOs ────────────────────────────────────────────────────────

// CreateLoyaltyRuleRequest represents the request body for creating a loyalty rule
type CreateLoyaltyRuleRequest struct {
	OrganizationID       int32                  `json:"organization_id" binding:"required" example:"1"`
	RuleName             string                 `json:"rule_name" binding:"required" example:"Standard Loyalty"`
	PointsEarningRate    *string                `json:"points_earning_rate,omitempty" example:"1.0000"`
	PointsRedemptionRate *string                `json:"points_redemption_rate,omitempty" example:"0.01"`
	MinPointsToRedeem    *string                `json:"min_points_to_redeem,omitempty" example:"100.00"`
	MaxPointsPerTxn      *string                `json:"max_points_per_txn,omitempty" example:"500.00"`
	MaxRedemptionPercent *string                `json:"max_redemption_percent,omitempty" example:"20.00"`
	EligibleProductTypes []string               `json:"eligible_product_types,omitempty" example:"[\"all\"]"`
	ExpiryDays           *int32                 `json:"expiry_days,omitempty" example:"365"`
	IsActive             *bool                  `json:"is_active,omitempty" example:"true"`
	ValidFrom            *string                `json:"valid_from,omitempty" example:"2026-01-01"`
	ValidTo              *string                `json:"valid_to,omitempty" example:"2026-12-31"`
	Metadata             map[string]interface{} `json:"metadata,omitempty"`
}

// UpdateLoyaltyRuleRequest represents the request body for updating a loyalty rule
type UpdateLoyaltyRuleRequest struct {
	RuleName             string                 `json:"rule_name,omitempty" example:"Premium Loyalty"`
	PointsEarningRate    *string                `json:"points_earning_rate,omitempty" example:"1.5000"`
	PointsRedemptionRate *string                `json:"points_redemption_rate,omitempty" example:"0.02"`
	MinPointsToRedeem    *string                `json:"min_points_to_redeem,omitempty" example:"50.00"`
	MaxPointsPerTxn      *string                `json:"max_points_per_txn,omitempty" example:"1000.00"`
	MaxRedemptionPercent *string                `json:"max_redemption_percent,omitempty" example:"30.00"`
	IsActive             *bool                  `json:"is_active,omitempty" example:"true"`
	ValidFrom            *string                `json:"valid_from,omitempty" example:"2026-01-01"`
	ValidTo              *string                `json:"valid_to,omitempty" example:"2026-12-31"`
	Metadata             map[string]interface{} `json:"metadata,omitempty"`
}

// ToggleLoyaltyRuleActiveRequest represents the request to toggle a loyalty rule active state
type ToggleLoyaltyRuleActiveRequest struct {
	IsActive *bool `json:"is_active" binding:"required" example:"true"`
}

// LoyaltyRuleResponse represents a loyalty redemption rule in API responses
type LoyaltyRuleResponse struct {
	ID                   int32    `json:"id" example:"1"`
	OrganizationID       int32    `json:"organization_id" example:"1"`
	RuleName             string   `json:"rule_name" example:"Standard Loyalty"`
	PointsEarningRate    string   `json:"points_earning_rate" example:"1.0000"`
	PointsRedemptionRate string   `json:"points_redemption_rate" example:"0.01"`
	MinPointsToRedeem    string   `json:"min_points_to_redeem" example:"100.00"`
	MaxPointsPerTxn      string   `json:"max_points_per_txn,omitempty" example:"500.00"`
	MaxRedemptionPercent string   `json:"max_redemption_percent,omitempty" example:"20.00"`
	EligibleProductTypes []string `json:"eligible_product_types" example:"[\"all\"]"`
	ExpiryDays           int32    `json:"expiry_days,omitempty" example:"365"`
	IsActive             bool     `json:"is_active" example:"true"`
	ValidFrom            string   `json:"valid_from,omitempty" example:"2026-01-01"`
	ValidTo              string   `json:"valid_to,omitempty" example:"2026-12-31"`
	CreatedAt            string   `json:"created_at" example:"2026-01-24T21:43:00Z"`
	UpdatedAt            string   `json:"updated_at" example:"2026-01-24T21:43:00Z"`
}

// AdjustLoyaltyPointsRequest represents the request to add or deduct loyalty points
type AdjustLoyaltyPointsRequest struct {
	// Points to adjust. Use a negative value to redeem/deduct points from the customer.
	Points string `json:"points" binding:"required" example:"-50.00"`
}

// CustomerLoyaltyBalanceResponse is a lightweight loyalty balance response for POS
type CustomerLoyaltyBalanceResponse struct {
	ID            int32  `json:"id" example:"1"`
	Name          string `json:"name" example:"John Doe"`
	LoyaltyPoints string `json:"loyalty_points" example:"250.00"`
}

// =====================================================
// Product Catalog Module
// =====================================================

// ProductVariantSummary is the variant shape embedded inside a catalog product row.
type ProductVariantSummary struct {
	ID                int32       `json:"id" example:"10"`
	VariantSku        string      `json:"variant_sku" example:"PROD-001-RED-S"`
	VariantName       string      `json:"variant_name" example:"Red Small"`
	VariantAttributes interface{} `json:"variant_attributes" swaggertype:"object"`
	IsActive          bool        `json:"is_active" example:"true"`
}

// StockByLocationSummary represents inventory stock for a product at a specific storage location.
type StockByLocationSummary struct {
	StockID             int32  `json:"stock_id" example:"1"`
	StoreID             int32  `json:"store_id" example:"1"`
	StorageLocationID   *int32 `json:"storage_location_id,omitempty" example:"3"`
	StorageLocationName string `json:"storage_location_name,omitempty" example:"Shelf A"`
	StorageLocationCode string `json:"storage_location_code,omitempty" example:"SHELF-A"`
	ProductVariantID    *int32 `json:"product_variant_id,omitempty" example:"10"`
	QuantityOnHand      string `json:"quantity_on_hand" example:"100.00"`
	QuantityAvailable   string `json:"quantity_available" example:"80.00"`
	QuantityAllocated   string `json:"quantity_allocated" example:"20.00"`
	QuantityOnOrder     string `json:"quantity_on_order" example:"0.00"`
	ReorderLevel        string `json:"reorder_level" example:"10.00"`
	ReorderQuantity     string `json:"reorder_quantity" example:"50.00"`
	MaxStockLevel       string `json:"max_stock_level" example:"200.00"`
}

// ListProductsWithVariantsResponse represents one row in the admin product catalog response.
type ListProductsWithVariantsResponse struct {
	ID           int32                    `json:"id" example:"1"`
	Sku          string                   `json:"sku" example:"PROD-001"`
	Name         string                   `json:"name" example:"T-Shirt"`
	Description  string                   `json:"description,omitempty" example:"A comfortable t-shirt"`
	IsActive     bool                     `json:"is_active" example:"true"`
	CategoryName string                   `json:"category_name,omitempty" example:"Clothing"`
	BrandName    string                   `json:"brand_name,omitempty" example:"Acme"`
	Variants     []ProductVariantSummary  `json:"variants"`
	Inventory    []StockByLocationSummary `json:"inventory"`
}
// =====================================================
// Product Category Module
// =====================================================

// CreateProductCategoryRequest represents request body for creating a product category.
type CreateProductCategoryRequest struct {
	ParentCategoryID *int32                 `json:"parent_category_id" example:"1"`
	Name             string                 `json:"name" binding:"required" example:"Electronics"`
	Code             string                 `json:"code" binding:"required" example:"ELEC"`
	Description      string                 `json:"description" example:"Electronic devices and gadgets"`
	CategoryLevel    int32                  `json:"category_level" example:"1"`
	IsActive         bool                   `json:"is_active" example:"true"`
	Metadata         map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// UpdateProductCategoryRequest represents request body for updating a product category.
type UpdateProductCategoryRequest struct {
	ParentCategoryID *int32                 `json:"parent_category_id" example:"1"`
	Name             *string                `json:"name,omitempty" example:"Electronics Updated"`
	Description      *string                `json:"description,omitempty" example:"Updated description"`
	CategoryLevel    *int32                 `json:"category_level,omitempty" example:"2"`
	IsActive         *bool                  `json:"is_active,omitempty" example:"true"`
	Metadata         map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// ProductCategoryResponse represents a product category in API responses.
type ProductCategoryResponse struct {
	ID               int32           `json:"id" example:"1"`
	ParentCategoryID *int32          `json:"parent_category_id,omitempty" example:"1"`
	Name             string          `json:"name" example:"Electronics"`
	Code             string          `json:"code" example:"ELEC"`
	Description      string          `json:"description,omitempty" example:"Electronic devices and gadgets"`
	CategoryLevel    int32           `json:"category_level" example:"1"`
	IsActive         bool            `json:"is_active" example:"true"`
	Metadata         json.RawMessage `json:"metadata,omitempty" swaggertype:"object"`
	CreatedAt        string          `json:"created_at" example:"2026-01-24T21:43:00Z"`
	UpdatedAt        string          `json:"updated_at" example:"2026-01-24T21:43:00Z"`
}

// CategoryHierarchyResponse represents a product category in a hierarchy tree.
type CategoryHierarchyResponse struct {
	ID               int32           `json:"id" example:"1"`
	ParentCategoryID *int32          `json:"parent_category_id,omitempty" example:"1"`
	Name             string          `json:"name" example:"Electronics"`
	Code             string          `json:"code" example:"ELEC"`
	Description      string          `json:"description,omitempty" example:"Electronic devices and gadgets"`
	CategoryLevel    int32           `json:"category_level" example:"1"`
	IsActive         bool            `json:"is_active" example:"true"`
	Metadata         json.RawMessage `json:"metadata,omitempty" swaggertype:"object"`
	Level            int32           `json:"level" example:"1"`
	Path             interface{}     `json:"path"`
	FullPath         string          `json:"full_path" example:"Electronics > Smartphones"`
}

// =====================================================
// Business Partner Module
// =====================================================

type CreatePartnerAddressDTO struct {
	PartnerID   int32   `json:"partner_id,omitempty" example:"1"`
	AddressName string  `json:"address_name" binding:"required" example:"Headquarters"`
	AddressType string  `json:"address_type" binding:"required" example:"both"` // bill_to, ship_to, both
	Street      *string `json:"street,omitempty" example:"123 Main St"`
	City        *string `json:"city,omitempty" example:"Riyadh"`
	State       *string `json:"state,omitempty" example:"Riyadh Province"`
	ZipCode     *string `json:"zip_code,omitempty" example:"12345"`
	CountryCode *string `json:"country_code,omitempty" example:"SA"`
	IsDefault   bool    `json:"is_default" example:"true"`
}

type UpdatePartnerAddressRequest struct {
	AddressName *string `json:"address_name,omitempty" example:"Headquarters Updated"`
	AddressType *string `json:"address_type,omitempty" example:"both"` // bill_to, ship_to, both
	Street      *string `json:"street,omitempty" example:"123 Main St"`
	City        *string `json:"city,omitempty" example:"Riyadh"`
	State       *string `json:"state,omitempty" example:"Riyadh Province"`
	ZipCode     *string `json:"zip_code,omitempty" example:"12345"`
	CountryCode *string `json:"country_code,omitempty" example:"SA"`
	IsDefault   *bool   `json:"is_default,omitempty" example:"true"`
}

type CreatePartnerContactDTO struct {
	PartnerID int32   `json:"partner_id,omitempty" example:"1"`
	FirstName string  `json:"first_name" binding:"required" example:"John"`
	LastName  *string `json:"last_name,omitempty" example:"Doe"`
	Email     *string `json:"email,omitempty" example:"john.doe@example.com"`
	Phone     *string `json:"phone,omitempty" example:"+966500000000"`
	Position  *string `json:"position,omitempty" example:"Purchasing Manager"`
	IsPrimary bool    `json:"is_primary" example:"true"`
}

type UpdatePartnerContactRequest struct {
	FirstName *string `json:"first_name,omitempty" example:"John"`
	LastName  *string `json:"last_name,omitempty" example:"Doe"`
	Email     *string `json:"email,omitempty" example:"john.doe@example.com"`
	Phone     *string `json:"phone,omitempty" example:"+966500000000"`
	Position  *string `json:"position,omitempty" example:"Purchasing Manager"`
	IsPrimary *bool   `json:"is_primary,omitempty" example:"true"`
}

type CreateBusinessPartnerRequest struct {
	OrganizationID int32                     `json:"organization_id" binding:"required" example:"1"`
	Code           string                    `json:"code" binding:"required" example:"BP001"`
	Name           string                    `json:"name" binding:"required" example:"Supplier Co"`
	PartnerRole    string                    `json:"partner_role" binding:"required" example:"supplier"` // supplier, vendor, special_customer, corporate_group
	TaxID          *string                   `json:"tax_id,omitempty" example:"1234567890"`
	CurrencyCode   *string                   `json:"currency_code,omitempty" example:"SAR"`
	CreditLimit    *string                   `json:"credit_limit,omitempty" example:"50000.00"`
	PaymentTermsID *int32                    `json:"payment_terms_id,omitempty" example:"1"`
	SalesRepUserID *int32                    `json:"sales_rep_user_id,omitempty" example:"2"`
	IsActive       bool                      `json:"is_active" example:"true"`
	Metadata       map[string]interface{}    `json:"metadata,omitempty" swaggertype:"object"`
	Addresses      []CreatePartnerAddressDTO `json:"addresses,omitempty"`
	Contacts       []CreatePartnerContactDTO `json:"contacts,omitempty"`
}

type UpdateBusinessPartnerRequest struct {
	Code           *string                `json:"code,omitempty" example:"BP001"`
	Name           *string                `json:"name,omitempty" example:"Supplier Co Updated"`
	PartnerRole    *string                `json:"partner_role,omitempty" example:"vendor"`
	TaxID          *string                `json:"tax_id,omitempty" example:"1234567890"`
	CurrencyCode   *string                `json:"currency_code,omitempty" example:"SAR"`
	CreditLimit    *string                `json:"credit_limit,omitempty" example:"60000.00"`
	PaymentTermsID *int32                 `json:"payment_terms_id,omitempty" example:"1"`
	SalesRepUserID *int32                 `json:"sales_rep_user_id,omitempty" example:"2"`
	IsActive       *bool                  `json:"is_active,omitempty" example:"true"`
	Metadata       map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

type ToggleBusinessPartnerActiveRequest struct {
	IsActive *bool `json:"is_active" binding:"required" example:"true"`
}

type PartnerAddressResponse struct {
	ID          int32  `json:"id" example:"1"`
	PartnerID   int32  `json:"partner_id" example:"1"`
	AddressName string `json:"address_name" example:"Headquarters"`
	AddressType string `json:"address_type" example:"both"`
	Street      string `json:"street,omitempty" example:"123 Main St"`
	City        string `json:"city,omitempty" example:"Riyadh"`
	State       string `json:"state,omitempty" example:"Riyadh Province"`
	ZipCode     string `json:"zip_code,omitempty" example:"12345"`
	CountryCode string `json:"country_code,omitempty" example:"SA"`
	IsDefault   bool   `json:"is_default" example:"true"`
}

type PartnerContactResponse struct {
	ID        int32  `json:"id" example:"1"`
	PartnerID int32  `json:"partner_id" example:"1"`
	FirstName string `json:"first_name" example:"John"`
	LastName  string `json:"last_name,omitempty" example:"Doe"`
	Email     string `json:"email,omitempty" example:"john.doe@example.com"`
	Phone     string `json:"phone,omitempty" example:"+966500000000"`
	Position  string `json:"position,omitempty" example:"Purchasing Manager"`
	IsPrimary bool   `json:"is_primary" example:"true"`
}

type BusinessPartnerResponse struct {
	ID                 int32                    `json:"id" example:"1"`
	OrganizationID     int32                    `json:"organization_id" example:"1"`
	Code               string                   `json:"code" example:"BP001"`
	Name               string                   `json:"name" example:"Supplier Co"`
	PartnerRole        string                   `json:"partner_role" example:"supplier"`
	TaxID              string                   `json:"tax_id,omitempty" example:"1234567890"`
	CurrencyCode       string                   `json:"currency_code,omitempty" example:"SAR"`
	CreditLimit        string                   `json:"credit_limit,omitempty" example:"50000.00"`
	OutstandingBalance string                   `json:"outstanding_balance,omitempty" example:"0.00"`
	PaymentTermsID     *int32                   `json:"payment_terms_id,omitempty" example:"1"`
	SalesRepUserID     *int32                   `json:"sales_rep_user_id,omitempty" example:"2"`
	IsActive           bool                     `json:"is_active" example:"true"`
	Metadata           json.RawMessage          `json:"metadata,omitempty" swaggertype:"object"`
	CreatedAt          string                   `json:"created_at" example:"2026-01-24T21:43:00Z"`
	UpdatedAt          string                   `json:"updated_at" example:"2026-01-24T21:43:00Z"`
	Addresses          []PartnerAddressResponse `json:"addresses,omitempty"`
	Contacts           []PartnerContactResponse `json:"contacts,omitempty"`
}

type CreateBPPriceContractRequest struct {
	OrganizationID     int32    `json:"organization_id" binding:"required" example:"1"`
	PartnerID          int32    `json:"partner_id" binding:"required" example:"1"`
	ProductID          *int32   `json:"product_id,omitempty" example:"10"`
	ProductVariantID   *int32   `json:"product_variant_id,omitempty" example:"5"`
	UomID              *int32   `json:"uom_id,omitempty" example:"2"`
	ContractPrice      float64  `json:"contract_price" example:"45.5000"`
	DiscountPercentage *float64 `json:"discount_percentage,omitempty" example:"5.00"`
	DiscountType       *string  `json:"discount_type,omitempty" example:"percentage"`
	DiscountAmount     *float64 `json:"discount_amount,omitempty" example:"5.00"`
	MinQuantity        *float64 `json:"min_quantity,omitempty" example:"10.000"`
	ContractType       *string  `json:"contract_type,omitempty" example:"ORDER_TOTAL"`
	MinOrderAmount     *float64 `json:"min_order_amount,omitempty" example:"5000.00"`
	ValidFrom          *string  `json:"valid_from,omitempty" example:"2026-01-01"`
	ValidTo            *string  `json:"valid_to,omitempty" example:"2026-12-31"`
	IsActive           *bool    `json:"is_active,omitempty" example:"true"`
	Notes              *string  `json:"notes,omitempty" example:"Special bulk purchasing agreement"`
}

type UpdateBPPriceContractRequest struct {
	ProductID          *int32   `json:"product_id,omitempty" example:"10"`
	UomID              *int32   `json:"uom_id,omitempty" example:"2"`
	ContractPrice      *float64 `json:"contract_price,omitempty" example:"42.0000"`
	DiscountPercentage *float64 `json:"discount_percentage,omitempty" example:"7.50"`
	DiscountType       *string  `json:"discount_type,omitempty" example:"fixed"`
	DiscountAmount     *float64 `json:"discount_amount,omitempty" example:"10.00"`
	MinQuantity        *float64 `json:"min_quantity,omitempty" example:"15.000"`
	ContractType       *string  `json:"contract_type,omitempty" example:"ORDER_TOTAL"`
	MinOrderAmount     *float64 `json:"min_order_amount,omitempty" example:"5000.00"`
	ValidFrom          *string  `json:"valid_from,omitempty" example:"2026-01-01"`
	ValidTo            *string  `json:"valid_to,omitempty" example:"2026-12-31"`
	IsActive           *bool    `json:"is_active,omitempty" example:"true"`
	Notes              *string  `json:"notes,omitempty" example:"Updated price for Q2"`
}

type ToggleBPPriceContractActiveRequest struct {
	IsActive *bool `json:"is_active" binding:"required" example:"true"`
}

type BPPriceContractResponse struct {
	ID                 int32   `json:"id" example:"1"`
	OrganizationID     int32   `json:"organization_id" example:"1"`
	PartnerID          int32   `json:"partner_id" example:"1"`
	ProductID          *int32  `json:"product_id,omitempty" example:"10"`
	ProductVariantID   *int32  `json:"product_variant_id,omitempty" example:"5"`
	ContractPrice      string  `json:"contract_price" example:"45.5000"`
	DiscountPercentage string  `json:"discount_percentage" example:"5.00"`
	DiscountType       *string `json:"discount_type,omitempty" example:"percentage"`
	DiscountAmount     *string `json:"discount_amount,omitempty" example:"5.00"`
	MinQuantity        string  `json:"min_quantity" example:"10.000"`
	ContractType       string  `json:"contract_type" example:"ITEM"`
	MinOrderAmount     string  `json:"min_order_amount" example:"0.00"`
	ValidFrom          *string `json:"valid_from,omitempty" example:"2026-01-01"`
	ValidTo            *string `json:"valid_to,omitempty" example:"2026-12-31"`
	IsActive           bool    `json:"is_active" example:"true"`
	Notes              *string `json:"notes,omitempty" example:"Special bulk purchasing agreement"`
	CreatedAt          string  `json:"created_at" example:"2026-01-24T21:43:00Z"`
	UpdatedAt          string  `json:"updated_at" example:"2026-01-24T21:43:00Z"`
	PartnerName        *string `json:"partner_name,omitempty" example:"Supplier Co"`
	PartnerCode        *string `json:"partner_code,omitempty" example:"SUP-001"`
	ProductName        *string `json:"product_name,omitempty" example:"Organic Milk 1L"`
	ProductSku         *string `json:"product_sku,omitempty" example:"MILK-001"`
	VariantName        *string `json:"variant_name,omitempty" example:"Whole Milk"`
	VariantSku         *string `json:"variant_sku,omitempty" example:"MILK-001-WHOLE"`
}

type CreateMenuModifierGroupRequest struct {
	StoreID         int32                  `json:"store_id" binding:"required" example:"1"`
	Name            string                 `json:"name" binding:"required" example:"Extra Sauce"`
	Code            string                 `json:"code" binding:"required" example:"EXTRA_SAUCE"`
	SelectionType   string                 `json:"selection_type" binding:"required" example:"optional"` // required, optional, multiple
	MinSelections   int32                  `json:"min_selections" example:"0"`
	MaxSelections   *int32                 `json:"max_selections,omitempty" example:"3"`
	IsActive        bool                   `json:"is_active" example:"true"`
	DisplayOrder    *int32                 `json:"display_order,omitempty" example:"1"`
	Metadata        map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

type UpdateMenuModifierGroupRequest struct {
	Name            *string                `json:"name,omitempty" example:"Extra Toppings"`
	Code            *string                `json:"code,omitempty" example:"EXTRA_TOPPING"`
	SelectionType   *string                `json:"selection_type,omitempty" example:"multiple"`
	MinSelections   *int32                 `json:"min_selections,omitempty" example:"1"`
	MaxSelections   *int32                 `json:"max_selections,omitempty" example:"5"`
	IsActive        *bool                  `json:"is_active,omitempty" example:"true"`
	DisplayOrder    *int32                 `json:"display_order,omitempty" example:"2"`
	Metadata        map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

type MenuModifierGroupResponse struct {
	ID            int32           `json:"id" example:"1"`
	StoreID       int32           `json:"store_id" example:"1"`
	Name          string          `json:"name" example:"Extra Toppings"`
	Code          string          `json:"code" example:"EXTRA_TOPPING"`
	SelectionType string          `json:"selection_type" example:"multiple"`
	MinSelections int32           `json:"min_selections" example:"1"`
	MaxSelections *int32          `json:"max_selections,omitempty" example:"5"`
	IsActive      bool            `json:"is_active" example:"true"`
	DisplayOrder  *int32          `json:"display_order,omitempty" example:"2"`
	Metadata      json.RawMessage `json:"metadata,omitempty" swaggertype:"object"`
	CreatedAt     string          `json:"created_at" example:"2026-08-21T09:00:00Z"`
	UpdatedAt     string          `json:"updated_at" example:"2026-08-21T09:00:00Z"`
}

// CreatePaymentTermRequest represents a request to create a payment term.
type CreatePaymentTermRequest struct {
	OrganizationID     int32    `json:"organization_id" binding:"required"`
	Code               string   `json:"code" binding:"required" example:"NET30"`
	Name               string   `json:"name" binding:"required" example:"Net 30 Days"`
	DueDays            int32    `json:"due_days" binding:"required" example:"30"`
	DiscountDays       *int32   `json:"discount_days,omitempty" example:"10"`
	DiscountPercentage *float64 `json:"discount_percentage,omitempty" example:"2.00"`
	LateFeePercentage  *float64 `json:"late_fee_percentage,omitempty" example:"1.50"`
	IsActive           bool     `json:"is_active" example:"true"`
}

// UpdatePaymentTermRequest represents a request to update a payment term.
type UpdatePaymentTermRequest struct {
	Code               *string  `json:"code,omitempty" example:"NET30"`
	Name               *string  `json:"name,omitempty" example:"Net 30 Days"`
	DueDays            *int32   `json:"due_days,omitempty" example:"30"`
	DiscountDays       *int32   `json:"discount_days,omitempty" example:"10"`
	DiscountPercentage *float64 `json:"discount_percentage,omitempty" example:"2.00"`
	LateFeePercentage  *float64 `json:"late_fee_percentage,omitempty" example:"1.50"`
	IsActive           *bool    `json:"is_active,omitempty" example:"true"`
}

// PaymentTermResponse represents the API response body for a payment term.
type PaymentTermResponse struct {
	ID                 int32   `json:"id" example:"1"`
	OrganizationID     int32   `json:"organization_id" example:"1"`
	Code               string  `json:"code" example:"NET30"`
	Name               string  `json:"name" example:"Net 30 Days"`
	DueDays            int32   `json:"due_days" example:"30"`
	DiscountDays       *int32  `json:"discount_days,omitempty" example:"10"`
	DiscountPercentage *string `json:"discount_percentage,omitempty" example:"2.00"`
	LateFeePercentage  *string `json:"late_fee_percentage,omitempty" example:"1.50"`
	IsActive           bool    `json:"is_active" example:"true"`
	CreatedAt          string  `json:"created_at" example:"2026-08-21T09:00:00Z"`
}

// PurchaseOrderLineDTO represents a line item in a purchase order for Swagger docs.
type PurchaseOrderLineDTO struct {
	ProductID        int32                  `json:"product_id" example:"1"`
	ProductVariantID *int32                 `json:"product_variant_id,omitempty" example:"2"`
	Quantity         float64                `json:"quantity" example:"10.5"`
	UomID            *int32                 `json:"uom_id,omitempty" example:"1"`
	UnitPrice        float64                `json:"unit_price" example:"45.50"`
	DiscountAmount   *float64               `json:"discount_amount,omitempty" example:"5.00"`
	TaxAmount        *float64               `json:"tax_amount,omitempty" example:"6.075"`
	LineNumber       *int32                 `json:"line_number,omitempty" example:"1"`
	Metadata         map[string]interface{} `json:"metadata,omitempty"`
}

// CreatePurchaseOrderLineRequest represents payload to add a single line to a purchase order.
type CreatePurchaseOrderLineRequest struct {
	ProductID        int32                  `json:"product_id" binding:"required" example:"1"`
	ProductVariantID *int32                 `json:"product_variant_id,omitempty" example:"2"`
	Quantity         float64                `json:"quantity" binding:"required" example:"10.5"`
	UomID            *int32                 `json:"uom_id,omitempty" example:"1"`
	UnitPrice        float64                `json:"unit_price" binding:"required" example:"45.50"`
	DiscountAmount   *float64               `json:"discount_amount,omitempty" example:"5.00"`
	TaxAmount        *float64               `json:"tax_amount,omitempty" example:"6.075"`
	LineNumber       *int32                 `json:"line_number,omitempty" example:"1"`
	Metadata         map[string]interface{} `json:"metadata,omitempty"`
}

// UpdatePurchaseOrderLineRequest represents payload to update a single line in a purchase order.
type UpdatePurchaseOrderLineRequest struct {
	ProductID        int32                  `json:"product_id,omitempty" example:"1"`
	ProductVariantID *int32                 `json:"product_variant_id,omitempty" example:"2"`
	Quantity         float64                `json:"quantity,omitempty" example:"15.0"`
	UomID            *int32                 `json:"uom_id,omitempty" example:"1"`
	UnitPrice        float64                `json:"unit_price,omitempty" example:"45.50"`
	DiscountAmount   *float64               `json:"discount_amount,omitempty" example:"5.00"`
	TaxAmount        *float64               `json:"tax_amount,omitempty" example:"6.075"`
	LineNumber       *int32                 `json:"line_number,omitempty" example:"1"`
	Metadata         map[string]interface{} `json:"metadata,omitempty"`
}


// CreatePurchaseOrderRequest represents the request payload to create a purchase order.
type CreatePurchaseOrderRequest struct {
	OrganizationID       int32                  `json:"organization_id" binding:"required" example:"1"`
	PoNumber             *string                `json:"po_number,omitempty" example:"PO-20260908-0001"`
	SupplierID           int32                  `json:"supplier_id" binding:"required" example:"5"`
	StoreID              int32                  `json:"store_id" binding:"required" example:"1"`
	PoDate               *string                `json:"po_date,omitempty" example:"2026-09-08"`
	ExpectedDeliveryDate *string                `json:"expected_delivery_date,omitempty" example:"2026-09-15"`
	Status               *string                `json:"status,omitempty" example:"draft"`
	PriceListID          *int32                 `json:"price_list_id,omitempty" example:"1"`
	AppliedContractID    *int32                 `json:"applied_contract_id,omitempty" example:"2"`
	DiscountAmount       *float64               `json:"discount_amount,omitempty" example:"500.00"`
	BillDiscountAmount   *float64               `json:"bill_discount_amount,omitempty" example:"500.00"`
	CreatedBy            *int32                 `json:"created_by,omitempty" example:"1"`
	Metadata             map[string]interface{} `json:"metadata,omitempty"`
	Items                []PurchaseOrderLineDTO `json:"items" binding:"required"`
}

// UpdatePurchaseOrderRequest represents the request payload to update a draft purchase order.
type UpdatePurchaseOrderRequest struct {
	SupplierID           *int32                 `json:"supplier_id,omitempty" example:"5"`
	StoreID              *int32                 `json:"store_id,omitempty" example:"1"`
	PoDate               *string                `json:"po_date,omitempty" example:"2026-09-08"`
	ExpectedDeliveryDate *string                `json:"expected_delivery_date,omitempty" example:"2026-09-15"`
	PriceListID          *int32                 `json:"price_list_id,omitempty" example:"1"`
	AppliedContractID    *int32                 `json:"applied_contract_id,omitempty" example:"2"`
	DiscountAmount       *float64               `json:"discount_amount,omitempty" example:"500.00"`
	BillDiscountAmount   *float64               `json:"bill_discount_amount,omitempty" example:"500.00"`
	Metadata             map[string]interface{} `json:"metadata,omitempty"`
	Items                []PurchaseOrderLineDTO `json:"items,omitempty"`
}

// UpdatePurchaseOrderStatusRequest represents the request payload to update a purchase order status.
type UpdatePurchaseOrderStatusRequest struct {
	Status     string `json:"status" binding:"required" example:"approved"`
	ApprovedBy *int32 `json:"approved_by,omitempty" example:"1"`
}

// PurchaseOrderLineResponse represents a line item response in a purchase order.
type PurchaseOrderLineResponse struct {
	ID               int32           `json:"id" example:"1"`
	PurchaseOrderID  int32           `json:"purchase_order_id" example:"1"`
	ProductID        int32           `json:"product_id" example:"1"`
	ProductName      string          `json:"product_name" example:"Fresh Milk 1L"`
	ProductSKU       string          `json:"product_sku" example:"MILK-001"`
	ProductVariantID *int32          `json:"product_variant_id,omitempty" example:"2"`
	VariantName      *string         `json:"variant_name,omitempty" example:"Full Cream"`
	VariantSKU       *string         `json:"variant_sku,omitempty" example:"MILK-001-FC"`
	Quantity         string          `json:"quantity" example:"10.500"`
	UomID            *int32          `json:"uom_id,omitempty" example:"1"`
	UomName          *string         `json:"uom_name,omitempty" example:"Liter"`
	UnitPrice        string          `json:"unit_price" example:"45.5000"`
	DiscountAmount   string          `json:"discount_amount" example:"5.00"`
	TaxAmount        string          `json:"tax_amount" example:"6.08"`
	Subtotal         string          `json:"subtotal" example:"477.75"`
	LineTotal        string          `json:"line_total" example:"478.83"`
	ReceivedQuantity string          `json:"received_quantity" example:"0.000"`
	LineNumber       *int32          `json:"line_number,omitempty" example:"1"`
	Barcode          string          `json:"barcode,omitempty" example:"628100010001"`
	Metadata         json.RawMessage `json:"metadata,omitempty" swaggertype:"object"`
	CreatedAt        string          `json:"created_at" example:"2026-09-08T10:00:00Z"`
}

// PurchaseOrderResponse represents the full purchase order response.
type PurchaseOrderResponse struct {
	ID                               int32                       `json:"id" example:"1"`
	OrganizationID                   int32                       `json:"organization_id" example:"1"`
	PoNumber                         string                      `json:"po_number" example:"PO-20260908-0001"`
	SupplierID                       int32                       `json:"supplier_id" example:"5"`
	SupplierName                     *string                     `json:"supplier_name,omitempty" example:"Almarai Dairy Co."`
	SupplierCode                     *string                     `json:"supplier_code,omitempty" example:"SUPP001"`
	StoreID                          int32                       `json:"store_id" example:"1"`
	StoreName                        *string                     `json:"store_name,omitempty" example:"Main Supermarket Branch"`
	PoDate                           string                      `json:"po_date" example:"2026-09-08"`
	ExpectedDeliveryDate             *string                     `json:"expected_delivery_date,omitempty" example:"2026-09-15"`
	Status                           string                      `json:"status" example:"draft"`
	Subtotal                         string                      `json:"subtotal" example:"477.75"`
	DiscountAmount                   string                      `json:"discount_amount" example:"5.00"`
	BillDiscountAmount               *string                     `json:"bill_discount_amount,omitempty" example:"500.00"`
	TaxAmount                        string                      `json:"tax_amount" example:"6.08"`
	TotalAmount                      string                      `json:"total_amount" example:"478.83"`
	PriceListID                      *int32                      `json:"price_list_id,omitempty" example:"1"`
	AppliedContractID                *int32                      `json:"applied_contract_id,omitempty" example:"2"`
	AppliedContractType              *string                     `json:"applied_contract_type,omitempty" example:"ORDER_TOTAL"`
	AppliedContractMinOrderAmount   *string                     `json:"applied_contract_min_order_amount,omitempty" example:"5000.00"`
	AppliedContractDiscountPercentage *string                     `json:"applied_contract_discount_percentage,omitempty" example:"10.00"`
	AppliedContractDiscountAmount   *string                     `json:"applied_contract_discount_amount,omitempty" example:"0.00"`
	CreatedBy                        *int32                      `json:"created_by,omitempty" example:"1"`
	CreatedByName                    *string                     `json:"created_by_name,omitempty" example:"admin"`
	ApprovedBy                       *int32                      `json:"approved_by,omitempty" example:"1"`
	ApprovedByName                   *string                     `json:"approved_by_name,omitempty" example:"manager"`
	Metadata                         json.RawMessage             `json:"metadata,omitempty" swaggertype:"object"`
	CreatedAt                        string                      `json:"created_at" example:"2026-09-08T10:00:00Z"`
	UpdatedAt                        string                      `json:"updated_at" example:"2026-09-08T10:00:00Z"`
	Items                            []PurchaseOrderLineResponse `json:"items,omitempty"`
}

// PurchaseOrderSummaryResponse represents a purchase order summary in list responses.
type PurchaseOrderSummaryResponse struct {
	ID                   int32           `json:"id" example:"1"`
	OrganizationID       int32           `json:"organization_id" example:"1"`
	PoNumber             string          `json:"po_number" example:"PO-20260908-0001"`
	SupplierID           int32           `json:"supplier_id" example:"5"`
	SupplierName         *string         `json:"supplier_name,omitempty" example:"Almarai Dairy Co."`
	SupplierCode         *string         `json:"supplier_code,omitempty" example:"SUPP001"`
	StoreID              int32           `json:"store_id" example:"1"`
	StoreName            *string         `json:"store_name,omitempty" example:"Main Supermarket Branch"`
	PoDate               string          `json:"po_date" example:"2026-09-08"`
	ExpectedDeliveryDate *string         `json:"expected_delivery_date,omitempty" example:"2026-09-15"`
	Status               string          `json:"status" example:"draft"`
	Subtotal             string          `json:"subtotal" example:"477.75"`
	DiscountAmount       string          `json:"discount_amount" example:"5.00"`
	TaxAmount            string          `json:"tax_amount" example:"6.08"`
	TotalAmount          string          `json:"total_amount" example:"478.83"`
	PriceListID          *int32          `json:"price_list_id,omitempty" example:"1"`
	ItemCount            int64           `json:"item_count" example:"5"`
	TotalQuantity        string          `json:"total_quantity" example:"50.000"`
	CreatedAt            string          `json:"created_at" example:"2026-09-08T10:00:00Z"`
	UpdatedAt            string          `json:"updated_at" example:"2026-09-08T10:00:00Z"`
}

// PurchaseOrderListResponse represents paginated purchase orders list response.
type PurchaseOrderListResponse struct {
	Data       []PurchaseOrderSummaryResponse `json:"data"`
	TotalCount int64                          `json:"total_count" example:"25"`
	Page       int32                          `json:"page" example:"1"`
	Limit      int32                          `json:"limit" example:"20"`
	TotalPages int32                          `json:"total_pages" example:"2"`
}

// GRNItemDTO represents a line item in a goods receipt note for Swagger.
type GRNItemDTO struct {
	PurchaseOrderLineID *int32   `json:"purchase_order_line_id,omitempty" example:"1"`
	ProductID           int32    `json:"product_id" binding:"required" example:"1"`
	ProductVariantID    *int32   `json:"product_variant_id,omitempty" example:"2"`
	StorageLocationID   *int32   `json:"storage_location_id,omitempty" example:"1"`
	QuantityReceived    float64  `json:"quantity_received" binding:"required" example:"10.0"`
	QuantityRejected    *float64 `json:"quantity_rejected,omitempty" example:"0.0"`
	UomID               *int32   `json:"uom_id,omitempty" example:"1"`
	UnitCost            *float64 `json:"unit_cost,omitempty" example:"45.50"`
	BatchNumber         *string  `json:"batch_number,omitempty" example:"BATCH-2026-01"`
	ExpiryDate          *string  `json:"expiry_date,omitempty" example:"2027-01-01"`
	RejectionReason     *string  `json:"rejection_reason,omitempty"`
	Notes               *string  `json:"notes,omitempty"`
}

// CreateGRNRequest represents request body to create a Goods Receipt Note.
type CreateGRNRequest struct {
	OrganizationID     int32                  `json:"organization_id" binding:"required" example:"1"`
	GRNNumber          string                 `json:"grn_number" binding:"required" example:"GRN-20260908-0001"`
	PurchaseOrderID    *int32                 `json:"purchase_order_id,omitempty" example:"1"`
	SupplierID         int32                  `json:"supplier_id" binding:"required" example:"5"`
	StoreID            int32                  `json:"store_id" binding:"required" example:"1"`
	ReceivedBy         *int32                 `json:"received_by,omitempty" example:"1"`
	ReceiptDate        *string                `json:"receipt_date,omitempty" example:"2026-09-08"`
	DeliveryNoteNumber *string                `json:"delivery_note_number,omitempty" example:"DN-9988"`
	Notes              *string                `json:"notes,omitempty"`
	Metadata           map[string]interface{} `json:"metadata,omitempty"`
	Items              []GRNItemDTO           `json:"items" binding:"required"`
}

// UpdateGRNRequest represents request body to update a Goods Receipt Note.
type UpdateGRNRequest struct {
	PurchaseOrderID    *int32                 `json:"purchase_order_id,omitempty" example:"1"`
	SupplierID         *int32                 `json:"supplier_id,omitempty" example:"5"`
	StoreID            *int32                 `json:"store_id,omitempty" example:"1"`
	ReceivedBy         *int32                 `json:"received_by,omitempty" example:"1"`
	ReceiptDate        *string                `json:"receipt_date,omitempty" example:"2026-09-08"`
	DeliveryNoteNumber *string                `json:"delivery_note_number,omitempty" example:"DN-9988"`
	Notes              *string                `json:"notes,omitempty"`
	Metadata           map[string]interface{} `json:"metadata,omitempty"`
	Items              []GRNItemDTO           `json:"items,omitempty"`
}

// GRNItemResponse represents GRN item response.
type GRNItemResponse struct {
	ID                  int32   `json:"id" example:"1"`
	GRNID               int32   `json:"grn_id" example:"1"`
	PurchaseOrderLineID *int32  `json:"purchase_order_line_id,omitempty" example:"1"`
	ProductID           int32   `json:"product_id" example:"1"`
	ProductName         *string `json:"product_name,omitempty" example:"Fresh Milk 1L"`
	ProductSKU          *string `json:"product_sku,omitempty" example:"MILK-001"`
	ProductVariantID    *int32  `json:"product_variant_id,omitempty" example:"2"`
	StorageLocationID   *int32  `json:"storage_location_id,omitempty" example:"1"`
	QuantityReceived    string  `json:"quantity_received" example:"10.000"`
	QuantityRejected    string  `json:"quantity_rejected" example:"0.000"`
	UomID               *int32  `json:"uom_id,omitempty" example:"1"`
	UomName             *string `json:"uom_name,omitempty" example:"Liter"`
	UnitCost            *string `json:"unit_cost,omitempty" example:"45.5000"`
	BatchNumber         *string `json:"batch_number,omitempty" example:"BATCH-2026-01"`
	ExpiryDate          *string `json:"expiry_date,omitempty" example:"2027-01-01"`
	RejectionReason     *string `json:"rejection_reason,omitempty"`
	Notes               *string `json:"notes,omitempty"`
	CreatedAt           string  `json:"created_at" example:"2026-09-08T10:00:00Z"`
}

// GRNResponse represents Goods Receipt Note response.
type GRNResponse struct {
	ID                 int32             `json:"id" example:"1"`
	OrganizationID     int32             `json:"organization_id" example:"1"`
	GRNNumber          string            `json:"grn_number" example:"GRN-20260908-0001"`
	PurchaseOrderID    *int32            `json:"purchase_order_id,omitempty" example:"1"`
	PONumber           *string           `json:"po_number,omitempty" example:"PO-20260908-0001"`
	SupplierID         int32             `json:"supplier_id" example:"5"`
	SupplierName       *string           `json:"supplier_name,omitempty" example:"Almarai Dairy Co."`
	StoreID            int32             `json:"store_id" example:"1"`
	StoreName          *string           `json:"store_name,omitempty" example:"Main Supermarket Branch"`
	ReceivedBy         *int32            `json:"received_by,omitempty" example:"1"`
	ReceivedByName     *string           `json:"received_by_name,omitempty" example:"warehouse_manager"`
	ReceiptDate        string            `json:"receipt_date" example:"2026-09-08T10:00:00Z"`
	DeliveryNoteNumber *string           `json:"delivery_note_number,omitempty" example:"DN-9988"`
	Status             string            `json:"status" example:"posted"`
	Notes              *string           `json:"notes,omitempty"`
	Metadata           json.RawMessage   `json:"metadata,omitempty" swaggertype:"object"`
	CreatedAt          string            `json:"created_at" example:"2026-09-08T10:00:00Z"`
	UpdatedAt          string            `json:"updated_at" example:"2026-09-08T10:00:00Z"`
	Items              []GRNItemResponse `json:"items,omitempty"`
}

// GRNSummaryResponse represents Goods Receipt Note summary in list responses.
type GRNSummaryResponse struct {
	ID                    int32   `json:"id" example:"1"`
	OrganizationID        int32   `json:"organization_id" example:"1"`
	GRNNumber             string  `json:"grn_number" example:"GRN-20260908-0001"`
	PurchaseOrderID       *int32  `json:"purchase_order_id,omitempty" example:"1"`
	PONumber              *string `json:"po_number,omitempty" example:"PO-20260908-0001"`
	SupplierID            int32   `json:"supplier_id" example:"5"`
	SupplierName          *string `json:"supplier_name,omitempty" example:"Almarai Dairy Co."`
	SupplierCode          *string `json:"supplier_code,omitempty" example:"SUPP001"`
	StoreID               int32   `json:"store_id" example:"1"`
	StoreName             *string `json:"store_name,omitempty" example:"Main Supermarket Branch"`
	ReceivedBy            *int32  `json:"received_by,omitempty" example:"1"`
	ReceivedByName        *string `json:"received_by_name,omitempty" example:"warehouse_manager"`
	ReceiptDate           string  `json:"receipt_date" example:"2026-09-08T10:00:00Z"`
	DeliveryNoteNumber    *string `json:"delivery_note_number,omitempty" example:"DN-9988"`
	Status                string  `json:"status" example:"posted"`
	Notes                 *string `json:"notes,omitempty"`
	ItemCount             int64   `json:"item_count" example:"5"`
	TotalReceivedQuantity string  `json:"total_received_quantity" example:"50.000"`
	CreatedAt             string  `json:"created_at" example:"2026-09-08T10:00:00Z"`
	UpdatedAt             string  `json:"updated_at" example:"2026-09-08T10:00:00Z"`
}

// GRNListResponse represents paginated Goods Receipt Notes list response.
type GRNListResponse struct {
	Data       []GRNSummaryResponse `json:"data"`
	TotalCount int64                `json:"total_count" example:"25"`
	Page       int32                `json:"page" example:"1"`
	Limit      int32                `json:"limit" example:"20"`
	TotalPages int32                `json:"total_pages" example:"2"`
}

// TransferRequestItemDTO represents a line item in a transfer request.
type TransferRequestItemDTO struct {
	ProductID         int32   `json:"product_id" binding:"required" example:"1"`
	ProductVariantID  *int32  `json:"product_variant_id,omitempty" example:"2"`
	FromLocationID    *int32  `json:"from_location_id,omitempty" example:"1"`
	ToLocationID      *int32  `json:"to_location_id,omitempty" example:"2"`
	RequestedQuantity float64 `json:"requested_quantity" binding:"required" example:"5.0"`
	UomID             *int32  `json:"uom_id,omitempty" example:"1"`
	BatchNumber       *string `json:"batch_number,omitempty" example:"BATCH-01"`
	Notes             *string `json:"notes,omitempty"`
}

// CreateTransferRequestDTO represents the creation request for a transfer request.
type CreateTransferRequestDTO struct {
	OrganizationID       int32                    `json:"organization_id" binding:"required" example:"1"`
	TransferNumber       string                   `json:"transfer_number" binding:"required" example:"TR-20260908-0001"`
	FromStoreID          int32                    `json:"from_store_id" binding:"required" example:"1"`
	ToStoreID            int32                    `json:"to_store_id" binding:"required" example:"2"`
	IsStockReserved      bool                     `json:"is_stock_reserved,omitempty" example:"true"`
	RequestedBy          *int32                   `json:"requested_by,omitempty" example:"1"`
	RequestDate          *string                  `json:"request_date,omitempty" example:"2026-09-08"`
	ExpectedDeliveryDate *string                  `json:"expected_delivery_date,omitempty" example:"2026-09-12"`
	Notes                *string                  `json:"notes,omitempty"`
	Metadata             map[string]interface{}   `json:"metadata,omitempty"`
	Items                []TransferRequestItemDTO `json:"items" binding:"required"`
}

// TransferRequestItemResponse represents transfer request item output.
type TransferRequestItemResponse struct {
	ID                int32   `json:"id" example:"1"`
	TransferRequestID int32   `json:"transfer_request_id" example:"1"`
	ProductID         int32   `json:"product_id" example:"1"`
	ProductName       *string `json:"product_name,omitempty" example:"Fresh Milk 1L"`
	ProductSKU        *string `json:"product_sku,omitempty" example:"MILK-001"`
	ProductVariantID  *int32  `json:"product_variant_id,omitempty" example:"2"`
	FromLocationID    *int32  `json:"from_location_id,omitempty" example:"1"`
	ToLocationID      *int32  `json:"to_location_id,omitempty" example:"2"`
	RequestedQuantity string  `json:"requested_quantity" example:"5.000"`
	ApprovedQuantity  string  `json:"approved_quantity" example:"5.000"`
	ShippedQuantity   string  `json:"shipped_quantity" example:"0.000"`
	ReceivedQuantity  string  `json:"received_quantity" example:"0.000"`
	UomID             *int32  `json:"uom_id,omitempty" example:"1"`
	UomName           *string `json:"uom_name,omitempty" example:"Liter"`
	BatchNumber       *string `json:"batch_number,omitempty"`
	Notes             *string `json:"notes,omitempty"`
	CreatedAt         string  `json:"created_at" example:"2026-09-08T10:00:00Z"`
}

// TransferRequestResponse represents transfer request response.
type TransferRequestResponse struct {
	ID                   int32                         `json:"id" example:"1"`
	OrganizationID       int32                         `json:"organization_id" example:"1"`
	TransferNumber       string                        `json:"transfer_number" example:"TR-20260908-0001"`
	FromStoreID          int32                         `json:"from_store_id" example:"1"`
	FromStoreName        *string                       `json:"from_store_name,omitempty" example:"Central Warehouse"`
	ToStoreID            int32                         `json:"to_store_id" example:"2"`
	ToStoreName          *string                       `json:"to_store_name,omitempty" example:"Downtown Branch"`
	Status               string                        `json:"status" example:"draft"`
	IsStockReserved      bool                          `json:"is_stock_reserved" example:"true"`
	RequestedBy          *int32                        `json:"requested_by,omitempty" example:"1"`
	RequestedByName      *string                       `json:"requested_by_name,omitempty" example:"store_manager"`
	ApprovedBy           *int32                        `json:"approved_by,omitempty"`
	ApprovedByName       *string                       `json:"approved_by_name,omitempty"`
	ShippedBy            *int32                        `json:"shipped_by,omitempty"`
	ReceivedBy           *int32                        `json:"received_by,omitempty"`
	RequestDate          string                        `json:"request_date" example:"2026-09-08T10:00:00Z"`
	ExpectedDeliveryDate *string                       `json:"expected_delivery_date,omitempty" example:"2026-09-12"`
	ShippedAt            *string                       `json:"shipped_at,omitempty"`
	ReceivedAt           *string                       `json:"received_at,omitempty"`
	Notes                *string                       `json:"notes,omitempty"`
	Metadata             json.RawMessage               `json:"metadata,omitempty" swaggertype:"object"`
	CreatedAt            string                        `json:"created_at" example:"2026-09-08T10:00:00Z"`
	UpdatedAt            string                        `json:"updated_at" example:"2026-09-08T10:00:00Z"`
	Items                []TransferRequestItemResponse `json:"items"`
}

// M2MClientResponse represents the response body for an M2M client.
type M2MClientResponse struct {
	ClientID   string   `json:"client_id" example:"client_abc123"`
	ClientName string   `json:"client_name" example:"ERP Sync Service"`
	TenantID   string   `json:"tenant_id" example:"tenant_123"`
	Scopes     []string `json:"scopes" example:"read,write"`
	IsActive   bool     `json:"is_active" example:"true"`
	Token      string   `json:"token" example:"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."`
}

// PrintReceiptRequest represents the request payload to print a receipt.
type PrintReceiptRequest struct {
	OrgID   int32                  `json:"org_id" binding:"required" example:"1"`
	Printer map[string]interface{} `json:"printer"`
	Receipt map[string]interface{} `json:"receipt"`
}

// CreateStockMovementRequest represents request body for creating a stock movement.
type CreateStockMovementRequest struct {
	MovementType     string                 `json:"movement_type" binding:"required" example:"receipt"`
	ReferenceType    *string                `json:"reference_type,omitempty" example:"purchase_order"`
	ReferenceID      *string                `json:"reference_id,omitempty" example:"100"`
	ProductID        int32                  `json:"product_id" binding:"required" example:"1"`
	ProductVariantID *int32                 `json:"product_variant_id,omitempty" example:"2"`
	FromStoreID      *int32                 `json:"from_store_id,omitempty" example:"1"`
	ToStoreID        *int32                 `json:"to_store_id,omitempty" example:"2"`
	FromLocationID   *int32                 `json:"from_location_id,omitempty" example:"1"`
	ToLocationID     *int32                 `json:"to_location_id,omitempty" example:"2"`
	Quantity         string                 `json:"quantity" binding:"required" example:"10.5"`
	UomID            *int32                 `json:"uom_id,omitempty" example:"1"`
	BatchNumber      *string                `json:"batch_number,omitempty" example:"BATCH-2026-01"`
	SerialNumber     *string                `json:"serial_number,omitempty"`
	MovementDate     string                 `json:"movement_date" binding:"required" example:"2026-09-08T10:00:00Z"`
	PostedBy         *int32                 `json:"posted_by,omitempty" example:"1"`
	Status           *string                `json:"status,omitempty" example:"completed"`
	CostPerUnit      *string                `json:"cost_per_unit,omitempty" example:"45.50"`
	TotalValue       *string                `json:"total_value,omitempty" example:"477.75"`
	Metadata         map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// UpdateStockMovementStatusRequest represents request body for updating stock movement status.
type UpdateStockMovementStatusRequest struct {
	Status string `json:"status" binding:"required" example:"completed"`
}

// ApproveTransferRequestDTO represents approval request for a transfer request.
type ApproveTransferRequestDTO struct {
	ApprovedBy int32 `json:"approved_by" binding:"required" example:"1"`
}

// ShipTransferRequestDTO represents ship request for a transfer request.
type ShipTransferRequestDTO struct {
	ShippedBy int32 `json:"shipped_by" binding:"required" example:"1"`
}

// ReceiveTransferRequestDTO represents receive request for a transfer request.
type ReceiveTransferRequestDTO struct {
	ReceivedBy int32 `json:"received_by" binding:"required" example:"1"`
}

// CancelTransferRequestDTO represents cancellation request for a transfer request.
type CancelTransferRequestDTO struct {
	CancelledBy int32 `json:"cancelled_by" binding:"required" example:"1"`
}

// StockCountLineDTO represents a line item in stock count requests.
type StockCountLineDTO struct {
	ProductID         int32                  `json:"product_id" binding:"required" example:"1"`
	ProductVariantID  *int32                 `json:"product_variant_id,omitempty" example:"2"`
	StorageLocationID *int32                 `json:"storage_location_id,omitempty" example:"1"`
	ExpectedQuantity  *float64               `json:"expected_quantity,omitempty" example:"10.0"`
	SystemQuantity    *float64               `json:"system_quantity,omitempty" example:"10.0"`
	CountedQuantity   float64                `json:"counted_quantity" binding:"required" example:"9.0"`
	Variance          *float64               `json:"variance,omitempty" example:"-1.0"`
	VarianceValue     *float64               `json:"variance_value,omitempty" example:"-15.50"`
	CountedAt         *string                `json:"counted_at,omitempty" example:"2026-09-16T12:00:00Z"`
	UomID             *int32                 `json:"uom_id,omitempty" example:"1"`
	BatchNumber       *string                `json:"batch_number,omitempty" example:"BATCH-01"`
	SerialNumber      *string                `json:"serial_number,omitempty"`
	Metadata          map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// CreateStockCountRequest represents the request body for creating a stock count.
type CreateStockCountRequest struct {
	CountNumber       *string                `json:"count_number,omitempty" example:"SC-20260916-0001"`
	StoreID           int32                  `json:"store_id" binding:"required" example:"1"`
	StorageLocationID *int32                 `json:"storage_location_id,omitempty" example:"1"`
	CountType         *string                `json:"count_type,omitempty" example:"full"`
	Status            *string                `json:"status,omitempty" example:"planned"`
	ScheduledDate     *string                `json:"scheduled_date,omitempty" example:"2026-09-16"`
	CountedBy         *int32                 `json:"counted_by,omitempty" example:"1"`
	Metadata          map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
	Lines             []StockCountLineDTO    `json:"lines,omitempty"`
}

// UpdateStockCountRequest represents the request body for updating a stock count header.
type UpdateStockCountRequest struct {
	StorageLocationID *int32                 `json:"storage_location_id,omitempty" example:"1"`
	CountType         *string                `json:"count_type,omitempty" example:"cycle"`
	Status            *string                `json:"status,omitempty" example:"in_progress"`
	ScheduledDate     *string                `json:"scheduled_date,omitempty" example:"2026-09-17"`
	CountedBy         *int32                 `json:"counted_by,omitempty" example:"2"`
	Metadata          map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// UpdateStockCountLineRequest represents the request body for updating a single stock count line.
type UpdateStockCountLineRequest struct {
	CountedQuantity float64                `json:"counted_quantity" binding:"required" example:"12.0"`
	Variance        *float64               `json:"variance,omitempty" example:"2.0"`
	VarianceValue   *float64               `json:"variance_value,omitempty" example:"30.00"`
	CountedAt       *string                `json:"counted_at,omitempty" example:"2026-09-16T12:00:00Z"`
	BatchNumber     *string                `json:"batch_number,omitempty" example:"BATCH-01"`
	SerialNumber    *string                `json:"serial_number,omitempty"`
	Metadata        map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// BulkUpdateStockCountLineItem represents an individual line item in bulk update.
type BulkUpdateStockCountLineItem struct {
	ID              uuid.UUID              `json:"id" binding:"required" example:"550e8400-e29b-41d4-a716-446655440000"`
	CountedQuantity float64                `json:"counted_quantity" binding:"required" example:"10.0"`
	Variance        *float64               `json:"variance,omitempty" example:"0.0"`
	VarianceValue   *float64               `json:"variance_value,omitempty" example:"0.0"`
	CountedAt       *string                `json:"counted_at,omitempty" example:"2026-09-16T12:00:00Z"`
	BatchNumber     *string                `json:"batch_number,omitempty"`
	SerialNumber    *string                `json:"serial_number,omitempty"`
	Metadata        map[string]interface{} `json:"metadata,omitempty" swaggertype:"object"`
}

// BulkUpdateStockCountLinesRequest represents bulk line updates payload.
type BulkUpdateStockCountLinesRequest struct {
	Lines []BulkUpdateStockCountLineItem `json:"lines" binding:"required"`
}

// ApproveStockCountRequest represents the payload for approving a stock count.
type ApproveStockCountRequest struct {
	ApprovedBy int32 `json:"approved_by" binding:"required" example:"1"`
}

// StockCountLineResponse represents line item output for Swagger.
type StockCountLineResponse struct {
	ID                  uuid.UUID       `json:"id" example:"550e8400-e29b-41d4-a716-446655440000"`
	StockCountID        uuid.UUID       `json:"stock_count_id" example:"550e8400-e29b-41d4-a716-446655440000"`
	ProductID           int32           `json:"product_id" example:"1"`
	ProductName         *string         `json:"product_name,omitempty" example:"Fresh Milk 1L"`
	ProductSKU          *string         `json:"product_sku,omitempty" example:"MILK-001"`
	ProductVariantID    *int32          `json:"product_variant_id,omitempty" example:"2"`
	VariantName         *string         `json:"variant_name,omitempty" example:"Whole Milk"`
	VariantSKU          *string         `json:"variant_sku,omitempty" example:"MILK-001-W"`
	StorageLocationID   *int32          `json:"storage_location_id,omitempty" example:"1"`
	StorageLocationName *string         `json:"storage_location_name,omitempty" example:"Main Shelf A1"`
	ExpectedQuantity    string          `json:"expected_quantity" example:"10.000"`
	SystemQuantity      string          `json:"system_quantity" example:"10.000"`
	CountedQuantity     string          `json:"counted_quantity" example:"9.000"`
	Variance            string          `json:"variance" example:"-1.000"`
	VarianceValue       string          `json:"variance_value" example:"-15.50"`
	CountedAt           *string         `json:"counted_at,omitempty" example:"2026-09-16T12:00:00Z"`
	UomID               *int32          `json:"uom_id,omitempty" example:"1"`
	UomName             *string         `json:"uom_name,omitempty" example:"Liter"`
	BatchNumber         *string         `json:"batch_number,omitempty" example:"BATCH-01"`
	SerialNumber        *string         `json:"serial_number,omitempty"`
	Metadata            json.RawMessage `json:"metadata,omitempty" swaggertype:"object"`
	CreatedAt           string          `json:"created_at" example:"2026-09-16T12:00:00Z"`
	UpdatedAt           string          `json:"updated_at" example:"2026-09-16T12:00:00Z"`
}

// StockCountSummaryResponse represents variance summary aggregates.
type StockCountSummaryResponse struct {
	TotalLines         int64  `json:"total_lines" example:"25"`
	LinesWithVariance  int64  `json:"lines_with_variance" example:"3"`
	TotalVarianceValue string `json:"total_variance_value" example:"-45.50"`
	PositiveVariance   string `json:"positive_variance" example:"10.00"`
	NegativeVariance   string `json:"negative_variance" example:"-55.50"`
}

// StockCountResponse represents stock count output for Swagger.
type StockCountResponse struct {
	ID                  uuid.UUID                  `json:"id" example:"550e8400-e29b-41d4-a716-446655440000"`
	CountNumber         string                     `json:"count_number" example:"SC-20260916-0001"`
	StoreID             int32                      `json:"store_id" example:"1"`
	StoreName           *string                    `json:"store_name,omitempty" example:"Main Store Branch"`
	StorageLocationID   *int32                     `json:"storage_location_id,omitempty" example:"1"`
	StorageLocationName *string                    `json:"storage_location_name,omitempty" example:"Warehouse Bay 1"`
	CountType           *string                    `json:"count_type,omitempty" example:"full"`
	Status              string                     `json:"status" example:"planned"`
	ScheduledDate       *string                    `json:"scheduled_date,omitempty" example:"2026-09-16"`
	StartedAt           *string                    `json:"started_at,omitempty" example:"2026-09-16T10:00:00Z"`
	CompletedAt         *string                    `json:"completed_at,omitempty" example:"2026-09-16T12:00:00Z"`
	CountedBy           *int32                     `json:"counted_by,omitempty" example:"1"`
	CountedByName       *string                    `json:"counted_by_name,omitempty" example:"john_doe"`
	ApprovedBy          *int32                     `json:"approved_by,omitempty" example:"2"`
	ApprovedByName      *string                    `json:"approved_by_name,omitempty" example:"manager_jane"`
	Metadata            json.RawMessage            `json:"metadata,omitempty" swaggertype:"object"`
	CreatedAt           string                     `json:"created_at" example:"2026-09-16T08:00:00Z"`
	UpdatedAt           string                     `json:"updated_at" example:"2026-09-16T08:00:00Z"`
	TotalLines          int64                      `json:"total_lines" example:"15"`
	LinesWithVariance   int64                      `json:"lines_with_variance" example:"2"`
	TotalVarianceValue  string                     `json:"total_variance_value" example:"-25.00"`
	Summary             *StockCountSummaryResponse `json:"summary,omitempty"`
	Lines               []StockCountLineResponse   `json:"lines,omitempty"`
}

// StockCountListResponse represents paginated stock counts response.
type StockCountListResponse struct {
	Data       []StockCountResponse `json:"data"`
	TotalCount int64                `json:"total_count" example:"50"`
	Page       int32                `json:"page" example:"1"`
	Limit      int32                `json:"limit" example:"20"`
	TotalPages int32                `json:"total_pages" example:"3"`
}

