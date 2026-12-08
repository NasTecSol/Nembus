import { Injectable } from '@angular/core';

const SETUP_BASE = 'http://127.0.0.1:5050/api/v1/setup';

export interface BiometricDriverStatus {
  installed: boolean;
  driver_name?: string;
  inf_path?: string;
  is_admin?: boolean;
  runtime_dir?: string;
  dlls_available?: boolean;
  message?: string;
  needs_driver_repair?: boolean;
  wbf_reader_detected?: boolean;
  primary_reader_stack?: string;
  sdk_device_count?: number;
  reader_ready?: boolean;
  winbio_native_mode?: boolean;
}

export interface BiometricSetupStatus {
  success?: boolean;
  driver?: BiometricDriverStatus;
  device?: {
    connected?: boolean;
    model?: string;
    serial_number?: string;
    device_id?: string;
    error?: string;
  };
  diagnostics?: {
    runtime_dir?: string;
    capture_library_ok?: boolean;
    engine_library_ok?: boolean;
    device_count?: number;
    query_error?: string;
  };
}

@Injectable({ providedIn: 'root' })
export class BiometricSetupService {
  async fetchStatus(): Promise<BiometricSetupStatus> {
    try {
      const res = await fetch(`${SETUP_BASE}/status`, { method: 'GET' });
      if (!res.ok) {
        return {
          success: false,
          driver: {
            installed: false,
            message: `Setup API returned HTTP ${res.status}. Ensure the POS app is running.`,
          },
        };
      }
      return (await res.json()) as BiometricSetupStatus;
    } catch {
      return {
        success: false,
        driver: {
          installed: false,
          message:
            'Local biometric bridge unavailable (127.0.0.1:5050). Restart the POS client or close the Nembus Biometric Agent on this machine.',
        },
      };
    }
  }

  async installDrivers(): Promise<{ success: boolean; message: string }> {
    try {
      const res = await fetch(`${SETUP_BASE}/install-drivers`, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          message: body?.error || body?.message || `Driver install request failed (HTTP ${res.status})`,
        };
      }
      return {
        success: body?.success !== false,
        message:
          body?.message ||
          'Driver installation started. Approve the Windows UAC prompt if shown, then unplug and replug the USB reader.',
      };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Driver install request failed';
      return { success: false, message: msg };
    }
  }

  isReaderOperational(status: BiometricSetupStatus | null | undefined): boolean {
    if (!status) return false;
    const driverReady = status.driver?.reader_ready === true || (status.diagnostics?.device_count ?? 0) > 0;
    const deviceConnected = status.device?.connected === true;
    return !!(driverReady && deviceConnected && status.driver?.dlls_available !== false);
  }

  needsDriverRepair(status: BiometricSetupStatus | null | undefined): boolean {
    return status?.driver?.needs_driver_repair === true;
  }
}
