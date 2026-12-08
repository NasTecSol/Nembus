import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { environment } from '../../../environments/environment';

// ── Interfaces: Navigation hierarchy ─────────────────────────────────────────

export interface Submenu {
    submenu_id: number;
    submenu_name: string;
    submenu_code: string;
    submenu_icon: string;
    submenu_order: number;
    submenu_route: string;
    submenu_is_active: boolean;
    has_access: boolean;
    required_permissions: string[];
    ui_settings: any;
    default_ui_settings: any;
    role_customizations: any[];
    expanded?: boolean;
}

export interface Menu {
    menu_id: number;
    menu_name: string;
    menu_code: string;
    menu_icon: string;
    menu_order: number;
    menu_route: string;
    menu_is_active: boolean;
    menu_permissions: string[];
    submenus: Submenu[];
    expanded?: boolean;
}

export interface Module {
    module_id: number;
    module_name: string;
    module_code: string;
    module_description: string;
    module_icon: string;
    module_order: number;
    module_is_active: boolean;
    menus: Menu[];
    expanded?: boolean;
}

export interface NavigationApiResponse {
    statusCode: number;
    message: string;
    data: Module[];
}

// ── Interfaces: Flat module list ──────────────────────────────────────────────

/** Flat module as returned by GET /api/modules */
export interface ModuleItem {
    id: number;
    name: string;
    code: string;
    description: string;
    icon: string;
    is_active: boolean;
    display_order: number;
    metadata: any;
    created_at: string;
    updated_at: string;
}

export interface ModuleListResponse {
    statusCode: number;
    message: string;
    data: ModuleItem[];
}

// ── Interfaces: Create module ─────────────────────────────────────────────────

export interface CreateModulePayload {
    code: string;
    description: string;
    display_order: number;
    icon: string;
    is_active: boolean;
    name: string;
}

export interface CreateModuleResponse {
    statusCode: number;
    message: string;
    data: ModuleItem;
}

// ── Service ───────────────────────────────────────────────────────────────────

@Injectable({
    providedIn: 'root'
})
export class NavigationService {
    private apiUrl = `${environment.baseUrl}/api/navigation`;
    private modulesUrl = `${environment.baseUrl}/api/modules`;

    constructor(private http: HttpClient) { }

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
     * GET /api/navigation/user/:userId
     * Returns the full nested hierarchy (modules → menus → submenus).
     */
    getSystemHierarchy(userId: number = 1): Observable<Module[]> {
        return this.http
            .get<NavigationApiResponse>(`${this.apiUrl}/user/${userId}`, {
                headers: this.getHeaders()
            })
            .pipe(map(response => response.data));
    }

    /**
     * GET /api/modules
     * Returns a flat list of all modules (no menus/submenus).
     */
    getModules(): Observable<ModuleItem[]> {
        return this.http
            .get<ModuleListResponse>(this.modulesUrl, {
                headers: this.getHeaders()
            })
            .pipe(map(response => response.data));
    }

    /**
     * POST /api/modules
     * Creates a new module.
     */
    createModule(payload: CreateModulePayload): Observable<ModuleItem> {
        return this.http
            .post<CreateModuleResponse>(this.modulesUrl, payload, {
                headers: this.getHeaders()
            })
            .pipe(map(response => response.data));
    }
}
