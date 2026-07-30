import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../../environments/environment';
import { forkJoin } from 'rxjs';
import { ToastyService } from '../../../../core/services/toasty.service';

interface Submenu {
  id: number;
  label: string;
  code?: string;
  required_permissions?: string[];
}

interface Menu {
  id: number;
  label: string;
  code?: string;
  menu_permissions?: string[];
  submenus?: Submenu[];
}

interface Module {
  id: number;
  name: string;
  code: string;
  menus: Menu[];
}

interface Role {
  id: number;
  name: string;
  code: string;
  userCount: number;
  color: string;
}

interface PermissionState {
  [roleId: string]: {
    [moduleId: string]: {
      [menuId: string]: boolean;
    };
  };
}

interface PermissionMapping {
  code: string;
  permission_id: number;
  scope: string;
}

interface PermissionPayload {
  permission_id: number;
  scope: string;
  metadata: {
    notes: string;
  };
}

interface PermissionRequest {
  permissions: PermissionPayload[];
}

interface NavigationData {
  module_id: number;
  module_code: string;
  menus: Array<{
    menu_id: number;
    menu_code: string;
    menu_permissions: string[];
    submenus?: Array<{
      submenu_id: number;
      submenu_code: string;
      required_permissions: string[];
    }>;
  }>;
}

@Component({
  selector: 'app-permission-matrix',
  standalone: true,
  imports: [CommonModule, TranslateModule, FormsModule],
  templateUrl: './permission-matrix.component.html',
  styleUrl: './permission-matrix.component.scss'
})
export class PermissionMatrixComponent implements OnInit {
  searchTerm: string = '';
  selectedRole: number | 'all' = 'all';
  permissions: PermissionState = {};
  originalPermissions: PermissionState = {};
  hasChanges: boolean = false;
  expandedMenus: Set<string> = new Set();
  apiBaseUrl = environment.baseUrl;
  roles: Role[] = [];
  displayRoles: Role[] = [];
  modules: Module[] = [];
  filteredModules: Module[] = [];
  permissionMappings: PermissionMapping[] = [];
  roleOneNavigation: NavigationData[] = [];

  isSaving: boolean = false;

  constructor(private http: HttpClient, private toasty: ToastyService, private translate: TranslateService) { }

  ngOnInit(): void {
    this.updateFilters();
    this.fetchReferenceData();
  }

  extractPermissionCodes(item: any): string[] {
    if (!item) return [];

    // 1. If menu_permissions exists
    if (item.menu_permissions && Array.isArray(item.menu_permissions)) {
      return item.menu_permissions.map((p: any) => typeof p === 'string' ? p : p.code);
    }
    // 2. If required_permissions exists
    if (item.required_permissions && Array.isArray(item.required_permissions)) {
      return item.required_permissions.map((p: any) => typeof p === 'string' ? p : p.code);
    }
    // 3. If permissions exists
    if (item.permissions && Array.isArray(item.permissions)) {
      return item.permissions.map((p: any) => typeof p === 'string' ? p : p.code);
    }

    // 4. Heuristic fallback matching against permissionMappings
    if (item.code && this.permissionMappings && this.permissionMappings.length > 0) {
      const itemCode = item.code.toLowerCase().trim();

      // Exact match
      const exact = this.permissionMappings.find(p => p.code.toLowerCase() === itemCode);
      if (exact) return [exact.code];

      // Standard prefixes
      const prefixes = [
        `view_${itemCode}`,
        `manage_${itemCode}`,
        `create_${itemCode}`,
        `edit_${itemCode}`,
        `delete_${itemCode}`,
        `${itemCode}:view`,
        `${itemCode}:manage`
      ];

      // Handle _list or _manage suffix mappings (e.g. tenant_list -> view_tenants)
      const baseName = itemCode.replace(/_(list|manage|config|new|history|setup)$/, '');
      if (baseName !== itemCode) {
        prefixes.push(`view_${baseName}`, `manage_${baseName}`, `view_${baseName}s`, `manage_${baseName}s`);
      }

      const matches = this.permissionMappings
        .filter(p => prefixes.includes(p.code.toLowerCase()))
        .map(p => p.code);

      if (matches.length > 0) {
        return matches;
      }
    }

    return [];
  }

  fetchModules(): void {
    forkJoin({
      modules: this.http.get<any>(`${this.apiBaseUrl}/api/modules`),
      menus: this.http.get<any>(`${this.apiBaseUrl}/api/menus`),
      submenus: this.http.get<any>(`${this.apiBaseUrl}/api/submenus`)
    }).subscribe({
      next: (result) => {
        const apiModules = (result.modules.data || []).filter((m: any) => m.is_active);
        const apiMenus = result.menus.data || [];
        const apiSubmenus = result.submenus.data || [];

        const mapped: Module[] = apiModules.map((mod: any) => {
          const menusForMod = apiMenus.filter((menu: any) =>
            (menu.module_id === mod.id || menu.parent_module_id === mod.id) && menu.is_active !== false
          );

          return {
            id: mod.id,
            name: mod.name,
            code: mod.code,
            menus: menusForMod.map((menu: any) => {
              const submenusForMenu = apiSubmenus.filter((sub: any) =>
                (sub.parent_menu_id === menu.id || sub.menu_id === menu.id) && sub.is_active !== false
              );

              return {
                id: menu.id,
                label: menu.name,
                code: menu.code,
                menu_permissions: this.extractPermissionCodes(menu),
                submenus: submenusForMenu.map((sub: any) => ({
                  id: sub.id,
                  label: sub.name,
                  code: sub.code,
                  required_permissions: this.extractPermissionCodes(sub)
                }))
              };
            })
          };
        });

        this.mergeModules(mapped);
        this.updateFilters();
      },
      error: (err) => console.error('Error fetching modules', err)
    });
  }
  fetchRoles(): void {
    this.http.get<any>(`${this.apiBaseUrl}/api/roles`).subscribe({
      next: (res) => {
        this.roles = res.data
          .sort((a: any, b: any) => a.id - b.id)
          .map((role: any, index: number) => ({
            id: role.id,
            name: role.name,
            code: role.code,
            userCount: 0,
            color: this.getRoleColor(index)
          }));
        this.displayRoles = [...this.roles];
        this.updateFilters();
        this.displayRoles.forEach(role => {
          this.fetchNavigationAndCountByRoleCode(role);
        });
        this.displayRoles.forEach(role => {
          this.fetchNavigationForRole(role.id);
        });
      },
      error: (err) => console.error('Error fetching roles', err)
    });
  }

  fetchReferenceData(): void {
    // Fetch both permission mappings and navigation for role ID 1
    forkJoin({
      permissions: this.http.get<any>(`${this.apiBaseUrl}/api/permissions?limit=1000`),
      navigation: this.http.get<any>(`${this.apiBaseUrl}/api/navigation/user/1`)
    }).subscribe({
      next: (result) => {
        // Store permission mappings
        this.permissionMappings = result.permissions.data.map((perm: any) => ({
          code: perm.code,
          permission_id: perm.id || perm.permission_id,
          scope: perm.scope || perm.code
        }));

        // Store role 1 navigation
        this.roleOneNavigation = result.navigation.data;

        console.log('Permission Mappings:', this.permissionMappings);
        console.log('Role 1 Navigation:', this.roleOneNavigation);

        // Fetch modules and roles now that mappings are ready
        this.fetchModules();
        this.fetchRoles();
      },
      error: (err) => console.error('Error fetching reference data', err)
    });
  }

  fetchNavigationAndCountByRoleCode(role: any): void {
    const url = `${this.apiBaseUrl}/api/navigation/rolesWithUserCounts/${role.code}`;

    this.http.get<any>(url).subscribe({
      next: (res) => {
        const navigation = res.data.navigation;
        const userCount = res.data.user_count;

        role.userCount = userCount;

        const mappedModules: Module[] = navigation.map((mod: any) => ({
          id: mod.module_id,
          name: mod.module_name,
          code: mod.module_code,
          menus: mod.menus.map((menu: any) => ({
            id: menu.menu_id,
            label: menu.menu_name,
            code: menu.menu_code,
            menu_permissions: menu.menu_permissions || [],
            submenus: menu.submenus?.map((sub: any) => ({
              id: sub.submenu_id,
              label: sub.submenu_name,
              code: sub.submenu_code,
              required_permissions: sub.required_permissions || []
            })) || []
          }))
        }));

        this.mergeModules(mappedModules);
        this.initializePermissionsFromApi(role.id, navigation);
        this.updateFilters();

        console.log(`Role ${role.code} → users:`, userCount);
      },
      error: (err) => console.error(`Navigation error for ${role.code}`, err)
    });
  }

  initializePermissionsFromApi(roleId: number, apiModules: any[]): void {
    if (!this.permissions[roleId]) {
      this.permissions[roleId] = {};
    }
    if (!this.originalPermissions[roleId]) {
      this.originalPermissions[roleId] = {};
    }

    apiModules.forEach((mod: any) => {
      if (!this.permissions[roleId][mod.module_id]) {
        this.permissions[roleId][mod.module_id] = {};
      }
      if (!this.originalPermissions[roleId][mod.module_id]) {
        this.originalPermissions[roleId][mod.module_id] = {};
      }

      mod.menus.forEach((menu: any) => {
        if (menu.submenus && menu.submenus.length > 0) {
          menu.submenus.forEach((sub: any) => {
            const key = `${menu.menu_id}-${sub.submenu_id}`;
            const hasAccess = sub.has_access === true;
            this.permissions[roleId][mod.module_id][key] = hasAccess;
            this.originalPermissions[roleId][mod.module_id][key] = hasAccess;
          });
        } else {
          const hasAccess = menu.has_access === true;
          this.permissions[roleId][mod.module_id][menu.menu_id] = hasAccess;
          this.originalPermissions[roleId][mod.module_id][menu.menu_id] = hasAccess;
        }
      });
    });
  }

  fetchNavigationForRole(roleId: number): void {
    const url = `${this.apiBaseUrl}/api/navigation/user/${roleId}`;
    this.http.get<any>(url).subscribe({
      next: (res) => {
        const apiModules = res.data;

        const mappedModules: Module[] = apiModules.map((mod: any) => ({
          id: mod.module_id,
          name: mod.module_name,
          code: mod.module_code,
          menus: mod.menus.map((menu: any) => ({
            id: menu.menu_id,
            label: menu.menu_name,
            code: menu.menu_code,
            menu_permissions: menu.menu_permissions || [],
            submenus: menu.submenus?.map((sub: any) => ({
              id: sub.submenu_id,
              label: sub.submenu_name,
              code: sub.submenu_code,
              required_permissions: sub.required_permissions || []
            })) || []
          }))
        }));

        this.initializePermissions(roleId, apiModules);
        this.mergeModules(mappedModules);
        this.updateFilters();

        console.log(`Mapped modules for role ${roleId}:`, mappedModules);
      },
      error: (err) => console.error('Navigation API error', err)
    });
  }

  initializePermissions(roleId: number, apiModules: any[]): void {
    if (!this.permissions[roleId]) this.permissions[roleId] = {};
    if (!this.originalPermissions[roleId]) this.originalPermissions[roleId] = {};

    apiModules.forEach(mod => {
      if (!this.permissions[roleId][mod.module_id]) this.permissions[roleId][mod.module_id] = {};
      if (!this.originalPermissions[roleId][mod.module_id]) this.originalPermissions[roleId][mod.module_id] = {};

      mod.menus.forEach((menu: any) => {
        if (menu.submenus && menu.submenus.length > 0) {
          menu.submenus.forEach((sub: any) => {
            const key = `${menu.menu_id}-${sub.submenu_id}`;
            const hasAccess = sub.has_access === true;
            this.permissions[roleId][mod.module_id][key] = hasAccess;
            this.originalPermissions[roleId][mod.module_id][key] = hasAccess;
          });
        } else {
          const hasAccess = menu.has_access === true;
          this.permissions[roleId][mod.module_id][menu.menu_id] = hasAccess;
          this.originalPermissions[roleId][mod.module_id][menu.menu_id] = hasAccess;
        }
      });
    });
  }

  mergeModules(newModules: Module[]): void {
    newModules.forEach(newMod => {
      const existing = this.modules.find(m => m.id === newMod.id);
      if (!existing) {
        this.modules.push(newMod);
      } else {
        // Merge menus and their submenus
        if (!existing.menus) existing.menus = [];
        newMod.menus.forEach(newMenu => {
          const existingMenu = existing.menus.find(m => m.id === newMenu.id);
          if (!existingMenu) {
            existing.menus.push(newMenu);
          } else {
            // merge permission codes if needed
            if (newMenu.menu_permissions?.length) {
              existingMenu.menu_permissions = Array.from(new Set([
                ...(existingMenu.menu_permissions || []),
                ...newMenu.menu_permissions
              ]));
            }
            if (!existingMenu.submenus) existingMenu.submenus = [];
            newMenu.submenus?.forEach(newSub => {
              const existingSub = existingMenu.submenus?.find(s => s.id === newSub.id);
              if (!existingSub) {
                existingMenu.submenus?.push(newSub);
              } else {
                if (newSub.required_permissions?.length) {
                  existingSub.required_permissions = Array.from(new Set([
                    ...(existingSub.required_permissions || []),
                    ...newSub.required_permissions
                  ]));
                }
              }
            });
          }
        });
      }
    });
  }

  getRoleColor(index: number): string {
    const colors = ['purple', 'blue', 'green', 'yellow', 'orange', 'pink'];
    return colors[index % colors.length];
  }

  updateFilters(): void {
    this.filteredModules = this.modules.filter(
      (module) =>
        module.name.toLowerCase().includes(this.searchTerm.toLowerCase()) ||
        module.menus.some((menu) =>
          menu.label.toLowerCase().includes(this.searchTerm.toLowerCase())
        )
    );

    this.displayRoles =
      this.selectedRole === 'all'
        ? this.roles
        : this.roles.filter((r) => r.id === this.selectedRole);
  }

  onSearchChange(): void {
    this.updateFilters();
  }

  onRoleFilterChange(): void {
    this.updateFilters();
  }

  toggleMenuExpand(moduleId: number, menuId: number): void {
    const key = `${moduleId}-${menuId}`;
    if (this.expandedMenus.has(key)) {
      this.expandedMenus.delete(key);
    } else {
      this.expandedMenus.add(key);
    }
  }

  isMenuExpanded(moduleId: number, menuId: number): boolean {
    return this.expandedMenus.has(`${moduleId}-${menuId}`);
  }

  togglePermission(roleId: number, moduleId: number, menuId: number, submenuId?: number): void {
    if (!this.permissions[roleId]) this.permissions[roleId] = {};
    if (!this.permissions[roleId][moduleId]) this.permissions[roleId][moduleId] = {};

    const key = submenuId ? `${menuId}-${submenuId}` : menuId;
    this.permissions[roleId][moduleId][key] = !this.permissions[roleId][moduleId][key];

    const newValue = this.permissions[roleId][moduleId][key];
    console.log(`[togglePermission] Role: ${roleId}, Module: ${moduleId}, Key: ${key}, New Value: ${newValue}`);

    const module = this.modules.find(m => m.id === moduleId);
    const menu = module?.menus.find(m => m.id === menuId);
    if (submenuId) {
      const submenu = menu?.submenus?.find(s => s.id === submenuId);
      if (submenu) {
        const reqPerms = submenu.required_permissions || [];
        console.log(` -> Submenu: "${submenu.label}" (code: ${submenu.code})`);
        reqPerms.forEach(permCode => {
          const mapping = this.permissionMappings.find(p => p.code === permCode);
          console.log(`   -> reqPerm: "${permCode}" -> Resolved Mapping:`, mapping);
        });
      }
    } else if (menu) {
      const menuPerms = menu.menu_permissions || [];
      console.log(` -> Menu: "${menu.label}" (code: ${menu.code})`);
      menuPerms.forEach(permCode => {
        const mapping = this.permissionMappings.find(p => p.code === permCode);
        console.log(`   -> menuPerm: "${permCode}" -> Resolved Mapping:`, mapping);
      });
    }

    this.checkForChanges();
  }

  toggleMenu(roleId: number, moduleId: number, menuId: number, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    const module = this.modules.find(m => m.id === moduleId);
    const menu = module?.menus.find(m => m.id === menuId);

    console.log(`[toggleMenu] Role: ${roleId}, Module: ${moduleId}, Menu ID: ${menuId}, Checked: ${checked}`);

    if (!this.permissions[roleId]) this.permissions[roleId] = {};
    if (!this.permissions[roleId][moduleId]) this.permissions[roleId][moduleId] = {};

    if (menu?.submenus?.length) {
      menu.submenus.forEach(sub => {
        const key = `${menuId}-${sub.id}`;
        this.permissions[roleId][moduleId][key] = checked;
        const reqPerms = sub.required_permissions || [];
        console.log(` -> Submenu: "${sub.label}" (code: ${sub.code}) set to ${checked}`);
        reqPerms.forEach(permCode => {
          const mapping = this.permissionMappings.find(p => p.code === permCode);
          console.log(`   -> reqPerm: "${permCode}" -> Resolved Mapping:`, mapping);
        });
      });
    } else if (menu) {
      this.permissions[roleId][moduleId][menuId] = checked;
      const menuPerms = menu.menu_permissions || [];
      console.log(` -> Menu: "${menu.label}" (code: ${menu.code}) set to ${checked}`);
      menuPerms.forEach(permCode => {
        const mapping = this.permissionMappings.find(p => p.code === permCode);
        console.log(`   -> menuPerm: "${permCode}" -> Resolved Mapping:`, mapping);
      });
    }

    this.checkForChanges();
  }

  toggleModule(roleId: number, moduleId: number, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    const module = this.modules.find(m => m.id === moduleId);

    console.log(`[toggleModule] Role: ${roleId}, Module: ${moduleId}, Checked: ${checked}`);

    if (!this.permissions[roleId]) this.permissions[roleId] = {};
    if (!this.permissions[roleId][moduleId]) this.permissions[roleId][moduleId] = {};

    module?.menus.forEach(menu => {
      if (menu.submenus?.length) {
        menu.submenus.forEach(sub => {
          const key = `${menu.id}-${sub.id}`;
          this.permissions[roleId][moduleId][key] = checked;
          const reqPerms = sub.required_permissions || [];
          console.log(` -> Submenu: "${sub.label}" (code: ${sub.code}) set to ${checked}`);
          reqPerms.forEach(permCode => {
            const mapping = this.permissionMappings.find(p => p.code === permCode);
            console.log(`   -> reqPerm: "${permCode}" -> Resolved Mapping:`, mapping);
          });
        });
      } else {
        this.permissions[roleId][moduleId][menu.id] = checked;
        const menuPerms = menu.menu_permissions || [];
        console.log(` -> Menu: "${menu.label}" (code: ${menu.code}) set to ${checked}`);
        menuPerms.forEach(permCode => {
          const mapping = this.permissionMappings.find(p => p.code === permCode);
          console.log(`   -> menuPerm: "${permCode}" -> Resolved Mapping:`, mapping);
        });
      }
    });

    this.checkForChanges();
  }

  checkForChanges(): void {
    this.hasChanges = JSON.stringify(this.permissions) !== JSON.stringify(this.originalPermissions);
  }

  isMenuChecked(roleId: number, moduleId: number, menuId: number): boolean {
    const module = this.modules.find(m => m.id === moduleId);
    const menu = module?.menus.find(m => m.id === menuId);

    if (!menu) return false;

    if (menu.submenus?.length) {
      return menu.submenus.every(sub => this.permissions[roleId]?.[moduleId]?.[`${menuId}-${sub.id}`]);
    } else {
      return this.permissions[roleId]?.[moduleId]?.[menuId] || false;
    }
  }

  isMenuIndeterminate(roleId: number, moduleId: number, menuId: number): boolean {
    const module = this.modules.find(m => m.id === moduleId);
    const menu = module?.menus.find(m => m.id === menuId);

    if (!menu?.submenus?.length) return false;

    const subStates = menu.submenus.map(sub => !!this.permissions[roleId]?.[moduleId]?.[`${menuId}-${sub.id}`]);
    return subStates.some(s => s) && !subStates.every(s => s);
  }

  isSubmenuChecked(roleId: number, moduleId: number, menuId: number, submenuId: number): boolean {
    return this.permissions[roleId]?.[moduleId]?.[`${menuId}-${submenuId}`] === true;
  }

  isModuleChecked(roleId: number, moduleId: number): boolean | 'indeterminate' {
    const module = this.modules.find(m => m.id === moduleId);
    if (!module) return false;

    const menuStates = module.menus.map(menu => this.isMenuChecked(roleId, moduleId, menu.id));
    if (menuStates.every(s => s)) return true;
    if (menuStates.some(s => s)) return 'indeterminate';
    return false;
  }

  isModuleIndeterminate(roleId: number, moduleId: number): boolean {
    return this.isModuleChecked(roleId, moduleId) === 'indeterminate';
  }

  getPermissionChanges(roleId: number): { toAdd: PermissionPayload[], toDelete: PermissionPayload[] } {
    const toAdd: PermissionPayload[] = [];
    const toDelete: PermissionPayload[] = [];

    const currentPerms = this.permissions[roleId] || {};
    const originalPerms = this.originalPermissions[roleId] || {};

    this.modules.forEach(module => {
      const moduleId = module.id;

      module.menus.forEach(menu => {
        if (menu.submenus?.length) {
          menu.submenus.forEach(submenu => {
            const key = `${menu.id}-${submenu.id}`;
            const currentState = currentPerms[moduleId]?.[key] || false;
            const originalState = originalPerms[moduleId]?.[key] || false;

            const reqPerms = submenu.required_permissions || [];
            reqPerms.forEach(permCode => {
              const mapping = this.permissionMappings.find(p => p.code === permCode);
              if (mapping) {
                const payload: PermissionPayload = {
                  permission_id: mapping.permission_id,
                  scope: permCode,
                  metadata: { notes: "Updated permission" }
                };
                if (currentState && !originalState) toAdd.push(payload);
                if (!currentState && originalState) toDelete.push(payload);
              }
            });
          });
        } else {
          const key = menu.id;
          const currentState = currentPerms[moduleId]?.[key] || false;
          const originalState = originalPerms[moduleId]?.[key] || false;

          const menuPerms = menu.menu_permissions || [];
          menuPerms.forEach(permCode => {
            const mapping = this.permissionMappings.find(p => p.code === permCode);
            if (mapping) {
              const payload: PermissionPayload = {
                permission_id: mapping.permission_id,
                scope: permCode,
                metadata: { notes: "Updated permission" }
              };
              if (currentState && !originalState) toAdd.push(payload);
              if (!currentState && originalState) toDelete.push(payload);
            }
          });
        }
      });
    });
    const unique = (arr: PermissionPayload[]) =>
      arr.filter((p, i, self) => i === self.findIndex(x => x.permission_id === p.permission_id));

    return { toAdd: unique(toAdd), toDelete: unique(toDelete) };
  }


  handleSave(): void {
    if (!this.hasChanges || this.isSaving) return;

    this.isSaving = true;
    const saveRequests: any[] = [];

    Object.keys(this.permissions).forEach(roleIdStr => {
      const roleId = parseInt(roleIdStr);
      if (roleId === 1) return;

      const { toAdd, toDelete } = this.getPermissionChanges(roleId);

      if (toAdd.length > 0) {
        console.log(`Role ${roleId} → POST payload:`, { permissions: toAdd });
        saveRequests.push(
          this.http.post(`${this.apiBaseUrl}/api/roles/${roleId}/permissions`, { permissions: toAdd })
        );
      }

      if (toDelete.length > 0) {
        const permissionIds = toDelete.map(p => p.permission_id);
        console.log(`Role ${roleId} → DELETE payload:`, { permission_ids: permissionIds });
        saveRequests.push(
          this.http.request('delete', `${this.apiBaseUrl}/api/roles/${roleId}/permissions`, { body: { permission_ids: permissionIds } })
        );
      }
    });

    if (saveRequests.length === 0) {
      this.isSaving = false;
      alert(this.translate.instant('PERMISSION_MATRIX.NO_CHANGES_TO_SAVE'));
      return;
    }

    forkJoin(saveRequests).subscribe({
      next: responses => {
        console.log('Permissions updated successfully', responses);
        this.originalPermissions = JSON.parse(JSON.stringify(this.permissions));
        this.hasChanges = false;
        this.isSaving = false;
        this.toasty.success(this.translate.instant('PERMISSION_MATRIX.PERMISSIONS_UPDATED'));
      },
      error: err => {
        console.error('Error saving permissions', err);
        this.isSaving = false;
        this.toasty.error(this.translate.instant('PERMISSION_MATRIX.ERROR_SAVING'));
      }
    });
  }



  getChangedPermissionsForRole(roleId: number): PermissionPayload[] {
    const changedPermissions: PermissionPayload[] = [];
    const currentPerms = this.permissions[roleId] || {};
    const originalPerms = this.originalPermissions[roleId] || {};

    // Iterate through all modules
    this.modules.forEach(module => {
      const moduleId = module.id;

      module.menus.forEach(menu => {
        // Check if menu has submenus
        if (menu.submenus && menu.submenus.length > 0) {
          menu.submenus.forEach(submenu => {
            const key = `${menu.id}-${submenu.id}`;
            const currentState = currentPerms[moduleId]?.[key] || false;
            const originalState = originalPerms[moduleId]?.[key] || false;

            // If state changed
            if (currentState !== originalState) {
              // Find permission mappings for required permissions
              const reqPerms = submenu.required_permissions || [];
              reqPerms.forEach(permCode => {
                const mapping = this.permissionMappings.find(p => p.code === permCode);
                if (mapping && currentState) {
                  // Only add if permission is now enabled
                  changedPermissions.push({
                    permission_id: mapping.permission_id,
                    scope: permCode,  // Send the code in scope field
                    metadata: {
                      notes: "Updated permission"
                    }
                  });
                }
              });
            }
          });
        } else {
          // Menu without submenus
          const key = menu.id;
          const currentState = currentPerms[moduleId]?.[key] || false;
          const originalState = originalPerms[moduleId]?.[key] || false;

          if (currentState !== originalState) {
            // Find permission mappings for menu permissions
            const menuPerms = menu.menu_permissions || [];
            menuPerms.forEach(permCode => {
              const mapping = this.permissionMappings.find(p => p.code === permCode);
              if (mapping && currentState) {
                changedPermissions.push({
                  permission_id: mapping.permission_id,
                  scope: permCode,  // Send the code in scope field
                  metadata: {
                    notes: "Updated permission"
                  }
                });
              }
            });
          }
        }
      });
    });

    // Remove duplicates based on permission_id
    const uniquePermissions = changedPermissions.filter((perm, index, self) =>
      index === self.findIndex(p => p.permission_id === perm.permission_id)
    );

    return uniquePermissions;
  }

  handleReset(): void {
    if (confirm(this.translate.instant('PERMISSION_MATRIX.ARE_YOU_SURE_RESET'))) {
      this.permissions = JSON.parse(JSON.stringify(this.originalPermissions));
      this.hasChanges = false;
    }
  }

  exportPermissions(): void {
    console.log('Exporting permissions...');
  }

  getTotalPermissions(): number {
    return this.modules.reduce((acc, m) => acc + m.menus.length, 0);
  }
}
