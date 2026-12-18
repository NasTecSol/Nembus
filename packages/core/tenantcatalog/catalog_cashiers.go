package tenantcatalog

func modCashiers() GoldenModule {
	return GoldenModule{
		Code: "cashiers", Name: "Cashiers", Description: "Cashiers and cash sessions", Icon: "user-check", Order: 7,
		Surface: "both",
		Menus: []GoldenMenu{
			{Code: "cashiers", Name: "Cashiers", RoutePath: "/cashiers/list", Icon: "user-check", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "add_cashier", Name: "Add cashier", RoutePath: "/cashiers/new", Icon: "plus", Order: 1, Surface: "both"},
				},
			},
			{Code: "cashier_sessions", Name: "Sessions", RoutePath: "/cashiers/sessions/active", Icon: "clock", Order: 2, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "open_session", Name: "Open session", RoutePath: "/cashiers/sessions/open", Icon: "unlock", Order: 1, Surface: "both"},
					{Code: "close_session", Name: "Close session", RoutePath: "/cashiers/sessions/close", Icon: "lock", Order: 2, Surface: "both"},
					{Code: "session_history", Name: "Session history", RoutePath: "/cashiers/sessions/history", Icon: "history", Order: 3, Surface: "both"},
				},
			},
		},
	}
}
