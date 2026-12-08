import { TestBed, fakeAsync, flushMicrotasks } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { HTTP_INTERCEPTORS } from '@angular/common/http';
import { PosSignInComponent } from './pos-sign-in';
import { PosSignInNembusComponent } from './pos-sign-in-nembus';
import { M2mTokenService } from '../../../../core/services/m2m-token.service';
import { AuthInterceptor } from '../../../../core/interceptors/auth.interceptor';
import { TenantInterceptor } from '../../../../core/interceptors/tenant.interceptor';

for (const Component of [PosSignInComponent, PosSignInNembusComponent]) {
  describe(`${Component.name} cashier login tenant`, () => {
    let component: PosSignInComponent | PosSignInNembusComponent;
    let http: HttpTestingController;
    const keys = ['last_cloned_tenant', 'tenantId', 'pos_m2m_tenant_id', 'pos_m2m_token', 'token'];
    let saved: (string | null)[];

    beforeEach(() => {
      saved = keys.map(key => localStorage.getItem(key));
      keys.forEach(key => localStorage.removeItem(key));
      localStorage.setItem('pos_m2m_tenant_id', 'cloned-tenant');
      localStorage.setItem('pos_m2m_token', 'cloud-token');
      TestBed.configureTestingModule({
        imports: [HttpClientTestingModule],
        providers: [M2mTokenService,
          { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
          { provide: HTTP_INTERCEPTORS, useClass: TenantInterceptor, multi: true }]
      });
      http = TestBed.inject(HttpTestingController);
      component = new Component({} as any, { error: () => {} } as any,
        TestBed.inject(HttpClient), {} as any, {} as any, {} as any,
        {} as any, {} as any, {} as any, TestBed.inject(M2mTokenService), {} as any);
      component.selectedCashier = { id: 3, user_id: 8, store_id: 2 };
      component.cashierPin = 'test-pin';
    });

    afterEach(() => {
      http.verify();
      keys.forEach((key, i) => saved[i] === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved[i]!));
    });

    it('uses cloud-authenticated lookups before local unauthenticated login with the cloned tenant', fakeAsync(() => {
      void component.onCashierLogin();
      const cashier = http.expectOne('https://nembus.nashrms.com/api/cashiers/user/8?store_id=2');
      expect(cashier.request.headers.get('Authorization')).toBe('Bearer cloud-token');
      expect(cashier.request.headers.get('x-tenant-id')).toBe('cloned-tenant');
      cashier.flush({ data: { user_id: 8 } });
      flushMicrotasks();
      const user = http.expectOne('https://nembus.nashrms.com/api/users/8');
      expect(user.request.headers.get('Authorization')).toBe('Bearer cloud-token');
      expect(user.request.headers.get('x-tenant-id')).toBe('cloned-tenant');
      user.flush({ data: { username: 'cashier' } });
      flushMicrotasks();
      const login = http.expectOne('http://localhost:8080/api/auth/login');
      expect(login.request.headers.get('x-tenant-id')).toBe('cloned-tenant');
      expect(login.request.headers.has('Authorization')).toBeFalse();
      expect(login.request.body).toEqual({ user_login: 'cashier', password: 'test-pin' });
      login.flush({ error: 'Tenant not found or inactive' }, { status: 404, statusText: 'Not Found' });
      expect(component.errorMsg).toContain('Tenant not found or inactive');
      expect(component.errorMsg).toContain('HTTP 404');
      expect(component.isLoggingInCashier).toBeFalse();
    }));

    it('recovers from a rotated token and upgrades reused lookup headers before local login', fakeAsync(() => {
      void component.onCashierLogin();
      http.expectOne('https://nembus.nashrms.com/api/cashiers/user/8?store_id=2').flush(
        { error: 'Token has been rotated/revoked' }, { status: 401, statusText: 'Unauthorized' });
      flushMicrotasks();
      const refresh = http.expectOne('https://nembus.nashrms.com/api/m2m/tokens');
      expect(refresh.request.method).toBe('GET');
      expect(refresh.request.headers.has('Authorization')).toBeFalse();
      expect(refresh.request.headers.get('x-tenant-id')).toBe('cloned-tenant');
      refresh.flush([{ tenant_id: 'cloned-tenant', is_active: true, token: 'fresh-cloud-token' }]);
      flushMicrotasks();
      const cashier = http.expectOne('https://nembus.nashrms.com/api/cashiers/user/8?store_id=2');
      expect(cashier.request.headers.get('Authorization')).toBe('Bearer fresh-cloud-token');
      cashier.flush({ data: { user_id: 8 } });
      flushMicrotasks();
      const user = http.expectOne('https://nembus.nashrms.com/api/users/8');
      expect(user.request.headers.get('Authorization')).toBe('Bearer fresh-cloud-token');
      user.flush({ data: { username: 'cashier' } });
      flushMicrotasks();
      const login = http.expectOne('http://localhost:8080/api/auth/login');
      expect(login.request.headers.has('Authorization')).toBeFalse();
      login.flush({ error: 'invalid credentials' }, { status: 401, statusText: 'Unauthorized' });
      flushMicrotasks();
      http.expectNone('https://nembus.nashrms.com/api/m2m/tokens');
      expect(component.errorMsg).toContain('invalid credentials');
      expect(localStorage.getItem('pos_m2m_token')).toBe('fresh-cloud-token');
    }));

    it('stops with a clear message if no setup tenant exists', fakeAsync(() => {
      localStorage.removeItem('pos_m2m_tenant_id');
      void component.onCashierLogin();
      flushMicrotasks();
      http.expectNone(() => true);
      expect(component.errorMsg).toContain('setup tenant is missing');
      expect(component.isLoggingInCashier).toBeFalse();
    }));

    it('identifies a failed cloud lookup separately from invalid login credentials', fakeAsync(() => {
      void component.onCashierLogin();
      http.expectOne('https://nembus.nashrms.com/api/cashiers/user/8?store_id=2').flush(
        { error: 'Invalid token' }, { status: 401, statusText: 'Unauthorized' });
      flushMicrotasks();
      http.expectOne('https://nembus.nashrms.com/api/m2m/tokens').flush([
        { tenant_id: 'cloned-tenant', token: 'refreshed-cloud-token', is_active: true }
      ]);
      flushMicrotasks();
      http.expectOne('https://nembus.nashrms.com/api/cashiers/user/8?store_id=2').flush(
        { error: 'Invalid token' }, { status: 401, statusText: 'Unauthorized' });
      flushMicrotasks();
      http.expectNone(req => req.url.endsWith('/api/auth/login'));
      expect(component.errorMsg).toContain('Invalid token');
      expect(component.errorMsg).toContain('HTTP 401');
    }));
  });
}
