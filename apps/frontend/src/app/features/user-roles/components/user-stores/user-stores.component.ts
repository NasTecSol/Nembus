import {
  Component,
  Input,
  OnChanges,
  OnInit,
  SimpleChanges,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { environment } from '../../../../../environments/environment';
import { ToastyService } from '../../../../core/services/toasty.service';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';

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
  imports: [CommonModule, FormsModule, TranslateModule, ...ERP_UI_KIT],
  templateUrl: './user-stores.component.html',
})
export class UserStoresComponent implements OnInit, OnChanges {
  @Input() userId: number | null = null;

  public stores: UserStore[] = [];
  public allStores: UserStore[] = [];
  public selectedStoreId: number | null = null;
  public isPrimary = false;
  public isLoading = false;
  public isAssigning = false;
  public errorMessage = '';

  private baseUrl = environment.baseUrl;
  private http = inject(HttpClient);
  private toasty = inject(ToastyService);
  private lastFetchedUserId: number | null = null;

  get availableStores(): UserStore[] {
    const assignedIds = new Set(this.stores.map((s) => s.id));
    return this.allStores.filter(
      (s) => s.is_active !== false && !assignedIds.has(s.id)
    );
  }

  ngOnInit(): void {
    this.fetchAllStores();
  }

  ngOnChanges(changes: SimpleChanges): void {
    const userChange = changes['userId'];
    if (userChange && this.userId != null) {
      if (this.userId !== this.lastFetchedUserId) {
        this.selectedStoreId = null;
        this.isPrimary = false;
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

  private fetchAllStores(): void {
    this.http
      .get<any>(`${this.baseUrl}/api/stores`, { headers: this.getHeaders() })
      .subscribe({
        next: (response) => {
          this.allStores = Array.isArray(response)
            ? response
            : (response?.data ?? []);
        },
        error: (error) => {
          console.error('Error fetching stores:', error);
        },
      });
  }

  assignStore(): void {
    if (!this.userId || !this.selectedStoreId || this.isAssigning) {
      return;
    }

    this.isAssigning = true;
    const payload = {
      store_id: Number(this.selectedStoreId),
      is_primary: this.isPrimary,
      metadata: {},
    };

    this.http
      .post<any>(`${this.baseUrl}/api/users/grantStore/${this.userId}`, payload, {
        headers: this.getHeaders(),
      })
      .subscribe({
        next: () => {
          this.toasty.success('Store assigned successfully.');
          this.selectedStoreId = null;
          this.isPrimary = false;
          this.isAssigning = false;
          this.fetchUserStores(this.userId!);
        },
        error: (error) => {
          console.error('Error assigning store:', error);
          this.toasty.error(
            error?.error?.message || 'Failed to assign store.'
          );
          this.isAssigning = false;
        },
      });
  }
}
