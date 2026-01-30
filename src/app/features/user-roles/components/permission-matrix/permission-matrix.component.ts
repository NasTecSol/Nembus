import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../../environments/environment';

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
  id: number;        // API id
  name: string;      // API name
  code: string;      // API code (was id before)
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
  hasChanges: boolean = false;
  expandedMenus: Set<string> = new Set();
  apiBaseUrl = environment.baseUrl;

  roles: Role[] = [];
  displayRoles: Role[] = [];
 
modules: Module[] = [];
  filteredModules: Module[] = [];
  constructor(private http: HttpClient) { }

  ngOnInit(): void {
    this.updateFilters();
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

      this.displayRoles.forEach(role => {
        this.fetchNavigationAndCountByRoleCode(role);
      });
      // Fetch navigation for all roles dynamically
      this.displayRoles.forEach(role => {
        this.fetchNavigationForRole(role.id);
      });
    },
    error: (err) => console.error('Error fetching roles', err)
  });
}
fetchNavigationAndCountByRoleCode(role: any): void {
  const url = `${this.apiBaseUrl}/api/navigation/rolesWithUserCounts/${role.code}`;

  this.http.get<any>(url).subscribe({
    next: (res) => {
      const navigation = res.data.navigation;
      const userCount = res.data.user_count;

      // ✅ set user count on UI
      role.userCount = userCount;

      // ✅ build modules only ONCE (from first role)
      if (!this.modules || this.modules.length === 0) {
        this.modules = navigation.map((mod: any) => ({
          id: mod.module_id,
          name: mod.module_name,
          code: mod.module_code,
          menus: mod.menus.map((menu: any) => ({
            id: menu.menu_id,
            label: menu.menu_name,
            submenus: menu.submenus?.map((sub: any) => ({
              id: sub.submenu_id,
              label: sub.submenu_name
            })) || []
          }))
        }));
      }

      // ✅ initialize permissions for THIS role
      this.initializePermissionsFromApi(role.id, navigation);

      console.log(`Role ${role.code} → users:`, userCount);
    },
    error: (err) => console.error(`Navigation error for ${role.code}`, err)
  });
}

initializePermissionsFromApi(roleId: number, apiModules: any[]): void {
  if (!this.permissions[roleId]) {
    this.permissions[roleId] = {};
  }

  apiModules.forEach((mod: any) => {
    if (!this.permissions[roleId][mod.module_id]) {
      this.permissions[roleId][mod.module_id] = {};
    }

    mod.menus.forEach((menu: any) => {
      if (menu.submenus && menu.submenus.length > 0) {
        menu.submenus.forEach((sub: any) => {
          this.permissions[roleId][mod.module_id][`${menu.menu_id}-${sub.submenu_id}`] =
            sub.has_access === true;
        });
      } else {
        this.permissions[roleId][mod.module_id][menu.menu_id] =
          menu.has_access === true;
      }
    });
  });
}


fetchNavigationForRole(roleId: number): void {
  const url = `${this.apiBaseUrl}/api/navigation/user/${roleId}`;
  this.http.get<any>(url).subscribe({
    next: (res) => {
      const apiModules = res.data;

      // Map API to frontend structure
      const mappedModules: Module[] = apiModules.map((mod: any) => ({
        id: mod.module_id,
        name: mod.module_name,
        code: mod.module_code,
        menus: mod.menus.map((menu: any) => ({
          id: menu.menu_id,
          label: menu.menu_name,
          submenus: menu.submenus?.map((sub: any) => ({
            id: sub.submenu_id,
            label: sub.submenu_name
          })) || []
        }))
      }));

      // Initialize permissions for this role
      this.initializePermissions(roleId, apiModules);

      // Merge new modules with existing modules to avoid duplicates
      this.mergeModules(mappedModules);

      this.updateFilters();

      console.log(`Mapped modules for role ${roleId}:`, mappedModules);
    },
    error: (err) => console.error('Navigation API error', err)
  });
}

/** Initialize permissions based on API has_access for a role */
initializePermissions(roleId: number, apiModules: any[]): void {
  if (!this.permissions[roleId]) this.permissions[roleId] = {};

  apiModules.forEach(mod => {
    if (!this.permissions[roleId][mod.module_id]) this.permissions[roleId][mod.module_id] = {};

    mod.menus.forEach((menu:any) => {
      if (menu.submenus && menu.submenus.length > 0) {
        menu.submenus.forEach((sub:any )=> {
          this.permissions[roleId][mod.module_id][`${menu.menu_id}-${sub.submenu_id}`] = sub.has_access === true;
        });
      } else {
        this.permissions[roleId][mod.module_id][menu.menu_id] = menu.has_access === true;
      }
    });
  });
}

/** Merge modules so all roles share the same module structure */
mergeModules(newModules: Module[]): void {
  if (!this.modules.length) {
    this.modules = [...newModules];
  } else {
    // Merge only new menus/submenus if module already exists
    newModules.forEach(newMod => {
      const existing = this.modules.find(m => m.id === newMod.id);
      if (!existing) {
        this.modules.push(newMod);
      }
    });
  }
}


  getRoleColor(index: number): string {
    const colors = ['purple', 'blue', 'green', 'yellow', 'orange', 'pink'];
    return colors[index % colors.length];
  }

  updateFilters(): void {
    // Filter modules based on search term
    this.filteredModules = this.modules.filter(
      (module) =>
        module.name.toLowerCase().includes(this.searchTerm.toLowerCase()) ||
        module.menus.some((menu) =>
          menu.label.toLowerCase().includes(this.searchTerm.toLowerCase())
        )
    );

    // Filter roles based on selection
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
    this.hasChanges = true;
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

    this.hasChanges = true;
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

    this.hasChanges = true;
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



  handleSave(): void {
    // Implement save logic here
    console.log('Saving permissions:', this.permissions);
    this.hasChanges = false;
    alert('Permissions saved successfully!');
  }

  handleReset(): void {
    this.permissions = {};
    this.hasChanges = false;
  }

  exportPermissions(): void {
    // Implement export logic here
    console.log('Exporting permissions...');
  }

  getTotalPermissions(): number {
    return this.modules.reduce((acc, m) => acc + m.menus.length, 0);
  }
}
