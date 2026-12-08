import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { M2mTokenService } from './m2m-token.service';
import { ZatcaService } from './zatca.service';

describe('ZATCA onboarding recovery', () => {
  let service: ZatcaService;
  let http: HttpTestingController;
  const request = { organization_id: 1, store_id: 3, pos_terminal_id: 8, device_serial: 'POS-08' };
  const url = 'http://localhost:8080/api/zatca/onboard';

  beforeEach(() => {
    localStorage.removeItem('zatca_settings');
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [ZatcaService, { provide: M2mTokenService, useValue: { getToken: () => 'cloud-token', localApiUrl: 'http://localhost:8080', getSelectedTenantId: () => 'cloned-tenant', ensureLocalToken: jasmine.createSpy().and.resolveTo('local-token') } }]
    });
    service = TestBed.inject(ZatcaService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    localStorage.removeItem('zatca_settings');
  });

  it('checks device registration on the token-issuing cloud server with organization enablement', async () => {
    const pending = service.getSetupStatus(1, ' POS-08 ');
    const call = http.expectOne(req => req.url === 'https://nembus.nashrms.com/api/zatca/status');
    expect(call.request.params.get('organization_id')).toBe('1');
    expect(call.request.params.get('device_serial')).toBe('POS-08');
    expect(call.request.headers.get('Authorization')).toBe('Bearer cloud-token');
    call.flush({ data: { enabled: true, device_id: 3, reporting_ready: true } });
    expect((await pending).reporting_ready).toBeTrue();
  });

  it('keeps an incomplete registration pending and resumes using the same action without an OTP', async () => {
    localStorage.setItem('zatca_settings', JSON.stringify({ onboarded: true, is_active: true }));
    const first = service.onboard({ ...request, otp: '654321' });
    await Promise.resolve();
    http.expectOne(url).flush({ message: 'Compliance check failed', data: {
      id: 3, reporting_ready: false, completion_endpoint: '/api/zatca/devices/3/complete-onboarding'
    } }, { status: 502, statusText: 'Bad Gateway' });
    const partial = await first;
    expect(partial.success).toBeFalse();
    expect(partial.pending).toBeTrue();
    expect(partial.message).toContain('Resume onboarding');
    expect(service.isConfigured()).toBeFalse();

    const retry = service.onboard(request);
    await Promise.resolve();
    const call = http.expectOne(url);
    expect(call.request.body.otp).toBe('');
    expect(call.request.headers.get('x-tenant-id')).toBe('cloned-tenant');
    expect(call.request.body.device_serial).toBe(request.device_serial);
    expect(call.request.headers.get('Authorization')).toBe('Bearer local-token');
    call.flush({ data: { id: 3, reporting_ready: true, is_active: true, production_csid: 'reporting-certificate', csid_expiry: '2031-01-01T00:00:00Z' } });
    const result = await retry;
    expect(result.success).toBeTrue();
    expect(result.data?.id).toBe(3);
    expect(service.isConfigured()).toBeTrue();
  });

  it('does not mark an unconfirmed HTTP 200 response as onboarded or invent a device ID', async () => {
    const pending = service.onboard(request);
    await Promise.resolve();
    http.expectOne(url).flush({ data: { reporting_ready: false } });
    expect((await pending).success).toBeFalse();
    expect(service.getSettings()).toBeNull();
  });

  it('does not treat a new-device OTP error as a resumable registration', async () => {
    const pending = service.onboard(request);
    await Promise.resolve();
    http.expectOne(url).flush({ message: 'Enter a fresh OTP', data: null }, { status: 400, statusText: 'Bad Request' });
    const result = await pending;
    expect(result.success).toBeFalse();
    expect(result.pending).toBeFalse();
    expect(result.message).toBe('Enter a fresh OTP');
    expect(service.isConfigured()).toBeFalse();
  });
  it('rejects a cloud policy response without enablement', async () => {
    const pending = service.getSetupStatus(1);
    const rejected = expectAsync(pending).toBeRejectedWithError(/organization ZATCA setting/);
    http.expectOne(req => req.url === 'https://nembus.nashrms.com/api/zatca/status').flush({ data: {} });
    await rejected;
  });

  it('refreshes a rejected local token once without sending a cloud token to localhost', async () => {
    const tokens = TestBed.inject(M2mTokenService);
    const pending = service.onboard(request);
    await Promise.resolve();
    const first = http.expectOne(url);
    expect(first.request.headers.get('Authorization')).toBe('Bearer local-token');
    first.flush({ error: 'Invalid token' }, { status: 401, statusText: 'Unauthorized' });
    // Flush the async HTTP rejection and local token refresh.
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(tokens.ensureLocalToken).toHaveBeenCalledWith('cloned-tenant', true);
    const retry = http.expectOne(url);
    expect(retry.request.headers.get('Authorization')).toBe('Bearer local-token');
    retry.flush({ data: { id: 9, reporting_ready: true } });
    expect((await pending).success).toBeTrue();
  });
});


describe('Local ZATCA M2M token isolation', () => {
  let tokens: M2mTokenService;
  let http: HttpTestingController;
  const keys = ['last_cloned_tenant', 'tenantId', 'pos_m2m_token', 'pos_m2m_tenant_id'];
  let saved: (string | null)[];
  beforeEach(() => {
    saved = keys.map(key => localStorage.getItem(key));
    localStorage.setItem('last_cloned_tenant', 'cloned-tenant');
    localStorage.setItem('pos_m2m_token', 'cloud-token');
    localStorage.setItem('pos_m2m_tenant_id', 'cloned-tenant');
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule], providers: [M2mTokenService] });
    tokens = TestBed.inject(M2mTokenService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    keys.forEach((key, i) => saved[i] === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved[i]!));
  });
  it('posts the cloned tenant to localhost and caches its local token separately', async () => {
    const first = tokens.ensureLocalToken();
    const second = tokens.ensureLocalToken();
    const call = http.expectOne('http://localhost:8080/api/m2m/tokens');
    expect(call.request.method).toBe('POST');
    expect(call.request.headers.get('x-tenant-id')).toBe('cloned-tenant');
    expect(call.request.headers.has('x-m2m-key')).toBeTrue();
    expect(call.request.headers.has('Authorization')).toBeFalse();
    expect(call.request.body.client_id).toBe('local-pos-zatca-cloned-tenant');
    call.flush({ token: 'local-token', is_active: true });
    expect(await first).toBe('local-token');
    expect(await second).toBe('local-token');
    expect(await tokens.ensureLocalToken()).toBe('local-token');
    expect(tokens.getToken()).toBe('cloud-token');
    http.expectNone('http://localhost:8080/api/m2m/tokens');
  });
  it('rejects an old tenant response and can retry local token failures', async () => {
    const pending = tokens.ensureLocalToken();
    const rejected = expectAsync(pending).toBeRejectedWithError(/selected tenant changed/);
    localStorage.setItem('last_cloned_tenant', 'other-tenant');
    http.expectOne('http://localhost:8080/api/m2m/tokens').flush({ token: 'stale-token' });
    await rejected;
    const failed = tokens.ensureLocalToken();
    const failure = expectAsync(failed).toBeRejected();
    http.expectOne('http://localhost:8080/api/m2m/tokens').flush({}, { status: 500, statusText: 'Error' });
    await failure;
    const retry = tokens.ensureLocalToken();
    const call = http.expectOne('http://localhost:8080/api/m2m/tokens');
    expect(call.request.headers.get('x-tenant-id')).toBe('other-tenant');
    call.flush({ token: 'other-local-token' });
    expect(await retry).toBe('other-local-token');
    expect(localStorage.getItem('pos_m2m_token')).toBe('cloud-token');
  });
});
