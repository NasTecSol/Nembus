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
  rolePermissions: { [roleId: number]: Set<string> } = {};
  originalRolePermissions: { [roleId: number]: Set<string> } = {};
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
        this.displayRoles.forEach(role => {
          this.fetchRolePermissions(role.id);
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

  fetchRolePermissions(roleId: number): void {
    const url = `${this.apiBaseUrl}/api/roles/${roleId}/permissions`;
    this.http.get<any>(url).subscribe({
      next: (res) => {
        const permissionCodes = (res.data || []).map((p: any) => p.code || p.scope);
        this.rolePermissions[roleId] = new Set<string>(permissionCodes);
        this.originalRolePermissions[roleId] = new Set<string>(permissionCodes);
        this.checkForChanges();
      },
      error: (err) => console.error(`Error fetching permissions for role ${roleId}`, err)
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

  formatPermissionName(code: string): string {
    if (!code) return '';
    return code
      .replace(/[:_]/g, ' ')
      .replace(/\b\w/g, c => c.toUpperCase());
  }

  isPermissionChecked(roleId: number, moduleId: number, permCode: string): boolean {
    return this.rolePermissions[roleId]?.has(permCode) || false;
  }

  toggleIndividualPermission(roleId: number, moduleId: number, permCode: string): void {
    if (!this.rolePermissions[roleId]) {
      this.rolePermissions[roleId] = new Set<string>();
    }
    if (this.rolePermissions[roleId].has(permCode)) {
      this.rolePermissions[roleId].delete(permCode);
    } else {
      this.rolePermissions[roleId].add(permCode);
    }
    this.checkForChanges();
  }

  isSubmenuChecked(roleId: number, moduleId: number, menuId: number, submenuId: number): boolean {
    const module = this.modules.find(m => m.id === moduleId);
    const menu = module?.menus.find(m => m.id === menuId);
    const submenu = menu?.submenus?.find(s => s.id === submenuId);
    if (!submenu) return false;

    const reqPerms = submenu.required_permissions || [];
    if (reqPerms.length === 0) return false;

    return reqPerms.every(permCode => this.rolePermissions[roleId]?.has(permCode));
  }

  isSubmenuIndeterminate(roleId: number, moduleId: number, menuId: number, submenuId: number): boolean {
    const module = this.modules.find(m => m.id === moduleId);
    const menu = module?.menus.find(m => m.id === menuId);
    const submenu = menu?.submenus?.find(s => s.id === submenuId);
    if (!submenu) return false;

    const reqPerms = submenu.required_permissions || [];
    if (reqPerms.length === 0) return false;

    const hasSome = reqPerms.some(permCode => this.rolePermissions[roleId]?.has(permCode));
    const hasAll = reqPerms.every(permCode => this.rolePermissions[roleId]?.has(permCode));
    return hasSome && !hasAll;
  }

  toggleSubmenu(roleId: number, moduleId: number, menuId: number, submenuId: number, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    const module = this.modules.find(m => m.id === moduleId);
    const menu = module?.menus.find(m => m.id === menuId);
    const submenu = menu?.submenus?.find(s => s.id === submenuId);
    if (!submenu) return;

    if (!this.rolePermissions[roleId]) {
      this.rolePermissions[roleId] = new Set<string>();
    }

    const reqPerms = submenu.required_permissions || [];
    reqPerms.forEach(permCode => {
      if (checked) {
        this.rolePermissions[roleId].add(permCode);
      } else {
        this.rolePermissions[roleId].delete(permCode);
      }
    });

    this.checkForChanges();
  }

  getMenuAllPermissions(menu: Menu): string[] {
    const perms: string[] = [];
    if (menu.menu_permissions) {
      perms.push(...menu.menu_permissions);
    }
    if (menu.submenus) {
      menu.submenus.forEach(sub => {
        if (sub.required_permissions) {
          perms.push(...sub.required_permissions);
        }
      });
    }
    return Array.from(new Set(perms));
  }

  getModuleAllPermissions(module: Module): string[] {
    const perms: string[] = [];
    module.menus.forEach(menu => {
      perms.push(...this.getMenuAllPermissions(menu));
    });
    return Array.from(new Set(perms));
  }

  isMenuChecked(roleId: number, moduleId: number, menuId: number): boolean {
    const module = this.modules.find(m => m.id === moduleId);
    const menu = module?.menus.find(m => m.id === menuId);
    if (!menu) return false;

    const allPerms = this.getMenuAllPermissions(menu);
    if (allPerms.length === 0) return false;

    return allPerms.every(permCode => this.rolePermissions[roleId]?.has(permCode));
  }

  isMenuIndeterminate(roleId: number, moduleId: number, menuId: number): boolean {
    const module = this.modules.find(m => m.id === moduleId);
    const menu = module?.menus.find(m => m.id === menuId);
    if (!menu) return false;

    const allPerms = this.getMenuAllPermissions(menu);
    if (allPerms.length === 0) return false;

    const hasSome = allPerms.some(permCode => this.rolePermissions[roleId]?.has(permCode));
    const hasAll = allPerms.every(permCode => this.rolePermissions[roleId]?.has(permCode));
    return hasSome && !hasAll;
  }

  toggleMenu(roleId: number, moduleId: number, menuId: number, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    const module = this.modules.find(m => m.id === moduleId);
    const menu = module?.menus.find(m => m.id === menuId);
    if (!menu) return;

    if (!this.rolePermissions[roleId]) {
      this.rolePermissions[roleId] = new Set<string>();
    }

    const allPerms = this.getMenuAllPermissions(menu);
    allPerms.forEach(permCode => {
      if (checked) {
        this.rolePermissions[roleId].add(permCode);
      } else {
        this.rolePermissions[roleId].delete(permCode);
      }
    });

    this.checkForChanges();
  }

  isModuleChecked(roleId: number, moduleId: number): boolean | 'indeterminate' {
    const module = this.modules.find(m => m.id === moduleId);
    if (!module) return false;

    const allPerms = this.getModuleAllPermissions(module);
    if (allPerms.length === 0) return false;

    const hasAll = allPerms.every(permCode => this.rolePermissions[roleId]?.has(permCode));
    if (hasAll) return true;

    const hasSome = allPerms.some(permCode => this.rolePermissions[roleId]?.has(permCode));
    if (hasSome) return 'indeterminate';

    return false;
  }

  isModuleIndeterminate(roleId: number, moduleId: number): boolean {
    return this.isModuleChecked(roleId, moduleId) === 'indeterminate';
  }

  toggleModule(roleId: number, moduleId: number, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    const module = this.modules.find(m => m.id === moduleId);
    if (!module) return;

    if (!this.rolePermissions[roleId]) {
      this.rolePermissions[roleId] = new Set<string>();
    }

    const allPerms = this.getModuleAllPermissions(module);
    allPerms.forEach(permCode => {
      if (checked) {
        this.rolePermissions[roleId].add(permCode);
      } else {
        this.rolePermissions[roleId].delete(permCode);
      }
    });

    this.checkForChanges();
  }

  checkForChanges(): void {
    let changes = false;
    for (const role of this.roles) {
      const current = Array.from(this.rolePermissions[role.id] || []).sort();
      const original = Array.from(this.originalRolePermissions[role.id] || []).sort();
      if (JSON.stringify(current) !== JSON.stringify(original)) {
        changes = true;
        break;
      }
    }
    this.hasChanges = changes;
  }

  getPermissionChanges(roleId: number): { toAdd: PermissionPayload[], toDelete: PermissionPayload[] } {
    const toAdd: PermissionPayload[] = [];
    const toDelete: PermissionPayload[] = [];

    const current = this.rolePermissions[roleId] || new Set<string>();
    const original = this.originalRolePermissions[roleId] || new Set<string>();

    current.forEach(permCode => {
      if (!original.has(permCode)) {
        const mapping = this.permissionMappings.find(p => p.code === permCode);
        if (mapping) {
          toAdd.push({
            permission_id: mapping.permission_id,
            scope: permCode,
            metadata: { notes: "Updated permission" }
          });
        }
      }
    });

    original.forEach(permCode => {
      if (!current.has(permCode)) {
        const mapping = this.permissionMappings.find(p => p.code === permCode);
        if (mapping) {
          toDelete.push({
            permission_id: mapping.permission_id,
            scope: permCode,
            metadata: { notes: "Updated permission" }
          });
        }
      }
    });

    return { toAdd, toDelete };
  }

  handleSave(): void {
    if (!this.hasChanges || this.isSaving) return;

    this.isSaving = true;
    const saveRequests: any[] = [];

    Object.keys(this.rolePermissions).forEach(roleIdStr => {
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
        this.originalRolePermissions = {};
        Object.keys(this.rolePermissions).forEach(roleIdStr => {
          const roleId = parseInt(roleIdStr);
          this.originalRolePermissions[roleId] = new Set<string>(this.rolePermissions[roleId]);
        });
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

  handleReset(): void {
    if (confirm(this.translate.instant('PERMISSION_MATRIX.ARE_YOU_SURE_RESET'))) {
      this.rolePermissions = {};
      Object.keys(this.originalRolePermissions).forEach(roleIdStr => {
        const roleId = parseInt(roleIdStr);
        this.rolePermissions[roleId] = new Set<string>(this.originalRolePermissions[roleId]);
      });
      this.hasChanges = false;
    }
  }

  exportPermissions(): void {
    const roles = this.roles.length > 0 ? this.roles : this.displayRoles;
    if (roles.length === 0 || this.modules.length === 0) {
      this.toasty.warning('No permission data available to export.', 'Export Warning');
      return;
    }
    const headers = ['Role', 'Role Code', 'Module', 'Module Code', 'Menu', 'Menu/Submenu Code', 'Permission Code', 'Granted'];
    const rows = this.buildPermissionCsvRows(roles);
    if (rows.length === 0) {
      this.toasty.warning('No permissions found in the current matrix.', 'Export Warning');
      return;
    }
    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `role-permissions-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    this.toasty.success(`Exported ${rows.length} permission assignment(s) to CSV.`, 'CSV Exported');
  }

  private buildPermissionCsvRows(roles: Role[]): string[] {
    const cell = (value: unknown): string => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const rows: string[] = [];
    for (const role of roles) {
      const granted = this.rolePermissions[role.id] || new Set<string>();
      for (const mod of this.modules) {
        for (const menu of mod.menus || []) {
          for (const perm of menu.menu_permissions || []) {
            rows.push([cell(role.name), cell(role.code), cell(mod.name), cell(mod.code), cell(menu.label), cell(menu.code || ''), cell(perm), granted.has(perm) ? 'true' : 'false'].join(','));
          }
          for (const sub of menu.submenus || []) {
            for (const perm of sub.required_permissions || []) {
              rows.push([cell(role.name), cell(role.code), cell(mod.name), cell(mod.code), cell(menu.label), cell(sub.label), cell(perm), granted.has(perm) ? 'true' : 'false'].join(','));
            }
          }
        }
      }
    }
    return rows;
  }

  getTotalPermissions(): number {
    return this.modules.reduce((acc, m) => acc + m.menus.length, 0);
  }
}
