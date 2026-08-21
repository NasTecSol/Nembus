import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { UserDetailsComponent } from '../user-details/user-details.component';
import { PermissionsComponent } from '../permissions/permissions.component';
import { ShiftsComponent } from '../shifts/shifts.component';
import { CashCountersComponent } from '../cash-counters/cash-counters.component';
import { EmployeesComponent } from '../employees/employees.component';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../../environments/environment';
import { UserSelectionService } from '../../../../core/services/user-selection.service';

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
    TranslateModule,
    UserDetailsComponent,
    PermissionsComponent,
    ShiftsComponent,
    CashCountersComponent,
    EmployeesComponent,
  ],
  templateUrl: './user-list.component.html',
})
export class UserListComponent implements OnInit {
  constructor(
    private router: Router,
    private http: HttpClient,
    private userSelectionService: UserSelectionService,
  ) {}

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

  // private roleFormTabsMap: { [key: string]: string[] } = {
  //   ALL: this.allFormTabs,
  //   Cashiers: ["User Details", "Shifts", "Cash Counters"],
  //   Admin: this.allFormTabs,
  //   Managers: ["User Details", "Permissions", "Shifts", "Employees"],
  // };
  public allFormTabs: string[] = [
    'User Details',
    'Permissions',
    'Shifts',
    'Cash Counters',
    'Employees',
  ];

  public translateKeyMap: { [key: string]: string } = {
    'User Details': 'USER_ROLES.USER_DETAILS',
    Permissions: 'USER_ROLES.PERMISSIONS',
    Shifts: 'USER_ROLES.SHIFTS',
    'Cash Counters': 'USER_ROLES.CASH_COUNTERS',
    Employees: 'USER_ROLES.EMPLOYEES',
  };
  public roleTabTranslateMap: { [key: string]: string } = {
    ALL: 'USER_ROLES.ALL',
  };

  ngOnInit(): void {
    this.checkPermissions();
    this.setVisibleFormTabs();
    this.fetchRoles();
    this.fetchUsers();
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
    this.roleActiveTab = tab;
    this.setVisibleFormTabs();

    // Fetch users
    if (tab === 'ALL') {
      this.fetchUsers(); // Shows all users
    } else {
      const role = this.roles.find((role) => role.name === tab);

      if (role) {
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

  setVisibleFormTabs(): void {
    this.visibleFormTabs = [...this.allFormTabs];

    if (!this.visibleFormTabs.includes(this.formActiveTab)) {
      this.formActiveTab = this.visibleFormTabs[0];
    }
  }

  selectUser(user: User): void {
    this.selectedUser = user;
    this.userSelectionService.setSelectedUser(user.id);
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
    this.http.get<any>(`${this.baseUrl}/api/users`).subscribe({
      next: (response) => {
        this.users = response.data;
        this.selectedUser = this.users.length ? this.users[0] : null;

        if (this.selectedUser) {
          this.userSelectionService.setSelectedUser(this.selectedUser.id);
        }
      },
      error: (error) => {
        console.error('Error fetching users:', error);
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

  fetchUsersByRole(roleId: number): void {
    this.http.get<any>(`${this.baseUrl}/api/users/role/${roleId}`).subscribe({
      next: (response) => {
        this.users = response.data;
        this.selectedUser = this.users.length ? this.users[0] : null;

        if (this.selectedUser) {
          this.userSelectionService.setSelectedUser(this.selectedUser.id);
        }
      },
      error: (error) => {
        console.error('Error fetching users by role:', error);
      },
    });
  }
  refreshUsers(): void {
    if (this.roleActiveTab === 'ALL') {
      this.fetchUsers();
    } else {
      const role = this.roles.find((r) => r.name === this.roleActiveTab);

      if (role) {
        this.fetchUsersByRole(role.id);
      }
    }
  }
}
