import {
  Component,
  OnInit,
  OnChanges,
  SimpleChanges,
  Input,
  Output,
  EventEmitter,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../../environments/environment';
import { ToastyService } from '../../../../core/services/toasty.service';
import { FormsModule } from '@angular/forms';

interface UserDetails {
  id: number;
  organization_id: number;
  username: string;
  email: string;
  password_hash: string;
  first_name: string;
  last_name: string;
  employee_code: string | null;
  is_active: boolean;
  metadata: string;
  created_at: string;
  updated_at: string;
  roles: {
    id: number;
    code: string;
    name: string;
  }[];

  stores: {
    id: number;
    code: string;
    name: string;
    is_primary: boolean;
  }[];
}

@Component({
  selector: 'user-details',
  imports: [CommonModule, TranslateModule, FormsModule],
  templateUrl: './user-details.component.html',
})
export class UserDetailsComponent implements OnInit, OnChanges {
  @Input() userId: number | null = null;
  @Output() userDeleted = new EventEmitter<void>();
  @Output() userUpdated = new EventEmitter<void>();

  public user: UserDetails | null = null;
  public roleName: string = '';
  public phoneNumber: string = '';

  private baseUrl = environment.baseUrl;

  showDeleteModal = false;
  isDeleting = false;

  isEditing = false;
  isSaving = false;

  showUpdatePasswordModal = false;
  isUpdatingPassword = false;
  newPassword = '';
  confirmPassword = '';
  showPassword = false;
  showConfirmPassword = false;

  hasDeletePermission = false;
  hasUpdatePermission = false;
  hasResetPasswordPermission = false;

  constructor(
    private http: HttpClient,
    private toasty: ToastyService,
  ) {}

  ngOnInit(): void {
    this.checkPermissions();
  }

  checkPermissions(): void {
    try {
      const navStr = sessionStorage.getItem('UI-navigations');
      if (!navStr) return;
      const navData = JSON.parse(navStr);
      if (!navData || !navData.data) return;

      const usersModule = navData.data.find((m: any) => m.module_code === 'users');
      if (!usersModule || !usersModule.menus) return;

      const usersMenu = usersModule.menus.find((menu: any) => menu.menu_code === 'users');
      const userListSubmenu = usersMenu.submenus.find((s: any) => s.submenu_code === 'user_list');
      if (!userListSubmenu || !userListSubmenu.required_permissions) {
        this.hasDeletePermission = false;
        this.hasUpdatePermission = false;
        this.hasResetPasswordPermission = false;
        return;
      }

      const subPerms = userListSubmenu.required_permissions;
      this.hasDeletePermission = subPerms.includes('users:delete');
      this.hasUpdatePermission = subPerms.includes('users:update');
      this.hasResetPasswordPermission = subPerms.includes('users:reset_password');
    } catch (e) {
      console.error('Error checking permissions:', e);
      this.hasDeletePermission = false;
      this.hasUpdatePermission = false;
      this.hasResetPasswordPermission = false;
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['userId'] && this.userId != null) {
      this.fetchUserDetails(this.userId);
    }
  }

  openDeleteModal(): void {
    this.showDeleteModal = true;
  }

  closeDeleteModal(): void {
    this.showDeleteModal = false;
  }

  openUpdatePasswordModal(): void {
    this.newPassword = '';
    this.confirmPassword = '';
    this.showPassword = false;
    this.showConfirmPassword = false;
    this.showUpdatePasswordModal = true;
  }

  closeUpdatePasswordModal(): void {
    this.showUpdatePasswordModal = false;
  }

  togglePasswordVisibility(): void {
    this.showPassword = !this.showPassword;
  }

  toggleConfirmPasswordVisibility(): void {
    this.showConfirmPassword = !this.showConfirmPassword;
  }

  updatePassword(): void {
    if (!this.user) {
      return;
    }
    
    if (!this.newPassword) {
      this.toasty.error('Password cannot be empty.', 'Error');
      return;
    }

    if (this.newPassword !== this.confirmPassword) {
      this.toasty.error('Passwords do not match.', 'Error');
      return;
    }

    this.isUpdatingPassword = true;
    const payload = { new_password: this.newPassword };

    this.http.put(`${this.baseUrl}/api/users/${this.user.id}/password`, payload).subscribe({
      next: () => {
        this.toasty.success('Password updated successfully.');
        this.isUpdatingPassword = false;
        this.showUpdatePasswordModal = false;
      },
      error: (err) => {
        this.isUpdatingPassword = false;
        this.toasty.error(err?.error?.message || 'Failed to update password.');
      },
    });
  }

  fetchUserDetails(id: number): void {
    this.http.get<any>(`${this.baseUrl}/api/users/details/${id}`).subscribe({
      next: (response) => {
        const user = response.data;
        this.user = user;

        this.roleName = user.roles[0]?.name ?? '';
        
        try {
          if (user.metadata) {
            const meta = typeof user.metadata === 'string' ? JSON.parse(user.metadata) : user.metadata;
            this.phoneNumber = meta.phone_number || '';
          } else {
            this.phoneNumber = '';
          }
        } catch(e) {
          this.phoneNumber = '';
        }
      },
      error: (error) => {
        console.error(error);
      },
    });
  }

  confirmDelete(): void {
    if (!this.user) {
      this.toasty.error('No user selected.');
      return;
    }

    this.isDeleting = true;
    this.http.delete(`${this.baseUrl}/api/users/${this.user.id}`).subscribe({
      next: () => {
        this.toasty.success('User deleted successfully.');
        this.isDeleting = false;
        this.showDeleteModal = false;
        this.userDeleted.emit();
      },
      error: (err) => {
        this.isDeleting = false;
        this.showDeleteModal = false;

        this.toasty.error(err?.error?.message || 'Failed to delete user.');
      },
    });
  }

  editUserDetails(): void {
    this.isEditing = true;
  }

  saveUser(): void {
    if (!this.user) {
      return;
    }

    this.isSaving = true;

    // Preserve other metadata if any
    let updatedMetadata: any = {};
    try {
      if (this.user.metadata) {
        updatedMetadata = typeof this.user.metadata === 'string' ? JSON.parse(this.user.metadata) : this.user.metadata;
      }
    } catch(e) {}
    
    updatedMetadata.phone_number = this.phoneNumber;

    const payload = {
      email: this.user.email,
      employee_code: this.user.employee_code,
      first_name: this.user.first_name,
      last_name: this.user.last_name,
      is_active: this.user.is_active,
      metadata: updatedMetadata
    };

    this.http
      .patch(`${this.baseUrl}/api/users/${this.user.id}`, payload)
      .subscribe({
        next: () => {
          this.isSaving = false;
          this.finishEditing();
        },
        error: (err) => {
          this.isSaving = false;
          this.toasty.error(err?.error?.message || 'Failed to update user.');
        },
      });
  }

  cancelEdit(): void {
    if (!this.user) return;

    this.isEditing = false;
    this.fetchUserDetails(this.user.id);
  }

  finishEditing(): void {
    if (!this.user) return;

    this.toasty.success('User updated successfully.');
    this.isEditing = false;
    this.fetchUserDetails(this.user.id);
    this.userUpdated.emit();
  }
}
