import { Injectable, OnDestroy } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

const BRIDGE_BASE = 'http://127.0.0.1:5050/api/v1';

export interface BiometricReaderStatus {
  connected: boolean;
  device?: string;
  count?: number;
  error?: string;
  serial_number?: string;
}

export interface BiometricCaptureResult {
  success: boolean;
  fmd_base64?: string;
  image_base64?: string;
  quality_score?: number;
  nfiq_score?: number;
  message?: string;
  reader_serial?: string;
}

export interface BiometricEnrollmentStepResult {
  success: boolean;
  poorQuality?: boolean;
  step?: number;
  requiredSteps?: number;
  needsMoreData?: boolean;
  consolidated_fmd?: string;
  fmd_base64?: string;
  image_base64?: string;
  nfiq_score?: number;
  reader_serial?: string;
  message?: string;
}

export interface BiometricTemplateMeta {
  id: string;
  finger_index: number;
  finger_name?: string;
  quality_score?: number;
  is_active: boolean;
  updated_at?: string;
  reader_serial?: string;
}

export interface FingerOption {
  index: number;
  name: string;
  hand: 'right' | 'left';
}

export const NIST_FINGERS: FingerOption[] = [
  { index: 1, name: 'Right Thumb', hand: 'right' },
  { index: 2, name: 'Right Index', hand: 'right' },
  { index: 3, name: 'Right Middle', hand: 'right' },
  { index: 4, name: 'Right Ring', hand: 'right' },
  { index: 5, name: 'Right Little', hand: 'right' },
  { index: 6, name: 'Left Thumb', hand: 'left' },
  { index: 7, name: 'Left Index', hand: 'left' },
  { index: 8, name: 'Left Middle', hand: 'left' },
  { index: 9, name: 'Left Ring', hand: 'left' },
  { index: 10, name: 'Left Little', hand: 'left' },
];

@Injectable({ providedIn: 'root' })
export class BiometricScannerService implements OnDestroy {
  private apiUrl = environment.baseUrl;
  private captureAbort: AbortController | null = null;

  constructor(private http: HttpClient) {}

  ngOnDestroy(): void {
    void this.cancelCapture();
  }

  getFingerName(fingerIndex: number): string {
    return NIST_FINGERS.find((f) => f.index === fingerIndex)?.name ?? `Finger ${fingerIndex}`;
  }

  nfiqLabel(score?: number): string {
    if (score == null || score < 1) return 'Unknown';
    if (score === 1) return 'Excellent';
    if (score === 2) return 'Very Good';
    if (score === 3) return 'Good';
    if (score === 4) return 'Fair — retry';
    return 'Poor — retry';
  }

  async getReaderStatus(): Promise<BiometricReaderStatus> {
    try {
      const device = await fetch(`${BRIDGE_BASE}/device`, { method: 'GET' });
      const body = await device.json();
      if (body?.connected || body?.success) {
        let serial = body?.serial_number;
        if (!serial) {
          try {
            const info = await fetch(`${BRIDGE_BASE}/device/info`);
            const infoBody = await info.json();
            serial = infoBody?.serial_number;
          } catch {
            /* optional */
          }
        }
        return {
          connected: true,
          device: body?.device ?? body?.devices?.[0]?.name,
          count: body?.count ?? 1,
          serial_number: serial,
        };
      }
      return {
        connected: false,
        error: body?.message || 'DigitalPersona reader not detected on localhost:5050',
      };
    } catch {
      return {
        connected: false,
        error: 'Local biometric bridge unavailable (127.0.0.1:5050). Start POS client or fingerprint_server.',
      };
    }
  }

  async cancelCapture(): Promise<void> {
    this.captureAbort?.abort('capture-canceled');
    this.captureAbort = null;
    try {
      await fetch(`${BRIDGE_BASE}/capture`, { method: 'DELETE' });
    } catch {
      /* ignore */
    }
  }

  private isAbortedFetch(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const e = err as { name?: string; message?: string };
    if (e.name === 'AbortError') return true;
    const msg = (e.message || '').toLowerCase();
    return msg.includes('abort') || msg.includes('aborted');
  }

  private abortMessage(err: unknown, timeoutMs: number): string {
    const reason = (err as { reason?: string })?.reason;
    if (reason === 'capture-canceled') {
      return 'Capture canceled.';
    }
    return `Capture timed out after ${Math.round(timeoutMs / 1000)}s — place your finger flat on the sensor and try again.`;
  }

  async captureScan(timeoutMs = 15000): Promise<BiometricCaptureResult> {
    // Do not DELETE /capture here — that cancels another tab's in-progress scan (enrollment vs login).
    this.captureAbort = new AbortController();
    const clientDeadlineMs = timeoutMs + 15000;
    const timer = setTimeout(
      () => this.captureAbort?.abort('capture-timeout'),
      clientDeadlineMs
    );
    try {
      const res = await fetch(`${BRIDGE_BASE}/capture`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ timeout: timeoutMs }),
        signal: this.captureAbort.signal,
      });
      const raw = await res.json().catch(() => ({}));
      const normalized = this.normalizeCapture(raw, res.ok);
      if (!normalized.success && !normalized.message) {
        normalized.message =
          raw?.message ||
          (res.status === 408
            ? 'Capture timed out — place your finger flat on the sensor and try again.'
            : res.status === 409
              ? 'Reader is in use — stop Windows Biometric Service (WbioSrvc) and close other scanner apps.'
              : `Capture failed (HTTP ${res.status})`);
      }
      return normalized;
    } catch (e: unknown) {
      if (this.isAbortedFetch(e)) {
        return { success: false, message: this.abortMessage(e, timeoutMs) };
      }
      const msg = e instanceof Error ? e.message : 'Capture failed';
      return { success: false, message: msg };
    } finally {
      clearTimeout(timer);
      this.captureAbort = null;
    }
  }

  /** Clears an in-progress hardware capture without aborting a new in-flight browser fetch. */
  private async cancelServerCaptureOnly(): Promise<void> {
    try {
      await fetch(`${BRIDGE_BASE}/capture`, { method: 'DELETE' });
    } catch {
      /* ignore */
    }
  }

  async startEnrollmentSession(): Promise<void> {
    const res = await fetch(`${BRIDGE_BASE}/enrollment/start`, { method: 'POST' });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body?.success === false) {
      throw new Error(body?.message || 'Failed to start fingerprint enrollment session.');
    }
  }

  async cancelEnrollmentSession(): Promise<void> {
    try {
      await fetch(`${BRIDGE_BASE}/enrollment`, { method: 'DELETE' });
    } catch {
      /* ignore */
    }
  }

  /** One enrollment step (call after startEnrollmentSession); retries poor NFIQ locally. */
  async captureEnrollmentStep(timeoutMs = 30000): Promise<BiometricEnrollmentStepResult> {
    this.captureAbort = new AbortController();
    const clientDeadlineMs = timeoutMs + 15000;
    const timer = setTimeout(
      () => this.captureAbort?.abort('capture-timeout'),
      clientDeadlineMs
    );
    try {
      const res = await fetch(`${BRIDGE_BASE}/enrollment/capture-step`, {
        method: 'POST',
        signal: this.captureAbort.signal,
      });
      const raw = await res.json().catch(() => ({}));
      const nfiq = raw?.nfiq_score ?? raw?.quality;
      const bmp = raw?.bmp || raw?.image_base64;
      if (!res.ok && (nfiq >= 4 || raw?.message?.toLowerCase?.().includes('quality'))) {
        return {
          success: false,
          poorQuality: true,
          nfiq_score: typeof nfiq === 'number' ? nfiq : undefined,
          image_base64: bmp,
          message: raw?.message || 'Scan quality too low — clean the sensor and press the finger firmly.',
        };
      }
      if (!res.ok || raw?.success === false) {
        return {
          success: false,
          message: raw?.message || `Enrollment scan failed (HTTP ${res.status})`,
        };
      }
      const consolidated = raw?.consolidated_fmd || raw?.fmd;
      return {
        success: true,
        step: raw?.step,
        requiredSteps: raw?.required_steps ?? 4,
        needsMoreData: raw?.needs_more_data !== false && !consolidated,
        consolidated_fmd: consolidated,
        fmd_base64: consolidated,
        image_base64: bmp,
        nfiq_score: typeof nfiq === 'number' ? nfiq : undefined,
        reader_serial: raw?.reader_serial,
        message: raw?.message,
      };
    } catch (e: unknown) {
      if (this.isAbortedFetch(e)) {
        return { success: false, message: this.abortMessage(e, timeoutMs) };
      }
      const msg = e instanceof Error ? e.message : 'Enrollment scan failed';
      return { success: false, message: msg };
    } finally {
      clearTimeout(timer);
      this.captureAbort = null;
    }
  }

  private normalizeCapture(raw: any, httpOk: boolean): BiometricCaptureResult {
    const data = raw?.data ?? raw;
    const success = !!(httpOk && (data?.success ?? raw?.success) && (data?.fmd_base64 || data?.fmd || raw?.fmd));
    const fmd = data?.fmd_base64 || data?.fmd || raw?.fmd_base64 || raw?.fmd;
    const bmp = data?.image_base64 || data?.bmp || raw?.image_base64 || raw?.bmp;
    const nfiq = data?.nfiq_score ?? data?.quality ?? raw?.nfiq_score ?? raw?.quality;
    return {
      success,
      fmd_base64: fmd,
      image_base64: bmp,
      nfiq_score: typeof nfiq === 'number' ? nfiq : undefined,
      quality_score: typeof nfiq === 'number' ? nfiq : undefined,
      reader_serial: data?.reader_serial || raw?.reader_serial,
      message: raw?.message || data?.message,
    };
  }

  async loginWithBiometric(
    fmdBase64: string,
    userLogin?: string
  ): Promise<{ token: string; user_id?: number; username?: string; organization_id?: number }> {
    const body: Record<string, string> = { fmd_base64: fmdBase64 };
    if (userLogin?.trim()) {
      body['user_login'] = userLogin.trim();
    }
    const res = await firstValueFrom(
      this.http.post<any>(`${this.apiUrl}/api/auth/login/biometric`, body)
    );
    const data = res?.data ?? res;
    const token = data?.token ?? res?.token;
    if (!token) {
      throw new Error(res?.message || 'Biometric login failed');
    }
    return {
      token,
      user_id: data?.user_id,
      username: data?.user_login,
      organization_id: data?.organization_id,
    };
  }

  async authorizeActionWithBiometric(
    fmdBase64: string,
    permissionCode: string,
    cashierId: number,
    supervisorLogin?: string
  ): Promise<any> {
    const token = localStorage.getItem('token') || '';
    const headers = new HttpHeaders({
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    });
    const body: Record<string, unknown> = {
      fmd_base64: fmdBase64,
      permission_code: permissionCode,
      cashier_id: cashierId,
    };
    if (supervisorLogin?.trim()) {
      body['supervisor_login'] = supervisorLogin.trim();
    }
    const res = await firstValueFrom(
      this.http.post<any>(`${this.apiUrl}/api/auth/authorize-action/biometric`, body, { headers })
    );
    return res?.data ?? res;
  }

  async listUserBiometrics(userId: number): Promise<BiometricTemplateMeta[]> {
    const token = localStorage.getItem('token') || '';
    const headers = new HttpHeaders({ Authorization: `Bearer ${token}` });
    const res = await firstValueFrom(
      this.http.get<any>(`${this.apiUrl}/api/users/${userId}/biometrics`, { headers })
    );
    const data = res?.data ?? res;
    return Array.isArray(data) ? (data as BiometricTemplateMeta[]) : [];
  }

  async enrollFinger(
    userId: number,
    fingerIndex: number,
    options: {
      fmdBase64?: string;
      viewFmdsBase64?: string[];
      qualityScore: number;
      readerSerial?: string;
    }
  ): Promise<void> {
    const token = localStorage.getItem('token') || '';
    const headers = new HttpHeaders({
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    });
    const body: Record<string, unknown> = {
      user_id: userId,
      finger_index: fingerIndex,
      quality_score: Math.min(5, Math.max(1, options.qualityScore || 1)),
    };
    if (options.fmdBase64?.trim()) {
      body['fmd_base64'] = options.fmdBase64.trim();
    } else if (options.viewFmdsBase64?.length) {
      body['view_fmds_base64'] = options.viewFmdsBase64;
    } else {
      throw new Error('Enrollment payload missing fingerprint template data.');
    }
    if (options.readerSerial?.trim()) {
      body['reader_serial'] = options.readerSerial.trim();
    }
    try {
      const res = await firstValueFrom(
        this.http.post<any>(`${this.apiUrl}/api/users/${userId}/biometrics/enroll`, body, {
          headers,
        })
      );
      if (res?.statusCode && res.statusCode !== 200) {
        throw new Error(res?.message || 'Fingerprint enrollment failed.');
      }
    } catch (err: any) {
      throw new Error(this.extractApiErrorMessage(err));
    }
  }

  async deleteUserBiometric(userId: number, fingerIndex: number): Promise<void> {
    const token = localStorage.getItem('token') || '';
    const headers = new HttpHeaders({ Authorization: `Bearer ${token}` });
    try {
      await firstValueFrom(
        this.http.delete(`${this.apiUrl}/api/users/${userId}/biometrics/${fingerIndex}`, { headers })
      );
    } catch (err: any) {
      throw new Error(this.extractApiErrorMessage(err));
    }
  }

  private extractApiErrorMessage(err: any): string {
    const body = err?.error;
    if (typeof body === 'string' && body.trim()) {
      return body;
    }
    const msg = body?.message || err?.message;
    if (msg) {
      if (err?.status === 403 || body?.statusCode === 403) {
        return `${msg} Assign the biometrics.enroll permission to your role (admin/supervisor) or use a supervisor override token.`;
      }
      return msg;
    }
    return 'Request failed';
  }

  /** Interactive 4-step enrollment via local bridge (consolidated FMD on step 4). */
  async enrollFingerViaBridgeSteps(): Promise<{ fmd_base64: string; reader_serial?: string }> {
    await fetch(`${BRIDGE_BASE}/enrollment/start`, { method: 'POST' });
    let consolidated: string | undefined;
    for (let step = 0; step < 8 && !consolidated; step++) {
      const res = await fetch(`${BRIDGE_BASE}/enrollment/capture-step`, { method: 'POST' });
      const body = await res.json();
      if (body?.consolidated_fmd || body?.fmd) {
        consolidated = body.consolidated_fmd || body.fmd;
        return {
          fmd_base64: consolidated!,
          reader_serial: body?.reader_serial,
        };
      }
      if (body?.success === false && body?.nfiq_score >= 4) {
        continue;
      }
      if (body?.success === false) {
        throw new Error(body?.message || 'Enrollment scan failed');
      }
    }
    throw new Error('Enrollment did not complete after maximum scan attempts');
  }
}
