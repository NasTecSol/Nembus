package tenantcatalog

import (
	"sort"
	"strings"
)

// MasterOnlyModuleCodes returns the golden module codes reserved for the
// master control plane. These modules must never be seeded into a tenant
// database, granted to tenant roles, or rendered in tenant navigation.
func MasterOnlyModuleCodes() []string {
	codes := make([]string, 0, 1)
	for _, m := range GoldenCatalog() {
		if m.MasterOnly {
			codes = append(codes, m.Code)
		}
	}
	sort.Strings(codes)
	return codes
}

// IsMasterOnlyModule reports whether the module code is reserved for master.
func IsMasterOnlyModule(code string) bool {
	for _, m := range GoldenCatalog() {
		if m.MasterOnly && m.Code == code {
			return true
		}
	}
	return false
}

// MasterOnlyPermissionCodes returns every permission code reserved for the
// master control plane: the access permission of each master-only module plus
// master-only domain permissions (e.g. onboarding.provision). None of these
// may exist in a tenant database or be granted to a tenant role.
func MasterOnlyPermissionCodes() []string {
	set := map[string]struct{}{}
	for _, m := range GoldenCatalog() {
		if m.MasterOnly {
			set[m.Code+":access"] = struct{}{}
		}
	}
	for _, p := range DomainPermissions() {
		if p.MasterOnly {
			set[p.Code] = struct{}{}
		}
	}
	codes := make([]string, 0, len(set))
	for c := range set {
		codes = append(codes, c)
	}
	sort.Strings(codes)
	return codes
}

// FilterMasterOnlyModules returns only the modules that may be seeded into a
// tenant database (drops every MasterOnly module).
func FilterMasterOnlyModules(modules []GoldenModule) []GoldenModule {
	out := make([]GoldenModule, 0, len(modules))
	for _, m := range modules {
		if m.MasterOnly {
			continue
		}
		out = append(out, m)
	}
	return out
}

// FilterMasterOnlyPermissions returns only the permission templates that may
// be seeded into a tenant database.
func FilterMasterOnlyPermissions(perms []PermissionTemplate) []PermissionTemplate {
	out := make([]PermissionTemplate, 0, len(perms))
	for _, p := range perms {
		if p.MasterOnly {
			continue
		}
		out = append(out, p)
	}
	return out
}

// IsMasterOnlyRoute reports whether a navigation route belongs to the master
// control plane (e.g. /admin/tenants*). Matching is segment-aware: the route
// must equal a master-only route/prefix or be nested below it.
func IsMasterOnlyRoute(route string) bool {
	route = normalizeCatalogRoute(route)
	if route == "" {
		return false
	}
	for _, prefix := range masterOnlyRoutePrefixes() {
		if route == prefix || strings.HasPrefix(route, prefix+"/") {
			return true
		}
	}
	return false
}

func normalizeCatalogRoute(route string) string {
	route = strings.TrimSpace(route)
	if i := strings.IndexAny(route, "?#"); i >= 0 {
		route = route[:i]
	}
	route = "/" + strings.Trim(route, "/")
	if route == "/" {
		return ""
	}
	return route
}

// masterOnlyRoutePrefixes collects the route paths of every master-only module
// together with their immediate parent paths, so parameterised descendants
// (e.g. /admin/tenants/config/:id) are matched too.
func masterOnlyRoutePrefixes() []string {
	set := map[string]struct{}{}
	add := func(raw string) {
		route := normalizeCatalogRoute(raw)
		if route == "" {
			return
		}
		set[route] = struct{}{}
		if i := strings.LastIndex(route, "/"); i > 0 {
			set[route[:i]] = struct{}{}
		}
	}
	for _, m := range GoldenCatalog() {
		if !m.MasterOnly {
			continue
		}
		for _, mu := range m.Menus {
			add(mu.RoutePath)
			for _, sm := range mu.Submenus {
				add(sm.RoutePath)
			}
		}
	}
	out := make([]string, 0, len(set))
	for p := range set {
		out = append(out, p)
	}
	sort.Strings(out)
	return out
}
