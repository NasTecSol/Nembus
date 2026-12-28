package tenantcatalog

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
)

// DomainPermissions defines cross-domain RBAC permissions required by §2A
// domains, onboarding, and the canonical colon-format CRUD surface
// (<module>:view|create|update|delete) that legacy tenant RBAC already checks.
func DomainPermissions() []PermissionTemplate {
	perms := []PermissionTemplate{
		{Code: "onboarding.provision", Name: "Provision Tenants", Description: "Master-admin only permission to provision tenants", MasterOnly: true},
		{Code: "uom:manage", Name: "Manage UOMs", Description: "Create and edit units of measure and packaging templates"},
		{Code: "policies:manage", Name: "Manage Policies", Description: "Configure organization policies and policy rules"},
		{Code: "approvals:review", Name: "Review Approvals", Description: "Approve or reject review policy requests"},
		{Code: "accounting:read", Name: "Read Accounting", Description: "Read journal entries, trial balance, and accounting reports"},
		{Code: "accounting:write", Name: "Manage Accounting", Description: "Create and post journal entries, cost centers, and accounting mutations"},
		{Code: "notifications:manage", Name: "Manage Notifications", Description: "Configure notification channels, rules, and templates"},
		{Code: "tax:manage", Name: "Manage Tax Categories", Description: "Configure VAT and tax rules"},
		{Code: "payments:manage", Name: "Manage Payment Terms", Description: "Configure payment terms and methods"},
		{Code: "users:enroll", Name: "Enroll Biometrics", Description: "Enroll biometric templates for users"},
		{Code: "manufacturing_specs:view", Name: "View Manufacturing Specs", Description: "View and review spec templates and work orders", MasterOnly: false},
		{Code: "work_order_management", Name: "Manage Work Orders", Description: "Create, update and transition work orders", MasterOnly: false},
		{Code: "spec_approval", Name: "Approve Spec Changes", Description: "Approve or reject specification changes", MasterOnly: false},
	}
	return append(perms, moduleCRUDPermissions()...)
}

// moduleCRUDPermissions derives canonical colon-format CRUD permissions for
// every Golden Catalog module. Master-only modules yield master-only CRUD
// permissions so tenant provisioning can never leak them.
func moduleCRUDPermissions() []PermissionTemplate {
	actions := []struct{ code, label string }{
		{"view", "View"},
		{"create", "Create"},
		{"update", "Update"},
		{"delete", "Delete"},
	}
	var out []PermissionTemplate
	for _, m := range GoldenCatalog() {
		for _, a := range actions {
			out = append(out, PermissionTemplate{
				Code:        m.Code + ":" + a.code,
				Name:        m.Name + " " + a.label,
				Description: a.label + " " + m.Name,
				MasterOnly:  m.MasterOnly,
			})
		}
	}
	return out
}

func baseUOMs(profile ProfileCode) []UOMTemplate {
	all := []UOMTemplate{
		{Key: "uom.ea", Code: "EA", Name: "Each", UOMType: "unit", DecimalPlaces: 0},
		{Key: "uom.box", Code: "BOX", Name: "Box", UOMType: "packaging", DecimalPlaces: 0},
		{Key: "uom.ctn", Code: "CTN", Name: "Carton", UOMType: "packaging", DecimalPlaces: 0},
		{Key: "uom.pack", Code: "PACK", Name: "Pack", UOMType: "packaging", DecimalPlaces: 0},
		{Key: "uom.dzn", Code: "DZN", Name: "Dozen", UOMType: "packaging", DecimalPlaces: 0},
		{Key: "uom.kg", Code: "KG", Name: "Kilogram", UOMType: "weight", DecimalPlaces: 3},
		{Key: "uom.g", Code: "G", Name: "Gram", UOMType: "weight", DecimalPlaces: 2},
		{Key: "uom.l", Code: "L", Name: "Liter", UOMType: "volume", DecimalPlaces: 3},
		{Key: "uom.ml", Code: "ML", Name: "Milliliter", UOMType: "volume", DecimalPlaces: 2},
		{Key: "uom.pcs", Code: "PCS", Name: "Pieces", UOMType: "unit", DecimalPlaces: 0},
		{Key: "uom.set3", Code: "SET3", Name: "Set of 3", UOMType: "unit", DecimalPlaces: 0},
		{Key: "uom.mtr", Code: "MTR", Name: "Meter", UOMType: "length", DecimalPlaces: 2},
		{Key: "uom.yrd", Code: "YRD", Name: "Yard", UOMType: "length", DecimalPlaces: 2},
		{Key: "uom.roll", Code: "ROLL", Name: "Roll", UOMType: "packaging", DecimalPlaces: 0},
	}
	switch {
	case hasModule(profile, "wholesale"), profile == ProfilePharmacy:
		// Wholesale/hybrid/pharmacy need the full EA→BOX→CTN→DZN range.
		return all
	case hasModule(profile, "restaurant"):
		// Restaurant/coffee menus weigh and pour ingredients.
		return []UOMTemplate{all[0], all[1], all[3], all[5], all[6], all[7], all[8]}
	case profile == ProfileClothingGarment:
		return []UOMTemplate{all[0], all[1], all[3], all[4]}
	case hasModule(profile, "manufacturing_specs") || profile == ProfileApparelBespokeAtelier:
		// Apparel/bespoke atelier needs length/UOMs for measurements.
		// UOMs: EA, BOX, PACK, PCS, SET3, MTR, YRD, ROLL (aligned with requirement)
		return []UOMTemplate{all[0], all[1], all[3], all[9], all[10], all[11], all[12], all[13]}
	default:
		return []UOMTemplate{all[0], all[1], all[3], all[4], all[5]}
	}
}

func basePackagingTemplates(profile ProfileCode) []PackagingTemplate {
	templates := []PackagingTemplate{
		{
			Key: "pkg.retail_pack", Code: "EA-PACK6-BOX24", Name: "Each -> Pack 6 -> Box 24", UOMCode: "EA",
			Levels: []PackagingLevelTemplate{
				{LevelOrder: 1, UOMCode: "EA", Multiplier: 1},
				{LevelOrder: 2, UOMCode: "PACK", Multiplier: 6},
				{LevelOrder: 3, UOMCode: "BOX", Multiplier: 4},
			},
		},
		{
			Key: "pkg.standard_box", Code: "EA-BOX12", Name: "Each -> Box 12", UOMCode: "EA",
			Levels: []PackagingLevelTemplate{
				{LevelOrder: 1, UOMCode: "EA", Multiplier: 1},
				{LevelOrder: 2, UOMCode: "BOX", Multiplier: 12},
			},
		},
	}
	if hasModule(profile, "wholesale") {
		templates = append(templates, PackagingTemplate{
			Key: "pkg.wholesale_carton", Code: "EA-BOX12-CTN144", Name: "Each -> Box 12 -> Carton 144", UOMCode: "EA",
			Levels: []PackagingLevelTemplate{
				{LevelOrder: 1, UOMCode: "EA", Multiplier: 1},
				{LevelOrder: 2, UOMCode: "BOX", Multiplier: 12},
				{LevelOrder: 3, UOMCode: "CTN", Multiplier: 12},
			},
		})
	}
	return templates
}

func basePolicyDefinitions() []PolicyDefinitionTemplate {
	return []PolicyDefinitionTemplate{
		{Key: "pos.allow_negative_stock", Domain: "inventory", Name: "Allow Negative Stock", Description: "Permit POS sales when on-hand stock is zero", ValueType: "boolean", DefaultValue: true, OverrideLevel: "store"},
		{Key: "pricing.max_cashier_discount_pct", Domain: "pricing", Name: "Max Cashier Discount %", Description: "Maximum line discount a cashier can apply without approval", ValueType: "number", DefaultValue: 20, OverrideLevel: "store"},
		{Key: "pos.require_shift_open", Domain: "pos", Name: "Require Open Shift", Description: "Require an open cashier shift before checkout", ValueType: "boolean", DefaultValue: false, OverrideLevel: "store"},
		{Key: "zatca.reporting_mode", Domain: "zatca", Name: "ZATCA Reporting Mode", Description: "disabled, simulation, or production", ValueType: "string", DefaultValue: "disabled", OverrideLevel: "org"},
		{Key: "pos.allowed_payment_methods", Domain: "pos", Name: "Allowed Payment Methods", Description: "Payment methods enabled at POS checkout", ValueType: "json", DefaultValue: []string{"cash", "card", "split", "credit"}, OverrideLevel: "store"},
		{Key: "manufacturing.spec_approval_required", Domain: "manufacturing_specs", Name: "Spec Approval Required", Description: "Require supervisor approval for spec changes", ValueType: "boolean", DefaultValue: true, OverrideLevel: "org"},
		{Key: "hold_mixed_order_until_production_complete", Domain: "manufacturing_specs", Name: "Hold Mixed Order Until Production Complete", Description: "Hold mixed orders until production is complete", ValueType: "boolean", DefaultValue: true, OverrideLevel: "org"},
		{Key: "allow_custom_specs", Domain: "manufacturing_specs", Name: "Allow Custom Specs", Description: "Allow custom specification values beyond template defaults", ValueType: "boolean", DefaultValue: true, OverrideLevel: "org"},
		{Key: "allow_decimal_quantity_on_raw_materials", Domain: "manufacturing_specs", Name: "Allow Decimal Quantity On Raw Materials", Description: "Allow fractional quantities when receiving raw materials", ValueType: "boolean", DefaultValue: true, OverrideLevel: "org"},
		{Key: "cogs_posting_mode", Domain: "accounting", Name: "COGS Posting Mode", Description: "Periodic or perpetual COGS posting mode", ValueType: "string", DefaultValue: "periodic_stock_count", OverrideLevel: "org"},
	}
}

// SAPPolicyDefinitions returns SAP-only policy definitions. Seed ONLY when the
// tenant explicitly opts into the SAP IntegrationPack.
func SAPPolicyDefinitions() []PolicyDefinitionTemplate {
	return []PolicyDefinitionTemplate{
		{Key: "sap.sync_enabled", Domain: "sap", Name: "SAP Sync Enabled", Description: "Enable SAP invoice/document staging", ValueType: "boolean", DefaultValue: false, OverrideLevel: "org"},
	}
}

func basePolicyRules(profile ProfileCode) []PolicyRuleTemplate {
	rules := []PolicyRuleTemplate{
		{
			Key: "rule.discount_threshold", Domain: "pricing", Resource: "pos.discount",
			Condition: map[string]any{"max_discount_pct": 20}, Action: "require_approval",
			RequiredPermission: "approvals:review", TargetRoleCode: "manager", IsEnabled: true,
		},
		{
			Key: "rule.return_threshold", Domain: "pos", Resource: "pos.return",
			Condition: map[string]any{"max_amount": 500}, Action: "require_approval",
			RequiredPermission: "approvals:review", TargetRoleCode: "manager", IsEnabled: true,
		},
		{
			Key: "rule.negative_stock", Domain: "inventory", Resource: "inventory.stock",
			Condition: map[string]any{"allow_negative": true}, Action: "allow",
			RequiredPermission: "inventory:access", TargetRoleCode: "cashier", IsEnabled: true,
		},
		{
			Key: "rule.spec_approval", Domain: "manufacturing_specs", Resource: "spec_template",
			Condition: map[string]any{"requires_approval": true}, Action: "require_approval",
			RequiredPermission: "manufacturing_specs:view", TargetRoleCode: "manager", IsEnabled: true,
		},
	}
	if hasModule(profile, "purchasing") {
		rules = append(rules, PolicyRuleTemplate{
			Key: "rule.po_threshold", Domain: "purchasing", Resource: "purchase_order",
			Condition: map[string]any{"min_amount": 5000}, Action: "require_approval",
			RequiredPermission: "approvals:review", TargetRoleCode: "approver", IsEnabled: true,
		})
	}
	if hasModule(profile, "manufacturing_specs") {
		rules = append(rules, PolicyRuleTemplate{
			Key: "rule.decimal_quantity", Domain: "manufacturing_specs", Resource: "raw_material_quantity",
			Condition: map[string]any{"max_decimal": 2}, Action: "allow",
			RequiredPermission: "manufacturing_specs:view", TargetRoleCode: "karigar", IsEnabled: true,
		})
	}
	return rules
}

func baseApprovalPolicies(profile ProfileCode) []ApprovalPolicyTemplate {
	poApproval := hasModule(profile, "purchasing")
	return []ApprovalPolicyTemplate{
		{
			Key: "approval.price_override", Domain: "price_override", Action: "submit",
			IsEnabled: false, RequiresApproval: false, RequiredPermission: "approvals:review", ApproverRoleCode: "manager",
			Rules: map[string]any{"max_delta_pct": 10},
		},
		{
			Key: "approval.discount", Domain: "discount", Action: "submit",
			IsEnabled: true, RequiresApproval: true, RequiredPermission: "approvals:review", ApproverRoleCode: "manager",
			Rules: map[string]any{"threshold_pct": 20},
		},
		{
			Key: "approval.return", Domain: "return", Action: "submit",
			IsEnabled: true, RequiresApproval: true, RequiredPermission: "approvals:review", ApproverRoleCode: "manager",
			Rules: map[string]any{"threshold_amount": 500},
		},
		{
			Key: "approval.purchase_order", Domain: "purchase_order", Action: "submit",
			IsEnabled:          poApproval,
			RequiresApproval:   poApproval,
			RequiredPermission: "approvals:review", ApproverRoleCode: "approver",
			Rules: map[string]any{"threshold_amount": 5000},
		},
	}
}

// SAPApprovalPolicies returns SAP-only approval policies. Seed ONLY when the
// tenant explicitly opts into the SAP IntegrationPack. Non-SAP tenants must
// have zero SAP approval policies.
func SAPApprovalPolicies() []ApprovalPolicyTemplate {
	return []ApprovalPolicyTemplate{
		{
			Key: "approval.sap_invoice", Domain: "sap_invoice", Action: "submit",
			IsEnabled: true, RequiresApproval: true,
			RequiredPermission: "approvals:review", ApproverRoleCode: "accountant",
			Rules: map[string]any{"gate_posting": true},
		},
	}
}

func baseNotificationEventTypes() []NotificationEventTypeTemplate {
	return []NotificationEventTypeTemplate{
		{Key: "evt.approval_requested", ID: "approval.requested", Category: "approvals", Description: "An approval request was submitted"},
		{Key: "evt.approval_decided", ID: "approval.decided", Category: "approvals", Description: "An approval request was approved or rejected"},
		{Key: "evt.low_stock", ID: "inventory.low_stock", Category: "inventory", Description: "Item stock fell below reorder point"},
		{Key: "evt.sync_failure", ID: "sync.failure", Category: "system", Description: "POS or edge sync failed"},
		{Key: "evt.shift_closed", ID: "shift.closed", Category: "pos", Description: "Cashier shift closed"},
		{Key: "evt.zatca_failure", ID: "zatca.failure", Category: "zatca", Description: "ZATCA invoice reporting or clearance failed"},
		{Key: "evt.pos_receipt", ID: "pos.receipt", Category: "pos", Description: "POS sale receipt generated"},
	}
}

// SAPNotificationEventTypes returns SAP-only notification event types.
func SAPNotificationEventTypes() []NotificationEventTypeTemplate {
	return []NotificationEventTypeTemplate{
		{Key: "evt.sap_quarantine", ID: "sap.quarantine", Category: "sap", Description: "SAP document moved to quarantine"},
	}
}

func baseNotificationChannels() []NotificationChannelTemplate {
	return []NotificationChannelTemplate{
		{Key: "ch.in_app", ChannelType: "in_app", IsActive: true, Config: map[string]any{"retention_days": 30}},
		{Key: "ch.email", ChannelType: "email", IsActive: false, Config: map[string]any{"configured": false}},
		{Key: "ch.sms", ChannelType: "sms", IsActive: false, Config: map[string]any{"configured": false}},
		{Key: "ch.webhook", ChannelType: "webhook", IsActive: false, Config: map[string]any{"configured": false}},
	}
}

func baseNotificationTemplates() []NotificationTemplateDef {
	return []NotificationTemplateDef{
		{Key: "tpl.approval_req.en", EventTypeID: "approval.requested", ChannelType: "in_app", Locale: "en", SubjectTemplate: "Approval requested: {{domain}}", BodyTemplate: "A new {{domain}} request requires your review."},
		{Key: "tpl.approval_dec.en", EventTypeID: "approval.decided", ChannelType: "in_app", Locale: "en", SubjectTemplate: "Approval {{status}}: {{domain}}", BodyTemplate: "Your {{domain}} request was {{status}}."},
		{Key: "tpl.low_stock.en", EventTypeID: "inventory.low_stock", ChannelType: "in_app", Locale: "en", SubjectTemplate: "Low stock alert: {{sku}}", BodyTemplate: "Product {{sku}} is below minimum stock level."},
		{Key: "tpl.sync_fail.en", EventTypeID: "sync.failure", ChannelType: "in_app", Locale: "en", SubjectTemplate: "Sync failure on {{terminal}}", BodyTemplate: "Synchronization failed: {{error}}."},
		{Key: "tpl.shift_closed.en", EventTypeID: "shift.closed", ChannelType: "in_app", Locale: "en", SubjectTemplate: "Shift closed: {{store}}", BodyTemplate: "Cashier shift closed at {{store}}."},
		{Key: "tpl.zatca_fail.en", EventTypeID: "zatca.failure", ChannelType: "in_app", Locale: "en", SubjectTemplate: "ZATCA submission failed", BodyTemplate: "Invoice {{invoice}} failed ZATCA validation."},
		{Key: "tpl.pos_receipt.en", EventTypeID: "pos.receipt", ChannelType: "in_app", Locale: "en", SubjectTemplate: "POS Receipt {{order_no}}", BodyTemplate: "Sale {{order_no}} completed."},
	}
}

// SAPNotificationTemplates returns SAP-only notification templates.
func SAPNotificationTemplates() []NotificationTemplateDef {
	return []NotificationTemplateDef{
		{Key: "tpl.sap_quar.en", EventTypeID: "sap.quarantine", ChannelType: "in_app", Locale: "en", SubjectTemplate: "SAP document quarantined", BodyTemplate: "Document {{doc_id}} requires SAP review."},
	}
}

func baseNotificationRules(profile ProfileCode) []NotificationRuleTemplate {
	rules := []NotificationRuleTemplate{
		{Key: "nrule.approval_req", EventTypeID: "approval.requested", AudienceType: "role", TargetRoleCode: "approver", Channels: []string{"in_app"}, Conditions: map[string]any{}, IsActive: true},
		{Key: "nrule.low_stock", EventTypeID: "inventory.low_stock", AudienceType: "role", TargetRoleCode: "warehouse", Channels: []string{"in_app"}, Conditions: map[string]any{}, IsActive: true},
		{Key: "nrule.shift_closed", EventTypeID: "shift.closed", AudienceType: "role", TargetRoleCode: "manager", Channels: []string{"in_app"}, Conditions: map[string]any{}, IsActive: true},
		{Key: "nrule.pos_receipt", EventTypeID: "pos.receipt", AudienceType: "role", TargetRoleCode: "tenant_admin", Channels: []string{"in_app"}, Conditions: map[string]any{}, IsActive: true},
	}
	if hasModule(profile, "zatca") {
		rules = append(rules, NotificationRuleTemplate{
			Key: "nrule.zatca_failure", EventTypeID: "zatca.failure", AudienceType: "role", TargetRoleCode: "accountant", Channels: []string{"in_app"}, Conditions: map[string]any{}, IsActive: true,
		})
	}
	return rules
}

// SAPNotificationRules returns SAP-only notification rules. Seed ONLY when the
// tenant explicitly opts into the SAP IntegrationPack. Non-SAP tenants must
// have zero SAP quarantine notification rules.
func SAPNotificationRules() []NotificationRuleTemplate {
	return []NotificationRuleTemplate{
		{Key: "nrule.sap_quarantine", EventTypeID: "sap.quarantine", AudienceType: "role", TargetRoleCode: "accountant", Channels: []string{"in_app"}, Conditions: map[string]any{}, IsActive: true},
	}
}

// baseTaxCategories returns the §2A tax defaults. Every profile ships the
// Saudi 15% standard VAT rate (ZATCA Phase 2 baseline); ZATCA-enabled profiles
// additionally get the VAT-inclusive category used by B2C receipts.
func baseTaxCategories(profile ProfileCode) []TaxCategoryTemplate {
	cats := []TaxCategoryTemplate{
		{Key: "tax.vat15", Code: "VAT15", Name: "Standard VAT 15%", TaxRate: 15.00, IsInclusive: false},
		{Key: "tax.vat0", Code: "VAT0", Name: "Zero-Rated VAT 0%", TaxRate: 0.00, IsInclusive: false},
		{Key: "tax.exempt", Code: "EXEMPT", Name: "Tax Exempt", TaxRate: 0.00, IsInclusive: false},
	}
	if isZatcaReady(profile) {
		cats = append(cats, TaxCategoryTemplate{
			Key: "tax.vat15_incl", Code: "VAT15-INCL", Name: "Standard VAT 15% (Inclusive)", TaxRate: 15.00, IsInclusive: true,
		})
	}
	return cats
}

// isZatcaReady reports whether a profile ships ZATCA Phase 2 e-invoicing
// defaults (integrations.zatca = true), which adds the VAT-inclusive tax
// category used for B2C receipts alongside the standard 15% rate.
func isZatcaReady(profile ProfileCode) bool {
	p, ok := Profiles[profile]
	if !ok {
		return false
	}
	integrations, ok := p.Metadata["integrations"].(map[string]bool)
	return ok && integrations["zatca"]
}

func basePaymentTerms() []PaymentTermTemplate {
	return []PaymentTermTemplate{
		{Key: "pterm.net0", Code: "NET0", Name: "Due Immediately (Net 0)", DueDays: 0, DiscountDays: 0, DiscountPercentage: 0},
		{Key: "pterm.net30", Code: "NET30", Name: "Net 30 Days", DueDays: 30, DiscountDays: 10, DiscountPercentage: 2.0},
	}
}

func basePrintTemplates() []PrintTemplateDef {
	return []PrintTemplateDef{
		{
			Key: "print.receipt_en", Name: "Default Thermal Receipt (EN)", Type: "receipt", Language: "en", IsDefault: true,
			Config: map[string]any{"paper_width_mm": 80, "show_logo": true, "show_vat_qr": true, "footer": "Thank you for your business"},
		},
	}
}

func baseRoleTemplates(profile ProfileCode) []RoleTemplate {
	modPerms := func(mods ...string) []string {
		allowed := ModuleCodeSet(profile)
		out := make([]string, 0, len(mods))
		for _, m := range mods {
			if _, ok := allowed[m]; ok {
				out = append(out, m+":access")
			}
		}
		return out
	}

	adminPerms := make([]string, 0, 32)
	for _, m := range Profiles[profile].ModuleCodes {
		adminPerms = append(adminPerms, m+":access")
	}
	for _, p := range DomainPermissions() {
		if !p.MasterOnly && !IsSAPPermissionCode(p.Code) {
			adminPerms = append(adminPerms, p.Code)
		}
	}

	karigarPerms := modPerms("dashboard", "stores", "products", "inventory", "work_order_management", "spec_approval")
	return []RoleTemplate{
		{Key: "role.tenant_admin", Code: "tenant_admin", Name: "Tenant Administrator", Description: "Full tenant access", IsSystemRole: true, Permissions: adminPerms},
		{Key: "role.manager", Code: "manager", Name: "Store Manager", Description: "Store operations, pricing, and approvals", IsSystemRole: true, Permissions: append(modPerms("dashboard", "stores", "pos", "products", "inventory", "customers", "reports"), "approvals:review", "policies:manage", "notifications:manage", "uom:manage")},
		{Key: "role.cashier", Code: "cashier", Name: "Cashier", Description: "POS checkout and customer lookup", IsSystemRole: true, Permissions: modPerms("dashboard", "pos", "cashiers", "customers")},
		{Key: "role.accountant", Code: "accountant", Name: "Accountant", Description: "Tax, payments, accounting COA/GL, reporting, and SAP/ZATCA", IsSystemRole: true, Permissions: append(modPerms("dashboard", "accounting", "reports", "purchasing", "wholesale", "zatca"), "accounting:write", "tax:manage", "payments:manage", "approvals:review")},
		{Key: "role.approver", Code: "approver", Name: "Approver", Description: "Review and approve threshold requests", IsSystemRole: true, Permissions: append(modPerms("dashboard", "purchasing", "reports"), "approvals:review")},
		{Key: "role.warehouse", Code: "warehouse", Name: "Warehouse Operator", Description: "Inventory, UOM, and supplier receiving", IsSystemRole: true, Permissions: append(modPerms("dashboard", "inventory", "products", "suppliers", "purchasing"), "uom:manage")},
		{Key: "role.karigar", Code: "karigar", Name: "Atelier Karigar", Description: "Work order management and spec approval", IsSystemRole: true, Permissions: karigarPerms},
	}
}

func basePriceLists() []SamplePriceListTemplate {
	return []SamplePriceListTemplate{
		{Key: "pl.retail", Code: "RETAIL", Name: "Standard Retail (SAR)", PriceListType: "retail", CurrencyCode: "SAR", IsDefault: true},
		{Key: "pl.wholesale", Code: "WHOLESALE", Name: "Wholesale Tier (SAR)", PriceListType: "wholesale", CurrencyCode: "SAR", IsDefault: false},
	}
}

func baseProducts(profile ProfileCode) []SampleProductTemplate {
	if profile == ProfileSMERetail {
		return []SampleProductTemplate{
			{
				Key: "prod.plain", SKU: "SME-RET-001", Name: "Fresh Milk 1L", Description: "Seed everyday retail item for Nembus Lite Retail SME",
				BaseUOMCode: "EA", AltUOMCode: "PACK", AltUOMFactor: 6, TaxCode: "VAT15",
				CostPrice: 5.50, RetailPrice: 8.50, WholesalePrice: 7.00,
			},
			{
				Key: "prod.variant", SKU: "SME-RET-002", Name: "Arabica Coffee", Description: "Seed retail shelf item with pack sizes for Nembus Lite Retail SME",
				BaseUOMCode: "EA", AltUOMCode: "BOX", AltUOMFactor: 12, TaxCode: "VAT15",
				CostPrice: 24.00, RetailPrice: 42.00, WholesalePrice: 35.00,
				Variants: []SampleVariantTemplate{
					{SKU: "SME-RET-002-250G", Name: "250g Pack", Attributes: map[string]any{"weight": "250g"}, Retail: 42.00, Wholesale: 35.00},
					{SKU: "SME-RET-002-500G", Name: "500g Pack", Attributes: map[string]any{"weight": "500g"}, Retail: 78.00, Wholesale: 65.00},
				},
			},
		}
	}
	if profile == ProfileSMECafe {
		return []SampleProductTemplate{
			{
				Key: "prod.plain", SKU: "SME-CAFE-001", Name: "Butter Croissant", Description: "Seed bakery item for Nembus Lite Cafe SME",
				BaseUOMCode: "EA", AltUOMCode: "BOX", AltUOMFactor: 6, TaxCode: "VAT15",
				CostPrice: 4.50, RetailPrice: 11.00, WholesalePrice: 9.00,
			},
			{
				Key: "prod.variant", SKU: "SME-CAFE-002", Name: "Iced Spanish Latte", Description: "Seed signature drink with cup sizes for Nembus Lite Cafe SME",
				BaseUOMCode: "EA", AltUOMCode: "PACK", AltUOMFactor: 6, TaxCode: "VAT15",
				CostPrice: 7.00, RetailPrice: 22.00, WholesalePrice: 18.00,
				Variants: []SampleVariantTemplate{
					{SKU: "SME-CAFE-002-REG", Name: "Regular (12oz)", Attributes: map[string]any{"size": "Regular"}, Retail: 22.00, Wholesale: 18.00},
					{SKU: "SME-CAFE-002-LRG", Name: "Large (16oz)", Attributes: map[string]any{"size": "Large"}, Retail: 26.00, Wholesale: 22.00},
				},
			},
		}
	}
	if profile == ProfileCoffee {
		return []SampleProductTemplate{
			{
				Key: "prod.plain", SKU: "SEED-PLAIN", Name: "House Espresso Beans (250g)", Description: "Seed plain product for coffee profile",
				BaseUOMCode: "EA", AltUOMCode: "BOX", AltUOMFactor: 12, TaxCode: "VAT15",
				CostPrice: 18.00, RetailPrice: 35.00, WholesalePrice: 28.00,
			},
			{
				Key: "prod.variant", SKU: "SEED-VARIANT", Name: "Signature Latte", Description: "Seed variant product for coffee profile",
				BaseUOMCode: "EA", AltUOMCode: "PACK", AltUOMFactor: 6, TaxCode: "VAT15",
				CostPrice: 6.00, RetailPrice: 18.00, WholesalePrice: 15.00,
				Variants: []SampleVariantTemplate{
					{SKU: "SEED-VARIANT-SM", Name: "Small (8oz)", Attributes: map[string]any{"size": "Small"}, Retail: 16.00, Wholesale: 13.00},
					{SKU: "SEED-VARIANT-LG", Name: "Large (12oz)", Attributes: map[string]any{"size": "Large"}, Retail: 20.00, Wholesale: 17.00},
				},
			},
		}
	}
	if profile == ProfileRestaurant {
		return []SampleProductTemplate{
			{
				Key: "prod.plain", SKU: "SEED-PLAIN", Name: "Grilled Chicken Plate (350g)", Description: "Seed plain menu item for restaurant profile",
				BaseUOMCode: "EA", AltUOMCode: "KG", AltUOMFactor: 0.35, TaxCode: "VAT15",
				CostPrice: 11.00, RetailPrice: 32.00, WholesalePrice: 26.00,
			},
			{
				Key: "prod.variant", SKU: "SEED-VARIANT", Name: "Signature Burger", Description: "Seed variant menu item with sizes for restaurant profile",
				BaseUOMCode: "EA", AltUOMCode: "PACK", AltUOMFactor: 6, TaxCode: "VAT15",
				CostPrice: 7.00, RetailPrice: 24.00, WholesalePrice: 19.00,
				Variants: []SampleVariantTemplate{
					{SKU: "SEED-VARIANT-REG", Name: "Regular", Attributes: map[string]any{"size": "Regular"}, Retail: 24.00, Wholesale: 19.00},
					{SKU: "SEED-VARIANT-DBL", Name: "Double", Attributes: map[string]any{"size": "Double"}, Retail: 31.00, Wholesale: 25.00},
				},
			},
		}
	}
	if profile == ProfilePharmacy {
		return []SampleProductTemplate{
			{
				Key: "prod.plain", SKU: "SEED-PLAIN", Name: "Paracetamol 500mg Tablets (Box of 20)", Description: "Seed medicine for pharmacy profile",
				BaseUOMCode: "EA", AltUOMCode: "BOX", AltUOMFactor: 20, TaxCode: "VAT15",
				CostPrice: 3.50, RetailPrice: 7.50, WholesalePrice: 5.25,
			},
			{
				Key: "prod.variant", SKU: "SEED-VARIANT", Name: "Amoxicillin Capsules", Description: "Seed variant medicine with strengths for pharmacy profile",
				BaseUOMCode: "EA", AltUOMCode: "PACK", AltUOMFactor: 6, TaxCode: "VAT15",
				CostPrice: 9.00, RetailPrice: 18.00, WholesalePrice: 14.50,
				Variants: []SampleVariantTemplate{
					{SKU: "SEED-VARIANT-250", Name: "250mg", Attributes: map[string]any{"strength": "250mg"}, Retail: 18.00, Wholesale: 14.50},
					{SKU: "SEED-VARIANT-500", Name: "500mg", Attributes: map[string]any{"strength": "500mg"}, Retail: 26.00, Wholesale: 21.00},
				},
			},
		}
	}
	if profile == ProfileEnterprise || profile == ProfileSaudiaFullEnterprise || profile == ProfileCafeRestaurantEnterprise || profile == ProfileHybridRetailWarehouseCafe {
		// Full enterprise suite (including the Saudi enterprise profile) seeds a
		// SAR-priced retail+wholesale pair that exercises the ZATCA 15% VAT code
		// and the wholesale price list on the same product.
		return []SampleProductTemplate{
			{
				Key: "prod.plain", SKU: "SEED-PLAIN", Name: "Premium Basmati Rice 5kg", Description: "Seed plain product for the full enterprise suite (SAR, ZATCA 15% VAT)",
				BaseUOMCode: "EA", AltUOMCode: "BOX", AltUOMFactor: 12, TaxCode: "VAT15",
				CostPrice: 32.00, RetailPrice: 49.00, WholesalePrice: 41.00,
			},
			{
				Key: "prod.variant", SKU: "SEED-VARIANT", Name: "Arabic Coffee Beans 1kg", Description: "Seed variant product with roast profiles for the full enterprise suite",
				BaseUOMCode: "EA", AltUOMCode: "PACK", AltUOMFactor: 6, TaxCode: "VAT15",
				CostPrice: 45.00, RetailPrice: 89.00, WholesalePrice: 72.00,
				Variants: []SampleVariantTemplate{
					{SKU: "SEED-VARIANT-LIGHT", Name: "Light Roast", Attributes: map[string]any{"roast": "light"}, Retail: 89.00, Wholesale: 72.00},
					{SKU: "SEED-VARIANT-DARK", Name: "Dark Roast", Attributes: map[string]any{"roast": "dark"}, Retail: 95.00, Wholesale: 78.00},
				},
			},
		}
	}
	if profile == ProfileApparelBespokeAtelier {
		// Made-to-measure garments are produced per order via work orders, so the
		// sellable suit does not track finished-goods stock.
		madeToOrder := false
		return []SampleProductTemplate{
			{
				Key: "prod.womens_suit", SKU: "ATLIER-WS-001", Name: "Women's Tailored Suit", Description: "Bespoke women's tailored suit with color/size variants and custom stitching",
				BaseUOMCode: "PCS", AltUOMCode: "SET3", AltUOMFactor: 3, TrackInventory: &madeToOrder, TaxCode: "VAT15",
				CostPrice: 150.00, RetailPrice: 450.00, WholesalePrice: 380.00,
				Variants: atelierSuitVariants(),
			},
			{
				Key: "prod.fabric", SKU: "ATLIER-FB-001", Name: "Premium Fabric - Wool blend", Description: "Seed fabric product for atelier production",
				BaseUOMCode: "MTR", AltUOMCode: "ROLL", AltUOMFactor: 10, TaxCode: "VAT15",
				CostPrice: 25.00, RetailPrice: 75.00, WholesalePrice: 60.00,
			},
		}
	}
	return []SampleProductTemplate{
		{
			Key: "prod.plain", SKU: "SEED-PLAIN", Name: "Standard Bottled Water 500ml", Description: "Seed plain product with BOX conversion",
			BaseUOMCode: "EA", AltUOMCode: "BOX", AltUOMFactor: 12, TaxCode: "VAT15",
			CostPrice: 1.00, RetailPrice: 2.50, WholesalePrice: 1.80,
		},
		{
			Key: "prod.variant", SKU: "SEED-VARIANT", Name: "Classic Cotton T-Shirt", Description: "Seed variant product with sizes",
			BaseUOMCode: "EA", AltUOMCode: "PACK", AltUOMFactor: 6, TaxCode: "VAT15",
			CostPrice: 25.00, RetailPrice: 65.00, WholesalePrice: 48.00,
			Variants: []SampleVariantTemplate{
				{SKU: "SEED-VARIANT-M", Name: "Medium / White", Attributes: map[string]any{"size": "M", "color": "White"}, Retail: 65.00, Wholesale: 48.00},
				{SKU: "SEED-VARIANT-L", Name: "Large / Black", Attributes: map[string]any{"size": "L", "color": "Black"}, Retail: 69.00, Wholesale: 50.00},
			},
		},
	}
}

// atelierSuitVariants builds the real apparel variant matrix for the bespoke
// atelier suit product: Color x Size variants plus a Custom Stitched service
// variant bound to the womens_suit_measurements spec template.
func atelierSuitVariants() []SampleVariantTemplate {
	colors := []struct {
		name string
		hex  string
		code string
	}{
		{name: "Black", hex: "#111827", code: "BLK"},
		{name: "Navy", hex: "#1E293B", code: "NVY"},
		{name: "Ivory", hex: "#F5F0E6", code: "IVR"},
	}
	sizes := []string{"S", "M", "L", "XL"}
	variants := make([]SampleVariantTemplate, 0, len(colors)*len(sizes)+1)
	for _, c := range colors {
		for _, size := range sizes {
			variants = append(variants, SampleVariantTemplate{
				SKU:  "ATLIER-WS-001-" + c.code + "-" + size,
				Name: c.name + " / " + size,
				Attributes: map[string]any{
					"color":     c.name,
					"color_hex": c.hex,
					"size":      size,
				},
				Retail:    450.00,
				Wholesale: 380.00,
			})
		}
	}
	variants = append(variants, SampleVariantTemplate{
		SKU:  "ATLIER-WS-001-CUSTOM",
		Name: "Custom Stitched",
		Attributes: map[string]any{
			"color":         "Custom",
			"size":          "Made-to-Measure",
			"service":       "custom_stitched",
			"spec_template": "womens_suit_measurements",
		},
		Retail:    520.00,
		Wholesale: 430.00,
	})
	return variants
}

// baseSpecTemplates returns the generic spec templates seeded for a profile.
// Apparel terminology lives strictly in tenantcatalog seed data.
func baseSpecTemplates(profile ProfileCode) []SpecTemplateSeed {
	if profile != ProfileApparelBespokeAtelier {
		return nil
	}
	return []SpecTemplateSeed{
		{
			Key:         "spec.womens_suit_measurements",
			Code:        "womens_suit_measurements",
			Name:        "Women's Suit Measurements",
			Description: "Bespoke women's suit measurement spec (cm) with stitching and fabric preferences",
			Schema: map[string]any{
				"type": "object",
				"required": []any{
					"bust", "waist", "hip", "length",
				},
				"properties": map[string]any{
					"bust":              map[string]any{"type": "number", "minimum": 60, "maximum": 160, "title": "Bust (cm)"},
					"waist":             map[string]any{"type": "number", "minimum": 50, "maximum": 150, "title": "Waist (cm)"},
					"hip":               map[string]any{"type": "number", "minimum": 60, "maximum": 170, "title": "Hip (cm)"},
					"shoulder":          map[string]any{"type": "number", "minimum": 25, "maximum": 65, "title": "Shoulder (cm)"},
					"sleeve_length":     map[string]any{"type": "number", "minimum": 40, "maximum": 80, "title": "Sleeve Length (cm)"},
					"length":            map[string]any{"type": "number", "minimum": 70, "maximum": 190, "title": "Length (cm)"},
					"fabric_preference": map[string]any{"type": "string", "enum": []any{"wool_blend", "linen", "silk", "cotton"}, "title": "Fabric Preference"},
					"stitching_style":   map[string]any{"type": "string", "enum": []any{"custom_stitched", "standard"}, "title": "Stitching"},
					"notes":             map[string]any{"type": "string", "title": "Notes"},
				},
			},
			PricingRules: map[string]any{
				"base_price":     0,
				"lead_time_days": 7,
				"fields": map[string]any{
					"stitching_style": map[string]any{
						"price_map":     map[string]any{"custom_stitched": 70, "standard": 0},
						"lead_time_map": map[string]any{"custom_stitched": 3, "standard": 0},
					},
				},
			},
			UISchema: map[string]any{
				"groups": []any{
					map[string]any{"key": "measurements", "title": "Measurements", "fields": []any{"bust", "waist", "hip", "shoulder", "sleeve_length", "length"}},
					map[string]any{"key": "preferences", "title": "Preferences", "fields": []any{"fabric_preference", "stitching_style", "notes"}},
				},
			},
		},
	}
}

// baseProductSpecLinks links seeded products to seeded spec templates.
func baseProductSpecLinks(profile ProfileCode) []ProductSpecLinkSeed {
	if profile != ProfileApparelBespokeAtelier {
		return nil
	}
	return []ProductSpecLinkSeed{
		{
			Key:              "psl.womens_suit_measurements",
			ProductKey:       "prod.womens_suit",
			SpecTemplateCode: "womens_suit_measurements",
			IsRequired:       true,
			SortOrder:        1,
		},
	}
}

// baseBOMTemplates returns default BOM templates for manufactured products.
func baseBOMTemplates(profile ProfileCode) []BOMTemplateSeed {
	if profile != ProfileApparelBespokeAtelier {
		return nil
	}
	return []BOMTemplateSeed{
		{
			Key:            "bom.womens_suit",
			ProductKey:     "prod.womens_suit",
			Code:           "ATLIER-WS-001-BOM",
			Name:           "Women's Tailored Suit Default BOM",
			OutputQuantity: 1,
			OutputUOMCode:  "PCS",
			IsDefault:      true,
			Lines: []BOMLineSeed{
				{
					ComponentProductKey: "prod.fabric",
					Quantity:            3.5,
					UOMCode:             "MTR",
					ScrapPercentage:     5,
					SortOrder:           1,
				},
			},
		},
	}
}

func baseChartOfAccounts() []ChartOfAccountTemplate {
	return []ChartOfAccountTemplate{
		{Key: "coa.1000", Code: "1000", Name: "Assets", Type: "asset"},
		{Key: "coa.1010", Code: "1010", Name: "Cash on Hand (SAR)", Type: "asset", ParentCode: "1000"},
		{Key: "coa.1020", Code: "1020", Name: "Card & Geidea Clearing", Type: "asset", ParentCode: "1000"},
		{Key: "coa.1100", Code: "1100", Name: "Accounts Receivable", Type: "asset", ParentCode: "1000"},
		{Key: "coa.1200", Code: "1200", Name: "Merchandise Inventory", Type: "asset", ParentCode: "1000"},
		{Key: "coa.1310", Code: "1310", Name: "Work In Progress / Raw Materials Inventory", Type: "asset", ParentCode: "1000"},
		{Key: "coa.1320", Code: "1320", Name: "Finished Goods Inventory", Type: "asset", ParentCode: "1000"},
		{Key: "coa.2000", Code: "2000", Name: "Liabilities", Type: "liability"},
		{Key: "coa.2010", Code: "2010", Name: "Accounts Payable", Type: "liability", ParentCode: "2000"},
		{Key: "coa.2100", Code: "2100", Name: "VAT Output Payable (15%)", Type: "liability", ParentCode: "2000"},
		{Key: "coa.3000", Code: "3000", Name: "Owner Equity", Type: "equity"},
		{Key: "coa.4000", Code: "4000", Name: "Sales Revenue", Type: "revenue"},
		{Key: "coa.5000", Code: "5000", Name: "Cost of Goods Sold", Type: "expense"},
		{Key: "coa.5110", Code: "5110", Name: "COGS Material Variance / Raw Materials", Type: "expense", ParentCode: "5000"},
		{Key: "coa.5210", Code: "5210", Name: "Subcontract Labor / Manufacturing Cost", Type: "expense", ParentCode: "5000"},
		{Key: "coa.6000", Code: "6000", Name: "Operating Expenses", Type: "expense"},
	}
}

func baseGLMappings() []GLMappingTemplate {
	return []GLMappingTemplate{
		{Key: "glm.cash", MappingType: "cash", AccountCode: "1010"},
		{Key: "glm.card_clearing", MappingType: "card_clearing", AccountCode: "1020"},
		{Key: "glm.ar", MappingType: "ar", AccountCode: "1100"},
		{Key: "glm.inventory", MappingType: "inventory", AccountCode: "1200"},
		{Key: "glm.ap", MappingType: "ap", AccountCode: "2010"},
		{Key: "glm.vat_payable", MappingType: "vat_payable", AccountCode: "2100"},
		{Key: "glm.sales_revenue", MappingType: "sales_revenue", AccountCode: "4000"},
		{Key: "glm.cogs", MappingType: "cogs", AccountCode: "5000"},
		{Key: "glm.subcontract_labor_expense", MappingType: "subcontract_labor_expense", AccountCode: "5210"},
		{Key: "glm.manufacturing_cost", MappingType: "manufacturing_cost", AccountCode: "5210"},
		{Key: "glm.cogs_material_variance", MappingType: "cogs_material_variance", AccountCode: "5110"},
		{Key: "glm.raw_materials", MappingType: "raw_materials", AccountCode: "5110"},
		{Key: "glm.inventory_raw_materials", MappingType: "inventory_raw_materials", AccountCode: "1310"},
		{Key: "glm.work_in_progress", MappingType: "work_in_progress", AccountCode: "1310"},
		{Key: "glm.finished_goods", MappingType: "finished_goods", AccountCode: "1320"},
	}
}

// DomainBundleForProfile builds the complete §2A domain seed bundle for a profile.
func DomainBundleForProfile(profile ProfileCode) DomainBundle {
	return DomainBundle{
		UOMs:                   baseUOMs(profile),
		PackagingTemplates:     basePackagingTemplates(profile),
		PolicyDefinitions:      basePolicyDefinitions(),
		PolicyRules:            basePolicyRules(profile),
		ApprovalPolicies:       baseApprovalPolicies(profile),
		NotificationEventTypes: baseNotificationEventTypes(),
		NotificationChannels:   baseNotificationChannels(),
		NotificationTemplates:  baseNotificationTemplates(),
		NotificationRules:      baseNotificationRules(profile),
		TaxCategories:          baseTaxCategories(profile),
		PaymentTerms:           basePaymentTerms(),
		PaymentMethods:         []string{"cash", "card", "split", "credit"},
		PrintTemplates:         basePrintTemplates(),
		RoleTemplates:          baseRoleTemplates(profile),
		PriceLists:             basePriceLists(),
		Products:               baseProducts(profile),
		SpecTemplates:          baseSpecTemplates(profile),
		ProductSpecLinks:       baseProductSpecLinks(profile),
		BOMTemplates:           baseBOMTemplates(profile),
		ChartOfAccounts:        baseChartOfAccounts(),
		GLMappings:             baseGLMappings(),
	}
}

// BuildReleaseSnapshot builds the deterministic canonical snapshot published to master DB.
func BuildReleaseSnapshot() ReleaseSnapshot {
	domains := make(map[ProfileCode]DomainBundle, len(Profiles))
	for code := range Profiles {
		domains[code] = DomainBundleForProfile(code)
	}
	return ReleaseSnapshot{
		SchemaVersion:    2,
		Modules:          GoldenCatalog(),
		Permissions:      DomainPermissions(),
		Profiles:         Profiles,
		Domains:          domains,
		LocalePacks:      LocalePacks(),
		IntegrationPacks: IntegrationPacks(),
		VerticalProfiles: VerticalProfiles(),
	}
}

// ContentHash computes a deterministic SHA-256 hex digest of any JSON-serializable catalog value.
func ContentHash(v any) string {
	b, _ := json.Marshal(v)
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}
