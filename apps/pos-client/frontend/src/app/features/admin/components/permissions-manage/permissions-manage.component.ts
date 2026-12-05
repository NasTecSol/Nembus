import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { forkJoin, Observable } from 'rxjs';
import {
  PermissionService,
  PermissionItem,
  ModuleItem,
  MenuItem,
  SubMenuItem
} from '../../../../core/services/permission.service';
import { ToastyService } from '../../../../core/services/toasty.service';

export interface CreatePermissionRow {
  name: string;
  code: string;
  description: string;
  moduleId: string;
  moduleCode: string;
  // Menu level
  menuId: string;
  menuName: string;
  availableMenus: MenuItem[];
  isLoadingMenus: boolean;
  // Submenu level
  subMenuId: string;
  subMenuName: string;
  availableSubMenus: SubMenuItem[];
  isLoadingSubMenus: boolean;
}

@Component({
  selector: 'app-permissions-manage',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './permissions-manage.component.html',
  styleUrl: './permissions-manage.component.scss'
})
export class PermissionsManageComponent implements OnInit {
  permissions: PermissionItem[] = [];
  modules: ModuleItem[] = [];
  roles: any[] = [];
  allMenus: any[] = [];
  allSubMenus: any[] = [];
  isLoading = false;
  isSaving = false;
  errorMessage = '';

  // Filters and Search
  selectedModuleId: string = 'all'; // 'all' or module ID as string
  searchTerm: string = '';

  // Pagination
  currentPage = 1;
  pageSize = 50;

  // View state toggling (Full-screen flow instead of modal)
  showForm = false;
  isEditing = false;
  editingPermissionId: number | null = null;

  // Creation Form State
  createRows: CreatePermissionRow[] = [];
  selectedRoleId: string = '';
  selectedScope: string = 'All';
  scopeOptions = ['All', 'Own', 'custom'];

  // Editing Form State
  editForm = {
    name: '',
    code: '',
    description: '',
    moduleId: '',
    moduleName: '',
    menuId: '',
    menuName: '',
    availableMenus: [] as MenuItem[],
    isLoadingMenus: false,
    subMenuId: '',
    subMenuName: '',
    availableSubMenus: [] as SubMenuItem[],
    isLoadingSubMenus: false
  };

  constructor(
    private permissionService: PermissionService,
    private toasty: ToastyService
  ) {}

  ngOnInit(): void {
    this.loadModules();
    this.loadPermissions();
    this.loadAllMenusAndSubMenus();
  }

  loadAllMenusAndSubMenus(): void {
    forkJoin({
      menus: this.permissionService.getAllMenus(),
      submenus: this.permissionService.getAllSubMenus()
    }).subscribe({
      next: (res) => {
        this.allMenus = res.menus || [];
        this.allSubMenus = res.submenus || [];
      },
      error: (err) => {
        console.error('Failed to load menus or submenus for mapping:', err);
      }
    });
  }

  hasPermission(item: any, permissionId: number, permissionCode: string): boolean {
    const list = item.menu_permissions || item.permissions || item.required_permissions || [];
    if (!Array.isArray(list)) return false;
    return list.some((p: any) => {
      if (!p) return false;
      const id = p.permission_id || p.id || p.permission?.id;
      const code = p.code || p.permission?.code;
      if (typeof id === 'number' && id === permissionId) return true;
      if (code && code.toLowerCase() === permissionCode.toLowerCase()) return true;
      if (typeof p === 'string' && p.toLowerCase() === permissionCode.toLowerCase()) return true;
      return false;
    });
  }

  loadModules(): void {
    this.permissionService.getModules(true).subscribe({
      next: (data) => {
        this.modules = data.sort((a, b) => a.display_order - b.display_order);
      },
      error: (err) => {
        console.error('Failed to load modules:', err);
        this.toasty.error('Failed to load modules list.');
      }
    });
  }

  loadActiveRoles(): void {
    this.permissionService.getActiveRoles().subscribe({
      next: (data) => {
        this.roles = data;
      },
      error: (err) => {
        console.error('Failed to load active roles:', err);
        this.toasty.error('Failed to load active roles list.');
      }
    });
  }

  loadPermissions(): void {
    this.isLoading = true;
    this.errorMessage = '';
    this.currentPage = 1; // Reset to page 1

    const fetch$ = this.selectedModuleId === 'all'
      ? this.permissionService.getPermissions(50)
      : this.permissionService.getPermissionsByModule(Number(this.selectedModuleId));

    fetch$.subscribe({
      next: (data) => {
        this.permissions = data;
        this.isLoading = false;
      },
      error: (err) => {
        console.error('Failed to load permissions:', err);
        this.errorMessage = err?.error?.message || 'Failed to load permissions. Please try again.';
        this.isLoading = false;
        this.toasty.error(this.errorMessage, 'Error');
      }
    });
  }

  onModuleFilterChange(): void {
    this.loadPermissions();
  }

  // Helper to extract module name from the code
  getModuleNameFromCode(code: string): string {
    if (!code) return '';
    const parts = code.split(':');
    if (parts.length > 0) {
      const prefix = parts[0].trim().toLowerCase();
      // Look up in modules list
      const matchedModule = this.modules.find(m => m.code.toLowerCase() === prefix);
      if (matchedModule) {
        return matchedModule.name;
      }
      // Fallback: capitalize the prefix
      return prefix.charAt(0).toUpperCase() + prefix.slice(1);
    }
    return '';
  }

  // Filtered permissions list based on search term
  get filteredPermissions(): PermissionItem[] {
    if (!this.searchTerm.trim()) {
      return this.permissions;
    }
    const term = this.searchTerm.toLowerCase().trim();
    return this.permissions.filter(p =>
      p.name?.toLowerCase().includes(term) ||
      p.code?.toLowerCase().includes(term) ||
      p.description?.toLowerCase().includes(term)
    );
  }

  // Paginated segment of filtered permissions
  get paginatedPermissions(): PermissionItem[] {
    const list = this.filteredPermissions;
    const startIndex = (this.currentPage - 1) * this.pageSize;
    return list.slice(startIndex, startIndex + this.pageSize);
  }

  // Pagination Helper getters
  get totalPages(): number {
    return Math.ceil(this.filteredPermissions.length / this.pageSize) || 1;
  }

  get startIndex(): number {
    if (this.filteredPermissions.length === 0) return 0;
    return (this.currentPage - 1) * this.pageSize + 1;
  }

  get endIndex(): number {
    const calculatedEnd = this.currentPage * this.pageSize;
    const total = this.filteredPermissions.length;
    return calculatedEnd > total ? total : calculatedEnd;
  }

  get pagesArray(): number[] {
    const pages: number[] = [];
    for (let i = 1; i <= this.totalPages; i++) {
      pages.push(i);
    }
    return pages;
  }

  goToPage(page: number): void {
    if (page >= 1 && page <= this.totalPages) {
      this.currentPage = page;
    }
  }

  previousPage(): void {
    if (this.currentPage > 1) {
      this.currentPage--;
    }
  }

  nextPage(): void {
    if (this.currentPage < this.totalPages) {
      this.currentPage++;
    }
  }

  // Actions to open forms
  openAddForm(): void {
    this.isEditing = false;
    this.editingPermissionId = null;
    this.selectedRoleId = '';
    this.selectedScope = 'All';
    this.createRows = [this.createNewRow()];
    this.showForm = true;
    this.loadActiveRoles();
  }

  openEditForm(permission: PermissionItem): void {
    this.isEditing = true;
    this.editingPermissionId = permission.id;
    this.selectedRoleId = '';
    this.selectedScope = 'All';
    this.loadActiveRoles();

    // Try to resolve the module, menu, and submenu by looking up assignments
    let foundModuleId = '';
    let foundMenuId = '';
    let foundSubMenuId = '';

    // 1. Check all submenus first
    for (const sub of this.allSubMenus) {
      if (this.hasPermission(sub, permission.id, permission.code)) {
        foundSubMenuId = String(sub.id);
        const parentMenuId = sub.parent_menu_id || sub.menu_id;
        const parentMenu = this.allMenus.find(m => m.id === parentMenuId);
        if (parentMenu) {
          foundMenuId = String(parentMenu.id);
          const parentModuleId = parentMenu.module_id || parentMenu.parent_module_id;
          if (parentModuleId) {
            foundModuleId = String(parentModuleId);
          }
        }
        break;
      }
    }

    // 2. If not found in submenus, check menus
    if (!foundModuleId) {
      for (const menu of this.allMenus) {
        if (this.hasPermission(menu, permission.id, permission.code)) {
          foundMenuId = String(menu.id);
          const parentModuleId = menu.module_id || menu.parent_module_id;
          if (parentModuleId) {
            foundModuleId = String(parentModuleId);
          }
          break;
        }
      }
    }

    // 3. Fallback to parsing from code prefix if not resolved by active assignments
    if (!foundModuleId) {
      const parts = (permission.code || '').split(':');
      const prefix = parts[0]?.trim().toLowerCase();
      const matchedModule = this.modules.find(m => m.code.toLowerCase() === prefix);
      if (matchedModule) {
        foundModuleId = String(matchedModule.id);
      }
    }

    const matchedModule = this.modules.find(m => m.id === Number(foundModuleId));
    const moduleName = matchedModule ? matchedModule.name : '';

    this.editForm = {
      name: permission.name,
      code: permission.code,
      description: permission.description,
      moduleId: foundModuleId,
      moduleName: moduleName,
      menuId: '',
      menuName: '',
      availableMenus: [],
      isLoadingMenus: false,
      subMenuId: '',
      subMenuName: '',
      availableSubMenus: [],
      isLoadingSubMenus: false
    };

    this.showForm = true;

    // Fetch and populate available menus and submenus based on resolved values
    if (foundModuleId) {
      this.editForm.isLoadingMenus = true;
      this.permissionService.getMenusByModule(Number(foundModuleId)).subscribe({
        next: (menus) => {
          this.editForm.availableMenus = menus || [];
          this.editForm.isLoadingMenus = false;

          if (foundMenuId) {
            const selectedMenu = menus.find(m => m.id === Number(foundMenuId));
            this.editForm.menuName = selectedMenu ? selectedMenu.name : '';
            this.editForm.menuId = foundMenuId;

            this.editForm.isLoadingSubMenus = true;
            this.permissionService.getSubMenusByMenu(Number(foundMenuId)).subscribe({
              next: (submenus) => {
                this.editForm.availableSubMenus = submenus || [];
                this.editForm.isLoadingSubMenus = false;

                if (foundSubMenuId) {
                  const selectedSub = submenus.find(s => s.id === Number(foundSubMenuId));
                  this.editForm.subMenuName = selectedSub ? selectedSub.name : '';
                  this.editForm.subMenuId = foundSubMenuId;
                }
              },
              error: (err) => {
                console.error('Failed to load submenus for editing permission', err);
                this.editForm.isLoadingSubMenus = false;
              }
            });
          }
        },
        error: (err) => {
          console.error('Failed to load menus for editing permission', err);
          this.editForm.isLoadingMenus = false;
        }
      });
    }
  }

  onEditModuleChange(): void {
    const selectedMod = this.modules.find(m => m.id === Number(this.editForm.moduleId));
    this.editForm.moduleName = selectedMod ? selectedMod.name : '';

    // Reset menu and submenu on module change
    this.editForm.menuId = '';
    this.editForm.menuName = '';
    this.editForm.availableMenus = [];
    this.editForm.subMenuId = '';
    this.editForm.subMenuName = '';
    this.editForm.availableSubMenus = [];

    if (this.editForm.moduleId) {
      this.loadMenusForEdit();
    }
  }

  loadMenusForEdit(): void {
    const moduleId = Number(this.editForm.moduleId);
    if (!moduleId) return;

    this.editForm.isLoadingMenus = true;
    this.editForm.availableMenus = [];
    this.editForm.menuId = '';
    this.editForm.menuName = '';

    this.permissionService.getMenusByModule(moduleId).subscribe({
      next: (menus) => {
        this.editForm.availableMenus = menus || [];
        this.editForm.isLoadingMenus = false;
      },
      error: (err) => {
        console.error('Failed to load menus for edit module:', moduleId, err);
        this.editForm.availableMenus = [];
        this.editForm.isLoadingMenus = false;
        this.toasty.error('Failed to load menus for selected module.');
      }
    });
  }

  onEditMenuChange(): void {
    const selectedMenu = this.editForm.availableMenus.find(m => m.id === Number(this.editForm.menuId));
    this.editForm.menuName = selectedMenu ? selectedMenu.name : '';

    this.editForm.subMenuId = '';
    this.editForm.subMenuName = '';
    this.editForm.availableSubMenus = [];

    if (this.editForm.menuId) {
      this.loadSubMenusForEdit();
    }
  }

  loadSubMenusForEdit(): void {
    const menuId = Number(this.editForm.menuId);
    if (!menuId) return;

    this.editForm.isLoadingSubMenus = true;
    this.editForm.availableSubMenus = [];
    this.editForm.subMenuId = '';
    this.editForm.subMenuName = '';

    this.permissionService.getSubMenusByMenu(menuId).subscribe({
      next: (submenus) => {
        this.editForm.availableSubMenus = submenus || [];
        this.editForm.isLoadingSubMenus = false;
      },
      error: (err) => {
        console.error('Failed to load submenus for edit menu:', menuId, err);
        this.editForm.availableSubMenus = [];
        this.editForm.isLoadingSubMenus = false;
        this.toasty.error('Failed to load submenus for selected menu.');
      }
    });
  }

  onEditSubMenuChange(): void {
    const selectedSubMenu = this.editForm.availableSubMenus.find(s => s.id === Number(this.editForm.subMenuId));
    this.editForm.subMenuName = selectedSubMenu ? selectedSubMenu.name : '';
  }

  closeForm(): void {
    this.showForm = false;
    this.createRows = [];
    this.editingPermissionId = null;
  }

  // Row Helpers for creation mode
  createNewRow(): CreatePermissionRow {
    const defaultModule = this.modules.length > 0 ? this.modules[0] : null;
    const row: CreatePermissionRow = {
      name: '',
      code: '',
      description: '',
      moduleId: defaultModule ? String(defaultModule.id) : '',
      moduleCode: defaultModule ? defaultModule.code : '',
      // Menu
      menuId: '',
      menuName: '',
      availableMenus: [],
      isLoadingMenus: false,
      // Submenu
      subMenuId: '',
      subMenuName: '',
      availableSubMenus: [],
      isLoadingSubMenus: false
    };
    // Pre-load menus for the default module if available
    if (defaultModule) {
      this.loadMenusForRow(row);
    }
    return row;
  }

  addPermissionRow(): void {
    this.createRows.push(this.createNewRow());
  }

  removePermissionRow(index: number): void {
    if (this.createRows.length > 1) {
      this.createRows.splice(index, 1);
    } else {
      this.toasty.warning('You must keep at least one row.', 'Warning');
    }
  }

  // Called when user changes the module selection in a row
  onRowModuleChange(row: CreatePermissionRow): void {
    const selectedMod = this.modules.find(m => m.id === Number(row.moduleId));
    if (selectedMod) {
      row.moduleCode = selectedMod.code;
    }
    // Reset menu and submenu on module change
    row.menuId = '';
    row.menuName = '';
    row.availableMenus = [];
    row.subMenuId = '';
    row.subMenuName = '';
    row.availableSubMenus = [];

    this.autoGenerateCode(row);

    if (row.moduleId) {
      this.loadMenusForRow(row);
    }
  }

  // Loads menus for a row based on its moduleId
  loadMenusForRow(row: CreatePermissionRow): void {
    const moduleId = Number(row.moduleId);
    if (!moduleId) return;

    row.isLoadingMenus = true;
    row.availableMenus = [];
    row.menuId = '';
    row.menuName = '';

    this.permissionService.getMenusByModule(moduleId).subscribe({
      next: (menus) => {
        row.availableMenus = menus || [];
        row.isLoadingMenus = false;
      },
      error: (err) => {
        console.error('Failed to load menus for module:', moduleId, err);
        row.availableMenus = [];
        row.isLoadingMenus = false;
        this.toasty.error('Failed to load menus for selected module.');
      }
    });
  }

  // Called when user changes the menu selection in a row
  onRowMenuChange(row: CreatePermissionRow): void {
    const selectedMenu = row.availableMenus.find(m => m.id === Number(row.menuId));
    row.menuName = selectedMenu ? selectedMenu.name : '';

    // Reset submenu on menu change
    row.subMenuId = '';
    row.subMenuName = '';
    row.availableSubMenus = [];

    if (row.menuId) {
      this.loadSubMenusForRow(row);
    }
  }

  // Loads submenus for a row based on its menuId
  loadSubMenusForRow(row: CreatePermissionRow): void {
    const menuId = Number(row.menuId);
    if (!menuId) return;

    row.isLoadingSubMenus = true;
    row.availableSubMenus = [];
    row.subMenuId = '';
    row.subMenuName = '';

    this.permissionService.getSubMenusByMenu(menuId).subscribe({
      next: (submenus) => {
        row.availableSubMenus = submenus || [];
        row.isLoadingSubMenus = false;
      },
      error: (err) => {
        console.error('Failed to load submenus for menu:', menuId, err);
        row.availableSubMenus = [];
        row.isLoadingSubMenus = false;
        this.toasty.error('Failed to load submenus for selected menu.');
      }
    });
  }

  // Called when user changes submenu selection in a row
  onRowSubMenuChange(row: CreatePermissionRow): void {
    const selectedSubMenu = row.availableSubMenus.find(s => s.id === Number(row.subMenuId));
    row.subMenuName = selectedSubMenu ? selectedSubMenu.name : '';
  }

  autoGenerateCode(row: CreatePermissionRow): void {
    if (!row.name.trim()) {
      row.code = '';
      return;
    }
    const cleanName = row.name.trim().toLowerCase().replace(/\s+/g, '_');
    row.code = row.moduleCode ? `${row.moduleCode}:${cleanName}` : cleanName;
  }

  // Handle Form Submission
  savePermission(): void {
    if (this.isEditing) {
      if (!this.editForm.name.trim() || !this.editForm.code.trim() || !this.editForm.description.trim()) {
        this.toasty.error('Please fill in all required fields.', 'Validation Error');
        return;
      }

      this.isSaving = true;
      const payload = {
        name: this.editForm.name.trim(),
        code: this.editForm.code.trim().toLowerCase(),
        description: this.editForm.description.trim(),
        metadata: {}
      };

      this.permissionService.updatePermission(this.editingPermissionId!, payload).subscribe({
        next: () => {
          const assignRequests$: Observable<any>[] = [];
          const permId = this.editingPermissionId!;

          // 1. Module assignment request (if selected)
          const moduleId = Number(this.editForm.moduleId);
          if (moduleId) {
            const assignPayload = [{ metadata: {}, permission_id: permId }];
            assignRequests$.push(this.permissionService.assignPermissionsToModule(moduleId, assignPayload));
          }

          // 2. Menu assignment request (if selected)
          const menuId = Number(this.editForm.menuId);
          if (menuId) {
            const assignPayload = [{ metadata: {}, permission_id: permId }];
            assignRequests$.push(this.permissionService.assignPermissionsToMenu(menuId, assignPayload));
          }

          // 3. Submenu assignment request (if selected)
          const subMenuId = Number(this.editForm.subMenuId);
          if (subMenuId) {
            const assignPayload = [{ metadata: {}, permission_id: permId }];
            assignRequests$.push(this.permissionService.assignPermissionsToSubmenu(subMenuId, assignPayload));
          }

          // 4. Role assignment request (if selected)
          const targetRoleId = Number(this.selectedRoleId);
          if (targetRoleId) {
            const rolePermissions = [{
              metadata: JSON.stringify({ level: 'admin' }),
              permission_id: permId,
              scope: this.selectedScope.toLowerCase()
            }];
            const rolePayload = { permissions: rolePermissions };
            assignRequests$.push(this.permissionService.assignPermissionsToRole(targetRoleId, rolePayload));
          }

          if (assignRequests$.length > 0) {
            forkJoin(assignRequests$).subscribe({
              next: () => {
                this.toasty.success('Permission updated and assigned successfully!', 'Success');
                this.isSaving = false;
                this.showForm = false;
                this.loadPermissions();
              },
              error: (err) => {
                console.error('Failed to complete update assignments:', err);
                this.toasty.warning('Permission updated, but some assignments failed.', 'Partial Success');
                this.isSaving = false;
                this.showForm = false;
                this.loadPermissions();
              }
            });
          } else {
            this.toasty.success('Permission updated successfully!', 'Success');
            this.isSaving = false;
            this.showForm = false;
            this.loadPermissions();
          }
        },
        error: (err) => {
          console.error('Failed to update permission:', err);
          this.toasty.error(err?.error?.message || 'Failed to update permission.', 'Error');
          this.isSaving = false;
        }
      });
    } else {
      // Create mode validation
      for (let i = 0; i < this.createRows.length; i++) {
        const row = this.createRows[i];
        if (!row.name.trim() || !row.code.trim() || !row.description.trim() || !row.moduleId) {
          this.toasty.error(`Please fill in all required fields for row #${i + 1}.`, 'Validation Error');
          return;
        }
      }

      this.isSaving = true;
      const payloads = this.createRows.map(row => ({
        name: row.name.trim(),
        code: row.code.trim().toLowerCase(),
        description: row.description.trim(),
        metadata: {}
      }));

      this.permissionService.createPermissions(payloads).subscribe({
        next: (createdArray) => {
          if (!createdArray || createdArray.length === 0) {
            this.toasty.error('Failed to create permissions.', 'Error');
            this.isSaving = false;
            return;
          }

          // Group created permissions by module ID for assignment
          const moduleAssignments: Record<number, number[]> = {};
          // Group by menu ID
          const menuAssignments: Record<number, number[]> = {};
          // Group by submenu ID
          const subMenuAssignments: Record<number, number[]> = {};

          createdArray.forEach((perm, idx) => {
            const originalRow = this.createRows[idx];

            // Module grouping
            const modId = Number(originalRow.moduleId);
            if (modId) {
              if (!moduleAssignments[modId]) moduleAssignments[modId] = [];
              moduleAssignments[modId].push(perm.id);
            }

            // Menu grouping
            const menuId = Number(originalRow.menuId);
            if (menuId) {
              if (!menuAssignments[menuId]) menuAssignments[menuId] = [];
              menuAssignments[menuId].push(perm.id);
            }

            // Submenu grouping
            const subMenuId = Number(originalRow.subMenuId);
            if (subMenuId) {
              if (!subMenuAssignments[subMenuId]) subMenuAssignments[subMenuId] = [];
              subMenuAssignments[subMenuId].push(perm.id);
            }
          });

          // Build all assignment Observables
          const assignRequests$: Observable<any>[] = [];

          // 1. Module assignment requests
          Object.entries(moduleAssignments).forEach(([modIdStr, permIds]) => {
            const modId = Number(modIdStr);
            const assignPayload = permIds.map(id => ({ metadata: {}, permission_id: id }));
            assignRequests$.push(this.permissionService.assignPermissionsToModule(modId, assignPayload));
          });

          // 2. Menu assignment requests
          Object.entries(menuAssignments).forEach(([menuIdStr, permIds]) => {
            const menuId = Number(menuIdStr);
            const assignPayload = permIds.map(id => ({ metadata: {}, permission_id: id }));
            assignRequests$.push(this.permissionService.assignPermissionsToMenu(menuId, assignPayload));
          });

          // 3. Submenu assignment requests
          Object.entries(subMenuAssignments).forEach(([subMenuIdStr, permIds]) => {
            const subMenuId = Number(subMenuIdStr);
            const assignPayload = permIds.map(id => ({ metadata: {}, permission_id: id }));
            assignRequests$.push(this.permissionService.assignPermissionsToSubmenu(subMenuId, assignPayload));
          });

          // 4. Role assignment request (if selected)
          const targetRoleId = Number(this.selectedRoleId);
          if (targetRoleId) {
            const rolePermissions = createdArray.map(perm => ({
              metadata: JSON.stringify({ level: 'admin' }),
              permission_id: perm.id,
              scope: this.selectedScope.toLowerCase()
            }));
            const rolePayload = { permissions: rolePermissions };
            assignRequests$.push(this.permissionService.assignPermissionsToRole(targetRoleId, rolePayload));
          }

          if (assignRequests$.length > 0) {
            forkJoin(assignRequests$).subscribe({
              next: () => {
                this.toasty.success('Permissions created and assigned successfully!', 'Success');
                this.isSaving = false;
                this.showForm = false;
                this.loadPermissions();
              },
              error: (err) => {
                console.error('Failed to complete assignments:', err);
                this.toasty.warning('Permissions created, but some assignments failed.', 'Partial Success');
                this.isSaving = false;
                this.showForm = false;
                this.loadPermissions();
              }
            });
          } else {
            this.toasty.success('Permissions created successfully!', 'Success');
            this.isSaving = false;
            this.showForm = false;
            this.loadPermissions();
          }
        },
        error: (err) => {
          console.error('Failed to create permissions:', err);
          this.toasty.error(err?.error?.message || 'Failed to create permissions.', 'Error');
          this.isSaving = false;
        }
      });
    }
  }
}

