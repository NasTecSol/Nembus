import { HttpClient, HttpHeaders, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { APP_CAPABILITIES, createAppCapabilities } from '../config/app-capabilities';
import { MobileEngineService } from '../services/mobile-engine.service';
import { mobileApiInterceptor } from './mobile-api.interceptor';

describe('mobileApiInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let mobileEngine: MobileEngineService;

  function configure(mode: 'mobile' | 'cloud' | 'pos'): void {
    TestBed.configureTestingModule({
      providers: [
        { provide: APP_CAPABILITIES, useValue: createAppCapabilities(mode) },
        MobileEngineService,
        provideHttpClient(withInterceptors([mobileApiInterceptor])),
        provideHttpClientTesting(),
      ],
    });

    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    mobileEngine = TestBed.inject(MobileEngineService);
  }

  afterEach(() => {
    httpMock?.verify();
    sessionStorage.clear();
  });

  it('is a no-op in cloud mode (usesLocalEngine = false)', () => {
    configure('cloud');

    http.get('/api/products').subscribe();

    const req = httpMock.expectOne('/api/products');
    expect(req.request.headers.has('X-Local-Engine-Token')).toBeFalse();
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush([]);
  });

  it('is a no-op in desktop POS mode (usesLocalEngine = false)', () => {
    configure('pos');

    http.get('/api/products').subscribe();

    const req = httpMock.expectOne('/api/products');
    expect(req.request.headers.has('X-Local-Engine-Token')).toBeFalse();
    req.flush([]);
  });

  it('rewrites relative /api and /health URLs to local engine baseUrl and attaches headers in mobile mode', async () => {
    configure('mobile');
    mobileEngine.baseUrl.set('http://127.0.0.1:45123');
    mobileEngine.localToken.set('local-secret-abc');
    await mobileEngine.setJwt('stored-mobile-jwt');

    http.get('/api/orders?limit=10').subscribe();
    const apiReq = httpMock.expectOne('http://127.0.0.1:45123/api/orders?limit=10');
    expect(apiReq.request.headers.get('X-Local-Engine-Token')).toBe('local-secret-abc');
    expect(apiReq.request.headers.get('Authorization')).toBe('Bearer stored-mobile-jwt');
    apiReq.flush({ items: [] });

    http.get('/health').subscribe();
    const healthReq = httpMock.expectOne('http://127.0.0.1:45123/health');
    expect(healthReq.request.headers.get('X-Local-Engine-Token')).toBe('local-secret-abc');
    healthReq.flush({ status: 'ok' });
  });

  it('preserves an explicit Authorization header when already set on the request', async () => {
    configure('mobile');
    mobileEngine.baseUrl.set('http://127.0.0.1:45123');
    mobileEngine.localToken.set('local-secret-abc');
    await mobileEngine.setJwt('stored-mobile-jwt');

    http
      .get('/api/orders', {
        headers: new HttpHeaders({ Authorization: 'Bearer explicit-override-jwt' }),
      })
      .subscribe();

    const req = httpMock.expectOne('http://127.0.0.1:45123/api/orders');
    expect(req.request.headers.get('Authorization')).toBe('Bearer explicit-override-jwt');
    expect(req.request.headers.get('X-Local-Engine-Token')).toBe('local-secret-abc');
    req.flush([]);
  });

  it('flags offline-only notice when local engine returns 503 OFFLINE_REQUIRED_ONLINE', () => {
    configure('mobile');
    mobileEngine.baseUrl.set('http://127.0.0.1:45123');

    let errored = false;
    http.post('/api/zatca/onboard', {}).subscribe({
      error: () => {
        errored = true;
      },
    });

    const req = httpMock.expectOne('http://127.0.0.1:45123/api/zatca/onboard');
    req.flush(
      { code: 'OFFLINE_REQUIRED_ONLINE', message: 'Online connection required for ZATCA onboarding.' },
      { status: 503, statusText: 'Service Unavailable' }
    );

    expect(errored).toBeTrue();
    expect(mobileEngine.offlineOnlyNotice()).toBe('Online connection required for ZATCA onboarding.');
  });

  it('flags requiresOnlineReauth when a cloud/sync route returns 401', () => {
    configure('mobile');
    mobileEngine.baseUrl.set('http://127.0.0.1:45123');

    let errored = false;
    http.post('/api/sync/trigger', {}).subscribe({
      error: () => {
        errored = true;
      },
    });

    const req = httpMock.expectOne('http://127.0.0.1:45123/api/sync/trigger');
    req.flush({ message: 'Unauthorized' }, { status: 401, statusText: 'Unauthorized' });

    expect(errored).toBeTrue();
    expect(mobileEngine.requiresOnlineReauth()).toBeTrue();
  });

  it('does NOT attach X-Local-Engine-Token to a different port sharing the engine base prefix', () => {
    configure('mobile');
    mobileEngine.baseUrl.set('http://127.0.0.1:8080');
    mobileEngine.localToken.set('local-secret-abc');

    http.get('http://127.0.0.1:80809/api/test').subscribe();

    const req = httpMock.expectOne('http://127.0.0.1:80809/api/test');
    expect(req.request.headers.has('X-Local-Engine-Token')).toBeFalse();
    req.flush({ ok: true });
  });
});
