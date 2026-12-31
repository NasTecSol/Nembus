import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { signal } from '@angular/core';
import { MobileModeLaunchComponent } from './mobile-mode-launch.component';
import { MobileExperienceModeService } from '../../../../core/services/mobile-experience-mode.service';
import { UiProfileService } from '../../../../core/services/ui-profile.service';

class UiProfileStub {
  profileCode = signal('sme_grocery');
  defaultCurrency = signal('SAR');
  landingFor = jasmine.createSpy('landingFor').and.returnValue('/dashboard/pos');
}

describe('MobileModeLaunchComponent', () => {
  let fixture: ComponentFixture<MobileModeLaunchComponent>;
  let component: MobileModeLaunchComponent;
  let router: Router;
  let modeService: MobileExperienceModeService;
  let ui: UiProfileStub;

  async function create(url = '/mobile/launch', profile = 'sme_grocery'): Promise<void> {
    TestBed.resetTestingModule();
    sessionStorage.clear();
    localStorage.clear();
    window.history.pushState({}, '', url);
    ui = new UiProfileStub();
    ui.profileCode.set(profile);
    await TestBed.configureTestingModule({
      imports: [MobileModeLaunchComponent, RouterTestingModule.withRoutes([])],
      providers: [
        MobileExperienceModeService,
        { provide: UiProfileService, useValue: ui },
      ],
    }).compileComponents();
    router = TestBed.inject(Router);
    spyOn(router, 'navigateByUrl').and.returnValue(Promise.resolve(true));
    modeService = TestBed.inject(MobileExperienceModeService);
    fixture = TestBed.createComponent(MobileModeLaunchComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    window.history.pushState({}, '', '/');
  });

  it('shows both SME Mode and Enterprise POS options for all tenants and pre-highlights SME for SME profiles', async () => {
    await create('/mobile/launch', 'sme_grocery');
    const text = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(text).toContain('SME Mode');
    expect(text).toContain('Enterprise POS');
    expect(component.selected()).toBe('sme');
    expect(text).toContain('Recommended for your profile');
  });

  it('pre-highlights Enterprise POS for enterprise profiles but still allows switching to SME', async () => {
    await create('/mobile/launch', 'pharmacy_chain');
    expect(component.selected()).toBe('enterprise_pos');
    component.select('sme');
    fixture.detectChanges();
    expect(component.selected()).toBe('sme');
    const text = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(text).toContain('SME Mode');
    expect(text).toContain('Enterprise POS');
  });

  it('continues to Enterprise POS route and persists remembered mode when selected', async () => {
    await create('/mobile/launch', 'sme_grocery');
    ui.landingFor.and.returnValue('/dashboard/pos');
    component.select('enterprise_pos');
    component.rememberChoice.set(true);
    component.continue();

    expect(modeService.mode()).toBe('enterprise_pos');
    expect(modeService.remembered()).toBeTrue();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/dashboard/pos', { replaceUrl: true });
  });

  it('continues to SME sell route for SME selection (all tenants allowed)', async () => {
    await create('/mobile/launch', 'pharmacy_chain'); // enterprise tenant can still pick SME
    component.select('sme');
    component.rememberChoice.set(false);
    component.continue();

    expect(modeService.mode()).toBe('sme');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/mobile/sme/sell', { replaceUrl: true });
  });

  it('auto-redirects remembered mode on entry, but honors ?pick=1 for in-app mode switching', async () => {
    // remembered case
    await create('/mobile/launch', 'sme_grocery');
    modeService.setMode('sme', true);
    (router.navigateByUrl as jasmine.Spy).calls.reset();
    // create a fresh component instance in same module to trigger ngOnInit
    const fixture2 = TestBed.createComponent(MobileModeLaunchComponent);
    fixture2.detectChanges();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/mobile/sme/sell', { replaceUrl: true });

    // pick=1 bypass
    await create('/mobile/launch?pick=1', 'sme_grocery');
    modeService.setMode('sme', true);
    (router.navigateByUrl as jasmine.Spy).calls.reset();
    const fixture3 = TestBed.createComponent(MobileModeLaunchComponent);
    fixture3.detectChanges();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });
});
