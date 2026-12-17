import { Inject, Injectable, InjectionToken, Optional } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { StoreService } from './store.service';
import { CurrencyService } from './currency.service';

export interface MobileEngineRuntimeDetector {
  isNativeRuntime(): boolean;
}

export const MOBILE_ENGINE_RUNTIME = new InjectionToken<MobileEngineRuntimeDetector>(
  'MOBILE_ENGINE_RUNTIME',
);

/** Keys that belong to device-level setup (not per-session auth). */
const DEVICE_KEYS = [
  'last_cloned_tenant',
  'tenantId',
  'store_id',
  'store_data',
  'terminal_id',
  'terminal_code',
  'terminal_name',
  'cashier_id',
  'cashier_mode',
  'printer_settings',
  'geidea_settings',
  'biometric_settings',
  'zatca_settings',
  'app_language',
  'currency_code',
  'pos_m2m_token',
  'pos_m2m_tenant_id',
  'local_device_id',
  'local_mac_address',
] as const;

export interface DeviceConfig {
  last_cloned_tenant?: string;
  tenantId?: string;
  store_id?: string;
  store_data?: string;       // JSON string of the full store object
  terminal_id?: string;
  pos_terminal_id?: string;
  terminal_code?: string;
  terminal_name?: string;
  cashier_id?: string;
  cashier_mode?: string;
  printer_settings?: string; // JSON string  e.g. '{"mode":"usb","printer_name":"POS-Receipt"}'
  geidea_settings?: string;  // JSON string  e.g. '{"mode":"network","ip":"192.168.1.50","port":"80"}'
  biometric_settings?: string; // JSON e.g. '{"enabled":true}'
  zatca_settings?: string;   // JSON string containing this device's ZATCA credentials and status
  app_language?: string;
  currency_code?: string;
  pos_m2m_token?: string;
  pos_m2m_tenant_id?: string;
  local_device_id?: string;
  local_mac_address?: string;
}

export interface DeviceConfigSaveResult {
  ok: boolean;
  error?: string;
  raw?: string;
}

const SESSION_TRANSIENT_KEYS = [
  'token',
  'decoded',
  'cashier_id',
  'cashier_mode',
  'cashier_session',
  'organization_id',
  'UI-navigations',
] as const;

const BINDING_KEYS = [
  'pos_terminal_id',
  'terminal_id',
  'terminal_code',
  'terminal_name',
  'store_id',
  'store_data',
] as const;

@Injectable({ providedIn: 'root' })
export class DeviceConfigService {
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private saveWaiters: Array<{ resolve: (result: DeviceConfigSaveResult) => void; reject: (error: unknown) => void }> = [];
  private saveInProgress: Promise<DeviceConfigSaveResult> | null = null;

  constructor(
    private storeService: StoreService,
    @Optional() private http?: HttpClient,
    @Optional() @Inject(MOBILE_ENGINE_RUNTIME) private mobileEngine?: MobileEngineRuntimeDetector,
    @Optional() private currencyService?: CurrencyService
  ) {}

  /**
   * Called once at application boot (AppComponent.ngOnInit).
   * Reads device_config.json from disk via the Wails binding and
   * re-hydrates all relevant localStorage keys + reactive StoreService state.
   *
   * Safe to call in a browser environment — gracefully no-ops when the
   * Wails binding is not present.
   */
  async restore(): Promise<void> {
    try {
      const wailsApp = this.wailsApp();
      if (!wailsApp) {
        // Mobile POS: push any existing localStorage device setup to the local
        // PGlite engine so local_device_config and background gRPC sync start immediately.
        await this.syncMobileDeviceConfig();
        return;
      }

      const raw: string = await wailsApp.LoadDeviceConfig();
      if (!raw) {
        console.log('📱 DeviceConfigService: no saved config found (first run)');
        return;
      }

      const config: DeviceConfig = JSON.parse(raw);
      console.log('📱 DeviceConfigService: restoring device config from disk', config);

      // Restore plain localStorage keys
      for (const key of DEVICE_KEYS) {
        const value = config[key];
        if (value !== undefined && value !== null && value !== '') {
          localStorage.setItem(key, value);
        }
      }
      this.currencyService?.refreshFromStorage();

      // Explicitly prune any binding keys that are absent or empty in the loaded JSON
      // so stale WebView2 localStorage bindings cannot resurrect on reboot.
      for (const key of BINDING_KEYS) {
        const value = config[key];
        if (value === undefined || value === null || String(value).trim() === '') {
          localStorage.removeItem(key);
        }
      }

      // Keep both legacy tenant keys consistent before making unauthenticated login requests.
      const tenantId = config.last_cloned_tenant || config.tenantId ||
        localStorage.getItem('last_cloned_tenant') || localStorage.getItem('tenantId') ||
        localStorage.getItem('pos_m2m_tenant_id');
      if (tenantId) {
        localStorage.setItem('last_cloned_tenant', tenantId);
        localStorage.setItem('tenantId', tenantId);
      }

      // Also restore the reactive StoreService state so the rest of the
      // app can subscribe to storeData$ / paymentOptions$ normally.
      if (config.store_data && String(config.store_data).trim() !== '') {
        try {
          const storeData = JSON.parse(config.store_data);
          // setStoreData already persists to localStorage — avoid double-write
          // by first removing the key so it doesn't conflict.
          this.storeService.setStoreData(storeData);
        } catch {
          console.warn('DeviceConfigService: failed to parse stored store_data');
        }
      } else {
        this.storeService?.clearStoreData?.();
      }

      // Re-configure local Geidea payment terminal if settings exist and enabled
      if (config.geidea_settings) {
        try {
          const geideaCfg = JSON.parse(config.geidea_settings);
          if (geideaCfg.enabled === false) {
            console.log('DeviceConfigService: Geidea disabled — skipping hardware configure');
            if (typeof wailsApp.GeideaConfigure === 'function') {
              await wailsApp.GeideaConfigure({ enabled: false, mode: 'network' });
            }
          } else if (typeof wailsApp.GeideaConfigure === 'function') {
            await wailsApp.GeideaConfigure(geideaCfg);
            console.log('✅ DeviceConfigService: Geidea terminal configured from disk');
          }
        } catch (e) {
          console.warn('DeviceConfigService: failed to configure Geidea from disk:', e);
        }
      }

      console.log('✅ DeviceConfigService: device config restored successfully');
    } catch (err) {
      console.warn('⚠️ DeviceConfigService: restore failed (non-fatal):', err);
    }
  }

  /**
   * Saves a snapshot of the device setup keys to disk.
   * Call this after a successful cashier login or setup step and inspect `result.ok`.
   */
  save(): Promise<DeviceConfigSaveResult> {
    return new Promise<DeviceConfigSaveResult>((resolve, reject) => {
      this.saveWaiters.push({ resolve, reject });
      if (this.saveTimer) clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => {
        this.saveTimer = null;
        void this.flushSave();
      }, 75);
    });
  }

  /**
   * Clears stale auth/session keys from localStorage and sessionStorage.
   * When `clearBinding` is true, also clears store and terminal binding keys.
   */
  clearSessionAndTransientState(options?: { clearBinding?: boolean }): void {
    for (const key of SESSION_TRANSIENT_KEYS) {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    }
    if (options?.clearBinding) {
      for (const key of BINDING_KEYS) {
        localStorage.removeItem(key);
        sessionStorage.removeItem(key);
      }
      this.storeService?.clearStoreData?.();
    }
  }

  /**
   * Atomically switches this terminal's bound store and terminal on the backend,
   * only updating localStorage after backend validation and persistence succeed.
   */
  async switchStoreAndRebind(newConfig: Partial<DeviceConfig>): Promise<DeviceConfigSaveResult> {
    try {
      await this.cancelAndDrainPendingSaves();

      const payload: DeviceConfig = {};
      for (const key of DEVICE_KEYS) {
        const v = localStorage.getItem(key);
        if (v !== null) (payload as any)[key] = v;
      }
      for (const [key, value] of Object.entries(newConfig)) {
        if (value === undefined || value === null || value === '') {
          delete (payload as any)[key];
        } else {
          (payload as any)[key] = String(value);
        }
      }
      if (newConfig.pos_terminal_id && !payload.terminal_id) {
        payload.terminal_id = String(newConfig.pos_terminal_id);
      }

      const wailsApp = this.wailsApp();
      if (wailsApp) {
        const fn = typeof wailsApp.SwitchDeviceStore === 'function'
          ? wailsApp.SwitchDeviceStore.bind(wailsApp)
          : wailsApp.SaveDeviceConfig.bind(wailsApp);
        const result: string = await fn(JSON.stringify(payload));
        const parsed = this.parseWailsSaveResult(result);
        if (!parsed.ok) {
          console.warn('⚠️ DeviceConfigService: switchStoreAndRebind failed:', parsed.error);
          return parsed;
        }
      } else if (this.http && this.mobileEngine?.isNativeRuntime()) {
        try {
          await firstValueFrom(this.http.post('/api/mobile/device-config/switch-store', payload));
        } catch (err: any) {
          return this.parseHttpSaveError(err, 'Failed to switch store and re-bind terminal');
        }
      }

      // Only mutate localStorage after backend commit succeeds
      this.clearSessionAndTransientState({ clearBinding: false });
      for (const [key, value] of Object.entries(newConfig)) {
        if (value === undefined || value === null || value === '') {
          localStorage.removeItem(key);
        } else {
          localStorage.setItem(key, String(value));
        }
      }
      if (newConfig.terminal_id !== undefined && newConfig.terminal_id !== null && newConfig.terminal_id !== '') {
        localStorage.setItem('terminal_id', String(newConfig.terminal_id));
      } else if (newConfig.pos_terminal_id !== undefined && newConfig.pos_terminal_id !== null && newConfig.pos_terminal_id !== '') {
        localStorage.setItem('terminal_id', String(newConfig.pos_terminal_id));
      }
      if (newConfig.store_data) {
        try {
          this.storeService?.setStoreData?.(JSON.parse(newConfig.store_data));
        } catch {
          console.warn('DeviceConfigService: failed to parse store_data during store switch');
        }
      }
      return { ok: true };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      console.warn('⚠️ DeviceConfigService: switchStoreAndRebind exception:', err);
      return { ok: false, error };
    }
  }

  // ── private helpers ───────────────────────────────────────────────────────

  private async cancelAndDrainPendingSaves(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.saveWaiters.length) {
      const waiters = this.saveWaiters.splice(0);
      waiters.forEach(waiter => waiter.resolve({ ok: true }));
    }
    if (this.saveInProgress) {
      try {
        await this.saveInProgress;
      } catch {
        // Earlier save error is handled by its own waiters; proceed with atomic store switch.
      }
    }
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.saveWaiters.length) {
      const waiters = this.saveWaiters.splice(0);
      waiters.forEach(waiter => waiter.resolve({ ok: true }));
    }
  }

  private async flushSave(): Promise<void> {
    if (this.saveInProgress) {
      await this.saveInProgress;
      if (this.saveWaiters.length) return this.flushSave();
      return;
    }
    const waiters = this.saveWaiters.splice(0);
    this.saveInProgress = this.persistCurrentConfig();
    try {
      const result = await this.saveInProgress;
      waiters.forEach(waiter => waiter.resolve(result));
    } catch (error) {
      waiters.forEach(waiter => waiter.reject(error));
    } finally {
      this.saveInProgress = null;
      if (this.saveWaiters.length && !this.saveTimer) void this.flushSave();
    }
  }

  private async persistCurrentConfig(): Promise<DeviceConfigSaveResult> {
    try {
      const wailsApp = this.wailsApp();
      if (!wailsApp) {
        return await this.syncMobileDeviceConfig();
      }

      const config: DeviceConfig = {};
      for (const key of DEVICE_KEYS) {
        const v = localStorage.getItem(key);
        if (v !== null) (config as any)[key] = v;
      }

      const result: string = await wailsApp.SaveDeviceConfig(JSON.stringify(config));
      const parsed = this.parseWailsSaveResult(result);
      if (!parsed.ok) {
        console.warn('⚠️ DeviceConfigService: SaveDeviceConfig returned error:', parsed.error);
        return parsed;
      }
      console.log('💾 DeviceConfigService: config saved:', result);
      return parsed;
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      console.warn('⚠️ DeviceConfigService: save failed:', err);
      return { ok: false, error };
    }
  }

  private async syncMobileDeviceConfig(): Promise<DeviceConfigSaveResult> {
    if (!this.http || !this.mobileEngine?.isNativeRuntime()) {
      return { ok: true };
    }
    const config: DeviceConfig = {};
    for (const key of DEVICE_KEYS) {
      const v = localStorage.getItem(key);
      if (v !== null && v !== '') {
        (config as any)[key] = v;
      }
    }
    if (!config.store_id && !config.last_cloned_tenant && !config.tenantId) {
      return { ok: true };
    }
    try {
      await firstValueFrom(this.http.post('/api/mobile/device-config', config));
      return { ok: true };
    } catch (err: any) {
      const parsed = this.parseHttpSaveError(err, 'Failed to save mobile device configuration');
      console.warn('⚠️ DeviceConfigService: mobile device-config sync failed:', parsed.error);
      return parsed;
    }
  }

  private parseWailsSaveResult(result: unknown): DeviceConfigSaveResult {
    if (typeof result === 'string' && result.trim().startsWith('Error:')) {
      return {
        ok: false,
        error: result.trim().replace(/^Error:\s*/i, ''),
        raw: result,
      };
    }
    return { ok: true, raw: typeof result === 'string' ? result : undefined };
  }

  private parseHttpSaveError(err: any, fallback: string): DeviceConfigSaveResult {
    const body = err?.error;
    const raw = typeof body === 'string' ? body : undefined;
    const detail =
      typeof body === 'string' && body.trim()
        ? body.trim()
        : body?.error || body?.message || err?.message || fallback;
    return {
      ok: false,
      error: String(detail).replace(/^Error:\s*/i, ''),
      raw,
    };
  }

  private wailsApp(): any | null {
    try {
      const w = window as any;
      return w?.go?.main?.App ?? null;
    } catch {
      return null;
    }
  }
}
