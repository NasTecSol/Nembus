import { TestBed, fakeAsync, flushMicrotasks } from '@angular/core/testing';
import { HTTP_INTERCEPTORS, HttpClient } from '@angular/common/http';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { AuthInterceptor } from './auth.interceptor';
import { TenantInterceptor } from './tenant.interceptor';
import { M2mTokenService } from '../services/m2m-token.service';

describe('Cloud M2M token recovery', () => {
  let client: HttpClient;
  let http: HttpTestingController;
  const url = 'https://nembus.nashrms.com/api/cashiers/store/1';
  const tokenUrl = 'https://nembus.nashrms.com/api/m2m/tokens';
  const keys = ['last_cloned_tenant', 'tenantId', 'pos_m2m_tenant_id', 'pos_m2m_token', 'token'];
  let saved: (string | null)[];
  beforeEach(() => {
    saved = keys.map(key => localStorage.getItem(key));
    keys.forEach(key => localStorage.removeItem(key));
    localStorage.setItem('last_cloned_tenant', 'qitaf');
    localStorage.setItem('pos_m2m_tenant_id', 'qitaf');
    localStorage.setItem('pos_m2m_token', 'old-cloud-token');
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule], providers: [M2mTokenService,
      { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
      { provide: HTTP_INTERCEPTORS, useClass: TenantInterceptor, multi: true }
    ] });
    client = TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    keys.forEach((key, i) => saved[i] === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved[i]!));
  });
  function reject() {
    http.expectOne(url).flush({ error: 'Token has been rotated/revoked' }, { status: 401, statusText: 'Unauthorized' });
    flushMicrotasks();
  }

  it('fetches the current active token for the same tenant and retries cashier loading', fakeAsync(() => {
    let result: unknown;
    client.get(url).subscribe(value => result = value);
    reject();
    const refresh = http.expectOne(tokenUrl);
    expect(refresh.request.method).toBe('GET');
    expect(refresh.request.headers.get('x-tenant-id')).toBe('qitaf');
    expect(refresh.request.headers.has('x-m2m-key')).toBeTrue();
    expect(refresh.request.headers.has('Authorization')).toBeFalse();
    refresh.flush([
      { tenant_id: 'sap', token: 'sap-token', is_active: true },
      { tenant_id: 'qitaf', token: 'inactive-token', is_active: false },
      { tenant_id: 'qitaf', token: 'fresh-cloud-token', is_active: true }
    ]);
    flushMicrotasks();
    const retry = http.expectOne(url);
    expect(retry.request.headers.get('Authorization')).toBe('Bearer fresh-cloud-token');
    expect(retry.request.headers.get('x-tenant-id')).toBe('qitaf');
    retry.flush([{ id: 1 }]);
    expect(result).toEqual([{ id: 1 }]);
    expect(localStorage.getItem('pos_m2m_token')).toBe('fresh-cloud-token');
    http.expectNone(tokenUrl);
  }));

  it('shares one token lookup across concurrent failed cloud requests', fakeAsync(() => {
    let completed = 0;
    client.get(url).subscribe(() => completed++);
    client.get(url).subscribe(() => completed++);
    const originals = http.match(url);
    originals.forEach(call => call.flush({}, { status: 401, statusText: 'Unauthorized' }));
    flushMicrotasks();
    http.expectOne(tokenUrl).flush([{ tenant_id: 'qitaf', is_active: true, token: 'fresh-cloud-token' }]);
    flushMicrotasks();
    const retries = http.match(url);
    expect(retries.length).toBe(2);
    retries.forEach(call => {
      expect(call.request.headers.get('Authorization')).toBe('Bearer fresh-cloud-token');
      call.flush([]);
    });
    expect(completed).toBe(2);
    http.expectNone(tokenUrl);
  }));

  it('does not refresh local credentials, user login, user JWTs, or token requests', fakeAsync(() => {
    let errors = 0;
    const requests = [
      { url: 'http://localhost:8080/api/zatca/onboard', token: 'local-token' },
      { url: 'http://localhost:8080/api/cashiers/user/1', token: 'old-cloud-token' },
      { url: 'http://localhost:8080/api/auth/login', token: '' },
      { url, token: 'user-jwt' },
      { url: tokenUrl, token: '' }
    ];
    requests.forEach(request => {
      client.get(request.url, { headers: request.token ? { Authorization: `Bearer ${request.token}` } : {} })
        .subscribe({ error: () => errors++ });
      http.expectOne(request.url).flush({}, { status: 401, statusText: 'Unauthorized' });
    });
    flushMicrotasks();
    expect(errors).toBe(requests.length);
    http.expectNone(() => true);
  }));

  it('reports missing active registration without creating or rotating tokens', fakeAsync(() => {
    let error: any;
    client.get(url).subscribe({ error: value => error = value });
    reject();
    http.expectOne(tokenUrl).flush([
      { tenant_id: 'sap', token: 'sap-token', is_active: true },
      { tenant_id: 'qitaf', token: 'revoked-token', is_active: false }
    ]);
    flushMicrotasks();
    expect(error.message).toContain('No active cloud M2M registration exists for tenant "qitaf"');
    expect(localStorage.getItem('pos_m2m_token')).toBe('old-cloud-token');
    http.expectNone(() => true);
  }));

  it('never retries an old tenant request after the selected tenant changes', fakeAsync(() => {
    let error: any;
    client.get(url).subscribe({ error: value => error = value });
    reject();
    const refresh = http.expectOne(tokenUrl);
    localStorage.setItem('last_cloned_tenant', 'sap');
    refresh.flush([{ tenant_id: 'qitaf', token: 'fresh-qitaf-token', is_active: true }]);
    flushMicrotasks();
    expect(error.message).toContain('selected organization changed');
    expect(localStorage.getItem('pos_m2m_token')).toBe('old-cloud-token');
    http.expectNone(url);
  }));
});
