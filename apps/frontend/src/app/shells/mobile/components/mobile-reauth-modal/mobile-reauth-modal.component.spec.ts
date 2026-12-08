import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { APP_CAPABILITIES, createAppCapabilities } from '../../../../core/config/app-capabilities';
import { MobileEngineService } from '../../../../core/services/mobile-engine.service';
import { MobileSyncService } from '../../../../core/services/mobile-sync.service';
import { MobileReauthModalComponent } from './mobile-reauth-modal.component';

describe('MobileReauthModalComponent', () => {
  let fixture: ComponentFixture<MobileReauthModalComponent>;
  let component: MobileReauthModalComponent;
  let mobileEngine: MobileEngineService;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    sessionStorage.clear();
    localStorage.removeItem('token');

    await TestBed.configureTestingModule({
      imports: [MobileReauthModalComponent],
      providers: [
        MobileEngineService,
        { provide: APP_CAPABILITIES, useValue: createAppCapabilities('mobile') },
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MobileReauthModalComponent);
    component = fixture.componentInstance;
    mobileEngine = TestBed.inject(MobileEngineService);
    httpMock = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  afterEach(() => {
    httpMock.verify();
    sessionStorage.clear();
    localStorage.removeItem('token');
  });

  it('remains hidden until mobileEngine.requiresOnlineReauth() becomes true and displays offline preservation reassurance', () => {
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();

    mobileEngine.markRequiresOnlineReauth(true);
    fixture.detectChanges();

    const dialog: HTMLElement | null = fixture.nativeElement.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain('queued offline orders');
  });

  it('does not submit when form fields are empty', async () => {
    mobileEngine.markRequiresOnlineReauth(true);
    fixture.detectChanges();

    await component.submit();

    httpMock.expectNone('/api/auth/reauth');
    expect(component.form.invalid).toBeTrue();
    expect(mobileEngine.requiresOnlineReauth()).toBeTrue();
  });

  it('posts credentials to /api/auth/reauth, saves refreshed JWT via mobileEngine.setJwt, clears requiresOnlineReauth, and triggers syncNow', async () => {
    mobileEngine.markRequiresOnlineReauth(true);
    fixture.detectChanges();

    const mobileSync = TestBed.inject(MobileSyncService);
    const setJwtSpy = spyOn(mobileEngine, 'setJwt').and.callThrough();
    const syncNowSpy = spyOn(mobileSync, 'syncNow').and.callThrough();

    component.form.setValue({
      username: 'cashier@nembus.sa',
      password: 'secret-password',
    });

    const submitPromise = component.submit();

    const req = httpMock.expectOne('/api/auth/reauth');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      username: 'cashier@nembus.sa',
      password: 'secret-password',
    });
    req.flush({
      code: 200,
      message: 'ok',
      data: {
        token: 'refreshed-cloud-jwt-999',
      },
    });

    await submitPromise;
    fixture.detectChanges();

    const syncReq = httpMock.expectOne('/api/mobile/sync/now');
    expect(syncReq.request.method).toBe('POST');
    syncReq.flush({
      pending_count: 0,
      synced_count: 5,
      failed_count: 0,
      is_syncing: false,
      paused_for_auth: false,
      last_sync_at: '2026-12-05T10:40:00Z',
      last_error: null,
    });

    expect(setJwtSpy).toHaveBeenCalledWith('refreshed-cloud-jwt-999');
    expect(syncNowSpy).toHaveBeenCalledTimes(1);
    expect(mobileEngine.getCachedJwt()).toBe('refreshed-cloud-jwt-999');
    expect(localStorage.getItem('token')).toBeNull();
    expect(mobileEngine.requiresOnlineReauth()).toBeFalse();
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
  });

  it('shows an error alert and keeps requiresOnlineReauth active when /api/auth/reauth returns 401', async () => {
    mobileEngine.markRequiresOnlineReauth(true);
    fixture.detectChanges();

    component.form.setValue({
      username: 'cashier@nembus.sa',
      password: 'wrong-password',
    });

    const submitPromise = component.submit();

    const req = httpMock.expectOne('/api/auth/reauth');
    req.flush(
      { message: 'Invalid username or password.' },
      { status: 401, statusText: 'Unauthorized' }
    );

    await submitPromise;
    fixture.detectChanges();

    expect(mobileEngine.requiresOnlineReauth()).toBeTrue();
    expect(component.errorMessage()).toBe('Invalid username or password.');
    const alert: HTMLElement | null = fixture.nativeElement.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Invalid username or password.');
  });
});
