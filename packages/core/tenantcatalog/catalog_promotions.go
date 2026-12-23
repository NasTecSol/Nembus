package tenantcatalog

func modPromotions() GoldenModule {
	return GoldenModule{
		Code: "promotions", Name: "Promotions", Description: "Promotions, coupons and discount offers", Icon: "percent", Order: 19,
		Surface: "both",
		Menus: []GoldenMenu{
			{Code: "promotions_list", Name: "Promotions", RoutePath: "/promotions-discount/promotion/list", Icon: "percent", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "add_promotion", Name: "Add promotion", RoutePath: "/promotions-discount/promotion/new", Icon: "plus", Order: 1, Surface: "both"},
					{Code: "add_discount_offer", Name: "Add discount offer", RoutePath: "/promotions-discount/add-discount-offer", Icon: "tag", Order: 2, Surface: "both"},
					{Code: "add_membership_offer", Name: "Add membership offer", RoutePath: "/promotions-discount/add-membership-offer", Icon: "award", Order: 3, Surface: "both"},
				},
			},
			{Code: "coupons", Name: "Coupons", RoutePath: "/promotions-discount/coupon/list", Icon: "ticket", Order: 2, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "add_coupon", Name: "Add coupon", RoutePath: "/promotions-discount/coupon/new", Icon: "plus", Order: 1, Surface: "both"},
					{Code: "add_coupon_type", Name: "Add coupon type", RoutePath: "/promotions-discount/add-coupon-type", Icon: "tag", Order: 2, Surface: "both"},
				},
			},
			{Code: "discount_offers", Name: "Discount offers", RoutePath: "/promotions-discount/discount-offers", Icon: "tag", Order: 3, Surface: "both"},
			{Code: "coupon_types", Name: "Coupon types", RoutePath: "/promotions-discount/coupon-types", Icon: "ticket", Order: 4, Surface: "both"},
			{Code: "membership", Name: "Membership", RoutePath: "/promotions-discount/membership", Icon: "award", Order: 5, Surface: "both"},
		},
	}
}
