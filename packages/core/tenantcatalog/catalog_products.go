package tenantcatalog

func modProducts() GoldenModule {
	return GoldenModule{
		Code: "products", Name: "Products", Description: "Catalog, brands, categories, price lists and UOM", Icon: "box", Order: 8,
		Surface: "both",
		Menus: []GoldenMenu{
			{Code: "products", Name: "Catalog", RoutePath: "/products/list", Icon: "box", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "product_import", Name: "Product import", RoutePath: "/products/import", Icon: "upload", Order: 1, Surface: "both"},
					{Code: "products_uom", Name: "Units of measure", RoutePath: "/products/uom", Icon: "ruler", Order: 2, Surface: "both"},
				},
			},
			{Code: "product_brands", Name: "Brands", RoutePath: "/products/brands/list", Icon: "tag", Order: 2, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "add_brand", Name: "Add brand", RoutePath: "/products/brands/new", Icon: "plus", Order: 1, Surface: "both"},
				},
			},
			{Code: "product_categories", Name: "Categories", RoutePath: "/products/categories/list", Icon: "folder", Order: 3, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "add_category", Name: "Add category", RoutePath: "/products/categories/new", Icon: "plus", Order: 1, Surface: "both"},
				},
			},
			{Code: "price_lists", Name: "Price lists", RoutePath: "/products/price-lists/list", Icon: "dollar-sign", Order: 4, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "add_price_list", Name: "Add price list", RoutePath: "/products/price-lists/new", Icon: "plus", Order: 1, Surface: "both"},
				},
			},
		},
	}
}
