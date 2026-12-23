package usecase

import (
	"encoding/json"
	"testing"

	"github.com/NasTecSol/nembus-core/repository"
)

func rawMenus(t *testing.T, v any) json.RawMessage {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("marshal menus: %v", err)
	}
	return b
}

func TestFilterMasterOnlyNavigation(t *testing.T) {
	rows := []repository.GetCompleteNavigationByUserIDRow{
		{
			ModuleID: 1, ModuleCode: "tenants",
			Menus: rawMenus(t, []map[string]any{
				{
					"menu_code": "tenant_list", "menu_route": "/admin/tenants/list",
					"submenus": []any{
						map[string]any{"submenu_code": "add_tenant", "submenu_route": "/admin/tenants/new"},
					},
				},
			}),
		},
		{
			ModuleID: 2, ModuleCode: "stores",
			Menus: rawMenus(t, []map[string]any{
				{
					"menu_code": "store_list", "menu_route": "/stores",
					"submenus": []any{
						map[string]any{"submenu_code": "store_admin", "submenu_route": "/admin/tenants/config"},
						map[string]any{"submenu_code": "store_new", "submenu_route": "/stores/new"},
					},
				},
			}),
		},
		{
			ModuleID: 3, ModuleCode: "dashboard",
			Menus: rawMenus(t, []map[string]any{
				{"menu_code": "dash", "menu_route": "/dashboard", "submenus": []any{}},
			}),
		},
	}

	out := filterMasterOnlyNavigation(rows)
	if len(out) != 2 {
		t.Fatalf("expected 2 modules after filtering, got %d", len(out))
	}
	if out[0].ModuleCode != "stores" || out[1].ModuleCode != "dashboard" {
		t.Fatalf("unexpected module order after filtering: %s, %s", out[0].ModuleCode, out[1].ModuleCode)
	}

	var parsed []map[string]any
	if err := json.Unmarshal(out[0].Menus, &parsed); err != nil {
		t.Fatalf("unmarshal filtered menus: %v", err)
	}
	subs, _ := parsed[0]["submenus"].([]any)
	if len(subs) != 1 {
		t.Fatalf("expected 1 submenu left in stores, got %d", len(subs))
	}
	if route := subs[0].(map[string]any)["submenu_route"]; route != "/stores/new" {
		t.Fatalf("expected /stores/new to survive, got %v", route)
	}
}

func TestFilterMasterOnlyNavigationFailsClosedOnBadJSON(t *testing.T) {
	out := filterMasterOnlyNavigation([]repository.GetCompleteNavigationByUserIDRow{
		{ModuleCode: "stores", Menus: json.RawMessage(`{not-json`)},
	})
	if len(out) != 0 {
		t.Fatalf("expected module dropped on unparseable menus, got %d", len(out))
	}
}

func TestFilterMasterOnlyNavigationDropsEmptyModules(t *testing.T) {
	rows := []repository.GetCompleteNavigationByUserIDRow{
		{
			ModuleCode: "stores",
			Menus: rawMenus(t, []map[string]any{
				{"menu_code": "only_master", "menu_route": "", "submenus": []any{
					map[string]any{"submenu_code": "tenants", "submenu_route": "/admin/tenants/list"},
				}},
			}),
		},
	}
	if out := filterMasterOnlyNavigation(rows); len(out) != 0 {
		t.Fatalf("expected module with only master-only entries to be dropped, got %d", len(out))
	}
}
