import { TestBed } from '@angular/core/testing';
import { APP_CAPABILITIES, createAppCapabilities } from '../config/app-capabilities';
import {
  MobileEngineService,
  NembusEnginePluginInterface,
} from './mobile-engine.service';

describe('MobileEngineService', () => {
  const originalCapacitor = (window as any).Capacitor;

  beforeEach(() => {
    delete (window as any).Capacitor;
    sessionStorage.clear();
  });

  afterEach(() => {
    if (originalCapacitor !== undefined) {
      (window as any).Capacitor = originalCapacitor;
    } else {
      delete (window as any).Capacitor;
    }
    sessionStorage.clear();
  });

  it('initializes in browser dev fallback mode and uses sessionStorage for JWT', async () => {
    TestBed.configureTestingModule({
      providers: [
        MobileEngineService,
        { provide: APP_CAPABILITIES, useValue: createAppCapabilities('mobile') },
      ],
    });

    const service = TestBed.inject(MobileEngineService);
    await service.initialize();

    expect(service.isReady()).toBeTrue();
    expect(service.isNativeRuntime()).toBeFalse();
    expect(service.localToken()).toBe('');

    await service.setJwt('browser-dev-jwt');
    expect(await service.getJwt()).toBe('browser-dev-jwt');
    expect(service.getCachedJwt()).toBe('browser-dev-jwt');
    expect(sessionStorage.getItem('nembus_mobile_jwt')).toBe('browser-dev-jwt');

    await service.clearJwt();
    expect(await service.getJwt()).toBeNull();
    expect(service.getCachedJwt()).toBeNull();
    expect(sessionStorage.getItem('nembus_mobile_jwt')).toBeNull();
  });

  it('starts the native Capacitor NembusEngine plugin and delegates JWT storage to Keychain/Keystore', async () => {
    const secureStore = new Map<string, string>();
    const pluginSpy: jasmine.SpyObj<NembusEnginePluginInterface> = jasmine.createSpyObj(
      'NembusEngine',
      ['start', 'stop', 'getStatus', 'setSecureItem', 'getSecureItem', 'removeSecureItem']
    );

    pluginSpy.getStatus.and.resolveTo({
      running: false,
      port: 0,
      localToken: '',
    });
    pluginSpy.start.and.resolveTo({
      running: true,
      port: 49210,
      baseUrl: 'http://127.0.0.1:49210',
      localToken: 'native-secret-token-hex',
    });
    pluginSpy.setSecureItem.and.callFake(async ({ key, value }) => {
      secureStore.set(key, value);
    });
    pluginSpy.getSecureItem.and.callFake(async ({ key }) => ({
      value: secureStore.get(key) ?? null,
    }));
    pluginSpy.removeSecureItem.and.callFake(async ({ key }) => {
      secureStore.delete(key);
    });

    (window as any).Capacitor = {
      isNativePlatform: () => true,
      Plugins: {
        NembusEngine: pluginSpy,
      },
    };

    TestBed.configureTestingModule({
      providers: [
        MobileEngineService,
        { provide: APP_CAPABILITIES, useValue: createAppCapabilities('mobile') },
      ],
    });

    const service = TestBed.inject(MobileEngineService);
    await service.initialize();

    expect(pluginSpy.getStatus).toHaveBeenCalledTimes(1);
    expect(pluginSpy.start).toHaveBeenCalledTimes(1);
    expect(service.isNativeRuntime()).toBeTrue();
    expect(service.isReady()).toBeTrue();
    expect(service.port()).toBe(49210);
    expect(service.baseUrl()).toBe('http://127.0.0.1:49210');
    expect(service.localToken()).toBe('native-secret-token-hex');

    await service.setJwt('native-jwt-123');
    expect(pluginSpy.setSecureItem).toHaveBeenCalledWith({
      key: 'nembus_mobile_jwt',
      value: 'native-jwt-123',
    });
    expect(await service.getJwt()).toBe('native-jwt-123');

    await service.clearJwt();
    expect(pluginSpy.removeSecureItem).toHaveBeenCalledWith({ key: 'nembus_mobile_jwt' });
    expect(await service.getJwt()).toBeNull();
  });

  it('restarts the native engine when ensureHealthy detects an unreachable /health endpoint', async () => {
    const pluginSpy: jasmine.SpyObj<NembusEnginePluginInterface> = jasmine.createSpyObj(
      'NembusEngine',
      ['start', 'stop', 'getStatus', 'setSecureItem', 'getSecureItem', 'removeSecureItem']
    );

    pluginSpy.getStatus.and.resolveTo({
      running: true,
      port: 49211,
      baseUrl: 'http://127.0.0.1:49211',
      localToken: 'token-initial',
    });
    pluginSpy.start.and.resolveTo({
      running: true,
      port: 49212,
      baseUrl: 'http://127.0.0.1:49212',
      localToken: 'token-restarted',
    });
    pluginSpy.getSecureItem.and.resolveTo({ value: null });

    (window as any).Capacitor = {
      isNativePlatform: () => true,
      Plugins: {
        NembusEngine: pluginSpy,
      },
    };

    const fetchSpy = spyOn(window, 'fetch').and.returnValues(
      Promise.reject(new Error('Connection refused')),
      Promise.resolve(new Response(JSON.stringify({ status: 'ok' }), { status: 200 }))
    );

    TestBed.configureTestingModule({
      providers: [
        MobileEngineService,
        { provide: APP_CAPABILITIES, useValue: createAppCapabilities('mobile') },
      ],
    });

    const service = TestBed.inject(MobileEngineService);
    await service.initialize();

    const healthy = await service.ensureHealthy();

    expect(healthy).toBeTrue();
    expect(pluginSpy.stop).toHaveBeenCalledTimes(1);
    expect(pluginSpy.start).toHaveBeenCalledTimes(1);
    expect(pluginSpy.start).toHaveBeenCalledWith(jasmine.objectContaining({ forceRestart: true }));
    expect(service.port()).toBe(49212);
    expect(service.baseUrl()).toBe('http://127.0.0.1:49212');
    expect(service.localToken()).toBe('token-restarted');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.calls.argsFor(0)[0]).toBe('http://127.0.0.1:49211/health');
    expect(fetchSpy.calls.argsFor(1)[0]).toBe('http://127.0.0.1:49212/health');
  });

  it('deduplicates concurrent initialize() calls, handles engineRestarted events, and guards setJwt on storage failure', async () => {
    let restartedCallback: ((status: any) => void) | undefined;
    const removeSpy = jasmine.createSpy('remove').and.resolveTo();

    const pluginSpy: jasmine.SpyObj<Required<NembusEnginePluginInterface>> = jasmine.createSpyObj(
      'NembusEngine',
      ['start', 'stop', 'getStatus', 'setSecureItem', 'getSecureItem', 'removeSecureItem', 'addListener']
    );

    pluginSpy.addListener.and.callFake(async (_eventName, cb) => {
      restartedCallback = cb;
      return { remove: removeSpy };
    });
    pluginSpy.getStatus.and.resolveTo({
      running: true,
      port: 49300,
      baseUrl: 'http://127.0.0.1:49300',
      localToken: 'token-initial',
    });
    pluginSpy.getSecureItem.and.resolveTo({ value: null });
    pluginSpy.setSecureItem.and.rejectWith(new Error('Keychain locked'));

    (window as any).Capacitor = {
      isNativePlatform: () => true,
      Plugins: {
        NembusEngine: pluginSpy,
      },
    };

    TestBed.configureTestingModule({
      providers: [
        MobileEngineService,
        { provide: APP_CAPABILITIES, useValue: createAppCapabilities('mobile') },
      ],
    });

    const service = TestBed.inject(MobileEngineService);
    await Promise.all([service.initialize(), service.initialize()]);

    expect(pluginSpy.getStatus).toHaveBeenCalledTimes(1);
    expect(pluginSpy.addListener).toHaveBeenCalledTimes(1);

    restartedCallback?.({
      running: true,
      port: 49301,
      baseUrl: 'http://127.0.0.1:49301',
      localToken: 'token-after-resume',
    });
    expect(service.port()).toBe(49301);
    expect(service.baseUrl()).toBe('http://127.0.0.1:49301');
    expect(service.localToken()).toBe('token-after-resume');
    expect(service.isReady()).toBeTrue();

    service.markRequiresOnlineReauth(true);
    let threw = false;
    try {
      await service.setJwt('should-not-cache');
    } catch {
      threw = true;
    }
    expect(threw).toBeTrue();
    expect(service.getCachedJwt()).toBeNull();
    expect(service.requiresOnlineReauth()).toBeTrue();

    service.ngOnDestroy();
    expect(removeSpy).toHaveBeenCalledTimes(1);
  });

  it('updates isOnline signal on browser online/offline events', async () => {
    TestBed.configureTestingModule({
      providers: [
        MobileEngineService,
        { provide: APP_CAPABILITIES, useValue: createAppCapabilities('mobile') },
      ],
    });

    const service = TestBed.inject(MobileEngineService);
    await service.initialize();
    service.markOfflineOnlyNotice('Requires online mode');

    window.dispatchEvent(new Event('offline'));
    expect(service.isOnline()).toBeFalse();

    window.dispatchEvent(new Event('online'));
    expect(service.isOnline()).toBeTrue();
    expect(service.offlineOnlyNotice()).toBeNull();
  });
});
