// src/app/core/biometrics/fingerprint.service.ts
import { Injectable } from '@angular/core';

declare global { interface Window { Fingerprint?: any; WebSdk?: any; } }
type SamplesAcquiredEvt = { samples: string; deviceUid: string; sampleFormat: number };
type ErrorOccurredEvt   = { deviceUid: string; error: number };

@Injectable({ providedIn: 'root' })
export class FingerprintService {
  private api: any | null = null;
  private inProgress = false;

  private get FP() { return (window as any).Fingerprint; }

  private get reader(): any {
    if (!this.api) {
      const WebApi = this.FP?.WebApi;
      if (!WebApi) throw new Error('DigitalPersona Web SDK not loaded (Fingerprint.WebApi missing).');
      this.api = new WebApi();
    }
    return this.api;
  }
  private get SF(): any {
    const SF = this.FP?.SampleFormat;
    if (!SF) throw new Error('DigitalPersona Web SDK not loaded (Fingerprint.SampleFormat missing).');
    return SF;
  }

  async isAvailable(): Promise<boolean> {
    try { const ids: string[] = await this.reader.enumerateDevices(); return !!ids?.length; }
    catch { return false; }
  }

  async getDevices(): Promise<{ id: string; name?: string }[]> {
    const ids: string[] = await this.reader.enumerateDevices();
    const out: { id: string; name?: string }[] = [];
    for (const id of ids ?? []) {
      try { const info = await this.reader.getDeviceInfo(id); out.push({ id, name: info?.DeviceID ?? id }); }
      catch { out.push({ id }); }
    }
    return out;
  }

  captureFmdOnce(timeoutMs = 15000): Promise<{ fmdB64: string; deviceUid: string }> {
    if (this.inProgress) return Promise.reject(new Error('A scan is already in progress.'));
    this.inProgress = true;

    return new Promise(async (resolve, reject) => {
      let timeout: any; let deviceUid: string | undefined;

      const onSamples = async (evt: SamplesAcquiredEvt) => {
        try {
          if (!evt?.samples) throw new Error('No fingerprint sample returned.');
          resolve({ fmdB64: evt.samples, deviceUid: evt.deviceUid });
        } catch (e) { reject(e); } finally { await cleanup(); }
      };
      const onError = async (evt: ErrorOccurredEvt) => {
        try { reject(new Error(`Capture error: ${evt?.error ?? 'unknown'}`)); } finally { await cleanup(); }
      };
      const attach = () => { this.reader.on('SamplesAcquired', onSamples); this.reader.on('ErrorOccurred', onError); };
      const detach = () => { this.reader.off('SamplesAcquired', onSamples); this.reader.off('ErrorOccurred', onError); };
      const cleanup = async () => { clearTimeout(timeout); try { detach(); } catch {} try { await this.reader.stopAcquisition(deviceUid); } catch {} this.inProgress = false; };

      try {
        const ids: string[] = await this.reader.enumerateDevices();
        if (!ids?.length) throw new Error('DigitalPersona Agent not available or no reader connected.');
        deviceUid = ids[0];

        attach();
        await this.reader.startAcquisition(this.SF.Intermediate, deviceUid);

        timeout = setTimeout(async () => { await cleanup(); reject(new Error('Capture timed out.')); }, timeoutMs);
      } catch (e: any) {
        await cleanup(); reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }
}
