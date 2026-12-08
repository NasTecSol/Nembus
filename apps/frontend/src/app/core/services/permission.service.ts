import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { environment } from '../../../environments/environment';

export interface PermissionItem {
  id: number;
  name: string;
  code: string;
  description: string;
  metadata?: any;
  created_at: string;
}

export interface PermissionListResponse {
  statusCode: number;
  message: string;
  data: PermissionItem[] | {
    items?: PermissionItem[];
    rows?: PermissionItem[];
    data?: PermissionItem[];
    total?: number;
    total_count?: number;
    count?: number;
    has_next?: boolean;
    hasNext?: boolean;
    meta?: { total?: number; has_next?: boolean; hasNext?: boolean };
    pagination?: { total?: number; has_next?: boolean; hasNext?: boolean };
  };
  total?: number;
  total_count?: number;
  count?: number;
  has_next?: boolean;
  hasNext?: boolean;
  meta?: { total?: number; has_next?: boolean; hasNext?: boolean };
  pagination?: { total?: number; has_next?: boolean; hasNext?: boolean };
}

export interface PaginatedPermissionsResult {
  items: PermissionItem[];
  total: number | null;
  hasNext: boolean;
}

export interface ModuleItem {
  id: number;
  name: string;
  code: string;
  description: string;
  icon: string;
  is_active: boolean;
  display_order: number;
  metadata?: any;
  created_at: string;
  updated_at: string;
}

export interface ModuleListResponse {
  statusCode: number;
  message: string;
  data: ModuleItem[];
}

export interface MenuItem {
  id: number;
  name: string;
  code: string;
  description?: string;
  icon?: string;
  is_active: boolean;
  display_order?: number;
  metadata?: any;
  created_at?: string;
  updated_at?: string;
}

export interface SubMenuItem {
  id: number;
  name: string;
  code: string;
  description?: string;
  icon?: string;
  is_active: boolean;
  display_order?: number;
  metadata?: any;
  created_at?: string;
  updated_at?: string;
}

@Injectable({
  providedIn: 'root'
})
export class PermissionService {
  private apiUrl = environment.baseUrl;

  constructor(private http: HttpClient) {}

  private getHeaders(): HttpHeaders {
    const tenantId = localStorage.getItem('tenantId') || '';
    const token = localStorage.getItem('token') || localStorage.getItem('authToken') || '';
    return new HttpHeaders({
      'Content-Type': 'application/json',
      'x-tenant-id': tenantId,
      'Authorization': `Bearer ${token}`
    });
  }

  /**
   * GET /api/permissions?limit=50&offset=0
   * Fetches a paginated list of permissions.
   */
  getPermissions(limit: number = 50, offset: number = 0): Observable<PaginatedPermissionsResult> {
    const params = new HttpParams()
      .set('limit', String(limit))
      .set('offset', String(offset));

    return this.http.get<PermissionListResponse>(`${this.apiUrl}/api/permissions`, {
      headers: this.getHeaders(),
      params
    }).pipe(
      map((response) => {
        const items = this.extractPermissionItems(response);
        const total = this.extractTotal(response);
        const hasNext = this.extractHasNext(response, items.length, limit, offset, total);
        return { items, total, hasNext };
      })
    );
  }

  /**
   * GET /api/permissions/search?q=<query>
   * Searches permissions by name, code, or description without pagination.
   */
  searchPermissions(query: string): Observable<PermissionItem[]> {
    const params = new HttpParams().set('q', query.trim());

    return this.http.get<PermissionListResponse>(`${this.apiUrl}/api/permissions/search`, {
      headers: this.getHeaders(),
      params
    }).pipe(map(response => this.extractPermissionItems(response)));
  }

  /**
   * GET /api/modules?is_active=true
   * Fetches active modules.
   */
  getModules(isActive: boolean = true): Observable<ModuleItem[]> {
    return this.http.get<ModuleListResponse>(`${this.apiUrl}/api/modules?is_active=${isActive}`, {
      headers: this.getHeaders()
    }).pipe(map(response => response.data));
  }

  /**
   * GET /api/permissions/module/{module_id}
   * Fetches permissions assigned to a specific module.
   */
  getPermissionsByModule(moduleId: number): Observable<PermissionItem[]> {
    return this.http.get<PermissionListResponse>(`${this.apiUrl}/api/permissions/module/${moduleId}`, {
      headers: this.getHeaders()
    }).pipe(map(response => this.extractPermissionItems(response)));
  }

  private extractPermissionItems(response: PermissionListResponse): PermissionItem[] {
    if (Array.isArray(response?.data)) {
      return response.data;
    }
    const wrapper = response?.data && typeof response.data === 'object' ? response.data : null;
    if (!wrapper) {
      return [];
    }
    for (const candidate of [wrapper.items, wrapper.rows, wrapper.data]) {
      if (Array.isArray(candidate)) {
        return candidate;
      }
    }
    return [];
  }

  private extractTotal(response: PermissionListResponse): number | null {
    const wrapper = response?.data && !Array.isArray(response.data) && typeof response.data === 'object'
      ? response.data
      : null;

    const candidates: unknown[] = [
      response?.total,
      response?.total_count,
      response?.count,
      response?.meta?.total,
      response?.pagination?.total,
      wrapper?.total,
      wrapper?.total_count,
      wrapper?.count,
      wrapper?.meta?.total,
      wrapper?.pagination?.total
    ];

    for (const candidate of candidates) {
      if (typeof candidate === 'number' && Number.isFinite(candidate)) {
        return candidate;
      }
      if (typeof candidate === 'string' && candidate.trim() !== '') {
        const parsed = Number(candidate);
        if (Number.isFinite(parsed)) {
          return parsed;
        }
      }
    }
    return null;
  }

  private extractHasNext(
    response: PermissionListResponse,
    currentLength: number,
    limit: number,
    offset: number,
    total: number | null
  ): boolean {
    const wrapper = response?.data && !Array.isArray(response.data) && typeof response.data === 'object'
      ? response.data
      : null;

    const candidates: unknown[] = [
      response?.has_next,
      response?.hasNext,
      response?.meta?.has_next,
      response?.meta?.hasNext,
      response?.pagination?.has_next,
      response?.pagination?.hasNext,
      wrapper?.has_next,
      wrapper?.hasNext,
      wrapper?.meta?.has_next,
      wrapper?.meta?.hasNext,
      wrapper?.pagination?.has_next,
      wrapper?.pagination?.hasNext
    ];

    for (const candidate of candidates) {
      if (typeof candidate === 'boolean') {
        return candidate;
      }
    }

    if (total !== null) {
      return offset + currentLength < total;
    }

    return currentLength >= limit;
  }

  /**
   * POST /api/permissions
   * Creates new permissions. Accepts an array of payloads.
   */
  createPermissions(payloads: Array<{ name: string; code: string; description: string; metadata?: any }>): Observable<PermissionItem[]> {
    return this.http.post<{ statusCode: number; message: string; data: PermissionItem[] }>(
      `${this.apiUrl}/api/permissions`,
      payloads,
      { headers: this.getHeaders() }
    ).pipe(map(response => response.data));
  }

  /**
   * PUT /api/permissions/{id}
   * Updates an existing permission.
   */
  updatePermission(id: number, payload: { name: string; code: string; description: string; metadata?: any }): Observable<PermissionItem> {
    return this.http.put<{ statusCode: number; message: string; data: PermissionItem }>(
      `${this.apiUrl}/api/permissions/${id}`,
      payload,
      { headers: this.getHeaders() }
    ).pipe(map(response => response.data));
  }

  /**
   * POST /api/permissions/module/{module_id}
   * Assigns permissions to a module.
   */
  assignPermissionsToModule(moduleId: number, payloads: Array<{ permission_id: number; metadata?: any }>): Observable<any> {
    return this.http.post<any>(
      `${this.apiUrl}/api/permissions/module/${moduleId}`,
      payloads,
      { headers: this.getHeaders() }
    );
  }

  /**
   * GET /api/roles/active
   * Fetches active roles list.
   */
  getActiveRoles(): Observable<any[]> {
    return this.http.get<{ statusCode: number; message: string; data: any[] }>(
      `${this.apiUrl}/api/roles/active`,
      { headers: this.getHeaders() }
    ).pipe(map(response => response.data));
  }

  /**
   * POST /api/roles/{roleId}/permissions
   * Assigns permissions to a role.
   */
  assignPermissionsToRole(roleId: number, payload: { permissions: Array<{ permission_id: number; scope: string; metadata: string }> }): Observable<any> {
    return this.http.post<any>(
      `${this.apiUrl}/api/roles/${roleId}/permissions`,
      payload,
      { headers: this.getHeaders() }
    );
  }

  /**
   * GET /api/modules/{moduleId}/menus/active
   * Fetches active menus belonging to a specific module.
   */
  getMenusByModule(moduleId: number): Observable<MenuItem[]> {
    return this.http.get<{ statusCode: number; message: string; data: MenuItem[] }>(
      `${this.apiUrl}/api/modules/${moduleId}/menus/active`,
      { headers: this.getHeaders() }
    ).pipe(map(response => response.data));
  }

  /**
   * GET /api/submenus/active/{menu_id}
   * Fetches active submenus belonging to a specific menu.
   */
  getSubMenusByMenu(menuId: number): Observable<SubMenuItem[]> {
    return this.http.get<{ statusCode: number; message: string; data: SubMenuItem[] }>(
      `${this.apiUrl}/api/submenus/active/${menuId}`,
      { headers: this.getHeaders() }
    ).pipe(map(response => response.data));
  }

  /**
   * POST /api/permissions/menu/{menu_id}
   * Assigns permissions to a menu.
   */
  assignPermissionsToMenu(menuId: number, payloads: Array<{ permission_id: number; metadata?: any }>): Observable<any> {
    return this.http.post<any>(
      `${this.apiUrl}/api/permissions/menu/${menuId}`,
      payloads,
      { headers: this.getHeaders() }
    );
  }

  /**
   * POST /api/permissions/submenu/{submenu_id}
   * Assigns permissions to a submenu.
   */
  assignPermissionsToSubmenu(submenuId: number, payloads: Array<{ permission_id: number; metadata?: any }>): Observable<any> {
    return this.http.post<any>(
      `${this.apiUrl}/api/permissions/submenu/${submenuId}`,
      payloads,
      { headers: this.getHeaders() }
    );
  }

  /**
   * GET /api/menus
   * Fetches all menus list.
   */
  getAllMenus(): Observable<any[]> {
    return this.http.get<{ statusCode: number; message: string; data: any[] }>(
      `${this.apiUrl}/api/menus`,
      { headers: this.getHeaders() }
    ).pipe(map(response => response.data));
  }

  /**
   * GET /api/submenus
   * Fetches all submenus list.
   */
  getAllSubMenus(): Observable<any[]> {
    return this.http.get<{ statusCode: number; message: string; data: any[] }>(
      `${this.apiUrl}/api/submenus`,
      { headers: this.getHeaders() }
    ).pipe(map(response => response.data));
  }
}
