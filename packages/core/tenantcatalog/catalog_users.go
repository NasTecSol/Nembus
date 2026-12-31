package tenantcatalog

func modUsers() GoldenModule {
	return GoldenModule{
		Code: "users", Name: "Users & roles", Description: "Users, roles and permissions", Icon: "users", Order: 4,
		Surface: "back_office",
		Menus: []GoldenMenu{
			{Code: "user_list", Name: "Users", RoutePath: "/users/list", Icon: "users", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "add_user", Name: "New user", RoutePath: "/admin/users/new", Icon: "plus", Order: 1, Surface: "both"},
					{Code: "user_permissions", Name: "User permissions", RoutePath: "/users/permissions", Icon: "shield", Order: 2, Surface: "both"},
					{Code: "user_activity", Name: "User activity", RoutePath: "/users/activity", Icon: "activity", Order: 3, Surface: "both"},
				},
			},
			{Code: "role_list", Name: "Roles", RoutePath: "/admin/roles/list", Icon: "shield", Order: 2, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "add_role", Name: "New role", RoutePath: "/admin/roles/new", Icon: "plus", Order: 1, Surface: "both"},
					{Code: "role_permissions", Name: "Roles & permissions", RoutePath: "/admin/roles/permissions", Icon: "shield", Order: 2, Surface: "both"},
				},
			},
		},
	}
}
