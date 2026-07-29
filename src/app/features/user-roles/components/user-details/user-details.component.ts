import {
  Component,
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
export class UserDetailsComponent implements OnChanges {
  @Input() userId: number | null = null;
  @Output() userDeleted = new EventEmitter<void>();
  @Output() userUpdated = new EventEmitter<void>();

  public user: UserDetails | null = null;
  public roleName: string = '';

  private baseUrl = environment.baseUrl;

  showDeleteModal = false;
  isDeleting = false;

  isEditing = false;
  isSaving = false;

  constructor(
    private http: HttpClient,
    private toasty: ToastyService,
  ) {}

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

  fetchUserDetails(id: number): void {
    this.http.get<any>(`${this.baseUrl}/api/users/details/${id}`).subscribe({
      next: (response) => {
        const user = response.data;
        this.user = user;

        this.roleName = user.roles[0]?.name ?? '';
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

    const payload = {
      email: this.user.email,
      employee_code: this.user.employee_code,
      first_name: this.user.first_name,
      last_name: this.user.last_name,
      is_active: this.user.is_active,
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
