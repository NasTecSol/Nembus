import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { environment } from '../../../environments/environment';
import { M2mTokenService } from './m2m-token.service';
import { ZatcaService } from './zatca.service';

describe('ZATCA onboarding recovery', () => {
  let service: ZatcaService;
  let http: HttpTestingController;
  const request = { organization_id: 1, store_id: 3, pos_terminal_id: 8, device_serial: 'POS-08' };
  const url = `${environment.baseUrl}/api/zatca/onboard`;

  beforeEach(() => {
    localStorage.removeItem('zatca_settings');
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [ZatcaService, { provide: M2mTokenService, useValue: { getToken: () => 'test-token' } }]
    });
    service = TestBed.inject(ZatcaService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    localStorage.removeItem('zatca_settings');
  });

  it('checks the selected organization and physical serial using authenticated status requests', async () => {
    const pending = service.getSetupStatus(1, ' POS-08 ');
    const call = http.expectOne(req => req.url === `${environment.baseUrl}/api/zatca/status`);
    expect(call.request.params.get('organization_id')).toBe('1');
    expect(call.request.params.get('device_serial')).toBe('POS-08');
    expect(call.request.headers.get('Authorization')).toBe('Bearer test-token');
    call.flush({ data: { enabled: true, device_id: 3, reporting_ready: true } });
    expect((await pending).reporting_ready).toBeTrue();
  });

  it('keeps an incomplete registration pending and resumes using the same action without an OTP', async () => {
    localStorage.setItem('zatca_settings', JSON.stringify({ onboarded: true, is_active: true }));
    const first = service.onboard({ ...request, otp: '654321' });
    http.expectOne(url).flush({ message: 'Compliance check failed', data: {
      id: 3, reporting_ready: false, completion_endpoint: '/api/zatca/devices/3/complete-onboarding'
    } }, { status: 502, statusText: 'Bad Gateway' });
    const partial = await first;
    expect(partial.success).toBeFalse();
    expect(partial.pending).toBeTrue();
    expect(partial.message).toContain('Resume onboarding');
    expect(service.isConfigured()).toBeFalse();

    const retry = service.onboard(request);
    const call = http.expectOne(url);
    expect(call.request.body.otp).toBe('');
    expect(call.request.body.device_serial).toBe(request.device_serial);
    expect(call.request.headers.get('Authorization')).toBe('Bearer test-token');
    call.flush({ data: { id: 3, reporting_ready: true, is_active: true, production_csid: 'reporting-certificate', csid_expiry: '2031-01-01T00:00:00Z' } });
    const result = await retry;
    expect(result.success).toBeTrue();
    expect(result.data?.id).toBe(3);
    expect(service.isConfigured()).toBeTrue();
  });

  it('does not mark an unconfirmed HTTP 200 response as onboarded or invent a device ID', async () => {
    const pending = service.onboard(request);
    http.expectOne(url).flush({ data: { reporting_ready: false } });
    expect((await pending).success).toBeFalse();
    expect(service.getSettings()).toBeNull();
  });

  it('does not treat a new-device OTP error as a resumable registration', async () => {
    const pending = service.onboard(request);
    http.expectOne(url).flush({ message: 'Enter a fresh OTP', data: null }, { status: 400, statusText: 'Bad Request' });
    const result = await pending;
    expect(result.success).toBeFalse();
    expect(result.pending).toBeFalse();
    expect(result.message).toBe('Enter a fresh OTP');
    expect(service.isConfigured()).toBeFalse();
  });
});
