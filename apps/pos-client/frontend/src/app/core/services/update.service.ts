import { Injectable, signal, inject } from '@angular/core';
import { DeviceConfigService } from './device-config.service';

export interface UpdateInfo {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseNotes: string;
  downloadUrl: string;
  releaseId?: number;
  fileName?: string;
  fileSizeBytes?: number;
  checksumSha256: string;
  isMandatory: boolean;
  minSupportedVersion?: string;
}

@Injectable({
  providedIn: 'root'
})
export class UpdateService {
  private readonly deviceConfig = inject(DeviceConfigService);

  public currentVersion = signal<string>('v1.0.0');
  public updateInfo = signal<UpdateInfo | null>(null);
  public isChecking = signal<boolean>(false);
  public isUpdating = signal<boolean>(false);
  public updateError = signal<string | null>(null);

  constructor() {
    this.initVersionAndCheck();
  }

  private async initVersionAndCheck(): Promise<void> {
    await this.fetchCurrentVersion();
  }

  private async getWailsApp(): Promise<any> {
    for (let i = 0; i < 5; i++) {
      const app = (window as any)?.go?.main?.App;
      if (app) return app;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    return (window as any)?.go?.main?.App;
  }

  public async fetchCurrentVersion(): Promise<string> {
    try {
      const wailsApp = await this.getWailsApp();
      if (wailsApp && typeof wailsApp.GetAppVersion === 'function') {
        const ver = await wailsApp.GetAppVersion();
        if (ver) {
          this.currentVersion.set(ver);
          return ver;
        }
      }
    } catch (e) {
      console.warn('Failed to fetch app version from Wails:', e);
    }
    return this.currentVersion();
  }

  public async checkForUpdates(): Promise<UpdateInfo | null> {
    this.isChecking.set(true);
    this.updateError.set(null);

    try {
      const wailsApp = await this.getWailsApp();
      if (wailsApp && typeof wailsApp.CheckForUpdates === 'function') {
        const info: UpdateInfo = await wailsApp.CheckForUpdates();
        this.updateInfo.set(info);
        if (info && info.currentVersion) {
          this.currentVersion.set(info.currentVersion);
        }
        return info;
      } else {
        console.log('Wails desktop environment not detected, skipping update check.');
      }
    } catch (err: any) {
      console.error('Error checking for updates:', err);
      this.updateError.set(err?.message || 'Failed to check for updates');
    } finally {
      this.isChecking.set(false);
    }
    return null;
  }

  public async applyUpdate(): Promise<void> {
    const info = this.updateInfo();
    if (!info || !info.hasUpdate) return;

    this.isUpdating.set(true);
    this.updateError.set(null);

    try {
      const wailsApp = await this.getWailsApp();
      if (wailsApp && typeof wailsApp.ApplyUpdate === 'function') {
        await this.deviceConfig.save();
        if (typeof wailsApp.PrepareForUpdate === 'function') {
          await wailsApp.PrepareForUpdate();
        }
        await wailsApp.ApplyUpdate(info.downloadUrl, info.checksumSha256 || '');
      } else {
        throw new Error('Update mechanism is only available in the desktop POS application.');
      }
    } catch (err: any) {
      console.error('Error applying update:', err);
      this.updateError.set(err?.message || 'Failed to apply update');
      this.isUpdating.set(false);
    }
  }
}
