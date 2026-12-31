package tenantcatalog

// ProfileCode selects a subset of the golden navigation catalog and §2A domain defaults for a new tenant.
type ProfileCode string

const (
	ProfileRetail          ProfileCode = "retail"
	ProfileWholesale       ProfileCode = "wholesale"
	ProfileRetailWholesale ProfileCode = "retail_wholesale"
	ProfileCoffee          ProfileCode = "coffee_shop"
	ProfileRestaurant      ProfileCode = "restaurant"
	ProfilePharmacy        ProfileCode = "pharmacy"
	ProfileClothingGarment ProfileCode = "clothing_garment"
	ProfileEnterprise      ProfileCode = "enterprise"
	// ProfileSaudiaFullEnterprise is the Saudi Arabia full enterprise suite
	// (retail + wholesale + warehouse + restaurant) with SAP ERP and ZATCA
	// Phase 2 e-invoicing enabled by default and Arabic/RTL first.
	ProfileSaudiaFullEnterprise ProfileCode = "saudia_full_enterprise"
	// ProfileCafeRestaurantEnterprise is the full-scale cafe + restaurant + central
	// kitchen enterprise suite with ZATCA Phase 2 e-invoicing and KDS/table service.
	ProfileCafeRestaurantEnterprise ProfileCode = "cafe_restaurant_enterprise"
	// ProfileHybridRetailWarehouseCafe combines retail POS, warehouse inventory,
	// and cafe counter/KDS operations under one tenant.
	ProfileHybridRetailWarehouseCafe ProfileCode = "hybrid_retail_warehouse_cafe"
	// ProfileHybridWarehouseRetailClothing combines warehouse inventory, retail POS,
	// size/color variant matrix, and headless online clothing storefront.
	ProfileHybridWarehouseRetailClothing ProfileCode = "hybrid_warehouse_retail_clothing"
	// ProfileSMERetail is the specialized SME Golden Catalog profile for small
	// retail shops (mini-marts, groceries, boutiques) with a full back-office
	// admin panel and zero restaurant/table clutter.
	ProfileSMERetail ProfileCode = "sme_retail"
	// ProfileSMECafe is the specialized SME Golden Catalog profile for small
	// cafes, coffee shops, and casual restaurants with Orders & Tables, KDS,
	// Menu & Modifiers, and Spoilage plus a full back-office admin panel.
	ProfileSMECafe ProfileCode = "sme_cafe"
	// ProfileApparelBespokeAtelier is the tailored / made-to-measure atelier
	// profile with manufacturing specs, BOMs, work orders, and a full
	// back-office admin panel.
	ProfileApparelBespokeAtelier ProfileCode = "apparel_bespoke_atelier"
)

// Surface identifies which frontend route tree(s) a catalog node belongs to:
// Back-Office (cloud web), POS, Mobile, or a combination. It lets each surface
// render its own tailored navigation without duplicating catalog definitions.
type Surface string

const (
	SurfaceBackOffice Surface = "back_office"
	SurfacePOS        Surface = "pos"
	SurfaceMobile     Surface = "mobile"
	SurfaceBoth       Surface = "both"
)

// GoldenModule is one navigable module in the master superset catalog.
type GoldenModule struct {
	Code        string       `json:"code"`
	Name        string       `json:"name"`
	Description string       `json:"description,omitempty"`
	Icon        string       `json:"icon,omitempty"`
	Order       int          `json:"order"`
	Surface     Surface      `json:"surface,omitempty"`
	MasterOnly  bool         `json:"master_only,omitempty"`
	HiddenInNav bool         `json:"hidden_in_nav,omitempty"`
	Menus       []GoldenMenu `json:"menus"`
}

type GoldenMenu struct {
	Code        string          `json:"code"`
	Name        string          `json:"name"`
	RoutePath   string          `json:"route_path"`
	Icon        string          `json:"icon,omitempty"`
	Order       int             `json:"order"`
	Surface     Surface         `json:"surface,omitempty"`
	HiddenInNav bool            `json:"hidden_in_nav,omitempty"`
	Submenus    []GoldenSubmenu `json:"submenus,omitempty"`
}

type GoldenSubmenu struct {
	Code        string  `json:"code"`
	Name        string  `json:"name"`
	RoutePath   string  `json:"route_path"`
	Icon        string  `json:"icon,omitempty"`
	Order       int     `json:"order"`
	Surface     Surface `json:"surface,omitempty"`
	HiddenInNav bool    `json:"hidden_in_nav,omitempty"`
}

// ProfileUICustomization is the tenant-ready UI customisation envelope attached
// to each profile as Metadata["ui_customization"]. It is aligned with
// /admin/ui-modules so tenants can further toggle, reorder or rename menus per
// role without code changes.
type ProfileUICustomization struct {
	EnabledSurfaces     []Surface          `json:"enabled_surfaces"`
	DefaultLandingRoute map[Surface]string `json:"default_landing_route"`
	SidebarDensity      string             `json:"sidebar_density"`
	ThemePreset         string             `json:"theme_preset"`
	ThemeTokens         map[string]string  `json:"theme_tokens,omitempty"`
	// Localization envelope: the profile's first language, the languages the
	// tenant may switch to, the writing direction the shell must render with,
	// and the default locale/currency stamped into new tenant records.
	PrimaryLanguage    string              `json:"primary_language,omitempty"`
	SupportedLanguages []string            `json:"supported_languages,omitempty"`
	TextDirection      string              `json:"text_direction,omitempty"`
	DefaultLocale      string              `json:"default_locale,omitempty"`
	DefaultCurrency    string              `json:"default_currency,omitempty"`
	FeatureFlags       map[string]bool     `json:"feature_flags,omitempty"`
	RolePermissions    map[string][]string `json:"role_permissions,omitempty"`
	PinnedShortcuts    []string            `json:"pinned_shortcuts,omitempty"`
	LabelOverrides     map[string]string   `json:"label_overrides,omitempty"`
	ExcludeMenus       []string            `json:"exclude_menus,omitempty"`
	ExcludeSubmenus    []string            `json:"exclude_submenus,omitempty"`
	AllowTenantToggle  bool                `json:"allow_tenant_toggle"`
	AllowTenantReorder bool                `json:"allow_tenant_reorder"`
	AllowTenantRename  bool                `json:"allow_tenant_rename"`
}

// StorefrontCapabilities describes the profile defaults for headless storefront
// apps attached to Nembus APIs (GET /api/storefront/v1/catalog/products).
type StorefrontCapabilities struct {
	Enabled          bool     `json:"enabled"`
	CatalogRead      bool     `json:"catalog_read"`
	PriceLists       []string `json:"price_lists,omitempty"`
	OrderModes       []string `json:"order_modes,omitempty"`
	SupportsPickup   bool     `json:"supports_pickup"`
	SupportsDelivery bool     `json:"supports_delivery"`
	SupportsDineIn   bool     `json:"supports_dine_in,omitempty"`
	RxRequired       bool     `json:"rx_required,omitempty"`
}

// Profile returns enabled module codes, store types, integration defaults, §2A
// domain templates and shape profile-level UI customisation (v4).
type Profile struct {
	Code        ProfileCode `json:"code"`
	Label       string      `json:"label"`
	Description string      `json:"description"`
	ModuleCodes []string    `json:"module_codes"`
	StoreTypes  []string    `json:"store_types"`
	// Profile-level UI customisation (v4): optional menu/submenu filtering,
	// per-surface landing routes, pinned shortcuts and label overrides.
	ExcludeMenus           []string               `json:"exclude_menus,omitempty"`
	ExcludeSubmenus        []string               `json:"exclude_submenus,omitempty"`
	DefaultLandingRoute    map[Surface]string     `json:"default_landing_route,omitempty"`
	PinnedShortcuts        []string               `json:"pinned_shortcuts,omitempty"`
	LabelOverrides         map[string]string      `json:"label_overrides,omitempty"`
	StorefrontCapabilities StorefrontCapabilities `json:"storefront_capabilities"`
	Metadata               map[string]any         `json:"metadata"`
}

// --- §2A Domain Template Types ---

type UOMTemplate struct {
	Key           string `json:"key"`
	Code          string `json:"code"`
	Name          string `json:"name"`
	UOMType       string `json:"uom_type"`
	DecimalPlaces int    `json:"decimal_places"`
}

type PackagingLevelTemplate struct {
	LevelOrder int     `json:"level_order"`
	UOMCode    string  `json:"uom_code"`
	Multiplier float64 `json:"multiplier"`
}

type PackagingTemplate struct {
	Key     string                   `json:"key"`
	Code    string                   `json:"code"`
	Name    string                   `json:"name"`
	UOMCode string                   `json:"uom_code"`
	Levels  []PackagingLevelTemplate `json:"levels"`
}

type PolicyDefinitionTemplate struct {
	Key           string `json:"key"`
	Domain        string `json:"domain"`
	Name          string `json:"name"`
	Description   string `json:"description"`
	ValueType     string `json:"value_type"`
	DefaultValue  any    `json:"default_value"`
	OverrideLevel string `json:"override_level"` // org | store
}

type PolicyRuleTemplate struct {
	Key                string         `json:"key"`
	Domain             string         `json:"domain"`
	Resource           string         `json:"resource"`
	Condition          map[string]any `json:"condition"`
	Action             string         `json:"action"` // allow | require_approval | block
	RequiredPermission string         `json:"required_permission"`
	TargetRoleCode     string         `json:"target_role_code"`
	IsEnabled          bool           `json:"is_enabled"`
}

type ApprovalPolicyTemplate struct {
	Key                string         `json:"key"`
	Domain             string         `json:"domain"`
	Action             string         `json:"action"`
	IsEnabled          bool           `json:"is_enabled"`
	RequiresApproval   bool           `json:"requires_approval"`
	RequiredPermission string         `json:"required_permission"`
	ApproverRoleCode   string         `json:"approver_role_code"`
	Rules              map[string]any `json:"rules"`
}

type NotificationEventTypeTemplate struct {
	Key         string `json:"key"`
	ID          string `json:"id"`
	Category    string `json:"category"`
	Description string `json:"description"`
}

type NotificationChannelTemplate struct {
	Key         string         `json:"key"`
	ChannelType string         `json:"channel_type"` // in_app | email | sms | webhook
	IsActive    bool           `json:"is_active"`
	Config      map[string]any `json:"config"`
}

type NotificationTemplateDef struct {
	Key             string `json:"key"`
	EventTypeID     string `json:"event_type_id"`
	ChannelType     string `json:"channel_type"`
	Locale          string `json:"locale"`
	SubjectTemplate string `json:"subject_template"`
	BodyTemplate    string `json:"body_template"`
}

type NotificationRuleTemplate struct {
	Key            string         `json:"key"`
	EventTypeID    string         `json:"event_type_id"`
	AudienceType   string         `json:"audience_type"` // role | all | owner
	TargetRoleCode string         `json:"target_role_code"`
	Channels       []string       `json:"channels"`
	Conditions     map[string]any `json:"conditions"`
	IsActive       bool           `json:"is_active"`
}

type TaxCategoryTemplate struct {
	Key         string  `json:"key"`
	Code        string  `json:"code"`
	Name        string  `json:"name"`
	TaxRate     float64 `json:"tax_rate"`
	IsInclusive bool    `json:"is_inclusive"`
}

type PaymentTermTemplate struct {
	Key                string  `json:"key"`
	Code               string  `json:"code"`
	Name               string  `json:"name"`
	DueDays            int     `json:"due_days"`
	DiscountDays       int     `json:"discount_days"`
	DiscountPercentage float64 `json:"discount_percentage"`
}

type PrintTemplateDef struct {
	Key       string         `json:"key"`
	Name      string         `json:"name"`
	Type      string         `json:"type"`
	Language  string         `json:"language"`
	IsDefault bool           `json:"is_default"`
	Config    map[string]any `json:"config"`
}

type RoleTemplate struct {
	Key          string   `json:"key"`
	Code         string   `json:"code"`
	Name         string   `json:"name"`
	Description  string   `json:"description"`
	IsSystemRole bool     `json:"is_system_role"`
	Permissions  []string `json:"permissions"`
}

type PermissionTemplate struct {
	Code        string `json:"code"`
	Name        string `json:"name"`
	Description string `json:"description"`
	MasterOnly  bool   `json:"master_only,omitempty"`
}

type SamplePriceListTemplate struct {
	Key           string `json:"key"`
	Code          string `json:"code"`
	Name          string `json:"name"`
	PriceListType string `json:"price_list_type"`
	CurrencyCode  string `json:"currency_code"`
	IsDefault     bool   `json:"is_default"`
}

type SampleVariantTemplate struct {
	SKU        string         `json:"sku"`
	Name       string         `json:"name"`
	Attributes map[string]any `json:"attributes"`
	Retail     float64        `json:"retail_price"`
	Wholesale  float64        `json:"wholesale_price"`
}

type SampleProductTemplate struct {
	Key            string                  `json:"key"`
	SKU            string                  `json:"sku"`
	Name           string                  `json:"name"`
	Description    string                  `json:"description"`
	BaseUOMCode    string                  `json:"base_uom_code"`
	AltUOMCode     string                  `json:"alt_uom_code,omitempty"`
	AltUOMFactor   float64                 `json:"alt_uom_factor,omitempty"`
	TrackInventory *bool                   `json:"track_inventory,omitempty"`
	TaxCode        string                  `json:"tax_code"`
	CostPrice      float64                 `json:"cost_price"`
	RetailPrice    float64                 `json:"retail_price"`
	WholesalePrice float64                 `json:"wholesale_price"`
	Variants       []SampleVariantTemplate `json:"variants,omitempty"`
}

// SpecTemplateSeed describes a generic JSON-schema spec template (e.g. bespoke
// measurements) seeded for products that support customization.
type SpecTemplateSeed struct {
	Key          string         `json:"key"`
	Code         string         `json:"code"`
	Name         string         `json:"name"`
	Description  string         `json:"description,omitempty"`
	Schema       map[string]any `json:"schema,omitempty"`
	PricingRules map[string]any `json:"pricing_rules,omitempty"`
	UISchema     map[string]any `json:"ui_schema,omitempty"`
}

// ProductSpecLinkSeed links a seeded product to a seeded spec template.
type ProductSpecLinkSeed struct {
	Key              string `json:"key"`
	ProductKey       string `json:"product_key"`
	SpecTemplateCode string `json:"spec_template_code"`
	AddonServiceSKU  string `json:"addon_service_sku,omitempty"`
	IsRequired       bool   `json:"is_required"`
	SortOrder        int    `json:"sort_order"`
}

// BOMLineSeed describes one component line in a seeded BOM template.
type BOMLineSeed struct {
	ComponentProductKey string  `json:"component_product_key"`
	Quantity            float64 `json:"quantity"`
	UOMCode             string  `json:"uom_code,omitempty"`
	ScrapPercentage     float64 `json:"scrap_percentage,omitempty"`
	IsOptional          bool    `json:"is_optional,omitempty"`
	SortOrder           int     `json:"sort_order"`
}

// BOMTemplateSeed describes a default bill-of-materials template seeded for a
// manufactured product.
type BOMTemplateSeed struct {
	Key            string        `json:"key"`
	ProductKey     string        `json:"product_key"`
	Code           string        `json:"code"`
	Name           string        `json:"name"`
	OutputQuantity float64       `json:"output_quantity"`
	OutputUOMCode  string        `json:"output_uom_code,omitempty"`
	IsDefault      bool          `json:"is_default"`
	Lines          []BOMLineSeed `json:"lines,omitempty"`
}

type ChartOfAccountTemplate struct {
	Key        string `json:"key"`
	Code       string `json:"code"`
	Name       string `json:"name"`
	Type       string `json:"type"` // asset | liability | equity | revenue | expense
	ParentCode string `json:"parent_code,omitempty"`
}

type GLMappingTemplate struct {
	Key         string `json:"key"`
	MappingType string `json:"mapping_type"`
	AccountCode string `json:"account_code"`
}

// DomainBundle holds all §2A seed templates for a specific profile.
type DomainBundle struct {
	UOMs                   []UOMTemplate                   `json:"uoms"`
	PackagingTemplates     []PackagingTemplate             `json:"packaging_templates"`
	PolicyDefinitions      []PolicyDefinitionTemplate      `json:"policy_definitions"`
	PolicyRules            []PolicyRuleTemplate            `json:"policy_rules"`
	ApprovalPolicies       []ApprovalPolicyTemplate        `json:"approval_policies"`
	NotificationEventTypes []NotificationEventTypeTemplate `json:"notification_event_types"`
	NotificationChannels   []NotificationChannelTemplate   `json:"notification_channels"`
	NotificationTemplates  []NotificationTemplateDef       `json:"notification_templates"`
	NotificationRules      []NotificationRuleTemplate      `json:"notification_rules"`
	TaxCategories          []TaxCategoryTemplate           `json:"tax_categories"`
	PaymentTerms           []PaymentTermTemplate           `json:"payment_terms"`
	PaymentMethods         []string                        `json:"payment_methods"`
	PrintTemplates         []PrintTemplateDef              `json:"print_templates"`
	RoleTemplates          []RoleTemplate                  `json:"role_templates"`
	PriceLists             []SamplePriceListTemplate       `json:"price_lists"`
	Products               []SampleProductTemplate         `json:"products"`
	SpecTemplates          []SpecTemplateSeed              `json:"spec_templates,omitempty"`
	ProductSpecLinks       []ProductSpecLinkSeed           `json:"product_spec_links,omitempty"`
	BOMTemplates           []BOMTemplateSeed               `json:"bom_templates,omitempty"`
	ChartOfAccounts        []ChartOfAccountTemplate        `json:"chart_of_accounts"`
	GLMappings             []GLMappingTemplate             `json:"gl_mappings"`
}

// ReleaseSnapshot is the canonical immutable master catalog release payload.
type ReleaseSnapshot struct {
	SchemaVersion    int                             `json:"schema_version"`
	Modules          []GoldenModule                  `json:"modules"`
	Permissions      []PermissionTemplate            `json:"permissions"`
	Profiles         map[ProfileCode]Profile         `json:"profiles"`
	Domains          map[ProfileCode]DomainBundle    `json:"domains"`
	LocalePacks      map[string]LocalePack           `json:"locale_packs,omitempty"`
	IntegrationPacks map[string]IntegrationPack      `json:"integration_packs,omitempty"`
	VerticalProfiles map[ProfileCode]VerticalProfile `json:"vertical_profiles,omitempty"`
}
