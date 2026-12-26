package tenantcatalog

// SMEThemePalette defines the complete Nembus Lite (React Native SME) color and
// ergonomics design tokens.
type SMEThemePalette struct {
	Preset             string            `json:"preset"`
	Primary            string            `json:"primary"`
	Navy               string            `json:"navy"`
	Accent             string            `json:"accent"`
	Canvas             string            `json:"canvas"`
	Surface            string            `json:"surface"`
	Border             string            `json:"border"`
	Success            string            `json:"success"`
	Warning            string            `json:"warning"`
	Danger             string            `json:"danger"`
	BillPrinted        string            `json:"bill_printed"`
	WhatsApp           string            `json:"whatsapp"`
	MinTapTargetDP     int               `json:"min_tap_target_dp"`
	BodyFontSP         int               `json:"body_font_sp"`
	TabletBreakpointDP int               `json:"tablet_breakpoint_dp"`
	UndoSnackbarMS     int               `json:"undo_snackbar_ms"`
	OwnerPINDigits     int               `json:"owner_pin_digits"`
	SemanticStatusMap  map[string]string `json:"semantic_status_map"`
}

// SMEOnboardingScreen represents one pre-dashboard onboarding screen.
type SMEOnboardingScreen struct {
	Order       int    `json:"order"`
	Code        string `json:"code"`
	Name        string `json:"name"`
	RouteKey    string `json:"route_key"`
	Icon        string `json:"icon"`
	Color       string `json:"color"`
	Description string `json:"description"`
}

// SMESubmenu represents a task-driven SME screen, bottom sheet, or quick action.
type SMESubmenu struct {
	Order            int      `json:"order"`
	Code             string   `json:"code"`
	Name             string   `json:"name"`
	EnterpriseLabel  string   `json:"enterprise_label,omitempty"`
	RouteKey         string   `json:"route_key"`
	Icon             string   `json:"icon"`
	Color            string   `json:"color"`
	APIEndpoints     []string `json:"api_endpoints,omitempty"`
	Presentation     string   `json:"presentation"` // screen | bottom_sheet | modal | inline
	RequiresOwnerPIN bool     `json:"requires_owner_pin,omitempty"`
	SupportsUndo     bool     `json:"supports_undo,omitempty"`
	RequiresAddon    string   `json:"requires_addon,omitempty"`
}

// SMEMenu groups related SME tasks under a Bottom Tab module.
type SMEMenu struct {
	Order    int          `json:"order"`
	Code     string       `json:"code"`
	Name     string       `json:"name"`
	RouteKey string       `json:"route_key"`
	Icon     string       `json:"icon"`
	Color    string       `json:"color"`
	Submenus []SMESubmenu `json:"submenus"`
}

// SMETabModule represents one of the 5 bottom-tab pillars in Nembus Lite (React Native).
type SMETabModule struct {
	TabPosition          int       `json:"tab_position"`
	Code                 string    `json:"code"`
	Name                 string    `json:"name"`
	ShortLabel           string    `json:"short_label"`
	RouteKey             string    `json:"route_key"`
	Icon                 string    `json:"icon"`
	Color                string    `json:"color"`
	IsCenterFAB          bool      `json:"is_center_fab,omitempty"`
	TabletExpandsSidebar bool      `json:"tablet_expands_sidebar,omitempty"`
	Menus                []SMEMenu `json:"menus"`
}

// SMEAddonToggle defines an opt-in enterprise capability that SMEs can unlock as they grow.
type SMEAddonToggle struct {
	Code           string `json:"code"`
	Name           string `json:"name"`
	Icon           string `json:"icon"`
	Color          string `json:"color"`
	DefaultEnabled bool   `json:"default_enabled"`
	Effect         string `json:"effect"`
}

// SMEGoldenCatalogEnvelope is the canonical A-to-Z Nembus Lite (SME) catalog
// published inside Metadata["sme_catalog"] for React Native clients.
type SMEGoldenCatalogEnvelope struct {
	AppName            string                `json:"app_name"`
	Platform           string                `json:"platform"`
	Mode               string                `json:"mode"`
	BusinessVertical   string                `json:"business_vertical"` // retail | cafe
	Version            string                `json:"version"`
	Theme              SMEThemePalette       `json:"theme"`
	OnboardingFlow     []SMEOnboardingScreen `json:"onboarding_flow"`
	Tabs               []SMETabModule        `json:"tabs"`
	OptInAddons        []SMEAddonToggle      `json:"opt_in_addons"`
	MicrocopyOverrides map[string]string     `json:"microcopy_overrides"`
	RoleCapabilities   RoleCapabilities      `json:"role_capabilities"`
}

type RoleCapabilities struct {
	RoleMode         string `json:"role_mode"`         // "manager" | "operator"
	CanApprove       bool   `json:"can_approve"`
	CanCloseShift    bool   `json:"can_close_shift"`
	CanViewReports   bool   `json:"can_view_reports"`
	CanSwitchStore   bool   `json:"can_switch_store"`
	HasWorkOrders    bool   `json:"has_work_orders"`
}

func smeSemanticStatusMap(includeRestaurant bool) map[string]string {
	m := map[string]string{
		"paid":         "#10B981",
		"in_stock":     "#10B981",
		"low_stock":    "#F79009",
		"pending":      "#F79009",
		"overdue":      "#EA2929",
		"out_of_stock": "#EA2929",
		"voided":       "#EA2929",
		"whatsapp":     "#16A34A",
	}
	if includeRestaurant {
		m["table_free"] = "#10B981"
		m["kds_ready"] = "#10B981"
		m["table_busy"] = "#F79009"
		m["bill_printed"] = "#7C3AED"
	}
	return m
}

func smeOnboardingFlow(primary, navy string) []SMEOnboardingScreen {
	return []SMEOnboardingScreen{
		{
			Order:       0,
			Code:        "sme_splash",
			Name:        "Splash Screen",
			RouteKey:    "/sme/splash",
			Icon:        "sparkles",
			Color:       navy,
			Description: "Branded Nembus Lite launch screen with online connectivity check.",
		},
		{
			Order:       1,
			Code:        "sme_select_shop",
			Name:        "Select Your Shop",
			RouteKey:    "/sme/tenant",
			Icon:        "store",
			Color:       primary,
			Description: "Search and select active tenant via GET /api/tenants/active & /api/tenants/:slug.",
		},
		{
			Order:       2,
			Code:        "sme_sign_in",
			Name:        "Sign In",
			RouteKey:    "/sme/login",
			Icon:        "lock",
			Color:       primary,
			Description: "Authenticate with Email/Password, 4-Digit Staff PIN, or Biometric.",
		},
	}
}

func smeTabHome(primary, navy string) SMETabModule {
	return SMETabModule{
		TabPosition: 1,
		Code:        "sme_home",
		Name:        "Home (Dashboard)",
		ShortLabel:  "Home",
		RouteKey:    "/sme/home",
		Icon:        "home",
		Color:       primary,
		Menus: []SMEMenu{
			{
				Order:    1,
				Code:     "home_todays_overview",
				Name:     "Today's Overview",
				RouteKey: "/sme/home/overview",
				Icon:     "bar-chart-2",
				Color:    navy,
				Submenus: []SMESubmenu{
					{
						Order:        1,
						Code:         "check_todays_sales",
						Name:         "Check Today's Sales",
						RouteKey:     "/sme/home/sales",
						Icon:         "trending-up",
						Color:        "#10B981",
						APIEndpoints: []string{"GET /api/pos/stores/:store_id/transactions"},
						Presentation: "inline",
					},
					{
						Order:        2,
						Code:         "collect_pending_money",
						Name:         "Collect Pending Money",
						RouteKey:     "/sme/customers",
						Icon:         "wallet",
						Color:        "#F79009",
						APIEndpoints: []string{"GET /api/customers", "GET /api/invoices/overdue"},
						Presentation: "screen",
					},
					{
						Order:        3,
						Code:         "review_alerts",
						Name:         "Review Alerts",
						RouteKey:     "/sme/home/alerts",
						Icon:         "bell",
						Color:        "#EA2929",
						APIEndpoints: []string{"WS /api/ws/notifications", "GET /api/approvals"},
						Presentation: "screen",
					},
				},
			},
			{
				Order:    2,
				Code:     "home_my_shift",
				Name:     "My Shift",
				RouteKey: "/sme/home/shift",
				Icon:     "clock",
				Color:    primary,
				Submenus: []SMESubmenu{
					{
						Order:           1,
						Code:            "start_day",
						Name:            "Start Day (Cash in Drawer)",
						EnterpriseLabel: "Open Cashier Session / Opening Float",
						RouteKey:        "/sme/home/shift/start",
						Icon:            "play-circle",
						Color:           "#10B981",
						APIEndpoints:    []string{"POST /api/cashier-sessions", "GET /api/cashier-sessions/active/:cashier_id"},
						Presentation:    "bottom_sheet",
					},
					{
						Order:           2,
						Code:            "end_day_count_cash",
						Name:            "End Day & Count Cash",
						EnterpriseLabel: "Close Session / Z-Report Reconciliation",
						RouteKey:        "/sme/home/shift/end",
						Icon:            "check-circle",
						Color:           primary,
						APIEndpoints:    []string{"PUT /api/cashier-sessions/:id/close", "GET /api/reports/z-report"},
						Presentation:    "bottom_sheet",
					},
				},
			},
		},
	}
}

func smeTabSell(primary, navy string) SMETabModule {
	return SMETabModule{
		TabPosition: 2,
		Code:        "sme_sell",
		Name:        "Sell (POS & Quick Bill)",
		ShortLabel:  "Sell",
		RouteKey:    "/sme/sell",
		Icon:        "plus-circle",
		Color:       primary,
		IsCenterFAB: true,
		Menus: []SMEMenu{
			{
				Order:    1,
				Code:     "sell_quick_bill",
				Name:     "Quick Bill",
				RouteKey: "/sme/sell/quick-bill",
				Icon:     "receipt",
				Color:    primary,
				Submenus: []SMESubmenu{
					{
						Order:        1,
						Code:         "add_item_to_bill",
						Name:         "Add Item to Bill",
						RouteKey:     "/sme/sell/catalog",
						Icon:         "grid",
						Color:        primary,
						APIEndpoints: []string{"GET /api/pos/stores/:store_id/products", "POST /api/carts"},
						Presentation: "screen",
						SupportsUndo: true,
					},
					{
						Order:        2,
						Code:         "scan_barcode",
						Name:         "Scan Barcode (Camera)",
						RouteKey:     "/sme/sell/scan",
						Icon:         "scan-barcode",
						Color:        primary,
						APIEndpoints: []string{"GET /api/pos/stores/:store_id/products/search"},
						Presentation: "modal",
					},
					{
						Order:            3,
						Code:             "apply_discount",
						Name:             "Apply Discount",
						EnterpriseLabel:  "Supervisor Override Required",
						RouteKey:         "/sme/sell/discount",
						Icon:             "percent",
						Color:            "#F79009",
						APIEndpoints:     []string{"POST /api/auth/authorize-action"},
						Presentation:     "bottom_sheet",
						RequiresOwnerPIN: true,
					},
					{
						Order:        4,
						Code:         "hold_park_bill",
						Name:         "Hold / Park Bill",
						RouteKey:     "/sme/sell/held",
						Icon:         "pause-circle",
						Color:        "#F79009",
						APIEndpoints: []string{"GET /api/carts", "POST /api/carts"},
						Presentation: "bottom_sheet",
					},
					{
						Order:        5,
						Code:         "take_payment",
						Name:         "Take Payment",
						RouteKey:     "/sme/sell/payment",
						Icon:         "credit-card",
						Color:        "#10B981",
						APIEndpoints: []string{"POST /api/pos/transactions", "POST /api/pos/payments"},
						Presentation: "bottom_sheet",
					},
					{
						Order:        6,
						Code:         "send_print_receipt",
						Name:         "Send / Print Receipt",
						RouteKey:     "/sme/sell/receipt",
						Icon:         "printer",
						Color:        "#16A34A",
						APIEndpoints: []string{"GET /api/pos/transactions/:id/full", "GET /api/zatca/receipt-qr"},
						Presentation: "modal",
					},
				},
			},
			{
				Order:    2,
				Code:     "sell_past_bills_returns",
				Name:     "Past Bills & Returns",
				RouteKey: "/sme/sell/past-bills",
				Icon:     "history",
				Color:    navy,
				Submenus: []SMESubmenu{
					{
						Order:        1,
						Code:         "find_past_bill",
						Name:         "Find Past Bill",
						RouteKey:     "/sme/sell/past-bills/list",
						Icon:         "search",
						Color:        navy,
						APIEndpoints: []string{"GET /api/pos/stores/:store_id/transactions"},
						Presentation: "screen",
					},
					{
						Order:            2,
						Code:             "refund_return_item",
						Name:             "Refund / Return Item",
						RouteKey:         "/sme/sell/past-bills/refund",
						Icon:             "rotate-ccw",
						Color:            "#F79009",
						APIEndpoints:     []string{"POST /api/pos/returns", "POST /api/auth/authorize-action"},
						Presentation:     "bottom_sheet",
						RequiresOwnerPIN: true,
					},
					{
						Order:            3,
						Code:             "void_bill",
						Name:             "Void Bill",
						RouteKey:         "/sme/sell/past-bills/void",
						Icon:             "x-circle",
						Color:            "#EA2929",
						APIEndpoints:     []string{"POST /api/pos/transactions/:id/void", "POST /api/auth/authorize-action"},
						Presentation:     "bottom_sheet",
						RequiresOwnerPIN: true,
					},
				},
			},
		},
	}
}

func smeCustomersMenu(primary string) SMEMenu {
	return SMEMenu{
		Order:    1,
		Code:     "customers_credit",
		Name:     "Customers (Credit / Udhaar)",
		RouteKey: "/sme/customers",
		Icon:     "users",
		Color:    "#F79009",
		Submenus: []SMESubmenu{
			{
				Order:        1,
				Code:         "add_customer",
				Name:         "Add Customer",
				RouteKey:     "/sme/customers/add",
				Icon:         "user-plus",
				Color:        primary,
				APIEndpoints: []string{"POST /api/customers"},
				Presentation: "bottom_sheet",
			},
			{
				Order:           2,
				Code:            "view_who_owes_me",
				Name:            "View Who Owes Me",
				EnterpriseLabel: "Business Partner Ledger / Outstanding AR",
				RouteKey:        "/sme/customers/credit",
				Icon:            "wallet",
				Color:           "#EA2929",
				APIEndpoints:    []string{"GET /api/customers", "GET /api/invoices/overdue"},
				Presentation:    "screen",
			},
			{
				Order:        3,
				Code:         "record_payment_received",
				Name:         "Record Payment Received",
				RouteKey:     "/sme/customers/payment",
				Icon:         "banknote",
				Color:        "#10B981",
				APIEndpoints: []string{"POST /api/invoices/:id/payments"},
				Presentation: "bottom_sheet",
			},
			{
				Order:        4,
				Code:         "send_payment_reminder",
				Name:         "Send Payment Reminder (WhatsApp)",
				RouteKey:     "/sme/customers/remind",
				Icon:         "message-circle",
				Color:        "#16A34A",
				APIEndpoints: []string{"POST /api/notifications/send"},
				Presentation: "inline",
			},
		},
	}
}

func smeTabCustomersRetail(primary string) SMETabModule {
	return SMETabModule{
		TabPosition: 3,
		Code:        "sme_customers",
		Name:        "Customers (Credit / Udhaar)",
		ShortLabel:  "Customers",
		RouteKey:    "/sme/customers",
		Icon:        "users",
		Color:       "#F79009",
		Menus: []SMEMenu{
			smeCustomersMenu(primary),
		},
	}
}

func smeTabOrdersTablesCafe(primary, navy string) SMETabModule {
	return SMETabModule{
		TabPosition: 3,
		Code:        "sme_orders_tables",
		Name:        "Orders & Tables",
		ShortLabel:  "Tables",
		RouteKey:    "/sme/tables",
		Icon:        "utensils",
		Color:       "#F79009",
		Menus: []SMEMenu{
			{
				Order:    1,
				Code:     "tables_floor",
				Name:     "Tables",
				RouteKey: "/sme/tables/floor",
				Icon:     "layout-grid",
				Color:    "#10B981",
				Submenus: []SMESubmenu{
					{
						Order:        1,
						Code:         "open_table",
						Name:         "Open Table",
						RouteKey:     "/sme/tables/open",
						Icon:         "plus-square",
						Color:        "#10B981",
						APIEndpoints: []string{"GET /api/restaurant/tables", "POST /api/restaurant/orders"},
						Presentation: "bottom_sheet",
					},
					{
						Order:        2,
						Code:         "move_merge_table",
						Name:         "Move / Merge Table",
						RouteKey:     "/sme/tables/move",
						Icon:         "arrow-left-right",
						Color:        "#F79009",
						APIEndpoints: []string{"POST /api/restaurant/tables/:id/transfer"},
						Presentation: "bottom_sheet",
					},
					{
						Order:        3,
						Code:         "settle_table_bill",
						Name:         "Settle Table Bill",
						RouteKey:     "/sme/tables/settle",
						Icon:         "banknote",
						Color:        "#7C3AED",
						APIEndpoints: []string{"POST /api/restaurant/orders/:id/settle"},
						Presentation: "bottom_sheet",
					},
				},
			},
			{
				Order:    2,
				Code:     "kitchen_screen_kds",
				Name:     "Kitchen Screen (KDS)",
				RouteKey: "/sme/tables/kds",
				Icon:     "chef-hat",
				Color:    navy,
				Submenus: []SMESubmenu{
					{
						Order:        1,
						Code:         "view_incoming_orders",
						Name:         "View Incoming Orders",
						RouteKey:     "/sme/tables/kds/queue",
						Icon:         "clipboard-list",
						Color:        "#10B981",
						APIEndpoints: []string{"GET /api/kitchen/orders"},
						Presentation: "screen",
					},
					{
						Order:        2,
						Code:         "mark_ready_served",
						Name:         "Mark Ready / Served",
						RouteKey:     "/sme/tables/kds/status",
						Icon:         "check-check",
						Color:        primary,
						APIEndpoints: []string{"PATCH /api/kitchen/orders/:id/status"},
						Presentation: "inline",
						SupportsUndo: true,
					},
				},
			},
			{
				Order:    3,
				Code:     "menu_modifiers",
				Name:     "Menu & Modifiers",
				RouteKey: "/sme/tables/menu",
				Icon:     "book-open",
				Color:    primary,
				Submenus: []SMESubmenu{
					{
						Order:        1,
						Code:         "edit_menu_item",
						Name:         "Edit Menu Item (Available / Sold Out)",
						RouteKey:     "/sme/tables/menu/items",
						Icon:         "toggle-right",
						Color:        "#10B981",
						APIEndpoints: []string{"GET /api/restaurant/menu-items", "PATCH /api/restaurant/menu-items/:id"},
						Presentation: "screen",
					},
					{
						Order:        2,
						Code:         "add_modifier_combo",
						Name:         "Add Modifier / Combo",
						RouteKey:     "/sme/tables/menu/modifiers",
						Icon:         "sliders",
						Color:        "#F79009",
						APIEndpoints: []string{"GET /api/restaurant/modifiers", "POST /api/restaurant/modifiers"},
						Presentation: "bottom_sheet",
					},
				},
			},
			{
				Order:    4,
				Code:     "spoilage_waste",
				Name:     "Spoilage",
				RouteKey: "/sme/tables/spoilage",
				Icon:     "trash-2",
				Color:    "#EA2929",
				Submenus: []SMESubmenu{
					{
						Order:           1,
						Code:            "log_spoilage_waste",
						Name:            "Log Spoilage / Broken Items",
						EnterpriseLabel: "Waste Log Entry",
						RouteKey:        "/sme/tables/spoilage/new",
						Icon:            "alert-octagon",
						Color:           "#EA2929",
						APIEndpoints:    []string{"POST /api/restaurant/waste-logs"},
						Presentation:    "bottom_sheet",
					},
				},
			},
		},
	}
}

func smeTabStock(primary, navy string) SMETabModule {
	return SMETabModule{
		TabPosition: 4,
		Code:        "sme_stock",
		Name:        "Stock (Products & Inventory)",
		ShortLabel:  "Stock",
		RouteKey:    "/sme/stock",
		Icon:        "package",
		Color:       primary,
		Menus: []SMEMenu{
			{
				Order:    1,
				Code:     "stock_my_items",
				Name:     "My Items",
				RouteKey: "/sme/stock/items",
				Icon:     "box",
				Color:    primary,
				Submenus: []SMESubmenu{
					{
						Order:        1,
						Code:         "add_new_item",
						Name:         "Add New Item",
						RouteKey:     "/sme/stock/items/add",
						Icon:         "plus",
						Color:        "#10B981",
						APIEndpoints: []string{"POST /api/products"},
						Presentation: "bottom_sheet",
					},
					{
						Order:        2,
						Code:         "update_price_stock",
						Name:         "Update Price or Stock",
						RouteKey:     "/sme/stock/items/inline-edit",
						Icon:         "edit-3",
						Color:        primary,
						APIEndpoints: []string{"PUT /api/products/:id", "POST /api/inventory/movements"},
						Presentation: "inline",
						SupportsUndo: true,
					},
					{
						Order:        3,
						Code:         "organize_categories",
						Name:         "Organize Categories",
						RouteKey:     "/sme/stock/categories",
						Icon:         "folder",
						Color:        navy,
						APIEndpoints: []string{"GET /api/categories", "POST /api/categories"},
						Presentation: "screen",
					},
				},
			},
			{
				Order:    2,
				Code:     "stock_in_receive",
				Name:     "Stock In (Receive)",
				RouteKey: "/sme/stock/receive",
				Icon:     "package-plus",
				Color:    "#10B981",
				Submenus: []SMESubmenu{
					{
						Order:           1,
						Code:            "receive_new_stock",
						Name:            "Receive New Stock",
						EnterpriseLabel: "Create Goods Receipt Note (GRN)",
						RouteKey:        "/sme/stock/receive/grn",
						Icon:            "truck",
						Color:           "#10B981",
						APIEndpoints:    []string{"POST /api/purchasing/goods-receipts"},
						Presentation:    "bottom_sheet",
					},
					{
						Order:        2,
						Code:         "create_purchase_order",
						Name:         "Create Purchase Order",
						RouteKey:     "/sme/stock/receive/po",
						Icon:         "file-plus",
						Color:        primary,
						APIEndpoints: []string{"POST /api/purchase-orders"},
						Presentation: "screen",
					},
				},
			},
			{
				Order:    3,
				Code:     "stock_check_audits",
				Name:     "Check Stock (Audits)",
				RouteKey: "/sme/stock/check",
				Icon:     "clipboard-check",
				Color:    "#F79009",
				Submenus: []SMESubmenu{
					{
						Order:           1,
						Code:            "check_fix_stock",
						Name:            "Check & Fix Stock",
						EnterpriseLabel: "Stock Count & Variance Reconciliation",
						RouteKey:        "/sme/stock/check/count",
						Icon:            "check-square",
						Color:           "#F79009",
						APIEndpoints:    []string{"POST /api/inventory/counts", "POST /api/inventory/counts/:id/reconcile"},
						Presentation:    "screen",
					},
					{
						Order:           2,
						Code:            "move_stock_branches",
						Name:            "Move Stock Between Branches",
						EnterpriseLabel: "Inter-Store Transfer",
						RouteKey:        "/sme/stock/check/transfer",
						Icon:            "git-branch",
						Color:           navy,
						APIEndpoints:    []string{"POST /api/inventory/transfers"},
						Presentation:    "screen",
						RequiresAddon:   "multi_branch",
					},
				},
			},
		},
	}
}

func smeTabMore(primary, navy string, includeCustomers bool) SMETabModule {
	var menus []SMEMenu
	order := 1

	if includeCustomers {
		cust := smeCustomersMenu(primary)
		cust.Order = order
		menus = append(menus, cust)
		order++
	}

	menus = append(menus,
		SMEMenu{
			Order:    order,
			Code:     "suppliers_payouts",
			Name:     "Suppliers",
			RouteKey: "/sme/more/suppliers",
			Icon:     "truck",
			Color:    navy,
			Submenus: []SMESubmenu{
				{
					Order:        1,
					Code:         "add_supplier",
					Name:         "Add Supplier",
					RouteKey:     "/sme/more/suppliers/add",
					Icon:         "plus-circle",
					Color:        primary,
					APIEndpoints: []string{"POST /api/suppliers"},
					Presentation: "bottom_sheet",
				},
				{
					Order:        2,
					Code:         "pay_supplier",
					Name:         "Pay Supplier",
					RouteKey:     "/sme/more/suppliers/pay",
					Icon:         "credit-card",
					Color:        "#10B981",
					APIEndpoints: []string{"POST /api/suppliers/:id/payments"},
					Presentation: "bottom_sheet",
				},
			},
		},
		SMEMenu{
			Order:    order + 1,
			Code:     "money_reports",
			Name:     "Money & Reports",
			RouteKey: "/sme/more/reports",
			Icon:     "bar-chart-3",
			Color:    primary,
			Submenus: []SMESubmenu{
				{
					Order:        1,
					Code:         "view_daily_weekly_sales",
					Name:         "View Daily / Weekly Sales",
					RouteKey:     "/sme/more/reports/sales",
					Icon:         "bar-chart",
					Color:        primary,
					APIEndpoints: []string{"GET /api/pos/stores/:store_id/transactions"},
					Presentation: "screen",
				},
				{
					Order:        2,
					Code:         "view_past_bills_invoices",
					Name:         "View Past Bills & Invoices",
					RouteKey:     "/sme/more/reports/invoices",
					Icon:         "file-spreadsheet",
					Color:        navy,
					APIEndpoints: []string{"GET /api/invoices", "GET /api/invoices/stats"},
					Presentation: "screen",
				},
				{
					Order:        3,
					Code:         "export_summary",
					Name:         "Export Summary (PDF / CSV)",
					RouteKey:     "/sme/more/reports/export",
					Icon:         "share-2",
					Color:        "#10B981",
					APIEndpoints: []string{"GET /api/reports/z-report"},
					Presentation: "inline",
				},
			},
		},
		SMEMenu{
			Order:    order + 2,
			Code:     "approvals_staff",
			Name:     "Approvals & Staff",
			RouteKey: "/sme/more/approvals-staff",
			Icon:     "shield-check",
			Color:    "#EA2929",
			Submenus: []SMESubmenu{
				{
					Order:        1,
					Code:         "approve_requests",
					Name:         "Approve Requests",
					RouteKey:     "/sme/more/approvals",
					Icon:         "check-square",
					Color:        "#EA2929",
					APIEndpoints: []string{"GET /api/approvals", "POST /api/approvals/:id/approve", "POST /api/approvals/:id/reject"},
					Presentation: "screen",
				},
				{
					Order:        2,
					Code:         "add_staff_set_pin",
					Name:         "Add Staff & Set PIN",
					RouteKey:     "/sme/more/staff",
					Icon:         "key-round",
					Color:        navy,
					APIEndpoints: []string{"GET /api/users", "POST /api/users"},
					Presentation: "screen",
				},
			},
		},
		SMEMenu{
			Order:    order + 3,
			Code:     "settings_addons",
			Name:     "Settings & Add-ons",
			RouteKey: "/sme/more/settings",
			Icon:     "settings",
			Color:    navy,
			Submenus: []SMESubmenu{
				{
					Order:        1,
					Code:         "shop_profile_tax",
					Name:         "Shop Profile & Tax",
					RouteKey:     "/sme/more/settings/shop",
					Icon:         "store",
					Color:        primary,
					APIEndpoints: []string{"GET /api/organizations", "GET /api/tax-categories"},
					Presentation: "screen",
				},
				{
					Order:        2,
					Code:         "hardware_receipts",
					Name:         "Hardware & Receipts",
					RouteKey:     "/sme/more/settings/hardware",
					Icon:         "printer",
					Color:        "#16A34A",
					APIEndpoints: []string{"GET /api/receipt-templates"},
					Presentation: "screen",
				},
				{
					Order:        3,
					Code:         "advanced_modules_optin",
					Name:         "Advanced Modules (Opt-in)",
					RouteKey:     "/sme/more/settings/addons",
					Icon:         "sparkles",
					Color:        "#7C3AED",
					APIEndpoints: []string{"GET /api/org-policies", "PUT /api/org-policies"},
					Presentation: "screen",
				},
			},
		},
	)

	return SMETabModule{
		TabPosition:          5,
		Code:                 "sme_more",
		Name:                 "More (People, Money & Settings)",
		ShortLabel:           "More",
		RouteKey:             "/sme/more",
		Icon:                 "menu",
		Color:                navy,
		TabletExpandsSidebar: true,
		Menus:                menus,
	}
}

func smeOptInAddons(primary, navy string) []SMEAddonToggle {
	return []SMEAddonToggle{
		{
			Code:           "zatca",
			Name:           "ZATCA E-Invoicing",
			Icon:           "qr-code",
			Color:          primary,
			DefaultEnabled: true,
			Effect:         "Adds Phase 2 TLV QR code to digital and thermal receipts.",
		},
		{
			Code:           "multi_branch",
			Name:           "Multi-Branch Transfers",
			Icon:           "git-branch",
			Color:          navy,
			DefaultEnabled: false,
			Effect:         "Unlocks Move Stock Between Branches tab inside Stock.",
		},
		{
			Code:           "batch_expiry",
			Name:           "Batch & Expiry Tracking",
			Icon:           "calendar-clock",
			Color:          "#F79009",
			DefaultEnabled: false,
			Effect:         "Enables batch number and expiry date tracking on products and stock counts.",
		},
		{
			Code:           "sap_sync",
			Name:           "SAP Sync",
			Icon:           "refresh-cw",
			Color:          "#7C3AED",
			DefaultEnabled: false,
			Effect:         "Enables automated ERP staging synchronization for growing SMEs.",
		},
	}
}

// SMEGoldenCatalogAtelier returns the specialized Nembus Lite Atelier SME Golden
// Catalog. Supports work orders, fabric allocation, karigar workflow, and quality
// finishing. Role-gated: Manager (Approvals, Shift Close, Store Switcher) vs
// Operator (Sell, Stock, Customers / Orders / Work Orders).
func SMEGoldenCatalogAtelier() SMEGoldenCatalogEnvelope {
	const primary = "#7C3AED"
	const navy = "#1E1333"
	return SMEGoldenCatalogEnvelope{
		AppName:          "Nembus Lite",
		Platform:         "react_native",
		Mode:             "online_sme",
		BusinessVertical: "atelier",
		Version:          "2.0.0",
		Theme: SMEThemePalette{
			Preset:             "atelier-plum",
			Primary:            primary,
			Navy:               navy,
			Accent:             "#10B981",
			Canvas:             "#F5F3FF",
			Surface:            "#FFFFFF",
			Border:             "#E5E7EB",
			Success:            "#10B981",
			Warning:            "#F79009",
			Danger:             "#EA2929",
			BillPrinted:        "#7C3AED",
			WhatsApp:           "#16A34A",
			MinTapTargetDP:     48,
			BodyFontSP:         15,
			TabletBreakpointDP: 768,
			UndoSnackbarMS:     3200,
			OwnerPINDigits:     4,
			SemanticStatusMap:  smeSemanticStatusMap(false),
		},
		OnboardingFlow: smeOnboardingFlow(primary, navy),
		Tabs: []SMETabModule{
			smeTabHomeAtelier(primary, navy),
			smeTabSell(primary, navy),
			smeTabCustomersAtelier(primary),
			smeTabStock(primary, navy),
			smeTabMore(primary, navy, false),
		},
		OptInAddons:        smeOptInAddons(primary, navy),
		MicrocopyOverrides: smeMicrocopyOverrides(false),
		RoleCapabilities: RoleCapabilities{
			RoleMode:         "manager",
			CanApprove:       true,
			CanCloseShift:    true,
			CanViewReports:   true,
			CanSwitchStore:   true,
			HasWorkOrders:    true,
		},
	}
}

func smeTabHomeAtelier(primary, navy string) SMETabModule {
	return SMETabModule{
		TabPosition: 1,
		Code:        "sme_home",
		Name:        "Home (Dashboard)",
		ShortLabel:  "Home",
		RouteKey:    "/sme/home",
		Icon:        "home",
		Color:       primary,
		Menus: []SMEMenu{
			{
				Order:    1,
				Code:     "home_todays_overview",
				Name:     "Today's Overview",
				RouteKey: "/sme/home/overview",
				Icon:     "bar-chart-2",
				Color:    navy,
				Submenus: []SMESubmenu{
					{
						Order:        1,
						Code:         "check_todays_sales",
						Name:         "Check Today's Sales",
						RouteKey:     "/sme/home/sales",
						Icon:         "trending-up",
						Color:        "#10B981",
						APIEndpoints: []string{"GET /api/pos/stores/:store_id/transactions"},
						Presentation: "inline",
					},
					{
						Order:        2,
						Code:         "review_alerts",
						Name:         "Review Alerts",
						RouteKey:     "/sme/home/alerts",
						Icon:         "bell",
						Color:        "#EA2929",
						APIEndpoints: []string{"WS /api/ws/notifications", "GET /api/approvals"},
						Presentation: "screen",
					},
				},
			},
			{
				Order:    2,
				Code:     "home_my_shift",
				Name:     "My Shift",
				RouteKey: "/sme/home/shift",
				Icon:     "clock",
				Color:    primary,
				Submenus: []SMESubmenu{
					{
						Order:           1,
						Code:            "start_day",
						Name:            "Start Day (Cash in Drawer)",
						EnterpriseLabel: "Open Atelier Session / Opening Float",
						RouteKey:        "/sme/home/shift/start",
						Icon:            "play-circle",
						Color:           "#10B981",
						APIEndpoints:    []string{"POST /api/cashier-sessions", "GET /api/cashier-sessions/active/:cashier_id"},
						Presentation:    "bottom_sheet",
					},
					{
						Order:           2,
						Code:            "end_day_count_cash",
						Name:            "End Day & Count Cash",
						EnterpriseLabel: "Close Session / Z-Report Reconciliation",
						RouteKey:        "/sme/home/shift/end",
						Icon:            "check-circle",
						Color:           primary,
						APIEndpoints:    []string{"PUT /api/cashier-sessions/:id/close", "GET /api/reports/z-report"},
						Presentation:    "bottom_sheet",
					},
				},
			},
		},
	}
}

func smeTabCustomersAtelier(primary string) SMETabModule {
	return SMETabModule{
		TabPosition: 3,
		Code:        "sme_customers",
		Name:        "Customers (Credit / Udhaar)",
		ShortLabel:  "Customers",
		RouteKey:    "/sme/customers",
		Icon:        "users",
		Color:       "#F79009",
		Menus: []SMEMenu{
			smeCustomersMenu(primary),
		},
	}
}

// SMEGoldenCatalogRetail returns the specialized Nembus Lite Retail SME Golden
// Catalog. Bottom Tab 3 is Customers (Credit / Udhaar), and all restaurant/table
// /KDS/spoilage surfaces are omitted.
func SMEGoldenCatalogRetail() SMEGoldenCatalogEnvelope {
	const primary = "#009689"
	const navy = "#0F172B"
	return SMEGoldenCatalogEnvelope{
		AppName:          "Nembus Lite",
		Platform:         "react_native",
		Mode:             "online_sme",
		BusinessVertical: "retail",
		Version:          "2.0.0",
		Theme: SMEThemePalette{
			Preset:             "nembus-lite-retail",
			Primary:            primary,
			Navy:               navy,
			Accent:             "#10B981",
			Canvas:             "#F5F6F8",
			Surface:            "#FFFFFF",
			Border:             "#E5E7EB",
			Success:            "#10B981",
			Warning:            "#F79009",
			Danger:             "#EA2929",
			BillPrinted:        "#7C3AED",
			WhatsApp:           "#16A34A",
			MinTapTargetDP:     48,
			BodyFontSP:         15,
			TabletBreakpointDP: 768,
			UndoSnackbarMS:     3200,
			OwnerPINDigits:     4,
			SemanticStatusMap:  smeSemanticStatusMap(false),
		},
		OnboardingFlow: smeOnboardingFlow(primary, navy),
		Tabs: []SMETabModule{
			smeTabHome(primary, navy),
			smeTabSell(primary, navy),
			smeTabCustomersRetail(primary),
			smeTabStock(primary, navy),
			smeTabMore(primary, navy, false),
		},
		OptInAddons:        smeOptInAddons(primary, navy),
		MicrocopyOverrides: smeMicrocopyOverrides(false),
		RoleCapabilities: RoleCapabilities{
			RoleMode:         "operator",
			CanApprove:       false,
			CanCloseShift:    false,
			CanViewReports:   true,
			CanSwitchStore:   true,
			HasWorkOrders:    false,
		},
	}
}

// SMEGoldenCatalogCafe returns the specialized Nembus Lite Cafe & Restaurant
// SME Golden Catalog. Bottom Tab 3 is Orders & Tables (Tables, KDS, Menu &
// Modifiers, Spoilage), while Customers (Credit / Udhaar) lives under More.
func SMEGoldenCatalogCafe() SMEGoldenCatalogEnvelope {
	const primary = "#D97706"
	const navy = "#18181B"
	return SMEGoldenCatalogEnvelope{
		AppName:          "Nembus Lite",
		Platform:         "react_native",
		Mode:             "online_sme",
		BusinessVertical: "cafe",
		Version:          "2.0.0",
		Theme: SMEThemePalette{
			Preset:             "nembus-lite-cafe",
			Primary:            primary,
			Navy:               navy,
			Accent:             "#10B981",
			Canvas:             "#FAFAF9",
			Surface:            "#FFFFFF",
			Border:             "#E7E5E4",
			Success:            "#10B981",
			Warning:            "#F79009",
			Danger:             "#EA2929",
			BillPrinted:        "#7C3AED",
			WhatsApp:           "#16A34A",
			MinTapTargetDP:     48,
			BodyFontSP:         15,
			TabletBreakpointDP: 768,
			UndoSnackbarMS:     3200,
			OwnerPINDigits:     4,
			SemanticStatusMap:  smeSemanticStatusMap(true),
		},
		OnboardingFlow: smeOnboardingFlow(primary, navy),
		Tabs: []SMETabModule{
			smeTabHome(primary, navy),
			smeTabSell(primary, navy),
			smeTabOrdersTablesCafe(primary, navy),
			smeTabStock(primary, navy),
			smeTabMore(primary, navy, true),
		},
		OptInAddons:        smeOptInAddons(primary, navy),
		MicrocopyOverrides: smeMicrocopyOverrides(true),
		RoleCapabilities: RoleCapabilities{
			RoleMode:         "manager",
			CanApprove:       true,
			CanCloseShift:    true,
			CanViewReports:   true,
			CanSwitchStore:   true,
			HasWorkOrders:    false,
		},
	}
}

// smeMicrocopyOverrides returns the microcopy override map for SME catalogs.
// Additional entries are added when includeRestaurant is true.
func smeMicrocopyOverrides(includeRestaurant bool) map[string]string {
	m := map[string]string{
		"Create Goods Receipt Note (GRN)":          "Receive New Stock",
		"Stock Count & Variance Reconciliation":    "Check & Fix Stock",
		"Business Partner Ledger / Outstanding AR": "Customers (Who Owes Me)",
		"Open Cashier Session / Opening Float":     "Start Day (Cash in Drawer)",
		"Close Session / Z-Report Reconciliation":  "End Day & Count Cash",
		"Supervisor Override Required":             "Ask Owner (Enter PIN)",
	}
	if includeRestaurant {
		m["Waste Log Entry"] = "Log Spoilage / Broken Items"
	}
	return m
}
