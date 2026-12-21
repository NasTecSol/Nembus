import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { StorefrontAppsService } from './storefront-apps.service';

describe('StorefrontAppsService', () => {
  let service: StorefrontAppsService;
  let httpMock: HttpTestingController;

  const app = {
    id: 7,
    name: 'Headless Shop',
    api_key_prefix: 'sf_live_abc12345',
    scopes: ['catalog:read'],
    allowed_origins: ['https://shop.example.com'],
    is_active: true,
    last_used_at: null,
    created_at: null,
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), StorefrontAppsService],
    });
    service = TestBed.inject(StorefrontAppsService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('lists storefront apps at GET /api/admin/storefront-apps', () => {
    service.list().subscribe((res) => expect(res.total).toBe(1));

    const req = httpMock.expectOne((r) => r.url.endsWith('/api/admin/storefront-apps'));
    expect(req.request.method).toBe('GET');
    req.flush({ apps: [app], total: 1 });
  });

  it('creates an app at POST /api/admin/storefront-apps with the exact body', () => {
    const input = { name: 'Headless Shop', scopes: ['catalog:read'], allowed_origins: ['https://shop.example.com'] };
    service.create(input).subscribe((res) => expect(res.api_key).toBe('sf_live_plaintext_once'));

    const req = httpMock.expectOne((r) => r.url.endsWith('/api/admin/storefront-apps'));
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(input);
    req.flush({ app, api_key: 'sf_live_plaintext_once', warning: 'shown only once' });
  });

  it('revokes by default and purges with ?purge=true at DELETE /api/admin/storefront-apps/:id', () => {
    service.revoke(7).subscribe((res) => expect(res.status).toBe('revoked'));

    const revokeReq = httpMock.expectOne((r) => r.url.endsWith('/api/admin/storefront-apps/7'));
    expect(revokeReq.request.method).toBe('DELETE');
    revokeReq.flush({ status: 'revoked', app: { ...app, is_active: false } });

    service.purge(7).subscribe((res) => expect(res.id).toBe(7));

    const purgeReq = httpMock.expectOne((r) => r.url.endsWith('/api/admin/storefront-apps/7?purge=true'));
    expect(purgeReq.request.method).toBe('DELETE');
    purgeReq.flush({ status: 'deleted', id: 7 });
  });
});
