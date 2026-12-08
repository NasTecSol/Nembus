import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { EnvironmentInjector, createEnvironmentInjector } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { MOBILE_CLONE_POLL_INTERVAL_MS, MobileCloneService } from './mobile-clone.service';

describe('MobileCloneService', () => {
  let service: MobileCloneService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [MobileCloneService, provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(MobileCloneService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    service.stopPolling();
    httpMock.verify();
  });

  it('starts clone, polls /api/mobile/clone/status every 1s while running, and stops on completed', fakeAsync(() => {
    service.startClone({ tenantSlug: 'acme', storeId: 42 }).subscribe();

    const startReq = httpMock.expectOne('/api/mobile/clone');
    expect(startReq.request.method).toBe('POST');
    expect(startReq.request.body).toEqual({ tenant_slug: 'acme', store_id: 42 });
    startReq.flush({
      code: 202,
      message: 'started',
      data: {
        status: 'running',
        progress: 10,
        records_restored: 120,
        delta_pulled: 0,
      },
    });

    expect(service.status()).toBe('running');
    expect(service.isCloning()).toBeTrue();
    expect(service.progress()).toBe(10);
    expect(service.recordsRestored()).toBe(120);
    expect(service.deltaPulled()).toBe(0);
    expect(service.error()).toBeNull();

    // First poll at 1s
    tick(MOBILE_CLONE_POLL_INTERVAL_MS);
    const poll1 = httpMock.expectOne('/api/mobile/clone/status');
    expect(poll1.request.method).toBe('GET');
    poll1.flush({
      data: {
        status: 'running',
        progress: 65,
        records_restored: 850,
        delta_pulled: 18,
      },
    });

    expect(service.status()).toBe('running');
    expect(service.isCloning()).toBeTrue();
    expect(service.progress()).toBe(65);
    expect(service.recordsRestored()).toBe(850);
    expect(service.deltaPulled()).toBe(18);

    // Second poll at 2s completes
    tick(MOBILE_CLONE_POLL_INTERVAL_MS);
    const poll2 = httpMock.expectOne('/api/mobile/clone/status');
    poll2.flush({
      status: 'completed',
      progress: 100,
      recordsRestored: 1240,
      deltaPulled: 35,
    });

    expect(service.status()).toBe('completed');
    expect(service.isCloning()).toBeFalse();
    expect(service.progress()).toBe(100);
    expect(service.recordsRestored()).toBe(1240);
    expect(service.deltaPulled()).toBe(35);
    expect(service.error()).toBeNull();

    // No further polling once completed
    tick(MOBILE_CLONE_POLL_INTERVAL_MS * 3);
    httpMock.expectNone('/api/mobile/clone/status');
  }));

  it('stops polling and records error when status returns failed', fakeAsync(() => {
    service.startClone().subscribe();

    const startReq = httpMock.expectOne('/api/mobile/clone');
    startReq.flush({ status: 'running', progress: 15 });

    tick(MOBILE_CLONE_POLL_INTERVAL_MS);
    const poll1 = httpMock.expectOne('/api/mobile/clone/status');
    poll1.flush({
      data: {
        status: 'failed',
        progress: 15,
        error: 'Cloud backup stream interrupted',
      },
    });

    expect(service.status()).toBe('failed');
    expect(service.isCloning()).toBeFalse();
    expect(service.error()).toBe('Cloud backup stream interrupted');

    tick(MOBILE_CLONE_POLL_INTERVAL_MS * 3);
    httpMock.expectNone('/api/mobile/clone/status');
  }));

  it('handles HTTP error on POST /api/mobile/clone without starting polling', fakeAsync(() => {
    service.startClone().subscribe();

    const startReq = httpMock.expectOne('/api/mobile/clone');
    startReq.flush(
      { message: 'Offline mode cannot clone database' },
      { status: 503, statusText: 'Service Unavailable' }
    );

    expect(service.status()).toBe('failed');
    expect(service.isCloning()).toBeFalse();
    expect(service.error()).toBe('Offline mode cannot clone database');

    tick(MOBILE_CLONE_POLL_INTERVAL_MS * 2);
    httpMock.expectNone('/api/mobile/clone/status');
  }));

  it('cleans up polling subscription when DestroyRef destroys the injector', fakeAsync(() => {
    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([MobileCloneService], parentInjector);
    const scopedService = childInjector.get(MobileCloneService);

    scopedService.startClone().subscribe();
    const startReq = httpMock.expectOne('/api/mobile/clone');
    startReq.flush({ status: 'running', progress: 20 });
    expect(scopedService.isCloning()).toBeTrue();

    childInjector.destroy();

    tick(MOBILE_CLONE_POLL_INTERVAL_MS * 3);
    expect(() => httpMock.expectNone('/api/mobile/clone/status')).not.toThrow();
  }));
});
