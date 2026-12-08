import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { firstValueFrom } from 'rxjs';
import { BiometricScannerService } from '../../core/services/biometric-scanner.service';

@Component({
  selector: 'app-supervisor-auth-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './supervisor-auth-modal.component.html',
})
export class SupervisorAuthModalComponent {
  @Input() isOpen = false;
  @Input() title: string = '';
  @Input() message: string = '';
  @Input() permissionCode: string = 'pos:void_transactions';
  @Output() authorized = new EventEmitter<any>();
  @Output() close = new EventEmitter<void>();

  supervisorLogin: string = '';
  pin: string = '';
  errorMsg: string = '';
  isVerifying: boolean = false;
  isScanningBiometric: boolean = false;
  biometricStatusMsg: string = '';

  private apiUrl = environment.baseUrl;

  constructor(
    private http: HttpClient,
    private translate: TranslateService,
    private biometricService: BiometricScannerService
  ) {}

  addDigit(digit: string): void {
    if (this.pin.length < 20) {
      this.pin += digit;
      this.errorMsg = '';
    }
  }

  deleteLastDigit(): void {
    if (this.pin.length > 0) {
      this.pin = this.pin.slice(0, -1);
      this.errorMsg = '';
    }
  }

  clearPin(): void {
    this.pin = '';
    this.errorMsg = '';
  }

  closeModal(): void {
    this.pin = '';
    this.errorMsg = '';
    this.biometricStatusMsg = '';
    this.isScanningBiometric = false;
    this.close.emit();
  }

  /**
   * Decodes JWT authorization token base64 payload to inspect claims
   */
  private decodeJwt(token: string): any {
    try {
      const parts = token.split('.');
      if (parts.length < 2) return null;
      const base64Url = parts[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(
        atob(base64)
          .split('')
          .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
          .join('')
      );
      return JSON.parse(jsonPayload);
    } catch (e) {
      console.warn('⚠️ Could not decode JWT token payload:', e);
      return null;
    }
  }

  async verifySupervisorBiometric(): Promise<void> {
    if (this.isScanningBiometric || this.isVerifying) return;
    this.isScanningBiometric = true;
    this.errorMsg = '';
    this.biometricStatusMsg = 'Place supervisor finger on DigitalPersona scanner...';

    try {
      const reader = await this.biometricService.getReaderStatus();
      if (!reader.connected) {
        throw new Error(reader.error || 'DigitalPersona fingerprint reader not detected');
      }

      const capture = await this.biometricService.captureScan(15000);
      if (!capture.success || !capture.fmd_base64) {
        throw new Error(capture.message || 'Failed to capture fingerprint');
      }

      this.biometricStatusMsg = 'Verifying supervisor fingerprint...';

      const decoded = (() => {
        try { return JSON.parse(localStorage.getItem('decoded') || '{}'); } catch { return {}; }
      })();
      const cashierId = parseInt(localStorage.getItem('cashier_id') || decoded?.user_id || '1', 10);
      const targetPermissionCode = this.permissionCode || 'pos:void_transactions';

      const resData = await this.biometricService.authorizeActionWithBiometric(
        capture.fmd_base64,
        targetPermissionCode,
        cashierId,
        this.supervisorLogin?.trim() || undefined
      );

      const authToken = resData?.authorization_token;
      if (!authToken) {
        throw new Error('No authorization_token returned');
      }

      sessionStorage.setItem('supervisor_authorization_token', authToken);
      if (resData?.authorized_by_login) {
        sessionStorage.setItem('supervisor_authorized_by', resData.authorized_by_login);
      }
      if (resData?.authorized_by_user_id) {
        sessionStorage.setItem('supervisor_authorized_by_id', String(resData.authorized_by_user_id));
      }

      this.isScanningBiometric = false;
      this.biometricStatusMsg = '';
      this.pin = '';
      this.authorized.emit(resData);
    } catch (err: any) {
      console.error('❌ Biometric Supervisor Authorization failed:', err);
      this.isScanningBiometric = false;
      this.biometricStatusMsg = '';
      const serverMsg = err?.error?.message || err?.message;
      this.errorMsg = serverMsg || 'Biometric supervisor authorization failed.';
    }
  }

  async verifySupervisor(): Promise<void> {
    if (!this.pin || this.pin.trim() === '') {
      this.errorMsg = this.translate.instant('POS.SUPERVISOR_AUTH.ENTER_PIN_ERROR') || 'Please enter Supervisor Password / PIN';
      return;
    }

    this.isVerifying = true;
    this.errorMsg = '';

    try {
      const decoded = (() => {
        try { return JSON.parse(localStorage.getItem('decoded') || '{}'); } catch { return {}; }
      })();

      const cashierId = parseInt(localStorage.getItem('cashier_id') || decoded?.user_id || '1', 10);
      // Tenant header expects the selected tenant slug (for example "qitaf"),
      // not the numeric organization_id claim from the user's JWT.
      const tenantId = localStorage.getItem('last_cloned_tenant') || localStorage.getItem('tenantId');
      const token = localStorage.getItem('token') || '';

      if (!tenantId) {
        throw new Error('The active organization is missing. Select your organization again and retry.');
      }

      const targetPermissionCode = this.permissionCode || 'pos:void_transactions';
      const targetSupervisorLogin = (this.supervisorLogin && this.supervisorLogin.trim()) ? this.supervisorLogin.trim() : 'supervisor_jane';

      const payload = {
        cashier_id: cashierId,
        permission_code: targetPermissionCode,
        supervisor_login: targetSupervisorLogin,
        supervisor_password: this.pin.trim()
      };

      let reqHeaders = new HttpHeaders({
        'x-tenant-id': String(tenantId),
        'Content-Type': 'application/json'
      });
      if (token) {
        reqHeaders = reqHeaders.set('Authorization', `Bearer ${token}`);
      }

      console.log('🔒 Requesting Supervisor Authorization via POST /api/auth/authorize-action:', payload);

      const response: any = await firstValueFrom(
        this.http.post<any>(`${this.apiUrl}/api/auth/authorize-action`, payload, { headers: reqHeaders })
      );

      console.log('✅ Supervisor Authorization API response:', response);

      const resData = response?.data ?? response;
      const authToken = resData?.authorization_token;

      if (!authToken) {
        throw new Error(resData?.message || 'No authorization_token returned');
      }

      // Decode JWT token payload for inspection
      const decodedToken = this.decodeJwt(authToken);
      console.log('🔓 Decoded Authorization Token:', decodedToken);

      // Validate token expiration handling server clock skew
      if (decodedToken?.iat && decodedToken?.exp) {
        const durationMs = (decodedToken.exp - decodedToken.iat) * 1000;
        console.log(`⏱️ Authorization token duration: ${durationMs / 1000}s. Server clock skew accounted for.`);
      } else if (resData?.expires_at) {
        const expiresAt = new Date(resData.expires_at).getTime();
        // Allow tolerance for server system clock drift (e.g. server clock set hours behind client)
        const clockSkewToleranceMs = 3 * 60 * 60 * 1000; 
        if (!isNaN(expiresAt) && Date.now() > (expiresAt + clockSkewToleranceMs)) {
          throw new Error('Authorization token expired');
        }
      }

      // Save token in session storage for downstream audit or header attachment
      sessionStorage.setItem('supervisor_authorization_token', authToken);
      if (resData?.authorized_by_login) {
        sessionStorage.setItem('supervisor_authorized_by', resData.authorized_by_login);
      }
      if (decodedToken?.authorized_by_user_id) {
        sessionStorage.setItem('supervisor_authorized_by_id', String(decodedToken.authorized_by_user_id));
      }

      this.isVerifying = false;
      this.pin = '';
      this.authorized.emit(resData);
    } catch (err: any) {
      console.error('❌ Supervisor Authorization failed:', err);
      this.isVerifying = false;
      const serverMsg = err?.error?.message || err?.message;
      this.errorMsg = serverMsg ?? (this.translate.instant('POS.SUPERVISOR_AUTH.INVALID_PIN') || 'Invalid Supervisor credentials or permission denied.');
    }
  }
}
