import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../../environments/environment';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { ToastyService } from '../../../../core/services/toasty.service';

interface Submenu {
  id: number;
  label: string;
}

interface Menu {
  id: number;
  label: string;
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

interface ModuleApiItem {
  id: number;
  name: string;
  code: string;
  display_order: number;
  is_active: boolean;
}

interface MenuApiItem {
  id: number;
  module_id: number;
  parent_menu_id: number | null;
  name: string;
  display_order: number;
  is_active: boolean;
}

interface SubmenuApiItem {
  id: number;
  menu_id: number;
  parent_submenu_id: number | null;
  name: string;
  display_order: number;
  is_active: boolean;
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
  menuPermissionMappings: Record<number, PermissionMapping[]> = {};
  submenuPermissionMappings: Record<number, PermissionMapping[]> = {};
  private permissionMappingsLoadPromise: Promise<void> | null = null;
  private permissionMappingsLoaded = false;

  isSaving: boolean = false;

  constructor(private http: HttpClient, private toasty: ToastyService,) { }

  ngOnInit(): void {
    this.updateFilters();
    this.fetchModulesMenusAndSubmenus();
    this.fetchRoles();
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
        this.fetchReferenceData();
        this.displayRoles.forEach(role => {
          this.fetchNavigationAndCountByRoleCode(role);
          this.fetchNavigationForRole(role.id);
        });
      },
      error: (err) => console.error('Error fetching roles', err)
    });
  }

  fetchReferenceData(): void {
    forkJoin({
      permissions: this.http.get<any>(`${this.apiBaseUrl}/api/roles/1/permissions`),
      navigation: this.http.get<any>(`${this.apiBaseUrl}/api/navigation/user/1`)
    }).subscribe({
      next: (result) => {
        this.permissionMappings = result.permissions.data.map((perm: any) => ({
          code: perm.code || perm.scope || '',
          permission_id: perm.permission_id ?? perm.id,
          scope: perm.scope || perm.code || ''
        }));
        this.roleOneNavigation = result.navigation.data;

        console.log('Permission Mappings:', this.permissionMappings);
        console.log('Role 1 Navigation:', this.roleOneNavigation);
      },
      error: (err) => console.error('Error fetching reference data', err)
    });
  }

  fetchNavigationAndCountByRoleCode(role: any): void {
    const url = `${this.apiBaseUrl}/api/navigation/rolesWithUserCounts/${role.code}`;
    this.http.get<any>(url).subscribe({
      next: (res) => {
        const userCount = res?.data?.user_count || 0;

        role.userCount = userCount;

        console.log(`Role ${role.code} → users:`, userCount);
      },
      error: (err) => console.error(`Navigation error for ${role.code}`, err)
    });
  }

  fetchNavigationForRole(roleId: number): void {
    this.http.get<any>(`${this.apiBaseUrl}/api/navigation/user/${roleId}`).subscribe({
      next: (res) => {
        const navigation = res?.data || [];
        this.initializePermissionsFromApi(roleId, navigation);
      },
      error: (err) => console.error(`Navigation error for role ${roleId}`, err)
    });
  }

  fetchModulesMenusAndSubmenus(): void {
    forkJoin({
      modules: this.http.get<any>(`${this.apiBaseUrl}/api/modules`),
      menus: this.http.get<any>(`${this.apiBaseUrl}/api/menus`),
      submenus: this.http.get<any>(`${this.apiBaseUrl}/api/submenus`)
    }).subscribe({
      next: (result) => {
        const modulesData: ModuleApiItem[] = result.modules.data || [];
        const menusData: MenuApiItem[] = result.menus.data || [];
        const submenusData: SubmenuApiItem[] = result.submenus.data || [];
        const submenusByMenu = new Map<number, Submenu[]>();
        submenusData
          .filter((submenu) => submenu.is_active !== false)
          .sort((a, b) => a.display_order - b.display_order)
          .forEach((submenu) => {
            const existing = submenusByMenu.get(submenu.menu_id) || [];
            existing.push({
              id: submenu.id,
              label: submenu.name
            });
            submenusByMenu.set(submenu.menu_id, existing);
          });
        const menusByModule = new Map<number, Menu[]>();
        menusData
          .filter((menu) => menu.is_active !== false && menu.parent_menu_id === null)
          .sort((a, b) => a.display_order - b.display_order)
          .forEach((menu) => {
            const existing = menusByModule.get(menu.module_id) || [];
            existing.push({
              id: menu.id,
              label: menu.name,
              submenus: submenusByMenu.get(menu.id) || []
            });
            menusByModule.set(menu.module_id, existing);
          });
        this.modules = modulesData
          .filter((module) => module.is_active !== false)
          .sort((a, b) => a.display_order - b.display_order)
          .map((module) => ({
            id: module.id,
            name: module.name,
            code: module.code,
            menus: menusByModule.get(module.id) || []
          }));

        this.updateFilters();
        this.menuPermissionMappings = {};
        this.submenuPermissionMappings = {};
        this.permissionMappingsLoadPromise = null;
        this.permissionMappingsLoaded = false;
        void this.ensurePermissionMappingsLoaded();
      },
      error: (err) => console.error('Error fetching modules/menus/submenus', err)
    });
  }

  private ensurePermissionMappingsLoaded(): Promise<void> {
    if (this.permissionMappingsLoaded) {
      return Promise.resolve();
    }

    if (this.permissionMappingsLoadPromise) {
      return this.permissionMappingsLoadPromise;
    }

    const menuIds = this.modules.flatMap((module) => module.menus.map((menu) => menu.id));
    const submenuIds = this.modules.flatMap((module) =>
      module.menus.flatMap((menu) => (menu.submenus || []).map((submenu) => submenu.id))
    );

    if (menuIds.length === 0 && submenuIds.length === 0) {
      this.permissionMappingsLoaded = true;
      return Promise.resolve();
    }

    const menuRequests = menuIds.map((menuId) =>
      this.http.get<any>(`${this.apiBaseUrl}/api/permissions/menu/${menuId}`).pipe(
        catchError((err) => {
          console.error(`Menu permissions fetch failed for menu ${menuId}`, err);
          return of({ data: [] });
        })
      )
    );

    const submenuRequests = submenuIds.map((submenuId) =>
      this.http.get<any>(`${this.apiBaseUrl}/api/permissions/submenu/${submenuId}`).pipe(
        catchError((err) => {
          console.error(`Submenu permissions fetch failed for submenu ${submenuId}`, err);
          return of({ data: [] });
        })
      )
    );

    const request = forkJoin({
      menuPermissions: menuRequests.length ? forkJoin(menuRequests) : of([]),
      submenuPermissions: submenuRequests.length ? forkJoin(submenuRequests) : of([])
    });

    this.permissionMappingsLoadPromise = new Promise<void>((resolve) => {
      request.subscribe({
        next: (result) => {
          (result.menuPermissions as any[]).forEach((res, index) => {
            const menuId = menuIds[index];
            const mappings: PermissionMapping[] = (res?.data || []).map((perm: any) => ({
              code: perm.code || perm.scope || '',
              permission_id: perm.permission_id ?? perm.id,
              scope: perm.scope || perm.code || ''
            }));
            this.menuPermissionMappings[menuId] = mappings;
          });

          (result.submenuPermissions as any[]).forEach((res, index) => {
            const submenuId = submenuIds[index];
            const mappings: PermissionMapping[] = (res?.data || []).map((perm: any) => ({
              code: perm.code || perm.scope || '',
              permission_id: perm.permission_id ?? perm.id,
              scope: perm.scope || perm.code || ''
            }));
            this.submenuPermissionMappings[submenuId] = mappings;
          });

          this.permissionMappingsLoaded = true;
          resolve();
        },
        error: (err) => {
          console.error('Error loading menu/submenu permission mappings', err);
          this.permissionMappingsLoaded = false;
          resolve();
        }
      });
    }).finally(() => {
      this.permissionMappingsLoadPromise = null;
    });

    return this.permissionMappingsLoadPromise;
  }

  private resolvePermissionMappings(
    moduleId: number,
    menuId: number,
    submenuId?: number
  ): PermissionMapping[] {
    const mappedPermissions: PermissionMapping[] = [];
    const navModule = this.roleOneNavigation.find((module) => module.module_id === moduleId);
    const navMenu = navModule?.menus.find((menu) => menu.menu_id === menuId);

    if (submenuId !== undefined) {
      const navSubmenu = navMenu?.submenus?.find((submenu) => submenu.submenu_id === submenuId);
      (navSubmenu?.required_permissions || []).forEach((permCode) => {
        const mapping = this.permissionMappings.find((permission) => permission.code === permCode);
        if (mapping) {
          mappedPermissions.push(mapping);
        }
      });
    } else {
      (navMenu?.menu_permissions || []).forEach((permCode) => {
        const mapping = this.permissionMappings.find((permission) => permission.code === permCode);
        if (mapping) {
          mappedPermissions.push(mapping);
        }
      });
    }

    if (mappedPermissions.length === 0) {
      const fallbackMappings = submenuId !== undefined
        ? (this.submenuPermissionMappings[submenuId] || [])
        : (this.menuPermissionMappings[menuId] || []);
      mappedPermissions.push(...fallbackMappings);
    }

    return mappedPermissions.filter(
      (permission, index, self) =>
        index === self.findIndex((item) => item.permission_id === permission.permission_id)
    );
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
            const hasAccess = this.toBooleanAccess(sub.has_access);
            this.permissions[roleId][mod.module_id][key] = hasAccess;
            this.originalPermissions[roleId][mod.module_id][key] = hasAccess;
          });
        } else {
          const hasAccess = this.toBooleanAccess(menu.has_access);
          this.permissions[roleId][mod.module_id][menu.menu_id] = hasAccess;
          this.originalPermissions[roleId][mod.module_id][menu.menu_id] = hasAccess;
        }
      });
    });
  }

  toBooleanAccess(value: any): boolean {
    return value === true || value === 1 || value === '1' || value === 'true';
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
    this.checkForChanges();
  }

  toggleMenu(roleId: number, moduleId: number, menuId: number, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    const module = this.modules.find(m => m.id === moduleId);
    const menu = module?.menus.find(m => m.id === menuId);

    if (!this.permissions[roleId]) this.permissions[roleId] = {};
    if (!this.permissions[roleId][moduleId]) this.permissions[roleId][moduleId] = {};

    if (menu?.submenus?.length) {
      menu.submenus.forEach(sub => {
        this.permissions[roleId][moduleId][`${menuId}-${sub.id}`] = checked;
      });
    } else {
      this.permissions[roleId][moduleId][menuId] = checked;
    }

    this.checkForChanges();
  }

  toggleModule(roleId: number, moduleId: number, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    const module = this.modules.find(m => m.id === moduleId);

    if (!this.permissions[roleId]) this.permissions[roleId] = {};
    if (!this.permissions[roleId][moduleId]) this.permissions[roleId][moduleId] = {};

    module?.menus.forEach(menu => {
      if (menu.submenus?.length) {
        menu.submenus.forEach(sub => {
          this.permissions[roleId][moduleId][`${menu.id}-${sub.id}`] = checked;
        });
      } else {
        this.permissions[roleId][moduleId][menu.id] = checked;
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

    this.modules.forEach((module) => {
      const moduleId = module.id;
      module.menus.forEach((menu) => {
        if (menu.submenus?.length) {
          menu.submenus.forEach((submenu) => {
            const key = `${menu.id}-${submenu.id}`;
            const currentState = currentPerms[moduleId]?.[key] || false;
            const originalState = originalPerms[moduleId]?.[key] || false;

            if (currentState === originalState) return;

            const mappings = this.resolvePermissionMappings(moduleId, menu.id, submenu.id);
            mappings.forEach((mapping) => {
              const payload: PermissionPayload = {
                permission_id: mapping.permission_id,
                scope: mapping.code,
                metadata: { notes: "Updated permission" }
              };
              if (currentState && !originalState) toAdd.push(payload);
              if (!currentState && originalState) toDelete.push(payload);
            });
          });
          return;
        }

        const key = menu.id;
        const currentState = currentPerms[moduleId]?.[key] || false;
        const originalState = originalPerms[moduleId]?.[key] || false;

        if (currentState === originalState) return;

        const mappings = this.resolvePermissionMappings(moduleId, menu.id);
        mappings.forEach((mapping) => {
          const payload: PermissionPayload = {
            permission_id: mapping.permission_id,
            scope: mapping.code,
            metadata: { notes: "Updated permission" }
          };
          if (currentState && !originalState) toAdd.push(payload);
          if (!currentState && originalState) toDelete.push(payload);
        });
      });
    });

    const unique = (arr: PermissionPayload[]) =>
      arr.filter((p, i, self) => i === self.findIndex(x => x.permission_id === p.permission_id));

    return { toAdd: unique(toAdd), toDelete: unique(toDelete) };
  }


  private savePermissionChanges(): void {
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
        console.log(`Role ${roleId} → DELETE payload:`, { permissions: toDelete });
        saveRequests.push(
          this.http.request('delete', `${this.apiBaseUrl}/api/roles/${roleId}/permissions`, {
            body: { permission_ids: toDelete.map((permission) => permission.permission_id) }
          })
        );
      }
    });

    if (saveRequests.length === 0) {
      this.isSaving = false;
      alert('No changes to save');
      return;
    }

    forkJoin(saveRequests).subscribe({
      next: responses => {
        console.log('Permissions updated successfully', responses);
        this.originalPermissions = JSON.parse(JSON.stringify(this.permissions));
        this.hasChanges = false;
        this.isSaving = false;
        this.toasty.success('Permissions updated successfully');
      },
      error: err => {
        console.error('Error saving permissions', err);
        this.isSaving = false;
        this.toasty.error('Error saving permissions. Please try again.');
      }
    });
  }

  handleSave(): void {
    if (!this.hasChanges || this.isSaving) return;

    this.isSaving = true;
    this.ensurePermissionMappingsLoaded()
      .then(() => {
        this.savePermissionChanges();
      })
      .catch((err) => {
        console.error('Failed while preparing permission mappings before save', err);
        this.savePermissionChanges();
      });
  }



  getChangedPermissionsForRole(roleId: number): PermissionPayload[] {
    const changedPermissions: PermissionPayload[] = [];
    const currentPerms = this.permissions[roleId] || {};
    const originalPerms = this.originalPermissions[roleId] || {};
    this.roleOneNavigation.forEach(navModule => {
      const moduleId = navModule.module_id;

      navModule.menus.forEach(menu => {
        if (menu.submenus && menu.submenus.length > 0) {
          menu.submenus.forEach(submenu => {
            const key = `${menu.menu_id}-${submenu.submenu_id}`;
            const currentState = currentPerms[moduleId]?.[key] || false;
            const originalState = originalPerms[moduleId]?.[key] || false;

            if (currentState !== originalState) {
              submenu.required_permissions.forEach(permCode => {
                const mapping = this.permissionMappings.find(p => p.code === permCode);
                if (mapping && currentState) {
                  changedPermissions.push({
                    permission_id: mapping.permission_id,
                    scope: permCode,
                    metadata: {
                      notes: "Updated permission"
                    }
                  });
                }
              });
            }
          });
        } else {
          const key = menu.menu_id;
          const currentState = currentPerms[moduleId]?.[key] || false;
          const originalState = originalPerms[moduleId]?.[key] || false;
          if (currentState !== originalState) {
            menu.menu_permissions.forEach(permCode => {
              const mapping = this.permissionMappings.find(p => p.code === permCode);
              if (mapping && currentState) {
                changedPermissions.push({
                  permission_id: mapping.permission_id,
                  scope: permCode,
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

    const uniquePermissions = changedPermissions.filter((perm, index, self) =>
      index === self.findIndex(p => p.permission_id === perm.permission_id)
    );

    return uniquePermissions;
  }

  handleReset(): void {
    if (confirm('Are you sure you want to reset all changes?')) {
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
