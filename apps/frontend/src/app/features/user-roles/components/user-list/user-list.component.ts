import { CommonModule } from '@angular/common';
import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { UserDetailsComponent } from '../user-details/user-details.component';
import { PermissionsComponent } from '../permissions/permissions.component';
import { ShiftsComponent } from '../shifts/shifts.component';
import { CashCountersComponent } from '../cash-counters/cash-counters.component';
import { EmployeesComponent } from '../employees/employees.component';
import { UserStoresComponent } from '../user-stores/user-stores.component';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Subject } from 'rxjs';
import { debounceTime, distinctUntilChanged, map } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { environment } from '../../../../../environments/environment';
import { UserSelectionService } from '../../../../core/services/user-selection.service';
import { StoreService } from '../../../../core/services/store.service';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';

interface User {
  id: number;
  organization_id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  employee_code: string | null;
  is_active: boolean;
  metadata: { [key: string]: any };
  created_at: string;
  updated_at: string;
}

interface Role {
  id: number;
  name: string;
  code: string;
}

@Component({
  selector: 'app-user-list',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TranslateModule,
    UserDetailsComponent,
    PermissionsComponent,
    ShiftsComponent,
    CashCountersComponent,
    EmployeesComponent,
    UserStoresComponent,
    ...ERP_UI_KIT,
  ],
  templateUrl: './user-list.component.html',
})
export class UserListComponent implements OnInit {
  private destroyRef = inject(DestroyRef);

  constructor(
    private router: Router,
    private http: HttpClient,
    private userSelectionService: UserSelectionService,
    private storeService: StoreService,
  ) {}

  public selectedStoreId: number | null = null;

  public searchQuery: string = '';
  public isSearching: boolean = false;
  private searchSubject = new Subject<string>();

  public selectedRoleId: number | 'ALL' = 'ALL';
  public roleTabs: string[] = ['ALL'];
  public roleActiveTab: string = 'ALL';
  public visibleFormTabs: string[] = [];
  public formActiveTab: string = 'User Details';
  private baseUrl = environment.baseUrl;
  public users: User[] = [];
  public selectedUser: User | null = null;
  public roles: Role[] = [];
  public visibleRoleTabs: string[] = [];
  public moreRoleTabs: string[] = [];
  public showMoreMenu = false;
  private readonly maxVisibleTabs = 4;

  public hasManagePermission = false;
  public hasUpdatePermission = false;

  public allFormTabs: string[] = [
    'User Details',
    'Permissions',
    'Shifts',
    'Cash Counters',
    'Employees',
    'Stores',
  ];

  public roleFormTabsMap: { [key: string]: string[] } = {
    ALL: this.allFormTabs,
    Cashiers: ['User Details', 'Shifts', 'Cash Counters', 'Stores'],
    Cashier: ['User Details', 'Shifts', 'Cash Counters', 'Stores'],
    'Sale Cashier': ['User Details', 'Shifts', 'Cash Counters', 'Stores'],
    Admin: ['User Details', 'Permissions', 'Shifts', 'Employees', 'Stores'],
    'Super Administrator': ['User Details', 'Permissions', 'Shifts', 'Employees', 'Stores'],
    Managers: ['User Details', 'Permissions', 'Shifts', 'Employees', 'Stores'],
    'Store Manager': ['User Details', 'Permissions', 'Shifts', 'Employees', 'Stores'],
  };

  public translateKeyMap: { [key: string]: string } = {
    'User Details': 'USER_ROLES.USER_DETAILS',
    Permissions: 'USER_ROLES.PERMISSIONS',
    Shifts: 'USER_ROLES.SHIFTS',
    'Cash Counters': 'USER_ROLES.CASH_COUNTERS',
    Employees: 'USER_ROLES.EMPLOYEES',
    Stores: 'USER_ROLES.STORES',
  };
  public roleTabTranslateMap: { [key: string]: string } = {
    ALL: 'USER_ROLES.ALL',
  };

  ngOnInit(): void {
    this.checkPermissions();
    this.setVisibleFormTabs();
    this.fetchRoles();
    this.initStoreSubscription();
    this.initSearchSubscription();
  }

  private initStoreSubscription(): void {
    this.storeService.storeData$
      .pipe(
        map((store) => {
          if (store?.id) {
            return Number(store.id);
          }
          const storedId = Number(localStorage.getItem('store_id'));
          return Number.isFinite(storedId) && storedId > 0 ? storedId : null;
        }),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((storeId) => {
        this.selectedStoreId = storeId;
        if (this.selectedRoleId === 'ALL' && !this.searchQuery.trim()) {
          this.fetchUsers();
        }
      });
  }

  private initSearchSubscription(): void {
    this.searchSubject
      .pipe(
        debounceTime(300),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((query) => {
        this.searchUsers(query);
      });
  }

  checkPermissions(): void {
    try {
      const navStr = sessionStorage.getItem('UI-navigations');
      if (!navStr) {
        return;
      }
      const navData = JSON.parse(navStr);
      if (!navData || !navData.data) {
        return;
      }

      const usersModule = navData.data.find((m: any) => m.module_code === 'users');
      if (!usersModule || !usersModule.menus) {
        return;
      }

      const usersMenu = usersModule.menus.find((menu: any) => menu.menu_code === 'users');
      if (!usersMenu || !usersMenu.submenus) {
        return;
      }

      // Check if they have access to Add User
      const addUserSubmenu = usersMenu.submenus.find((s: any) => s.submenu_code === 'add_user');
      if (addUserSubmenu && addUserSubmenu.has_access === false) {
         this.hasManagePermission = false;
      } else if (!addUserSubmenu) {
         this.hasManagePermission = false;
      }
      
      // We can also check required_permissions if needed
      if (addUserSubmenu && addUserSubmenu.required_permissions) {
        const reqPerms = addUserSubmenu.required_permissions;
        this.hasManagePermission = reqPerms.includes('users:manage');
      }

      // Check user_list submenu permissions for update access
      const userListSubmenu = usersMenu.submenus.find((s: any) => s.submenu_code === 'user_list');
      if (userListSubmenu && userListSubmenu.required_permissions) {
        this.hasUpdatePermission = userListSubmenu.required_permissions.includes('users:update');
      } else {
        this.hasUpdatePermission = false;
      }

    } catch (e) {
      console.error('Error checking permissions:', e);
      this.hasManagePermission = false;
      this.hasUpdatePermission = false;
    }
  }

  setActiveTab(tab: string): void {
    if (this.roleActiveTab === tab) {
      return;
    }
    this.searchQuery = '';
    this.roleActiveTab = tab;
    this.setVisibleFormTabs();

    // Fetch users
    if (tab === 'ALL') {
      this.selectedRoleId = 'ALL';
      this.fetchUsers(); // Shows all users
    } else {
      const role = this.roles.find((role) => role.name === tab);

      if (role) {
        this.selectedRoleId = role.id;
        this.fetchUsersByRole(role.id); // Shows users for selected role
      }
    }

    // Existing "More" menu logic
    const index = this.moreRoleTabs.indexOf(tab);

    if (index !== -1) {
      const lastVisibleIndex = this.maxVisibleTabs - 1;
      const replacedTab = this.visibleRoleTabs[lastVisibleIndex];
      this.visibleRoleTabs[lastVisibleIndex] = tab;
      this.moreRoleTabs.splice(index, 1);
      this.moreRoleTabs.unshift(replacedTab);
    }

    this.showMoreMenu = false;
  }

  setVisibleFormTabs(role?: string): void {
    const activeRole = role || this.roleActiveTab || 'ALL';
    const tabs = this.getFormTabsForRole(activeRole);
    this.visibleFormTabs = tabs && tabs.length > 0 ? [...tabs] : [...this.allFormTabs];

    if (!this.visibleFormTabs.includes(this.formActiveTab)) {
      this.formActiveTab = this.visibleFormTabs[0] || 'User Details';
    }
  }

  getFormTabsForRole(roleName: string): string[] {
    if (!roleName || roleName === 'ALL') {
      return this.allFormTabs;
    }
    if (this.roleFormTabsMap[roleName]) {
      return this.roleFormTabsMap[roleName];
    }
    const lower = roleName.toLowerCase();
    if (lower.includes('cashier')) {
      return (
        this.roleFormTabsMap['Cashier'] ||
        this.roleFormTabsMap['Cashiers'] ||
        this.allFormTabs
      );
    }
    if (lower.includes('admin') || lower.includes('owner') || lower.includes('super')) {
      return this.roleFormTabsMap['Admin'];
    }
    if (lower.includes('manager')) {
      return this.roleFormTabsMap['Managers'];
    }
    return this.allFormTabs.filter((tab) => tab !== 'Cash Counters');
  }

  selectUser(user: User): void {
    this.selectedUser = user;
    this.userSelectionService.setSelectedUser(user.id);
    this.updateTabsForSelectedUser(user);
  }

  onUserRoleLoaded(roleName: string): void {
    if (this.selectedUser) {
      (this.selectedUser as any).role = roleName;
    }
    this.setVisibleFormTabs(roleName);
  }

  updateTabsForSelectedUser(user: User): void {
    if (!user) {
      this.setVisibleFormTabs('ALL');
      return;
    }

    const cachedRole =
      (user as any).roles?.[0]?.name ||
      (user as any).role ||
      (user as any).role_name;

    if (cachedRole) {
      this.setVisibleFormTabs(cachedRole);
      return;
    }

    if (
      this.selectedRoleId !== 'ALL' &&
      this.roleActiveTab &&
      this.roleActiveTab !== 'ALL'
    ) {
      this.setVisibleFormTabs(this.roleActiveTab);
      return;
    }

    // If User Details is active, UserDetailsComponent will fetch and emit roleLoaded.
    // If another tab is active, fetch user details directly to determine role.
    if (this.formActiveTab !== 'User Details') {
      this.http
        .get<any>(`${this.baseUrl}/api/users/details/${user.id}`, {
          headers: this.getHeaders(),
        })
        .subscribe({
          next: (response) => {
            const roles = response?.data?.roles;
            const roleName = roles && roles.length > 0 ? roles[0].name : '';
            if (roleName) {
              (user as any).role = roleName;
              (user as any).roles = roles;
              this.setVisibleFormTabs(roleName);
            } else {
              this.setVisibleFormTabs('ALL');
            }
          },
          error: (error) => {
            console.error('Error fetching user role details:', error);
            this.setVisibleFormTabs('ALL');
          },
        });
    }
  }

  navigateToAddUser(): void {
    this.router.navigate(['/admin/users/new']);
  }

  toggleUserStatus(user: User): void {
    this.http
      .patch<any>(`${this.baseUrl}/api/users/${user.id}`, {
        is_active: !user.is_active,
      })
      .subscribe({
        next: () => {
          user.is_active = !user.is_active;
        },
        error: (error) => {
          console.error('Error updating user status:', error);
        },
      });
  }

  setFormActiveTab(tab: string): void {
    this.formActiveTab = tab;
  }

  updateRoleMappings(): void {
    this.roleTabTranslateMap = {
      ALL: 'USER_ROLES.ALL',
    };

    this.roles.forEach((role) => {
      this.roleTabTranslateMap[role.name] =
        `USER_ROLES.${role.code.toUpperCase()}`;
    });
  }

  fetchUsers(): void {
    const url = this.selectedStoreId
      ? `${this.baseUrl}/api/users/store/${this.selectedStoreId}`
      : `${this.baseUrl}/api/users`;

    this.http.get<any>(url, { headers: this.getHeaders() }).subscribe({
      next: (response) => {
        this.users = Array.isArray(response) ? response : (response?.data ?? []);
        this.selectedUser = this.users.length ? this.users[0] : null;

        if (this.selectedUser) {
          this.selectUser(this.selectedUser);
        } else {
          this.userSelectionService.setSelectedUser(null as any);
          this.setVisibleFormTabs('ALL');
        }
      },
      error: (error) => {
        console.error('Error fetching users:', error);
        this.users = [];
        this.selectedUser = null;
      },
    });
  }

  fetchRoles(): void {
    this.http.get<any>(`${this.baseUrl}/api/roles`).subscribe({
      next: (response) => {
        this.roles = response.data;

        this.roleTabs = ['ALL', ...this.roles.map((role) => role.name)];

        // First 4 tabs: ALL + first 3 roles
        this.visibleRoleTabs = this.roleTabs.slice(0, this.maxVisibleTabs);

        // Remaining roles
        this.moreRoleTabs = this.roleTabs.slice(this.maxVisibleTabs);

        this.updateRoleMappings();
      },
      error: (error) => {
        console.error('Error fetching roles:', error);
      },
    });
  }

  onRoleChange(roleId: any): void {
    this.selectedRoleId = roleId;
    this.searchQuery = '';

    if (roleId === 'ALL') {
      this.roleActiveTab = 'ALL';
      this.setVisibleFormTabs();
      this.fetchUsers();
    } else {
      const numericRoleId = Number(roleId);
      const role = this.roles.find((r) => r.id === numericRoleId);
      if (role) {
        this.roleActiveTab = role.name;
      }
      this.setVisibleFormTabs();
      this.fetchUsersByRole(numericRoleId);
    }
  }

  getSelectedRoleName(): string {
    if (this.selectedRoleId === 'ALL') {
      return '';
    }
    const numericRoleId = Number(this.selectedRoleId);
    const role = this.roles.find((r) => r.id === numericRoleId);
    if (!role) {
      return '';
    }
    return this.roleTabTranslateMap[role.name] || role.name;
  }

  clearRoleFilter(): void {
    this.selectedRoleId = 'ALL';
    this.roleActiveTab = 'ALL';
    this.setVisibleFormTabs();
    this.fetchUsers();
  }

  fetchUsersByRole(roleId: number): void {
    this.http
      .get<any>(`${this.baseUrl}/api/users/role/${roleId}`, {
        headers: this.getHeaders(),
      })
      .subscribe({
        next: (response) => {
          this.users = Array.isArray(response) ? response : (response?.data ?? []);
          this.selectedUser = this.users.length ? this.users[0] : null;

          if (this.selectedUser) {
            this.selectUser(this.selectedUser);
          } else {
            this.userSelectionService.setSelectedUser(null as any);
            this.setVisibleFormTabs('ALL');
          }
        },
        error: (error) => {
          console.error('Error fetching users by role:', error);
          this.users = [];
          this.selectedUser = null;
        },
      });
  }
  private getHeaders(): HttpHeaders {
    const tenantId =
      localStorage.getItem('last_cloned_tenant') ||
      localStorage.getItem('tenantId') ||
      'qitaf';
    const token = localStorage.getItem('token');
    let headers = new HttpHeaders({
      'x-tenant-id': tenantId,
    });
    if (token) {
      headers = headers.set('Authorization', `Bearer ${token}`);
    }
    return headers;
  }

  onSearchChange(value: string): void {
    this.searchQuery = value;
    this.searchSubject.next(value);
  }

  clearSearch(): void {
    this.searchQuery = '';
    this.searchSubject.next('');
  }

  searchUsers(query: string): void {
    const trimmed = query.trim();
    if (!trimmed) {
      this.refreshUsers();
      return;
    }

    this.isSearching = true;
    this.http
      .get<any>(`${this.baseUrl}/api/users/search?q=${encodeURIComponent(trimmed)}`, {
        headers: this.getHeaders(),
      })
      .subscribe({
        next: (response) => {
          this.users = Array.isArray(response) ? response : (response?.data ?? []);
          this.selectedUser = this.users.length ? this.users[0] : null;

          if (this.selectedUser) {
            this.selectUser(this.selectedUser);
          } else {
            this.userSelectionService.setSelectedUser(null as any);
            this.setVisibleFormTabs('ALL');
          }
          this.isSearching = false;
        },
        error: (error) => {
          console.error('Error searching users:', error);
          this.users = [];
          this.selectedUser = null;
          this.isSearching = false;
        },
      });
  }

  refreshUsers(): void {
    if (this.searchQuery.trim()) {
      this.searchUsers(this.searchQuery);
      return;
    }
    if (this.selectedRoleId === 'ALL') {
      this.fetchUsers();
    } else {
      this.fetchUsersByRole(Number(this.selectedRoleId));
    }
  }
}
