package tenantcatalog

// ProfileCode selects a subset of the golden navigation catalog and §2A domain defaults for a new tenant.
type ProfileCode string

const (
	ProfileRetail     ProfileCode = "retail"
	ProfileCoffee     ProfileCode = "coffee_shop"
	ProfileWholesale  ProfileCode = "wholesale"
	ProfileEnterprise ProfileCode = "enterprise"
)

// GoldenModule is one navigable module in the master superset catalog.
type GoldenModule struct {
	Code        string       `json:"code"`
	Name        string       `json:"name"`
	Description string       `json:"description,omitempty"`
	Icon        string       `json:"icon,omitempty"`
	Order       int          `json:"order"`
	MasterOnly  bool         `json:"master_only,omitempty"`
	Menus       []GoldenMenu `json:"menus"`
}

type GoldenMenu struct {
	Code      string          `json:"code"`
	Name      string          `json:"name"`
	RoutePath string          `json:"route_path"`
	Icon      string          `json:"icon,omitempty"`
	Order     int             `json:"order"`
	Submenus  []GoldenSubmenu `json:"submenus,omitempty"`
}

type GoldenSubmenu struct {
	Code      string `json:"code"`
	Name      string `json:"name"`
	RoutePath string `json:"route_path"`
	Icon      string `json:"icon,omitempty"`
	Order     int    `json:"order"`
}

// Profile returns enabled module codes, store types, integration defaults, and §2A domain templates.
type Profile struct {
	Code        ProfileCode    `json:"code"`
	Label       string         `json:"label"`
	Description string         `json:"description"`
	ModuleCodes []string       `json:"module_codes"`
	StoreTypes  []string       `json:"store_types"`
	Metadata    map[string]any `json:"metadata"`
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
	TaxCode        string                  `json:"tax_code"`
	CostPrice      float64                 `json:"cost_price"`
	RetailPrice    float64                 `json:"retail_price"`
	WholesalePrice float64                 `json:"wholesale_price"`
	Variants       []SampleVariantTemplate `json:"variants,omitempty"`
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
	ChartOfAccounts        []ChartOfAccountTemplate        `json:"chart_of_accounts"`
	GLMappings             []GLMappingTemplate             `json:"gl_mappings"`
}

// ReleaseSnapshot is the canonical immutable master catalog release payload.
type ReleaseSnapshot struct {
	SchemaVersion int                        `json:"schema_version"`
	Modules       []GoldenModule             `json:"modules"`
	Permissions   []PermissionTemplate       `json:"permissions"`
	Profiles      map[ProfileCode]Profile    `json:"profiles"`
	Domains       map[ProfileCode]DomainBundle `json:"domains"`
}
