import {
  Component,
  Input,
  OnChanges,
  SimpleChanges,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { environment } from '../../../../../environments/environment';

export interface UserStore {
  id: number;
  organization_id: number;
  parent_store_id: number | null;
  name: string;
  code: string;
  store_type: string;
  is_warehouse: boolean;
  is_pos_enabled: boolean;
  timezone: string;
  is_active: boolean;
  metadata?: {
    city?: string;
    state?: string;
    address?: string;
    location?: string;
    [key: string]: any;
  };
  created_at?: string;
  updated_at?: string;
}

@Component({
  selector: 'user-stores',
  imports: [CommonModule, TranslateModule],
  templateUrl: './user-stores.component.html',
})
export class UserStoresComponent implements OnChanges {
  @Input() userId: number | null = null;

  public stores: UserStore[] = [];
  public isLoading = false;
  public errorMessage = '';

  private baseUrl = environment.baseUrl;
  private http = inject(HttpClient);
  private lastFetchedUserId: number | null = null;

  ngOnChanges(changes: SimpleChanges): void {
    const userChange = changes['userId'];
    if (userChange && this.userId != null) {
      if (this.userId !== this.lastFetchedUserId) {
        this.fetchUserStores(this.userId);
      }
    }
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

  fetchUserStores(userId: number): void {
    this.lastFetchedUserId = userId;
    this.isLoading = true;
    this.errorMessage = '';
    this.http
      .get<any>(`${this.baseUrl}/api/users/${userId}/stores`, {
        headers: this.getHeaders(),
      })
      .subscribe({
        next: (response) => {
          this.stores = Array.isArray(response)
            ? response
            : (response?.data ?? []);
          this.isLoading = false;
        },
        error: (error) => {
          console.error('Error fetching user stores:', error);
          this.stores = [];
          this.isLoading = false;
          this.errorMessage =
            error?.error?.message || 'Failed to load user stores.';
        },
      });
  }
}
