import { Injectable, Optional } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { StoreService } from './store.service';
import { MobileEngineService } from './mobile-engine.service';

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
  terminal_code?: string;
  terminal_name?: string;
  cashier_id?: string;
  cashier_mode?: string;
  printer_settings?: string; // JSON string  e.g. '{"mode":"usb","printer_name":"POS-Receipt"}'
  geidea_settings?: string;  // JSON string  e.g. '{"mode":"network","ip":"192.168.1.50","port":"80"}'
  biometric_settings?: string; // JSON e.g. '{"enabled":true}'
  zatca_settings?: string;   // JSON string containing this device's ZATCA credentials and status
  app_language?: string;
  pos_m2m_token?: string;
  pos_m2m_tenant_id?: string;
  local_device_id?: string;
  local_mac_address?: string;
}

@Injectable({ providedIn: 'root' })
export class DeviceConfigService {
  constructor(
    private storeService: StoreService,
    @Optional() private http?: HttpClient,
    @Optional() private mobileEngine?: MobileEngineService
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
      if (config.store_data) {
        try {
          const storeData = JSON.parse(config.store_data);
          // setStoreData already persists to localStorage — avoid double-write
          // by first removing the key so it doesn't conflict.
          this.storeService.setStoreData(storeData);
        } catch {
          console.warn('DeviceConfigService: failed to parse stored store_data');
        }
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
   * Call this after a successful cashier login.
   */
  async save(): Promise<void> {
    try {
      const wailsApp = this.wailsApp();
      if (!wailsApp) {
        await this.syncMobileDeviceConfig();
        return;
      }

      const config: DeviceConfig = {};
      for (const key of DEVICE_KEYS) {
        const v = localStorage.getItem(key);
        if (v !== null) (config as any)[key] = v;
      }

      const result: string = await wailsApp.SaveDeviceConfig(JSON.stringify(config));
      console.log('💾 DeviceConfigService: config saved:', result);
    } catch (err) {
      console.warn('⚠️ DeviceConfigService: save failed (non-fatal):', err);
    }
  }

  // ── private helpers ───────────────────────────────────────────────────────

  private async syncMobileDeviceConfig(): Promise<void> {
    if (!this.http || !this.mobileEngine?.isNativeRuntime()) {
      return;
    }
    const config: DeviceConfig = {};
    for (const key of DEVICE_KEYS) {
      const v = localStorage.getItem(key);
      if (v !== null && v !== '') {
        (config as any)[key] = v;
      }
    }
    if (!config.store_id && !config.last_cloned_tenant && !config.tenantId) {
      return;
    }
    try {
      await firstValueFrom(this.http.post('/api/mobile/device-config', config));
    } catch (err) {
      console.warn('⚠️ DeviceConfigService: mobile device-config sync failed (non-fatal):', err);
    }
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
