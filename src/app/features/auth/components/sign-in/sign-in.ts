import { Component, OnInit } from "@angular/core";
import { Router } from "@angular/router";
import { AuthService } from "../../../../core/services/auth.service";
import { FormsModule } from "@angular/forms";
import { CommonModule } from "@angular/common";
import { TranslateModule } from "@ngx-translate/core";
import { ToastyService } from "../../../../core/services/toasty.service";
@Component({
  selector: "app-auth",
  templateUrl: "./sign-in.html",
  standalone: true,
  imports: [FormsModule, CommonModule, TranslateModule],
})
export class SignInComponent implements OnInit {
  public email = "";
  public password = "";
  public errorMsg = "";

  constructor(
    private authService: AuthService,
    private router: Router,
    private toasty: ToastyService,
  ) {}

  ngOnInit(): void {
    const isLoggedIn = this.authService.isLoggedIn();
    if (isLoggedIn) {
      this.router.navigate(["/dashboard"]);
    }
    this.storeHardCodedUiNavigations();

  }

    storeHardCodedUiNavigations(): void {
    const roleResponse = {
    "statusCode": 200,
    "message": "navigation fetched successfully",
    "data": [
        {
            "module_id": 1,
            "module_name": "Dashboard",
            "module_code": "dashboard",
            "module_description": "Main dashboard and overview with analytics",
            "module_icon": "dashboard",
            "module_order": 1,
            "module_is_active": true,
            "menus": [
                {
                    "menu_id": 1,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 1,
                            "ui_settings": {
                                "layout": "grid",
                                "widgets": [
                                    "sales_overview",
                                    "inventory_status",
                                    "recent_transactions",
                                    "low_stock_alerts",
                                    "top_products"
                                ],
                                "refresh_interval": 30
                            },
                            "submenu_code": "admin_dashboard",
                            "submenu_icon": "layout",
                            "submenu_name": "Admin Dashboard",
                            "submenu_order": 1,
                            "submenu_route": "/dashboard/admin",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [
                                {
                                    "role_code": "super_admin",
                                    "role_name": "Super Administrator",
                                    "customization_data": {
                                        "layout": "grid",
                                        "widgets": [
                                            "sales_overview",
                                            "inventory_status",
                                            "recent_transactions",
                                            "low_stock_alerts",
                                            "top_products"
                                        ],
                                        "refresh_interval": 30
                                    }
                                }
                            ],
                            "required_permissions": [
                                "dashboard:manage",
                                "dashboard:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 2,
                            "ui_settings": {},
                            "submenu_code": "store_dashboard",
                            "submenu_icon": "store",
                            "submenu_name": "Store Dashboard",
                            "submenu_order": 2,
                            "submenu_route": "/dashboard/store",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "dashboard:view"
                            ]
                        }
                    ],
                    "menu_code": "overview",
                    "menu_icon": "home",
                    "menu_name": "Overview",
                    "menu_order": 1,
                    "menu_route": "/dashboard/overview",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "dashboard:export",
                        "dashboard:manage",
                        "dashboard:view"
                    ]
                },
                {
                    "menu_id": 2,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 3,
                            "ui_settings": {},
                            "submenu_code": "sales_analytics",
                            "submenu_icon": "trending-up",
                            "submenu_name": "Sales Analytics",
                            "submenu_order": 1,
                            "submenu_route": "/dashboard/analytics/sales",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "dashboard:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 4,
                            "ui_settings": {},
                            "submenu_code": "inventory_analytics",
                            "submenu_icon": "package",
                            "submenu_name": "Inventory Analytics",
                            "submenu_order": 2,
                            "submenu_route": "/dashboard/analytics/inventory",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "dashboard:view"
                            ]
                        }
                    ],
                    "menu_code": "analytics",
                    "menu_icon": "trending-up",
                    "menu_name": "Analytics",
                    "menu_order": 2,
                    "menu_route": "/dashboard/analytics",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "dashboard:export",
                        "dashboard:manage",
                        "dashboard:view"
                    ]
                }
            ]
        },
        {
            "module_id": 2,
            "module_name": "Tenant Management",
            "module_code": "tenants",
            "module_description": "Multi-tenant configuration and management",
            "module_icon": "building",
            "module_order": 2,
            "module_is_active": true,
            "menus": [
                {
                    "menu_id": 3,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 5,
                            "ui_settings": {},
                            "submenu_code": "tenant_list",
                            "submenu_icon": "list",
                            "submenu_name": "Tenant List",
                            "submenu_order": 1,
                            "submenu_route": "/admin/tenants/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "tenants:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 6,
                            "ui_settings": {},
                            "submenu_code": "add_tenant",
                            "submenu_icon": "plus",
                            "submenu_name": "Add Tenant",
                            "submenu_order": 2,
                            "submenu_route": "/admin/tenants/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "tenants:manage"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 7,
                            "ui_settings": {},
                            "submenu_code": "tenant_config",
                            "submenu_icon": "settings",
                            "submenu_name": "Tenant Configuration",
                            "submenu_order": 3,
                            "submenu_route": "/admin/tenants/config",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "tenants:configure"
                            ]
                        }
                    ],
                    "menu_code": "tenants",
                    "menu_icon": "building",
                    "menu_name": "Tenants",
                    "menu_order": 1,
                    "menu_route": "/admin/tenants",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "tenants:configure",
                        "tenants:delete",
                        "tenants:manage",
                        "tenants:view"
                    ]
                }
            ]
        },
        {
            "module_id": 3,
            "module_name": "Organization Setup",
            "module_code": "organizations",
            "module_description": "Organization and company structure management",
            "module_icon": "briefcase",
            "module_order": 3,
            "module_is_active": true,
            "menus": [
                {
                    "menu_id": 4,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 8,
                            "ui_settings": {},
                            "submenu_code": "org_list",
                            "submenu_icon": "list",
                            "submenu_name": "Organization List",
                            "submenu_order": 1,
                            "submenu_route": "/admin/organizations/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "organizations:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 9,
                            "ui_settings": {},
                            "submenu_code": "add_org",
                            "submenu_icon": "plus",
                            "submenu_name": "Add Organization",
                            "submenu_order": 2,
                            "submenu_route": "/admin/organizations/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "organizations:manage"
                            ]
                        }
                    ],
                    "menu_code": "organizations",
                    "menu_icon": "briefcase",
                    "menu_name": "Organizations",
                    "menu_order": 1,
                    "menu_route": "/admin/organizations",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "organizations:delete",
                        "organizations:manage",
                        "organizations:view"
                    ]
                }
            ]
        },
        {
            "module_id": 4,
            "module_name": "User Management",
            "module_code": "users",
            "module_description": "User accounts and authentication",
            "module_icon": "users",
            "module_order": 4,
            "module_is_active": true,
            "menus": [
                {
                    "menu_id": 5,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 10,
                            "ui_settings": {
                                "pagination": {
                                    "enabled": true,
                                    "default_page_size": 25,
                                    "page_size_options": [
                                        10,
                                        25,
                                        50,
                                        100
                                    ]
                                },
                                "table_columns": {
                                    "columns": [
                                        "username",
                                        "email",
                                        "first_name",
                                        "last_name",
                                        "is_active",
                                        "created_at"
                                    ],
                                    "default_sort": "created_at",
                                    "default_order": "desc"
                                }
                            },
                            "submenu_code": "user_list",
                            "submenu_icon": "list",
                            "submenu_name": "User List",
                            "submenu_order": 1,
                            "submenu_route": "/admin/users/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {
                                "pagination": {
                                    "enabled": true,
                                    "default_page_size": 25,
                                    "page_size_options": [
                                        10,
                                        25,
                                        50,
                                        100
                                    ]
                                },
                                "table_columns": {
                                    "columns": [
                                        "username",
                                        "email",
                                        "first_name",
                                        "last_name",
                                        "is_active",
                                        "created_at"
                                    ],
                                    "default_sort": "created_at",
                                    "default_order": "desc"
                                }
                            },
                            "role_customizations": [],
                            "required_permissions": [
                                "users:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 11,
                            "ui_settings": {},
                            "submenu_code": "add_user",
                            "submenu_icon": "user-plus",
                            "submenu_name": "Add User",
                            "submenu_order": 2,
                            "submenu_route": "/admin/users/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "users:manage"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 12,
                            "ui_settings": {},
                            "submenu_code": "user_activity",
                            "submenu_icon": "activity",
                            "submenu_name": "User Activity",
                            "submenu_order": 3,
                            "submenu_route": "/admin/users/activity",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "users:view"
                            ]
                        }
                    ],
                    "menu_code": "users",
                    "menu_icon": "users",
                    "menu_name": "Users",
                    "menu_order": 1,
                    "menu_route": "/admin/users",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "roles:assign",
                        "roles:delete",
                        "roles:manage",
                        "roles:view",
                        "users:delete",
                        "users:manage",
                        "users:reset_password",
                        "users:view"
                    ]
                },
                {
                    "menu_id": 6,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 13,
                            "ui_settings": {},
                            "submenu_code": "role_list",
                            "submenu_icon": "shield",
                            "submenu_name": "Role List",
                            "submenu_order": 1,
                            "submenu_route": "/admin/roles/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "roles:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 14,
                            "ui_settings": {},
                            "submenu_code": "add_role",
                            "submenu_icon": "plus",
                            "submenu_name": "Add Role",
                            "submenu_order": 2,
                            "submenu_route": "/admin/roles/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "roles:manage"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 15,
                            "ui_settings": {},
                            "submenu_code": "permission_matrix",
                            "submenu_icon": "grid",
                            "submenu_name": "Permission Matrix",
                            "submenu_order": 3,
                            "submenu_route": "/admin/roles/permissions",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "permissions:view",
                                "roles:view"
                            ]
                        }
                    ],
                    "menu_code": "roles_permissions",
                    "menu_icon": "shield",
                    "menu_name": "Roles & Permissions",
                    "menu_order": 2,
                    "menu_route": "/admin/roles",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "roles:assign",
                        "roles:delete",
                        "roles:manage",
                        "roles:view",
                        "users:delete",
                        "users:manage",
                        "users:reset_password",
                        "users:view"
                    ]
                }
            ]
        },
        {
            "module_id": 5,
            "module_name": "Store Management",
            "module_code": "stores",
            "module_description": "Store locations and configuration",
            "module_icon": "store",
            "module_order": 5,
            "module_is_active": true,
            "menus": [
                {
                    "menu_id": 7,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 16,
                            "ui_settings": {},
                            "submenu_code": "store_list",
                            "submenu_icon": "list",
                            "submenu_name": "Store List",
                            "submenu_order": 1,
                            "submenu_route": "/stores/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "stores:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 17,
                            "ui_settings": {},
                            "submenu_code": "add_store",
                            "submenu_icon": "plus",
                            "submenu_name": "Add Store",
                            "submenu_order": 2,
                            "submenu_route": "/stores/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "stores:manage"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 18,
                            "ui_settings": {},
                            "submenu_code": "store_config",
                            "submenu_icon": "settings",
                            "submenu_name": "Store Configuration",
                            "submenu_order": 3,
                            "submenu_route": "/stores/config",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "stores:configure"
                            ]
                        }
                    ],
                    "menu_code": "stores",
                    "menu_icon": "store",
                    "menu_name": "Stores",
                    "menu_order": 1,
                    "menu_route": "/stores/list",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "stores:configure",
                        "stores:delete",
                        "stores:manage",
                        "stores:view"
                    ]
                },
                {
                    "menu_id": 8,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 19,
                            "ui_settings": {},
                            "submenu_code": "location_list",
                            "submenu_icon": "list",
                            "submenu_name": "Location List",
                            "submenu_order": 1,
                            "submenu_route": "/stores/locations/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "stores:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 20,
                            "ui_settings": {},
                            "submenu_code": "add_location",
                            "submenu_icon": "plus",
                            "submenu_name": "Add Location",
                            "submenu_order": 2,
                            "submenu_route": "/stores/locations/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "stores:manage"
                            ]
                        }
                    ],
                    "menu_code": "storage_locations",
                    "menu_icon": "map-pin",
                    "menu_name": "Storage Locations",
                    "menu_order": 2,
                    "menu_route": "/stores/locations",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "stores:configure",
                        "stores:delete",
                        "stores:manage",
                        "stores:view"
                    ]
                }
            ]
        },
        {
            "module_id": 6,
            "module_name": "Point of Sale",
            "module_code": "pos",
            "module_description": "POS transactions and terminal management",
            "module_icon": "shopping-cart",
            "module_order": 6,
            "module_is_active": true,
            "menus": [
                {
                    "menu_id": 9,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 21,
                            "ui_settings": {
                                "table_columns": {
                                    "columns": [
                                        "transaction_number",
                                        "cashier_name",
                                        "customer_name",
                                        "total_amount",
                                        "status",
                                        "transaction_date"
                                    ],
                                    "default_sort": "transaction_date",
                                    "default_order": "desc"
                                }
                            },
                            "submenu_code": "transaction_list",
                            "submenu_icon": "list",
                            "submenu_name": "Transaction List",
                            "submenu_order": 1,
                            "submenu_route": "/pos/transactions/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {
                                "table_columns": {
                                    "columns": [
                                        "transaction_number",
                                        "cashier_name",
                                        "customer_name",
                                        "total_amount",
                                        "status",
                                        "transaction_date"
                                    ],
                                    "default_sort": "transaction_date",
                                    "default_order": "desc"
                                }
                            },
                            "role_customizations": [],
                            "required_permissions": [
                                "pos:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 22,
                            "ui_settings": {},
                            "submenu_code": "process_sale",
                            "submenu_icon": "shopping-cart",
                            "submenu_name": "Process Sale",
                            "submenu_order": 2,
                            "submenu_route": "/pos/transactions/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "pos:process_sales"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 23,
                            "ui_settings": {},
                            "submenu_code": "void_transaction",
                            "submenu_icon": "x-circle",
                            "submenu_name": "Void Transaction",
                            "submenu_order": 3,
                            "submenu_route": "/pos/transactions/void",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "pos:void_transactions"
                            ]
                        }
                    ],
                    "menu_code": "pos_transactions",
                    "menu_icon": "credit-card",
                    "menu_name": "POS Transactions",
                    "menu_order": 1,
                    "menu_route": "/pos/transactions",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "pos:apply_discounts",
                        "pos:manage",
                        "pos:process_returns",
                        "pos:process_sales",
                        "pos:view",
                        "pos:view_reports",
                        "pos:void_transactions"
                    ]
                },
                {
                    "menu_id": 10,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 24,
                            "ui_settings": {},
                            "submenu_code": "terminal_list",
                            "submenu_icon": "list",
                            "submenu_name": "Terminal List",
                            "submenu_order": 1,
                            "submenu_route": "/pos/terminals/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "pos:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 25,
                            "ui_settings": {},
                            "submenu_code": "add_terminal",
                            "submenu_icon": "plus",
                            "submenu_name": "Add Terminal",
                            "submenu_order": 2,
                            "submenu_route": "/pos/terminals/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "pos:manage"
                            ]
                        }
                    ],
                    "menu_code": "pos_terminals",
                    "menu_icon": "monitor",
                    "menu_name": "POS Terminals",
                    "menu_order": 2,
                    "menu_route": "/pos/terminals",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "pos:apply_discounts",
                        "pos:manage",
                        "pos:process_returns",
                        "pos:process_sales",
                        "pos:view",
                        "pos:view_reports",
                        "pos:void_transactions"
                    ]
                },
                {
                    "menu_id": 11,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 26,
                            "ui_settings": {},
                            "submenu_code": "daily_sales",
                            "submenu_icon": "calendar",
                            "submenu_name": "Daily Sales Report",
                            "submenu_order": 1,
                            "submenu_route": "/pos/reports/daily",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "pos:view_reports"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 27,
                            "ui_settings": {},
                            "submenu_code": "cashier_performance",
                            "submenu_icon": "award",
                            "submenu_name": "Cashier Performance",
                            "submenu_order": 2,
                            "submenu_route": "/pos/reports/cashier",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "pos:view_reports"
                            ]
                        }
                    ],
                    "menu_code": "pos_reports",
                    "menu_icon": "file-text",
                    "menu_name": "POS Reports",
                    "menu_order": 3,
                    "menu_route": "/pos/reports",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "pos:apply_discounts",
                        "pos:manage",
                        "pos:process_returns",
                        "pos:process_sales",
                        "pos:view",
                        "pos:view_reports",
                        "pos:void_transactions"
                    ]
                }
            ]
        },
        {
            "module_id": 7,
            "module_name": "Cashier Operations",
            "module_code": "cashiers",
            "module_description": "Cashier management and session control",
            "module_icon": "user-check",
            "module_order": 7,
            "module_is_active": true,
            "menus": [
                {
                    "menu_id": 12,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 28,
                            "ui_settings": {},
                            "submenu_code": "cashier_list",
                            "submenu_icon": "list",
                            "submenu_name": "Cashier List",
                            "submenu_order": 1,
                            "submenu_route": "/cashiers/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "cashiers:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 29,
                            "ui_settings": {},
                            "submenu_code": "add_cashier",
                            "submenu_icon": "user-plus",
                            "submenu_name": "Add Cashier",
                            "submenu_order": 2,
                            "submenu_route": "/cashiers/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "cashiers:manage"
                            ]
                        }
                    ],
                    "menu_code": "cashiers",
                    "menu_icon": "user-check",
                    "menu_name": "Cashiers",
                    "menu_order": 1,
                    "menu_route": "/cashiers/list",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "cashiers:delete",
                        "cashiers:manage",
                        "cashiers:manage_sessions",
                        "cashiers:view",
                        "cashiers:view_sessions"
                    ]
                },
                {
                    "menu_id": 13,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 30,
                            "ui_settings": {},
                            "submenu_code": "active_sessions",
                            "submenu_icon": "clock",
                            "submenu_name": "Active Sessions",
                            "submenu_order": 1,
                            "submenu_route": "/cashiers/sessions/active",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "cashiers:view_sessions"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 31,
                            "ui_settings": {},
                            "submenu_code": "session_history",
                            "submenu_icon": "history",
                            "submenu_name": "Session History",
                            "submenu_order": 2,
                            "submenu_route": "/cashiers/sessions/history",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "cashiers:view_sessions"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 32,
                            "ui_settings": {},
                            "submenu_code": "open_session",
                            "submenu_icon": "unlock",
                            "submenu_name": "Open Session",
                            "submenu_order": 3,
                            "submenu_route": "/cashiers/sessions/open",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "cashiers:manage_sessions"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 33,
                            "ui_settings": {},
                            "submenu_code": "close_session",
                            "submenu_icon": "lock",
                            "submenu_name": "Close Session",
                            "submenu_order": 4,
                            "submenu_route": "/cashiers/sessions/close",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "cashiers:manage_sessions"
                            ]
                        }
                    ],
                    "menu_code": "cashier_sessions",
                    "menu_icon": "clock",
                    "menu_name": "Cashier Sessions",
                    "menu_order": 2,
                    "menu_route": "/cashiers/sessions",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "cashiers:delete",
                        "cashiers:manage",
                        "cashiers:manage_sessions",
                        "cashiers:view",
                        "cashiers:view_sessions"
                    ]
                }
            ]
        },
        {
            "module_id": 8,
            "module_name": "Inventory Management",
            "module_code": "inventory",
            "module_description": "Stock control and warehouse management",
            "module_icon": "package",
            "module_order": 8,
            "module_is_active": true,
            "menus": [
                {
                    "menu_id": 14,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 34,
                            "ui_settings": {
                                "alert_threshold": {
                                    "show_alerts": true,
                                    "low_stock_threshold": 10
                                }
                            },
                            "submenu_code": "stock_levels",
                            "submenu_icon": "package",
                            "submenu_name": "Stock Levels",
                            "submenu_order": 1,
                            "submenu_route": "/inventory/overview/levels",
                            "submenu_is_active": true,
                            "default_ui_settings": {
                                "alert_threshold": {
                                    "show_alerts": true,
                                    "low_stock_threshold": 10
                                }
                            },
                            "role_customizations": [],
                            "required_permissions": [
                                "inventory:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 35,
                            "ui_settings": {},
                            "submenu_code": "low_stock",
                            "submenu_icon": "alert-triangle",
                            "submenu_name": "Low Stock Alert",
                            "submenu_order": 2,
                            "submenu_route": "/inventory/overview/low-stock",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "inventory:view"
                            ]
                        }
                    ],
                    "menu_code": "stock_overview",
                    "menu_icon": "package",
                    "menu_name": "Stock Overview",
                    "menu_order": 1,
                    "menu_route": "/inventory/overview",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "inventory:manage",
                        "inventory:stock_count",
                        "inventory:transfer",
                        "inventory:view",
                        "inventory:view_reports"
                    ]
                },
                {
                    "menu_id": 15,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 36,
                            "ui_settings": {},
                            "submenu_code": "movement_history",
                            "submenu_icon": "list",
                            "submenu_name": "Movement History",
                            "submenu_order": 1,
                            "submenu_route": "/inventory/movements/history",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "inventory:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 37,
                            "ui_settings": {},
                            "submenu_code": "record_movement",
                            "submenu_icon": "arrow-right",
                            "submenu_name": "Record Movement",
                            "submenu_order": 2,
                            "submenu_route": "/inventory/movements/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "inventory:manage"
                            ]
                        }
                    ],
                    "menu_code": "stock_movements",
                    "menu_icon": "arrow-right",
                    "menu_name": "Stock Movements",
                    "menu_order": 2,
                    "menu_route": "/inventory/movements",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "inventory:manage",
                        "inventory:stock_count",
                        "inventory:transfer",
                        "inventory:view",
                        "inventory:view_reports"
                    ]
                },
                {
                    "menu_id": 16,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 38,
                            "ui_settings": {},
                            "submenu_code": "stock_count_list",
                            "submenu_icon": "list",
                            "submenu_name": "Stock Count List",
                            "submenu_order": 1,
                            "submenu_route": "/inventory/counts/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "inventory:stock_count"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 39,
                            "ui_settings": {},
                            "submenu_code": "create_count",
                            "submenu_icon": "plus",
                            "submenu_name": "Create Count",
                            "submenu_order": 2,
                            "submenu_route": "/inventory/counts/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "inventory:stock_count"
                            ]
                        }
                    ],
                    "menu_code": "stock_counts",
                    "menu_icon": "clipboard",
                    "menu_name": "Stock Counts",
                    "menu_order": 3,
                    "menu_route": "/inventory/counts",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "inventory:manage",
                        "inventory:stock_count",
                        "inventory:transfer",
                        "inventory:view",
                        "inventory:view_reports"
                    ]
                }
            ]
        },
        {
            "module_id": 9,
            "module_name": "Product Catalog",
            "module_code": "products",
            "module_description": "Product master data and catalog",
            "module_icon": "box",
            "module_order": 9,
            "module_is_active": true,
            "menus": [
                {
                    "menu_id": 17,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 40,
                            "ui_settings": {
                                "display_mode": {
                                    "view": "grid",
                                    "items_per_page": 20
                                }
                            },
                            "submenu_code": "product_list",
                            "submenu_icon": "list",
                            "submenu_name": "Product List",
                            "submenu_order": 1,
                            "submenu_route": "/products/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {
                                "display_mode": {
                                    "view": "grid",
                                    "items_per_page": 20
                                }
                            },
                            "role_customizations": [],
                            "required_permissions": [
                                "products:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 41,
                            "ui_settings": {},
                            "submenu_code": "add_product",
                            "submenu_icon": "plus",
                            "submenu_name": "Add Product",
                            "submenu_order": 2,
                            "submenu_route": "/products/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "products:manage"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 42,
                            "ui_settings": {},
                            "submenu_code": "product_import",
                            "submenu_icon": "upload",
                            "submenu_name": "Product Import",
                            "submenu_order": 3,
                            "submenu_route": "/products/import",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "products:manage"
                            ]
                        }
                    ],
                    "menu_code": "products",
                    "menu_icon": "box",
                    "menu_name": "Products",
                    "menu_order": 1,
                    "menu_route": "/products/list",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "products:delete",
                        "products:manage",
                        "products:manage_pricing",
                        "products:view",
                        "products:view_cost"
                    ]
                },
                {
                    "menu_id": 18,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 43,
                            "ui_settings": {},
                            "submenu_code": "category_list",
                            "submenu_icon": "list",
                            "submenu_name": "Category List",
                            "submenu_order": 1,
                            "submenu_route": "/products/categories/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "products:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 44,
                            "ui_settings": {},
                            "submenu_code": "add_category",
                            "submenu_icon": "plus",
                            "submenu_name": "Add Category",
                            "submenu_order": 2,
                            "submenu_route": "/products/categories/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "products:manage"
                            ]
                        }
                    ],
                    "menu_code": "categories",
                    "menu_icon": "grid",
                    "menu_name": "Categories",
                    "menu_order": 2,
                    "menu_route": "/products/categories",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "products:delete",
                        "products:manage",
                        "products:manage_pricing",
                        "products:view",
                        "products:view_cost"
                    ]
                },
                {
                    "menu_id": 19,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 45,
                            "ui_settings": {},
                            "submenu_code": "brand_list",
                            "submenu_icon": "list",
                            "submenu_name": "Brand List",
                            "submenu_order": 1,
                            "submenu_route": "/products/brands/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "products:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 46,
                            "ui_settings": {},
                            "submenu_code": "add_brand",
                            "submenu_icon": "plus",
                            "submenu_name": "Add Brand",
                            "submenu_order": 2,
                            "submenu_route": "/products/brands/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "products:manage"
                            ]
                        }
                    ],
                    "menu_code": "brands",
                    "menu_icon": "tag",
                    "menu_name": "Brands",
                    "menu_order": 3,
                    "menu_route": "/products/brands",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "products:delete",
                        "products:manage",
                        "products:manage_pricing",
                        "products:view",
                        "products:view_cost"
                    ]
                },
                {
                    "menu_id": 20,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 47,
                            "ui_settings": {},
                            "submenu_code": "price_list_mgmt",
                            "submenu_icon": "list",
                            "submenu_name": "Price List Management",
                            "submenu_order": 1,
                            "submenu_route": "/products/price-lists/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "products:manage_pricing"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 48,
                            "ui_settings": {},
                            "submenu_code": "add_price_list",
                            "submenu_icon": "plus",
                            "submenu_name": "Add Price List",
                            "submenu_order": 2,
                            "submenu_route": "/products/price-lists/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "products:manage_pricing"
                            ]
                        }
                    ],
                    "menu_code": "price_lists",
                    "menu_icon": "dollar-sign",
                    "menu_name": "Price Lists",
                    "menu_order": 4,
                    "menu_route": "/products/price-lists",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "products:delete",
                        "products:manage",
                        "products:manage_pricing",
                        "products:view",
                        "products:view_cost"
                    ]
                }
            ]
        },
        {
            "module_id": 10,
            "module_name": "Customer Management",
            "module_code": "customers",
            "module_description": "Customer database and relationship management",
            "module_icon": "user-circle",
            "module_order": 10,
            "module_is_active": true,
            "menus": [
                {
                    "menu_id": 21,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 49,
                            "ui_settings": {},
                            "submenu_code": "customer_list",
                            "submenu_icon": "list",
                            "submenu_name": "Customer List",
                            "submenu_order": 1,
                            "submenu_route": "/customers/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "customers:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 50,
                            "ui_settings": {},
                            "submenu_code": "add_customer",
                            "submenu_icon": "user-plus",
                            "submenu_name": "Add Customer",
                            "submenu_order": 2,
                            "submenu_route": "/customers/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "customers:manage"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 51,
                            "ui_settings": {},
                            "submenu_code": "customer_history",
                            "submenu_icon": "history",
                            "submenu_name": "Customer History",
                            "submenu_order": 3,
                            "submenu_route": "/customers/history",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "customers:view_history"
                            ]
                        }
                    ],
                    "menu_code": "customers",
                    "menu_icon": "user-circle",
                    "menu_name": "Customers",
                    "menu_order": 1,
                    "menu_route": "/customers/list",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "customers:delete",
                        "customers:manage",
                        "customers:view",
                        "customers:view_history"
                    ]
                }
            ]
        },
        {
            "module_id": 11,
            "module_name": "Supplier Management",
            "module_code": "suppliers",
            "module_description": "Supplier database and procurement",
            "module_icon": "truck",
            "module_order": 11,
            "module_is_active": true,
            "menus": [
                {
                    "menu_id": 22,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 52,
                            "ui_settings": {},
                            "submenu_code": "supplier_list",
                            "submenu_icon": "list",
                            "submenu_name": "Supplier List",
                            "submenu_order": 1,
                            "submenu_route": "/suppliers/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "suppliers:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 53,
                            "ui_settings": {},
                            "submenu_code": "add_supplier",
                            "submenu_icon": "plus",
                            "submenu_name": "Add Supplier",
                            "submenu_order": 2,
                            "submenu_route": "/suppliers/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "suppliers:manage"
                            ]
                        }
                    ],
                    "menu_code": "suppliers",
                    "menu_icon": "truck",
                    "menu_name": "Suppliers",
                    "menu_order": 1,
                    "menu_route": "/suppliers/list",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "suppliers:delete",
                        "suppliers:manage",
                        "suppliers:view"
                    ]
                }
            ]
        },
        {
            "module_id": 12,
            "module_name": "Purchase Orders",
            "module_code": "purchase_orders",
            "module_description": "Purchase order processing",
            "module_icon": "file-text",
            "module_order": 12,
            "module_is_active": true,
            "menus": [
                {
                    "menu_id": 23,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 54,
                            "ui_settings": {},
                            "submenu_code": "po_list",
                            "submenu_icon": "list",
                            "submenu_name": "PO List",
                            "submenu_order": 1,
                            "submenu_route": "/purchase-orders/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "purchase_orders:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 55,
                            "ui_settings": {},
                            "submenu_code": "create_po",
                            "submenu_icon": "plus",
                            "submenu_name": "Create PO",
                            "submenu_order": 2,
                            "submenu_route": "/purchase-orders/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "purchase_orders:manage"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 56,
                            "ui_settings": {},
                            "submenu_code": "approve_po",
                            "submenu_icon": "check-circle",
                            "submenu_name": "Approve PO",
                            "submenu_order": 3,
                            "submenu_route": "/purchase-orders/approve",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "purchase_orders:approve"
                            ]
                        }
                    ],
                    "menu_code": "purchase_orders",
                    "menu_icon": "file-text",
                    "menu_name": "Purchase Orders",
                    "menu_order": 1,
                    "menu_route": "/purchase-orders/list",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "purchase_orders:approve",
                        "purchase_orders:delete",
                        "purchase_orders:manage",
                        "purchase_orders:view"
                    ]
                }
            ]
        },
        {
            "module_id": 13,
            "module_name": "Sales Orders",
            "module_code": "sales_orders",
            "module_description": "Sales order management",
            "module_icon": "shopping-bag",
            "module_order": 13,
            "module_is_active": true,
            "menus": [
                {
                    "menu_id": 24,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 57,
                            "ui_settings": {},
                            "submenu_code": "so_list",
                            "submenu_icon": "list",
                            "submenu_name": "SO List",
                            "submenu_order": 1,
                            "submenu_route": "/sales-orders/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "sales_orders:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 58,
                            "ui_settings": {},
                            "submenu_code": "create_so",
                            "submenu_icon": "plus",
                            "submenu_name": "Create SO",
                            "submenu_order": 2,
                            "submenu_route": "/sales-orders/new",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "sales_orders:manage"
                            ]
                        }
                    ],
                    "menu_code": "sales_orders",
                    "menu_icon": "shopping-bag",
                    "menu_name": "Sales Orders",
                    "menu_order": 1,
                    "menu_route": "/sales-orders/list",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "sales_orders:approve",
                        "sales_orders:delete",
                        "sales_orders:manage",
                        "sales_orders:view"
                    ]
                }
            ]
        },
        {
            "module_id": 14,
            "module_name": "Reports & Analytics",
            "module_code": "reports",
            "module_description": "Business intelligence and reporting",
            "module_icon": "bar-chart",
            "module_order": 14,
            "module_is_active": true,
            "menus": [
                {
                    "menu_id": 25,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 59,
                            "ui_settings": {},
                            "submenu_code": "daily_sales_report",
                            "submenu_icon": "calendar",
                            "submenu_name": "Daily Sales",
                            "submenu_order": 1,
                            "submenu_route": "/reports/sales/daily",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "reports:sales"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 60,
                            "ui_settings": {},
                            "submenu_code": "monthly_sales_report",
                            "submenu_icon": "calendar",
                            "submenu_name": "Monthly Sales",
                            "submenu_order": 2,
                            "submenu_route": "/reports/sales/monthly",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "reports:sales"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 61,
                            "ui_settings": {},
                            "submenu_code": "product_performance",
                            "submenu_icon": "trending-up",
                            "submenu_name": "Product Performance",
                            "submenu_order": 3,
                            "submenu_route": "/reports/sales/products",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "reports:sales"
                            ]
                        }
                    ],
                    "menu_code": "sales_reports",
                    "menu_icon": "bar-chart",
                    "menu_name": "Sales Reports",
                    "menu_order": 1,
                    "menu_route": "/reports/sales",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "reports:export",
                        "reports:financial",
                        "reports:inventory",
                        "reports:purchases",
                        "reports:sales"
                    ]
                },
                {
                    "menu_id": 26,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 62,
                            "ui_settings": {},
                            "submenu_code": "purchase_summary",
                            "submenu_icon": "file-text",
                            "submenu_name": "Purchase Summary",
                            "submenu_order": 1,
                            "submenu_route": "/reports/purchases/summary",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "reports:purchases"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 63,
                            "ui_settings": {},
                            "submenu_code": "supplier_analysis",
                            "submenu_icon": "truck",
                            "submenu_name": "Supplier Analysis",
                            "submenu_order": 2,
                            "submenu_route": "/reports/purchases/suppliers",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "reports:purchases"
                            ]
                        }
                    ],
                    "menu_code": "purchase_reports",
                    "menu_icon": "file-text",
                    "menu_name": "Purchase Reports",
                    "menu_order": 2,
                    "menu_route": "/reports/purchases",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "reports:export",
                        "reports:financial",
                        "reports:inventory",
                        "reports:purchases",
                        "reports:sales"
                    ]
                },
                {
                    "menu_id": 27,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 64,
                            "ui_settings": {},
                            "submenu_code": "stock_valuation",
                            "submenu_icon": "dollar-sign",
                            "submenu_name": "Stock Valuation",
                            "submenu_order": 1,
                            "submenu_route": "/reports/inventory/valuation",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "reports:inventory"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 65,
                            "ui_settings": {},
                            "submenu_code": "inventory_turnover",
                            "submenu_icon": "refresh-cw",
                            "submenu_name": "Inventory Turnover",
                            "submenu_order": 2,
                            "submenu_route": "/reports/inventory/turnover",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "reports:inventory"
                            ]
                        }
                    ],
                    "menu_code": "inventory_reports",
                    "menu_icon": "package",
                    "menu_name": "Inventory Reports",
                    "menu_order": 3,
                    "menu_route": "/reports/inventory",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "reports:export",
                        "reports:financial",
                        "reports:inventory",
                        "reports:purchases",
                        "reports:sales"
                    ]
                },
                {
                    "menu_id": 28,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 66,
                            "ui_settings": {},
                            "submenu_code": "profit_loss",
                            "submenu_icon": "trending-up",
                            "submenu_name": "Profit & Loss",
                            "submenu_order": 1,
                            "submenu_route": "/reports/financial/pl",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "reports:financial"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 67,
                            "ui_settings": {},
                            "submenu_code": "discount_analysis",
                            "submenu_icon": "percent",
                            "submenu_name": "Discount Analysis",
                            "submenu_order": 2,
                            "submenu_route": "/reports/financial/discounts",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "reports:financial"
                            ]
                        }
                    ],
                    "menu_code": "financial_reports",
                    "menu_icon": "dollar-sign",
                    "menu_name": "Financial Reports",
                    "menu_order": 4,
                    "menu_route": "/reports/financial",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "reports:export",
                        "reports:financial",
                        "reports:inventory",
                        "reports:purchases",
                        "reports:sales"
                    ]
                }
            ]
        },
        {
            "module_id": 15,
            "module_name": "System Administration",
            "module_code": "admin",
            "module_description": "System settings and configuration",
            "module_icon": "settings",
            "module_order": 15,
            "module_is_active": true,
            "menus": [
                {
                    "menu_id": 29,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 68,
                            "ui_settings": {},
                            "submenu_code": "module_list",
                            "submenu_icon": "list",
                            "submenu_name": "Module List",
                            "submenu_order": 1,
                            "submenu_route": "/admin/ui-modules/list",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "ui_modules:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 69,
                            "ui_settings": {},
                            "submenu_code": "menu_management",
                            "submenu_icon": "menu",
                            "submenu_name": "Menu Management",
                            "submenu_order": 2,
                            "submenu_route": "/admin/ui-modules/menus",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "ui_modules:manage"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 70,
                            "ui_settings": {},
                            "submenu_code": "permission_management",
                            "submenu_icon": "lock",
                            "submenu_name": "Permission Management",
                            "submenu_order": 3,
                            "submenu_route": "/admin/ui-modules/permissions",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "permissions:view"
                            ]
                        }
                    ],
                    "menu_code": "ui_modules",
                    "menu_icon": "layout",
                    "menu_name": "UI Modules",
                    "menu_order": 1,
                    "menu_route": "/admin/ui-modules",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "permissions:delete",
                        "permissions:manage",
                        "permissions:view",
                        "settings:audit_logs",
                        "settings:manage",
                        "settings:view",
                        "ui_modules:delete",
                        "ui_modules:manage",
                        "ui_modules:view"
                    ]
                },
                {
                    "menu_id": 30,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 71,
                            "ui_settings": {},
                            "submenu_code": "general_settings",
                            "submenu_icon": "settings",
                            "submenu_name": "General Settings",
                            "submenu_order": 1,
                            "submenu_route": "/admin/settings/general",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "settings:view"
                            ]
                        },
                        {
                            "has_access": true,
                            "submenu_id": 72,
                            "ui_settings": {},
                            "submenu_code": "tax_config",
                            "submenu_icon": "file-text",
                            "submenu_name": "Tax Configuration",
                            "submenu_order": 2,
                            "submenu_route": "/admin/settings/tax",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "settings:manage"
                            ]
                        }
                    ],
                    "menu_code": "system_settings",
                    "menu_icon": "settings",
                    "menu_name": "System Settings",
                    "menu_order": 2,
                    "menu_route": "/admin/settings",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "permissions:delete",
                        "permissions:manage",
                        "permissions:view",
                        "settings:audit_logs",
                        "settings:manage",
                        "settings:view",
                        "ui_modules:delete",
                        "ui_modules:manage",
                        "ui_modules:view"
                    ]
                },
                {
                    "menu_id": 31,
                    "submenus": [
                        {
                            "has_access": true,
                            "submenu_id": 73,
                            "ui_settings": {},
                            "submenu_code": "view_audit_logs",
                            "submenu_icon": "eye",
                            "submenu_name": "View Audit Logs",
                            "submenu_order": 1,
                            "submenu_route": "/admin/audit-logs/view",
                            "submenu_is_active": true,
                            "default_ui_settings": {},
                            "role_customizations": [],
                            "required_permissions": [
                                "settings:audit_logs"
                            ]
                        }
                    ],
                    "menu_code": "audit_logs",
                    "menu_icon": "file-text",
                    "menu_name": "Audit Logs",
                    "menu_order": 3,
                    "menu_route": "/admin/audit-logs",
                    "menu_is_active": true,
                    "menu_permissions": [
                        "permissions:delete",
                        "permissions:manage",
                        "permissions:view",
                        "settings:audit_logs",
                        "settings:manage",
                        "settings:view",
                        "ui_modules:delete",
                        "ui_modules:manage",
                        "ui_modules:view"
                    ]
                }
            ]
        }
    ]
}

    try {
      sessionStorage.setItem('UI-navigations', JSON.stringify(roleResponse));
      console.log('UI-navigations stored successfully');
    } catch (error) {
      console.error('Failed to store UI-navigations:', error);
    }
  }

  onLogin() {
    if (this.authService.login(this.email, this.password)) {
      this.router.navigate(["/dashboard"]);
      this.toasty.success('Login is successful')
    } else {
      this.errorMsg = "Invalid email or password";
      this.toasty.error('Invalid Credentials')
    }
  }
}
