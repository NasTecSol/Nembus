import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { APP_CAPABILITIES, createAppCapabilities } from '../config/app-capabilities';
import { MobileEngineService } from './mobile-engine.service';
import { MobileSyncService } from './mobile-sync.service';

describe('MobileSyncService', () => {
  let service: MobileSyncService;
  let httpMock: HttpTestingController;
  let mobileEngine: MobileEngineService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        MobileEngineService,
        MobileSyncService,
        { provide: APP_CAPABILITIES, useValue: createAppCapabilities('mobile') },
      ],
    });

    service = TestBed.inject(MobileSyncService);
    httpMock = TestBed.inject(HttpTestingController);
    mobileEngine = TestBed.inject(MobileEngineService);
  });

  afterEach(() => {
    service.stopPolling();
    httpMock.verify();
  });

  it('polls GET /api/mobile/sync/status and updates all sync signals', async () => {
    const promise = service.refreshStatus();

    const req = httpMock.expectOne('/api/mobile/sync/status');
    expect(req.request.method).toBe('GET');
    req.flush({
      code: 200,
      message: 'OK',
      data: {
        pending_count: 4,
        synced_count: 19,
        failed_count: 1,
        is_syncing: false,
        paused_for_auth: false,
        last_sync_at: '2026-12-05T10:15:00Z',
        last_error: 'transient timeout',
      },
    });

    await promise;

    expect(service.pendingCount()).toBe(4);
    expect(service.syncedCount()).toBe(19);
    expect(service.failedCount()).toBe(1);
    expect(service.isSyncing()).toBeFalse();
    expect(service.pausedForAuth()).toBeFalse();
    expect(service.lastSyncAt()).toBe('2026-12-05T10:15:00Z');
    expect(service.lastError()).toBe('transient timeout');
    expect(mobileEngine.requiresOnlineReauth()).toBeFalse();
  });

  it('marks mobileEngine requiresOnlineReauth when paused_for_auth becomes true', async () => {
    const spy = spyOn(mobileEngine, 'markRequiresOnlineReauth').and.callThrough();

    const promise = service.refreshStatus();
    const req = httpMock.expectOne('/api/mobile/sync/status');
    req.flush({
      pending_count: 7,
      synced_count: 12,
      failed_count: 0,
      is_syncing: false,
      paused_for_auth: true,
      last_sync_at: '2026-12-05T09:00:00Z',
      last_error: 'JWT expired',
    });

    await promise;

    expect(service.pausedForAuth()).toBeTrue();
    expect(spy).toHaveBeenCalledWith(true);
    expect(mobileEngine.requiresOnlineReauth()).toBeTrue();
  });

  it('triggers POST /api/mobile/sync/now and refreshes queue counters', async () => {
    const promise = service.syncNow();
    expect(service.isSyncing()).toBeTrue();

    const req = httpMock.expectOne('/api/mobile/sync/now');
    expect(req.request.method).toBe('POST');
    req.flush({
      pending_count: 0,
      synced_count: 25,
      failed_count: 0,
      is_syncing: false,
      paused_for_auth: false,
      last_sync_at: '2026-12-05T10:20:00Z',
      last_error: null,
    });

    await promise;

    expect(service.isSyncing()).toBeFalse();
    expect(service.pendingCount()).toBe(0);
    expect(service.syncedCount()).toBe(25);
    expect(service.failedCount()).toBe(0);
    expect(service.lastSyncAt()).toBe('2026-12-05T10:20:00Z');
    expect(service.lastError()).toBeNull();
  });

  it('immediately refreshes status when window online event fires', async () => {
    window.dispatchEvent(new Event('online'));

    const req = httpMock.expectOne('/api/mobile/sync/status');
    expect(req.request.method).toBe('GET');
    req.flush({
      pending_count: 2,
      synced_count: 10,
      failed_count: 0,
      is_syncing: false,
      paused_for_auth: false,
      last_sync_at: '2026-12-05T10:25:00Z',
      last_error: null,
    });

    await Promise.resolve();
    expect(service.pendingCount()).toBe(2);
    expect(service.syncedCount()).toBe(10);
  });

  it('deduplicates concurrent syncNow() calls with syncInFlight', async () => {
    const first = service.syncNow();
    const second = service.syncNow();

    const req = httpMock.expectOne('/api/mobile/sync/now');
    expect(req.request.method).toBe('POST');
    req.flush({
      pending_count: 0,
      synced_count: 30,
      failed_count: 0,
      is_syncing: false,
      paused_for_auth: false,
      last_sync_at: '2026-12-05T10:30:00Z',
      last_error: null,
    });

    const [res1, res2] = await Promise.all([first, second]);
    expect(res1.syncedCount).toBe(30);
    expect(res2.syncedCount).toBe(30);
  });

  it('clears mobileEngine requiresOnlineReauth when paused_for_auth transitions from true to false', async () => {
    const spy = spyOn(mobileEngine, 'markRequiresOnlineReauth').and.callThrough();

    const pausePromise = service.refreshStatus();
    httpMock.expectOne('/api/mobile/sync/status').flush({
      pending_count: 3,
      synced_count: 5,
      failed_count: 0,
      is_syncing: false,
      paused_for_auth: true,
      last_sync_at: null,
      last_error: 'JWT expired',
    });
    await pausePromise;
    expect(mobileEngine.requiresOnlineReauth()).toBeTrue();
    expect(spy).toHaveBeenCalledWith(true);

    const resumePromise = service.refreshStatus();
    httpMock.expectOne('/api/mobile/sync/status').flush({
      pending_count: 0,
      synced_count: 8,
      failed_count: 0,
      is_syncing: false,
      paused_for_auth: false,
      last_sync_at: '2026-12-05T10:35:00Z',
      last_error: null,
    });
    await resumePromise;
    expect(service.pausedForAuth()).toBeFalse();
    expect(spy).toHaveBeenCalledWith(false);
    expect(mobileEngine.requiresOnlineReauth()).toBeFalse();
  });
});

describe('MobileSyncService (non-mobile shell)', () => {
  it('does not trigger refreshStatus on window online event when usesLocalEngine is false', () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        MobileEngineService,
        MobileSyncService,
        { provide: APP_CAPABILITIES, useValue: createAppCapabilities('cloud') },
      ],
    });

    const webService = TestBed.inject(MobileSyncService);
    const webHttpMock = TestBed.inject(HttpTestingController);
    const refreshSpy = spyOn(webService, 'refreshStatus').and.callThrough();

    window.dispatchEvent(new Event('online'));
    webHttpMock.expectNone('/api/mobile/sync/status');
    expect(refreshSpy).not.toHaveBeenCalled();

    webService.ngOnDestroy();
    webHttpMock.verify();
  });
});
