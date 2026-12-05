import { DeviceConfigService } from './device-config.service';

describe('Device configuration tenant persistence', () => {
  const keys = ['last_cloned_tenant', 'tenantId', 'pos_m2m_tenant_id'];
  let saved: (string | null)[];
  let service: DeviceConfigService;
  let app: { LoadDeviceConfig: jasmine.Spy; SaveDeviceConfig: jasmine.Spy };

  beforeEach(() => {
    saved = keys.map(key => localStorage.getItem(key));
    keys.forEach(key => localStorage.removeItem(key));
    service = new DeviceConfigService({} as any);
    app = { LoadDeviceConfig: jasmine.createSpy(), SaveDeviceConfig: jasmine.createSpy().and.resolveTo('Success') };
    spyOn<any>(service, 'wailsApp').and.returnValue(app);
  });

  afterEach(() => keys.forEach((key, i) => saved[i] === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved[i]!)));

  it('preserves the setup tenant across a fresh frontend session', async () => {
    localStorage.setItem('last_cloned_tenant', 'cloned-tenant');
    localStorage.setItem('tenantId', 'cloned-tenant');
    await service.save();
    const raw = app.SaveDeviceConfig.calls.mostRecent().args[0];
    expect(JSON.parse(raw).last_cloned_tenant).toBe('cloned-tenant');
    keys.forEach(key => localStorage.removeItem(key));
    app.LoadDeviceConfig.and.resolveTo(raw);
    await service.restore();
    expect(localStorage.getItem('last_cloned_tenant')).toBe('cloned-tenant');
    expect(localStorage.getItem('tenantId')).toBe('cloned-tenant');
  });

  it('recovers a legacy configuration tenant from the saved M2M tenant binding', async () => {
    localStorage.setItem('pos_m2m_tenant_id', 'existing-tenant');
    app.LoadDeviceConfig.and.resolveTo('{}');
    await service.restore();
    expect(localStorage.getItem('last_cloned_tenant')).toBe('existing-tenant');
    expect(localStorage.getItem('tenantId')).toBe('existing-tenant');
  });
});
