import { DeviceConfigService } from './device-config.service';

describe('Device configuration tenant persistence', () => {
  const keys = [
    'last_cloned_tenant',
    'tenantId',
    'pos_m2m_tenant_id',
    'store_id',
    'store_data',
    'terminal_id',
    'pos_terminal_id',
    'terminal_code',
    'terminal_name',
    'token',
    'decoded',
    'cashier_id',
    'cashier_mode',
    'organization_id',
  ];
  let saved: (string | null)[];
  let service: DeviceConfigService;
  let app: { LoadDeviceConfig: jasmine.Spy; SaveDeviceConfig: jasmine.Spy; SwitchDeviceStore: jasmine.Spy };

  beforeEach(() => {
    saved = keys.map(key => localStorage.getItem(key));
    keys.forEach(key => localStorage.removeItem(key));
    service = new DeviceConfigService({ clearStoreData: jasmine.createSpy(), setStoreData: jasmine.createSpy() } as any);
    app = {
      LoadDeviceConfig: jasmine.createSpy(),
      SaveDeviceConfig: jasmine.createSpy().and.resolveTo('Success'),
      SwitchDeviceStore: jasmine.createSpy().and.resolveTo('Success'),
    };
    spyOn<any>(service, 'wailsApp').and.returnValue(app);
  });

  afterEach(() => keys.forEach((key, i) => saved[i] === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved[i]!)));

  it('preserves the setup tenant across a fresh frontend session', async () => {
    localStorage.setItem('last_cloned_tenant', 'cloned-tenant');
    localStorage.setItem('tenantId', 'cloned-tenant');
    const saveRes = await service.save();
    expect(saveRes.ok).toBeTrue();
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

  it('returns ok=false when SaveDeviceConfig returns a Wails Error string', async () => {
    localStorage.setItem('store_id', '133');
    localStorage.setItem('terminal_id', '6');
    app.SaveDeviceConfig.and.resolveTo('Error: terminal 6 does not belong to store 133');

    const res = await service.save();
    expect(res.ok).toBeFalse();
    expect(res.error).toBe('terminal 6 does not belong to store 133');
    expect(res.raw).toBe('Error: terminal 6 does not belong to store 133');
  });

  it('clears transient session keys while preserving or clearing binding keys as requested', () => {
    localStorage.setItem('token', 'jwt-123');
    localStorage.setItem('cashier_id', '4');
    localStorage.setItem('cashier_mode', 'true');
    localStorage.setItem('store_id', '1');
    localStorage.setItem('terminal_id', '6');

    service.clearSessionAndTransientState({ clearBinding: false });
    expect(localStorage.getItem('token')).toBeNull();
    expect(localStorage.getItem('cashier_id')).toBeNull();
    expect(localStorage.getItem('cashier_mode')).toBeNull();
    expect(localStorage.getItem('store_id')).toBe('1');
    expect(localStorage.getItem('terminal_id')).toBe('6');

    service.clearSessionAndTransientState({ clearBinding: true });
    expect(localStorage.getItem('store_id')).toBeNull();
    expect(localStorage.getItem('terminal_id')).toBeNull();
  });

  it('blocks switchStoreAndRebind without mutating localStorage when backend returns an error', async () => {
    localStorage.setItem('store_id', '1');
    localStorage.setItem('terminal_id', '6');
    app.SwitchDeviceStore.and.resolveTo('Error: cannot switch store while 2 unsynced outbox items remain');

    const res = await service.switchStoreAndRebind({ store_id: '133', terminal_id: '12' });
    expect(res.ok).toBeFalse();
    expect(res.error).toBe('cannot switch store while 2 unsynced outbox items remain');
    expect(localStorage.getItem('store_id')).toBe('1');
    expect(localStorage.getItem('terminal_id')).toBe('6');
  });

  it('updates localStorage on switchStoreAndRebind only after backend success', async () => {
    localStorage.setItem('store_id', '1');
    localStorage.setItem('terminal_id', '6');
    localStorage.setItem('token', 'stale-jwt');
    app.SwitchDeviceStore.and.resolveTo('Success');

    const res = await service.switchStoreAndRebind({ store_id: '133', terminal_id: '12' });
    expect(res.ok).toBeTrue();
    expect(localStorage.getItem('store_id')).toBe('133');
    expect(localStorage.getItem('terminal_id')).toBe('12');
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('removes stale BINDING_KEYS from localStorage and clears storeService when absent from loaded device_config.json', async () => {
    localStorage.setItem('store_id', '99');
    localStorage.setItem('terminal_id', '42');
    localStorage.setItem('pos_terminal_id', '42');
    localStorage.setItem('terminal_code', 'TERM-99');
    localStorage.setItem('terminal_name', 'Stale Register');
    localStorage.setItem('store_data', JSON.stringify({ id: 99, name: 'Stale Store' }));

    app.LoadDeviceConfig.and.resolveTo(JSON.stringify({ last_cloned_tenant: 'cloned-tenant' }));
    await service.restore();

    expect(localStorage.getItem('store_id')).toBeNull();
    expect(localStorage.getItem('terminal_id')).toBeNull();
    expect(localStorage.getItem('pos_terminal_id')).toBeNull();
    expect(localStorage.getItem('terminal_code')).toBeNull();
    expect(localStorage.getItem('terminal_name')).toBeNull();
    expect(localStorage.getItem('store_data')).toBeNull();
    expect((service as any).storeService.clearStoreData).toHaveBeenCalled();
  });

  it('cancels pending debounced save before invoking SwitchDeviceStore in switchStoreAndRebind', async () => {
    localStorage.setItem('store_id', '1');
    localStorage.setItem('terminal_id', '6');

    const pendingSavePromise = service.save();
    const switchRes = await service.switchStoreAndRebind({ store_id: '133', terminal_id: '12' });
    const saveRes = await pendingSavePromise;

    expect(switchRes.ok).toBeTrue();
    expect(saveRes.ok).toBeTrue();
    expect(app.SaveDeviceConfig).not.toHaveBeenCalled();
    expect(app.SwitchDeviceStore).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('store_id')).toBe('133');
    expect(localStorage.getItem('terminal_id')).toBe('12');
  });
});
