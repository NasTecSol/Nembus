package tenantcatalog

import "strings"

// Legacy tenant databases (ebtekar / nastecsol) predate the Golden Catalog and
// use mixed-case / merged module codes. The maps below are the deterministic
// migration bridge: they never depend on DB state, only on the code strings.

// legacyModuleAliases maps legacy module codes onto canonical Golden codes.
// Merged legacy modules (two codes -> one Golden module) are listed explicitly.
var legacyModuleAliases = map[string]string{
	"GOODS_RECEIPT":   "purchasing",
	"purchase_orders": "purchasing",
	"PROMO_DISCOUNT":  "promotions",
	"RESTAURANT":      "restaurant",
	"SALE":            "sales",
	"sales_orders":    "sales",
}

// legacyRoleAliases maps legacy role codes onto Golden role template codes.
var legacyRoleAliases = map[string]string{
	"owner":             "tenant_admin",
	"store_manager":     "manager",
	"inventory_manager": "warehouse",
}

func canonicalModuleCodes() map[string]struct{} {
	out := make(map[string]struct{}, len(GoldenCatalog()))
	for _, m := range GoldenCatalog() {
		out[m.Code] = struct{}{}
	}
	return out
}

func goldenRoleCodes() map[string]struct{} {
	bundle := DomainBundleForProfile(ProfileEnterprise)
	out := make(map[string]struct{}, len(bundle.RoleTemplates))
	for _, r := range bundle.RoleTemplates {
		out[r.Code] = struct{}{}
	}
	return out
}

// MapLegacyModule resolves a legacy or already-canonical module code to its
// canonical Golden module code. Exact aliases win; otherwise the code is
// matched case-insensitively against the Golden module set. Returns
// (resolvedCode, true) on success and (code, false) when no mapping exists.
func MapLegacyModule(code string) (string, bool) {
	if mapped, ok := legacyModuleAliases[code]; ok {
		return mapped, true
	}
	canonical := canonicalModuleCodes()
	if _, ok := canonical[code]; ok {
		return code, true
	}
	lower := strings.ToLower(code)
	if _, ok := canonical[lower]; ok {
		return lower, true
	}
	return code, false
}

// MapLegacyRole resolves a legacy role code to its Golden role template code.
// Returns (resolvedCode, true) on success and (code, false) when the role has
// no Golden equivalent (e.g. the master-plane super_admin role).
func MapLegacyRole(code string) (string, bool) {
	if mapped, ok := legacyRoleAliases[code]; ok {
		return mapped, true
	}
	if _, ok := goldenRoleCodes()[code]; ok {
		return code, true
	}
	return code, false
}
