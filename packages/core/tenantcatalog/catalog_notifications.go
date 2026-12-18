package tenantcatalog

func modNotifications() GoldenModule {
	return GoldenModule{
		Code: "notifications", Name: "Notifications", Description: "Notification channels and rules", Icon: "bell", Order: 21,
		Surface: "back_office",
		Menus: []GoldenMenu{
			{Code: "notification_channels", Name: "Channels", RoutePath: "/notifications/channels", Icon: "send", Order: 1, Surface: "both"},
			{Code: "notification_rules", Name: "Rules", RoutePath: "/notifications/rules", Icon: "sliders", Order: 2, Surface: "both"},
		},
	}
}
