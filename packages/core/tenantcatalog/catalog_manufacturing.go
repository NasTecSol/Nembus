package tenantcatalog

func modManufacturingSpecs() GoldenModule {
	return GoldenModule{
		Code:        "manufacturing_specs",
		Name:        "Manufacturing",
		Description: "Spec templates, bills of material, and production work orders",
		Icon:        "layers",
		Order:       23,
		Surface:     SurfaceBackOffice,
		Menus: []GoldenMenu{
			{
				Code:      "work_orders",
				Name:      "Work orders",
				RoutePath: "/manufacturing/work-orders",
				Icon:      "clipboard",
				Order:     1,
				Surface:   SurfaceBackOffice,
			},
			{
				Code:      "spec_templates",
				Name:      "Spec templates",
				RoutePath: "/manufacturing/spec-templates",
				Icon:      "sliders",
				Order:     2,
				Surface:   SurfaceBackOffice,
			},
			{
				Code:      "bom_templates",
				Name:      "BOM templates",
				RoutePath: "/manufacturing/boms",
				Icon:      "git-branch",
				Order:     3,
				Surface:   SurfaceBackOffice,
			},
			{
				Code:      "work_order_stages",
				Name:      "Work order stages",
				RoutePath: "/manufacturing/work-order-stages",
				Icon:      "list",
				Order:     4,
				Surface:   SurfaceBackOffice,
			},
		},
	}
}
