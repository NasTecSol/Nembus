import { Injectable, OnDestroy } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { BehaviorSubject, Observable, Subscription, catchError, of, tap } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { environment } from '../../../environments/environment';
import { AppCapabilitiesService } from '../config/app-capabilities';
import { AuthService } from './auth.service';

export interface AppNotification {
  id: string;
  organization_id: number;
  user_id: number;
  event_id?: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'critical' | 'success';
  action_url?: string;
  is_read: boolean;
  read_at?: string;
  created_at: string;
}

export interface NotificationChannelConfig {
  id?: number;
  organization_id?: number;
  channel_type: 'whatsapp' | 'email' | 'websocket' | 'sms';
  is_enabled: boolean;
  config: Record<string, any>;
  updated_at?: string;
}

export interface NotificationTemplate {
  id?: number;
  organization_id?: number;
  template_code: string;
  channel_type: string;
  language_code: string;
  subject_template?: string;
  body_template: string;
  is_active: boolean;
}

export interface NotificationRule {
  id?: number;
  organization_id?: number;
  event_type: string;
  channel_type: string;
  recipient_type: 'customer' | 'supplier' | 'role' | 'fixed';
  recipient_target?: string;
  template_code: string;
  is_active: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class NotificationService implements OnDestroy {
  private readonly baseUrl = `${environment.baseUrl}/api/notifications`;
  
  private notificationsSubject = new BehaviorSubject<AppNotification[]>([]);
  public notifications$ = this.notificationsSubject.asObservable();

  private unreadCountSubject = new BehaviorSubject<number>(0);
  public unreadCount$ = this.unreadCountSubject.asObservable();

  private socket?: WebSocket;
  private reconnectTimer?: any;
  private reconnectAttempts = 0;
  private pollTimer?: any;
  private isDestroyed = false;
  private authPaused = false;

  constructor(
    private http: HttpClient,
    private authService: AuthService,
    private toastr: ToastrService,
    private capabilities: AppCapabilitiesService
  ) {
    this.refresh();
    this.initWebSocket();
    this.startPolling();
  }

  private startPolling(): void {
    if (this.pollTimer || this.isDestroyed || this.authPaused) return;
    // Background polling fallback every 60 seconds
    this.pollTimer = setInterval(() => {
      this.refreshUnreadCount();
    }, 60000);
  }

  private pauseOnUnauthorized(): void {
    this.authPaused = true;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
    if (this.socket) {
      this.socket.onclose = null;
      this.socket.onerror = null;
      this.socket.close();
      this.socket = undefined;
    }
  }

  ngOnDestroy(): void {
    this.isDestroyed = true;
    this.pauseOnUnauthorized();
  }

  public refresh(): void {
    const token = this.authService.getToken();
    if (token && !this.isTokenExpired(token)) {
      this.authPaused = false;
      this.startPolling();
      if (!this.socket || this.socket.readyState === WebSocket.CLOSED) {
        this.initWebSocket();
      }
    }
    this.loadRecentNotifications();
    this.refreshUnreadCount();
  }

  public loadRecentNotifications(limit = 10): void {
    const token = this.authService.getToken();
    if (!token || this.isTokenExpired(token)) {
      this.pauseOnUnauthorized();
      return;
    }
    const params = new HttpParams().set('limit', limit.toString());
    this.http.get<any>(this.baseUrl, { params }).pipe(
      catchError((err) => {
        if (err?.status === 401) {
          this.pauseOnUnauthorized();
        }
        return of({ data: [] });
      })
    ).subscribe(res => {
      const list = Array.isArray(res) ? res : (res?.data || []);
      this.notificationsSubject.next(list);
    });
  }

  public refreshUnreadCount(): void {
    const token = this.authService.getToken();
    if (!token || this.isTokenExpired(token)) {
      this.pauseOnUnauthorized();
      return;
    }
    this.http.get<any>(`${this.baseUrl}/unread-count`).pipe(
      catchError((err) => {
        if (err?.status === 401) {
          this.pauseOnUnauthorized();
        }
        return of({ count: 0 });
      })
    ).subscribe(res => {
      const count = typeof res?.count === 'number' ? res.count : 0;
      this.unreadCountSubject.next(count);
    });
  }

  public markAsRead(id: string): Observable<any> {
    return this.http.post(`${this.baseUrl}/${id}/read`, {}).pipe(
      tap(() => {
        const current = this.notificationsSubject.value;
        const updated = current.map(item => item.id === id ? { ...item, is_read: true } : item);
        this.notificationsSubject.next(updated);

        const currentCount = this.unreadCountSubject.value;
        if (currentCount > 0) {
          this.unreadCountSubject.next(currentCount - 1);
        }
      })
    );
  }

  public markAllAsRead(): Observable<any> {
    return this.http.post(`${this.baseUrl}/read-all`, {}).pipe(
      tap(() => {
        const current = this.notificationsSubject.value;
        const updated = current.map(item => ({ ...item, is_read: true }));
        this.notificationsSubject.next(updated);
        this.unreadCountSubject.next(0);
      })
    );
  }

  // ----------------------------------------------------
  // Channel & Template Configuration Endpoints
  // ----------------------------------------------------

  public getChannels(): Observable<NotificationChannelConfig[]> {
    return this.http.get<NotificationChannelConfig[]>(`${this.baseUrl}/channels`);
  }

  public getChannel(type: string): Observable<NotificationChannelConfig> {
    return this.http.get<NotificationChannelConfig>(`${this.baseUrl}/channels/${type}`);
  }

  public updateChannel(type: string, isEnabled: boolean, config: Record<string, any>): Observable<NotificationChannelConfig> {
    return this.http.put<NotificationChannelConfig>(`${this.baseUrl}/channels/${type}`, {
      is_enabled: isEnabled,
      config
    });
  }

  public getTemplates(): Observable<NotificationTemplate[]> {
    return this.http.get<NotificationTemplate[]>(`${this.baseUrl}/templates`);
  }

  public saveTemplate(tpl: NotificationTemplate): Observable<NotificationTemplate> {
    return this.http.post<NotificationTemplate>(`${this.baseUrl}/templates`, tpl);
  }

  public deleteTemplate(id: number): Observable<any> {
    return this.http.delete(`${this.baseUrl}/templates/${id}`);
  }

  public getRules(): Observable<NotificationRule[]> {
    return this.http.get<NotificationRule[]>(`${this.baseUrl}/rules`);
  }

  public createRule(rule: Partial<NotificationRule>): Observable<NotificationRule> {
    return this.http.post<NotificationRule>(`${this.baseUrl}/rules`, rule);
  }

  public updateRule(id: number, rule: Partial<NotificationRule>): Observable<NotificationRule> {
    return this.http.put<NotificationRule>(`${this.baseUrl}/rules/${id}`, rule);
  }

  public deleteRule(id: number): Observable<any> {
    return this.http.delete(`${this.baseUrl}/rules/${id}`);
  }

  // ----------------------------------------------------
  // WebSocket Connection Handler
  // ----------------------------------------------------

  private initWebSocket(): void {
    if (this.isDestroyed || this.authPaused || this.capabilities.isPos) return;

    const token = this.authService.getToken();
    if (!token || this.isTokenExpired(token)) {
      // Do not hammer the server with a stale JWT; pause until refresh()/login.
      this.pauseOnUnauthorized();
      return;
    }

    const tenantId =
      localStorage.getItem('tenantId') ||
      localStorage.getItem('last_cloned_tenant') ||
      localStorage.getItem('pos_m2m_tenant_id') ||
      localStorage.getItem('tenant_slug') ||
      localStorage.getItem('tenant_id') ||
      '';
    if (!tenantId) {
      this.scheduleReconnect(10000);
      return;
    }

    try {
      const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const browserHost = typeof window !== 'undefined' ? window.location.host : '';
      const isLocalDevHost = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(browserHost);
      let host = browserHost;
      if (!isLocalDevHost && environment.baseUrl && environment.baseUrl.startsWith('http')) {
        const u = new URL(environment.baseUrl);
        host = u.host;
      }

      const wsUrl = `${wsProtocol}//${host}/api/ws/notifications?token=${encodeURIComponent(token)}&tenant_id=${encodeURIComponent(tenantId)}`;
      this.socket = new WebSocket(wsUrl);

      this.socket.onopen = () => {
        this.reconnectAttempts = 0;
      };

      this.socket.onmessage = (event) => {
        try {
          const notif: AppNotification = JSON.parse(event.data);
          this.handleIncomingNotification(notif);
        } catch (e) {
          console.warn('Failed to parse incoming WebSocket notification:', e);
        }
      };

      this.socket.onerror = () => {
        // Error will trigger onclose
      };

      this.socket.onclose = () => {
        this.scheduleReconnect(10000);
      };
    } catch (e) {
      this.scheduleReconnect(10000);
    }
  }

  private handleIncomingNotification(notif: AppNotification): void {
    const current = this.notificationsSubject.value;
    this.notificationsSubject.next([notif, ...current]);
    this.unreadCountSubject.next(this.unreadCountSubject.value + 1);

    // Trigger visual toast
    switch (notif.severity) {
      case 'critical':
      case 'warning':
        this.toastr.warning(notif.message, notif.title);
        break;
      case 'success':
        this.toastr.success(notif.message, notif.title);
        break;
      default:
        this.toastr.info(notif.message, notif.title);
        break;
    }
  }

  private isTokenExpired(token: string): boolean {
    try {
      const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      return typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now() + 5000;
    } catch {
      return false;
    }
  }

  // Exponential backoff (base, 2x, 4x ... capped at 5 min) with jitter. Reset on a successful open.
  private scheduleReconnect(baseDelayMs: number): void {
    if (this.isDestroyed || this.authPaused) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    const delay =
      Math.min(baseDelayMs * Math.pow(2, this.reconnectAttempts), 300000) + Math.floor(Math.random() * 1000);
    this.reconnectAttempts = Math.min(this.reconnectAttempts + 1, 10);
    this.reconnectTimer = setTimeout(() => {
      this.initWebSocket();
    }, delay);
  }
}
