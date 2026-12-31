import { CommonModule } from "@angular/common";
import { HttpClient } from "@angular/common/http";
import { Component, OnInit, ViewChild, ElementRef, inject } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { jwtDecode } from "jwt-decode";
import { firstValueFrom } from "rxjs";
import { environment } from "../../../../../environments/environment";
import { AppCapabilitiesService } from "../../../../core/config/app-capabilities";
import { StoreService } from "../../../../core/services/store.service";
import { ToastyService } from "../../../../core/services/toasty.service";
import { TranslateModule, TranslateService } from "@ngx-translate/core";
import { AuthService } from "../../../../core/services/auth.service";
import { DeviceConfigService } from "../../../../core/services/device-config.service";
import { CashierSessionService } from "../../../../core/services/cashier-session.service";
import { UpdateService } from "../../../../core/services/update.service";
import { M2mTokenService } from "../../../../core/services/m2m-token.service";
import { BiometricScannerService } from "../../../../core/services/biometric-scanner.service";
import { MobileEngineService } from "../../../../core/services/mobile-engine.service";

@Component({
  selector: "app-auth",
  templateUrl: "./pos-sign-in.html",
  standalone: true,
  imports: [FormsModule, CommonModule, TranslateModule],
})
export class PosSignInComponent implements OnInit {
  private readonly capabilities = inject(AppCapabilitiesService);
  private readonly mobileEngine = inject(MobileEngineService, { optional: true });
  @ViewChild('adminEmailInput') adminEmailInputRef?: ElementRef<HTMLInputElement>;

  public email = "";
  public password = "";
  public errorMsg = "";

  apiUrl = environment.baseUrl;

  // Cashier login flow
  showCashierLogin = false;
  cashierStep: "store" | "terminal" | "cashier" | "login" = "store";

  stores: any[] = [];
  selectedStore: any = null;
  loadingStores = false;
  storeLoadError = '';

  terminals: any[] = [];
  selectedTerminal: any = null;
  loadingTerminals = false;
  terminalLoadError = '';

  cashiers: any[] = [];
  selectedCashier: any = null;
  loadingCashiers = false;
  cashierLoadError = '';
  cashierLoadInfo = '';
  cashierPin = "";

  // Biometric Login State
  public isScanningBiometric = false;
  public biometricStatus = "";
  public showBiometricModal = false;
  public selectedLanguage: 'en' | 'ar' = 'en';

  // Admin Reset Modal State
  showResetModal = false;

  private loginUrl = `${this.apiUrl}/api/auth/login`;

  constructor(
    private router: Router,
    private toasty: ToastyService,
    private http: HttpClient,
    private storeService: StoreService,
    private authService: AuthService,
    private deviceConfig: DeviceConfigService,
    private sessionService: CashierSessionService,
    private translateService: TranslateService,
    public updateService: UpdateService,
    private m2mTokenService: M2mTokenService,
    private biometricService: BiometricScannerService
  ) { }

  showResetConfig = false;
  private previousBoundStoreId: string | null = null;

  private validateCashierStoreBinding(): string | null {
    const boundStoreId = localStorage.getItem('store_id')?.trim();
    const cashierStoreRaw = this.selectedCashier?.store_id;
    const cashierStoreId =
      cashierStoreRaw !== undefined && cashierStoreRaw !== null
        ? String(cashierStoreRaw).trim()
        : '';

    if (boundStoreId && cashierStoreId && boundStoreId !== cashierStoreId) {
      return `This terminal is bound to store ${boundStoreId}. Cashier belongs to store ${cashierStoreId}. Ask an admin to switch store and re-bind this terminal.`;
    }
    return null;
  }

  private clearCashierSessionState(): void {
    localStorage.removeItem("token");
    localStorage.removeItem("decoded");
    localStorage.removeItem("cashier_mode");
    localStorage.removeItem("cashier_id");
    localStorage.removeItem("cashier_session");
    localStorage.removeItem("organization_id");
    this.sessionService?.clearSession?.();
  }

  private getM2mToken(): string {
    const token = this.m2mTokenService.getToken();
    if (!token) throw new Error('Organization access token is missing. Complete setup and select the organization again.');
    return token;
  }
  private getCloudApiBase(): string {
    if (typeof window !== 'undefined') {
      const h = window.location.hostname;
      if ((h === 'localhost' || h === '127.0.0.1') && window.location.port !== '9876') {
        return window.location.origin;
      }
    }
    return 'https://nembus.nashrms.com';
  }


  ngOnInit(): void {
    const saved = (localStorage.getItem('app_language') as 'en' | 'ar') || 'en';
    this.selectedLanguage = saved;
    this.updateService.checkForUpdates();

    this.checkSavedDeviceConfig();
  }

  checkSavedDeviceConfig() {
    const storeId = localStorage.getItem('store_id');
    const terminalId = localStorage.getItem('terminal_id');
    const storeDataRaw = localStorage.getItem('store_data');

    this.showResetConfig = !!storeId;

    if (storeId && terminalId && storeDataRaw) {
      try {
        this.selectedStore = JSON.parse(storeDataRaw);
        this.selectedTerminal = {
          id: parseInt(terminalId, 10),
          terminal_name: localStorage.getItem('terminal_name') || ''
        };
        // Auto-select cashier step directly
        this.showCashierLogin = true;
        this.cashierStep = 'cashier';
        this.fetchCashiers();
      } catch (err) {
        console.warn('Error restoring saved device config on boot:', err);
      }
    } else if (storeId && storeDataRaw && !terminalId) {
      try {
        this.selectedStore = JSON.parse(storeDataRaw);
        this.selectedTerminal = null;
        this.showCashierLogin = true;
        this.cashierStep = 'terminal';
        this.fetchTerminals();
      } catch (err) {
        console.warn('Error restoring store without terminal on boot:', err);
      }
    }
  }

  resetDeviceConfig() {
    this.showResetModal = true;
  }

  closeResetModal() {
    this.showResetModal = false;
  }

  goToAdminLogin() {
    this.showResetModal = false;
    this.switchToNormalLogin();
    setTimeout(() => {
      if (this.adminEmailInputRef) {
        this.adminEmailInputRef.nativeElement.focus();
      }
    }, 100);
  }

  changeLanguage(lang: 'en' | 'ar') {
    this.selectedLanguage = lang;
    localStorage.setItem('app_language', lang);
    this.translateService.use(lang);
    const htmlTag = document.documentElement;
    htmlTag.setAttribute('lang', lang);
    htmlTag.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
    this.deviceConfig.save();
  }

  private navigateToDashboard(): void {
    this.router.navigateByUrl("/dashboard");
  }

  private navigateToBackoffice(): void {
    const backofficeUrl = this.capabilities.backofficeRoute("/dashboard");
    this.router.navigateByUrl(backofficeUrl);
  }

  switchToCashierLogin() {
    this.showCashierLogin = true;
    this.errorMsg = "";

    const storeId = localStorage.getItem('store_id');
    const terminalId = localStorage.getItem('terminal_id');
    const storeDataRaw = localStorage.getItem('store_data');

    if (storeId && terminalId && storeDataRaw) {
      this.selectedStore ||= JSON.parse(storeDataRaw);
      this.selectedTerminal ||= {
        id: Number(terminalId),
        terminal_name: localStorage.getItem('terminal_name') || ''
      };
      this.cashierStep = "cashier";
      this.fetchCashiers();
    } else if (storeId && storeDataRaw && !terminalId) {
      this.selectedStore ||= JSON.parse(storeDataRaw);
      this.selectedTerminal = null;
      this.cashierStep = "terminal";
      this.fetchTerminals();
    } else {
      this.cashierStep = "store";
      this.fetchStores();
    }
  }

  switchToNormalLogin() {
    this.showCashierLogin = false;
    this.cashierStep = "store";
    this.errorMsg = "";
    this.cashierPin = "";
    this.selectedStore = null;
    this.selectedTerminal = null;
    this.selectedCashier = null;

    localStorage.removeItem("cashier_mode");
    localStorage.removeItem("cashier_id");
    localStorage.removeItem("cashier_session");
    this.sessionService.clearSession();
  }

  async getDeviceHardwareInfo(): Promise<{ deviceId: string; macAddress: string }> {
    try {
      const wailsApp = (window as any)?.go?.main?.App;
      if (wailsApp?.GetDeviceHardwareInfo) {
        const info = await wailsApp.GetDeviceHardwareInfo();
        if (info && (info.mac_address || info.device_id)) {
          return {
            deviceId: info.device_id || 'UNKNOWN-DEV-ID',
            macAddress: info.mac_address || 'UNKNOWN-MAC'
          };
        }
      }
    } catch (err) {
      console.warn("Wails GetDeviceHardwareInfo unavailable:", err);
    }

    let devId = localStorage.getItem('local_device_id');
    if (!devId) {
      devId = 'DEV-' + Math.random().toString(36).substring(2, 10).toUpperCase();
      localStorage.setItem('local_device_id', devId);
    }
    let mac = localStorage.getItem('local_mac_address');
    if (!mac) {
      mac = '00:1A:2B:3C:4D:5E';
      localStorage.setItem('local_mac_address', mac);
    }
    void this.deviceConfig.save();
    return { deviceId: devId, macAddress: mac };
  }

  async fetchStores() {
    this.loadingStores = true;
    this.storeLoadError = '';
    let token: string;
    try { token = this.getM2mToken(); }
    catch (err: any) {
      this.storeLoadError = this.getLoadError(err, 'Organization access token is unavailable.');
      this.loadingStores = false;
      return;
    }
    const headers = { Authorization: `Bearer ${token}` };
    const prodUrl = this.getCloudApiBase();

    this.http.get<any>(`${prodUrl}/api/stores`, { headers }).subscribe({
      next: (response) => {
        if (Array.isArray(response)) {
          this.stores = response.filter((s) => s.is_active);
        } else if (response?.data && Array.isArray(response.data)) {
          this.stores = response.data.filter((s: any) => s.is_active);
        } else {
          this.stores = [];
          this.storeLoadError = 'The stores API returned an unexpected response format.';
        }
        this.loadingStores = false;
      },
      error: (err) => {
        this.storeLoadError = this.getLoadError(err, 'Failed to load stores.');
        this.stores = [];
        this.loadingStores = false;
      },
    });
  }

  selectStore(store: any) {
    const newStoreId = store.id?.toString?.() ?? String(store.id);
    const existingStoreId = localStorage.getItem("store_id")?.trim() || null;

    this.selectedStore = store;
    this.selectedTerminal = null;
    this.terminals = [];

    if (existingStoreId && existingStoreId !== newStoreId) {
      this.previousBoundStoreId = existingStoreId;
    } else {
      this.previousBoundStoreId = null;
      localStorage.removeItem("terminal_id");
      localStorage.removeItem("pos_terminal_id");
      localStorage.removeItem("terminal_code");
      localStorage.removeItem("terminal_name");
      localStorage.setItem("store_id", newStoreId);
      this.storeService.setStoreData(store);
    }

    this.errorMsg = "";
    this.cashierStep = "terminal";
    this.fetchTerminals();
  }

  async fetchTerminals() {
    if (!this.selectedStore?.id) return;

    this.loadingTerminals = true;
    this.terminalLoadError = '';
    let token: string;
    try { token = this.getM2mToken(); }
    catch (err: any) {
      this.terminalLoadError = this.getLoadError(err, 'Organization access token is unavailable.');
      this.loadingTerminals = false;
      return;
    }
    const headers = { Authorization: `Bearer ${token}` };
    const prodUrl = this.getCloudApiBase();

    this.http
      .get<any>(`${prodUrl}/api/pos/stores/${this.selectedStore.id}/terminals/active`, {
        headers,
      })
      .subscribe({
        next: (response) => {
          if (Array.isArray(response)) {
            this.terminals = response;
          } else if (response && 'data' in response && response.data === null) {
            this.terminals = [];
          } else if (response?.data && Array.isArray(response.data)) {
            this.terminals = response.data;
          } else {
            this.terminals = [];
            this.terminalLoadError = 'The terminals API returned an unexpected response format.';
          }
          this.loadingTerminals = false;
        },
        error: (err) => {
          this.terminalLoadError = this.getLoadError(err, 'Failed to load terminals.');
          this.terminals = [];
          this.loadingTerminals = false;
        },
      });
  }

  async selectTerminal(terminal: any) {
    this.selectedTerminal = terminal;
    this.errorMsg = "";
    this.loadingCashiers = true;

    try {
      const hwInfo = await this.getDeviceHardwareInfo();
      const token = this.getM2mToken();
      const headers = { Authorization: `Bearer ${token}` };
      const prodUrl = this.getCloudApiBase();

      const updatePayload = {
        terminal_name: terminal.terminal_name || terminal.name || '',
        is_active: terminal.is_active !== undefined ? terminal.is_active : true,
        device_id: hwInfo.deviceId,
        metadata: {
          device_id: hwInfo.deviceId,
          mac_address: hwInfo.macAddress
        }
      };

      await firstValueFrom(
        this.http.put<any>(`${prodUrl}/api/pos/terminals/${terminal.id}`, updatePayload, { headers })
      );
      console.log('Successfully registered terminal on production:', hwInfo);
    } catch (err) {
      console.error('Failed to update terminal association on production:', err);
    }

    const storeIdStr = this.selectedStore?.id?.toString?.() ?? String(this.selectedStore?.id ?? '');
    const terminalIdStr = terminal.id?.toString?.() ?? String(terminal.id);
    const terminalCode = terminal.terminal_code ?? terminal.code ?? '';
    const terminalName = terminal.terminal_name ?? terminal.name ?? '';

    if (this.previousBoundStoreId && storeIdStr && storeIdStr !== this.previousBoundStoreId) {
      const switchRes = await this.deviceConfig.switchStoreAndRebind({
        store_id: storeIdStr,
        store_data: JSON.stringify(this.selectedStore),
        terminal_id: terminalIdStr,
        terminal_code: terminalCode,
        terminal_name: terminalName,
      });
      if (switchRes && !switchRes.ok) {
        const msg = switchRes.error || 'Failed to switch store and re-bind terminal.';
        this.selectedTerminal = null;
        this.errorMsg = msg;
        this.toasty.error(msg);
        this.loadingCashiers = false;
        return;
      }
      this.previousBoundStoreId = null;
      this.showResetConfig = true;
    } else {
      localStorage.setItem("terminal_id", terminalIdStr);
      if (terminalCode) {
        localStorage.setItem("terminal_code", terminalCode);
      }
      localStorage.setItem("terminal_name", terminalName);

      const saveRes = await this.deviceConfig.save();
      if (saveRes && !saveRes.ok) {
        const msg = saveRes.error || 'Failed to save device configuration';
        localStorage.removeItem("terminal_id");
        localStorage.removeItem("terminal_code");
        localStorage.removeItem("terminal_name");
        this.selectedTerminal = null;
        this.errorMsg = msg;
        this.toasty.error(msg);
        this.loadingCashiers = false;
        return;
      }
      this.showResetConfig = true;
    }

    this.loadingCashiers = false;
    this.cashierStep = "cashier";
    this.fetchCashiers();
  }

  async fetchCashiers() {
    this.cashierLoadError = '';
    this.cashierLoadInfo = '';
    this.cashiers = [];
    if (!this.selectedStore?.id) {
      this.cashierLoadError = 'No store is selected. Go back and select a store before loading cashiers.';
      return;
    }
    this.loadingCashiers = true;
    let token: string;
    try { token = this.getM2mToken(); }
    catch (err: any) {
      this.cashierLoadError = this.getLoadError(err, 'Organization access token is unavailable.');
      this.loadingCashiers = false;
      return;
    }
    const headers = { Authorization: `Bearer ${token}` };

    this.http.get<any>(`${this.getCloudApiBase()}/api/cashiers/store/${this.selectedStore.id}`, { headers }).subscribe({
      next: (response) => {
        if (Array.isArray(response)) {
          this.cashiers = response;
        } else if (response?.data && Array.isArray(response.data)) {
          this.cashiers = response.data;
        } else {
          this.cashiers = [];
          this.cashierLoadError = 'The cashier API returned an unexpected response format.';
        }
        if (!this.cashierLoadError && this.cashiers.length === 0) {
          this.cashierLoadInfo = `GET ${this.getCloudApiBase()}/api/cashiers/store/${this.selectedStore.id} returned no cashiers (HTTP 200).`;
        }
        this.loadingCashiers = false;
      },
      error: (err) => {
        this.cashierLoadError = this.getLoadError(err, 'Failed to load cashiers.');
        this.cashiers = [];
        this.loadingCashiers = false;
      },
    });
  }

  private getLoadError(err: any, fallback: string): string {
    const status = Number(err?.status || 0);
    const body = err?.error;
    const detail = typeof body === 'string'
      ? body
      : body?.message || body?.error || err?.message || fallback;
    if (typeof err?.status !== 'number') return detail;
    return status ? `${detail} (HTTP ${status})` : `${detail} (network/CORS or API unavailable)`;
  }

  selectCashier(cashier: any) {
    this.selectedCashier = cashier;
    this.errorMsg = "";
    this.cashierPin = "";
    this.cashierStep = "login";
  }

  goBackCashierStep() {
    const isDeviceConfigured = this.showResetConfig;

    if (this.cashierStep === "terminal") {
      if (isDeviceConfigured && !this.previousBoundStoreId && !!localStorage.getItem("terminal_id")) {
        this.switchToNormalLogin();
        return;
      }
      this.cashierStep = "store";
      this.selectedStore = null;
      this.selectedTerminal = null;
      this.selectedCashier = null;
      if (!this.previousBoundStoreId) {
        localStorage.removeItem("store_id");
      }
      this.fetchStores();
    } else if (this.cashierStep === "cashier") {
      if (isDeviceConfigured) {
        this.switchToNormalLogin();
        return;
      }
      this.cashierStep = "terminal";
      this.selectedTerminal = null;
      this.selectedCashier = null;
      localStorage.removeItem("terminal_id");
      this.fetchTerminals();
    } else if (this.cashierStep === "login") {
      this.cashierStep = "cashier";
      this.selectedCashier = null;
      this.cashierPin = "";
      this.fetchCashiers();
    }
  }

  isStepCompleted(step: string): boolean {
    const order = ['store', 'terminal', 'cashier', 'login'];
    const currentIndex = order.indexOf(this.cashierStep);
    const stepIndex = order.indexOf(step);
    return stepIndex < currentIndex;
  }

  isLoggingInCashier = false;

  onPinChange(value: string) {
    this.cashierPin = value;
  }
  addDigit(digit: string) {
    this.cashierPin += digit;
  }
  clearPin() {
    this.cashierPin = "";
  }
  deleteLastDigit() {
    this.cashierPin = this.cashierPin.slice(0, -1);
  }

  // --- Biometric Sign-In Methods (DigitalPersona U.are.U 1:1 & 1:N) ---

  async startAdminBiometricSignIn() {
    this.showBiometricModal = true;
    this.isScanningBiometric = true;
    this.biometricStatus = this.translateService.instant('AUTH.POS_SIGNIN.BIOMETRIC_CHECKING') || "Checking DigitalPersona fingerprint scanner...";
    this.errorMsg = "";

    try {
      const reader = await this.biometricService.getReaderStatus();
      if (!reader.connected) {
        throw new Error(reader.error || "DigitalPersona fingerprint scanner is not connected.");
      }

      this.biometricStatus = this.translateService.instant('AUTH.POS_SIGNIN.BIOMETRIC_SCANNING') || "Place your finger on the DigitalPersona scanner...";
      const capture = await this.biometricService.captureScan(30000);
      if (!capture.success || !capture.fmd_base64) {
        throw new Error(capture.message || "Failed to capture fingerprint.");
      }

      this.biometricStatus = "Matching fingerprint template...";
      const loginResult = await this.biometricService.loginWithBiometric(
        capture.fmd_base64,
        this.email?.trim() || undefined
      );

      const token = loginResult?.token;
      if (!token) {
        throw new Error("Biometric authentication failed.");
      }

      const decoded: any = jwtDecode(token);
      const userId = decoded?.user_id || loginResult.user_id;
      if (!userId) {
        throw new Error("Invalid user token returned.");
      }

      localStorage.setItem("token", token);
      localStorage.setItem("decoded", JSON.stringify(decoded));
      this.authService.syncCurrencyAfterLogin(token, decoded);
      this.storeService.refreshStorePriceLists();
      localStorage.removeItem("cashier_mode");
      localStorage.removeItem("cashier_id");
      this.sessionService.clearSession();

      const navUrl = `${this.apiUrl}/api/navigation/user/${userId}`;
      this.http.get<any>(navUrl).subscribe({
        next: (navRes) => {
          sessionStorage.setItem("UI-navigations", JSON.stringify(navRes));
          this.toasty.success(`Biometric Login Successful (${loginResult.username || decoded?.user_login || 'User'})`);
          this.navigateToBackoffice();
        },
        error: () => {
          sessionStorage.setItem("UI-navigations", "[]");
          this.toasty.success(`Biometric Login Successful`);
          this.navigateToBackoffice();
        },
      });
    } catch (err: any) {
      const msg = err?.error?.message || err?.message || "Biometric verification failed.";
      this.errorMsg = msg;
      this.toasty.error(msg);
    } finally {
      this.isScanningBiometric = false;
      this.showBiometricModal = false;
    }
  }

  /**
   * 1:N Touch-Only Cashier Sign-In from Step 3 (without selecting a cashier first)
   */
  async startTouchOnlyCashierBiometricSignIn() {
    this.showBiometricModal = true;
    this.isScanningBiometric = true;
    this.biometricStatus = "Place finger on DigitalPersona scanner for 1:N cashier identification...";
    this.errorMsg = "";

    try {
      const reader = await this.biometricService.getReaderStatus();
      if (!reader.connected) {
        throw new Error(reader.error || "DigitalPersona fingerprint scanner is not connected.");
      }

      const capture = await this.biometricService.captureScan(30000);
      if (!capture.success || !capture.fmd_base64) {
        throw new Error(capture.message || "Failed to capture fingerprint.");
      }

      this.biometricStatus = "Identifying cashier across enrolled organization templates...";
      const loginResult = await this.biometricService.loginWithBiometric(capture.fmd_base64);
      const token = loginResult?.token;
      if (!token) {
        throw new Error("Fingerprint did not match any enrolled user.");
      }

      const decoded: any = jwtDecode(token);
      const matchedUserId = Number(loginResult.user_id || decoded?.user_id);
      const matchedCashier = this.cashiers.find((c) => Number(c.user_id) === matchedUserId);
      if (!matchedCashier) {
        throw new Error(`Matched user (${loginResult.username || matchedUserId}) is not assigned as a cashier for this store.`);
      }

      this.selectedCashier = matchedCashier;
      await this.completeBiometricLoginWithToken(token, decoded, matchedUserId);
    } catch (err: any) {
      const msg = err?.error?.message || err?.message || "Biometric identification failed.";
      this.errorMsg = msg;
      this.toasty.error(msg);
    } finally {
      this.isScanningBiometric = false;
      this.showBiometricModal = false;
    }
  }

  async startBiometricSignIn() {
    if (!this.selectedCashier) {
      await this.startTouchOnlyCashierBiometricSignIn();
      return;
    }

    this.showBiometricModal = true;
    this.isScanningBiometric = true;
    this.biometricStatus = this.translateService.instant('AUTH.POS_SIGNIN.BIOMETRIC_CHECKING') || "Checking DigitalPersona fingerprint scanner...";
    this.errorMsg = "";

    try {
      const reader = await this.biometricService.getReaderStatus();
      if (!reader.connected) {
        throw new Error(reader.error || "DigitalPersona fingerprint scanner not detected.");
      }

      // Resolve selected cashier's username for 1:1 verification
      let username: string | undefined;
      try {
        const devToken = this.getM2mToken();
        const headers = { Authorization: `Bearer ${devToken}` };
        const userResp: any = await firstValueFrom(
          this.http.get(`${this.apiUrl}/api/users/${this.selectedCashier.user_id}`, { headers })
        );
        username = userResp?.username ?? userResp?.data?.username ?? undefined;
      } catch {
        // Fallback to 1:N and verify user_id matches selectedCashier.user_id
      }

      this.biometricStatus = this.translateService.instant('AUTH.POS_SIGNIN.BIOMETRIC_SCANNING') || "Place finger on DigitalPersona scanner...";
      const capture = await this.biometricService.captureScan(30000);
      if (!capture.success || !capture.fmd_base64) {
        throw new Error(capture.message || "Fingerprint capture failed.");
      }

      this.biometricStatus = "Verifying fingerprint against enrolled template...";
      const loginResult = await this.biometricService.loginWithBiometric(capture.fmd_base64, username);
      const token = loginResult?.token;
      if (!token) {
        throw new Error("Biometric verification failed.");
      }

      const decoded: any = jwtDecode(token);
      const matchedUserId = Number(loginResult.user_id || decoded?.user_id);
      if (this.selectedCashier.user_id && matchedUserId && Number(this.selectedCashier.user_id) !== matchedUserId) {
        throw new Error("Scanned fingerprint belongs to a different user than the selected cashier.");
      }

      this.biometricStatus = this.translateService.instant('AUTH.POS_SIGNIN.BIOMETRIC_VERIFIED') || "Biometric identity verified successfully!";
      await this.completeBiometricLoginWithToken(token, decoded, matchedUserId || this.selectedCashier.user_id);
    } catch (err: any) {
      console.error('Biometric authentication error:', err);
      const msg = err?.error?.message || err?.message || "Biometric verification failed. Please use your PIN.";
      this.errorMsg = msg;
      this.toasty.error(msg);
    } finally {
      this.isScanningBiometric = false;
      this.showBiometricModal = false;
    }
  }

  private async completeBiometricLoginWithToken(token: string, decoded: any, userId: number) {
    const storeMismatchErr = this.validateCashierStoreBinding();
    if (storeMismatchErr) {
      this.clearCashierSessionState();
      this.errorMsg = storeMismatchErr;
      this.toasty.error(storeMismatchErr);
      this.isLoggingInCashier = false;
      return;
    }

    this.isLoggingInCashier = true;
    try {
      localStorage.setItem("token", token);
      localStorage.setItem("decoded", JSON.stringify(decoded));
      this.authService.syncCurrencyAfterLogin(token, decoded);
      this.storeService.refreshStorePriceLists();
      localStorage.setItem("cashier_mode", "true");
      localStorage.setItem("cashier_id", String(this.selectedCashier.id));

      try {
        await this.sessionService.fetchActiveSession(this.selectedCashier.id);
      } catch (err) {
        console.warn('No active session on login:', err);
      }

      const saveRes = await this.deviceConfig.save();
      if (saveRes && !saveRes.ok) {
        const msg = saveRes.error || 'Failed to save device configuration';
        this.clearCashierSessionState();
        this.errorMsg = msg;
        this.toasty.error(msg);
        this.isLoggingInCashier = false;
        return;
      }

      const navUrl = `${this.apiUrl}/api/navigation/user/${userId}`;
      this.http.get<any>(navUrl).subscribe({
        next: (navRes) => {
          sessionStorage.setItem("UI-navigations", JSON.stringify(navRes));
          this.toasty.success(`Biometric Sign-In Successful for ${this.selectedCashier.cashier_code}!`);
          this.isLoggingInCashier = false;
          this.navigateToDashboard();
        },
        error: () => {
          sessionStorage.setItem("UI-navigations", "[]");
          this.toasty.success(`Biometric Sign-In Successful for ${this.selectedCashier.cashier_code}!`);
          this.isLoggingInCashier = false;
          this.navigateToDashboard();
        },
      });
    } catch (err) {
      console.error('Error completing biometric login:', err);
      this.clearCashierSessionState();
      this.errorMsg = "Biometric verification failed. Cashier login unverified.";
      this.toasty.error("Biometric login failed");
      this.isLoggingInCashier = false;
    }
  }

  cancelBiometricScan() {
    this.showBiometricModal = false;
    this.isScanningBiometric = false;
  }

  async onCashierLogin() {
    if (!this.selectedCashier) {
      this.errorMsg = "Please select a cashier";
      return;
    }
    if (!this.cashierPin) {
      this.errorMsg = "Please enter password/PIN";
      return;
    }

    const storeMismatchErr = this.validateCashierStoreBinding();
    if (storeMismatchErr) {
      this.clearCashierSessionState();
      this.errorMsg = storeMismatchErr;
      this.toasty.error(storeMismatchErr);
      return;
    }

    this.isLoggingInCashier = true;
    this.errorMsg = "";

    try {
      const tenantId = this.m2mTokenService.getSelectedTenantId();
      if (!tenantId) {
        throw new Error('The setup tenant is missing. Open setup and select the cloned tenant again.');
      }
      const devToken = this.getM2mToken();
      const headers = { Authorization: `Bearer ${devToken}`, 'x-tenant-id': tenantId };

      // Pre-login lookups use the cloud M2M token; password login stays local.
      const lookupApiUrl = this.getCloudApiBase();
      const cashierResponse: any = await firstValueFrom(
        this.http.get(
          `${lookupApiUrl}/api/cashiers/user/${this.selectedCashier.user_id}?store_id=${this.selectedCashier.store_id}`,
          { headers }
        )
      );

      const userId =
        cashierResponse?.user_id ?? cashierResponse?.data?.user_id ?? null;
      if (!userId) {
        this.errorMsg = "Failed to get cashier user details";
        this.isLoggingInCashier = false;
        return;
      }

      const userResponse: any = await firstValueFrom(
        this.http.get(`${lookupApiUrl}/api/users/${userId}`, { headers })
      );

      const username =
        userResponse?.username ?? userResponse?.data?.username ?? "";
      if (!username) {
        this.errorMsg = "Failed to get user details";
        this.isLoggingInCashier = false;
        return;
      }

      const payload = { user_login: username, password: this.cashierPin };

      this.http.post<any>(this.loginUrl, payload, { headers: { 'x-tenant-id': tenantId } }).subscribe({
        next: async (res) => {
          try {
            const token =
              typeof res?.data === "string"
                ? res.data
                : (res?.data?.token ?? res?.token);
            if (!token || typeof token !== "string") {
              this.errorMsg = "Login failed";
              this.isLoggingInCashier = false;
              return;
            }

            const decoded: any = jwtDecode(token);
            const loggedUserId = decoded?.user_id;
            if (!loggedUserId) {
              this.errorMsg = "Login failed";
              this.isLoggingInCashier = false;
              return;
            }

            localStorage.setItem("token", token);
            localStorage.setItem("decoded", JSON.stringify(decoded));
            if (this.capabilities.usesLocalEngine && this.mobileEngine) {
              await this.mobileEngine.setJwt(token);
            }
            const cashierOrgId = decoded?.organization_id ?? decoded?.organizationId ?? decoded?.org_id ?? decoded?.orgId;
            if (cashierOrgId !== undefined && cashierOrgId !== null) {
              localStorage.setItem("organization_id", String(cashierOrgId));
            }
            this.authService.syncCurrencyAfterLogin(token, decoded, cashierOrgId);
            this.storeService.refreshStorePriceLists();
            localStorage.setItem("cashier_mode", "true");
            localStorage.setItem("cashier_id", String(this.selectedCashier.id));

            try {
              const localSession = await this.sessionService.fetchActiveSession(this.selectedCashier.id);
              if (!localSession) {
                // A tenant clone does not include cashier sessions in the general
                // master-data pull. Recover only this cashier's open session.
                try {
                  const cloudSessionResponse: any = await firstValueFrom(this.http.get(
                    `${lookupApiUrl}/api/cashier-sessions/active/${this.selectedCashier.id}`,
                    { headers }
                  ));
                  const cloudSession = cloudSessionResponse?.data?.session
                    ?? cloudSessionResponse?.data?.data?.session
                    ?? cloudSessionResponse?.data?.data
                    ?? cloudSessionResponse?.data
                    ?? cloudSessionResponse?.session
                    ?? cloudSessionResponse;
                  const terminalId = this.sessionService.getTerminalId();
                  if (cloudSession
                    && String(cloudSession.status || '').toLowerCase() === 'open'
                    && Number(cloudSession.cashier_id) === Number(this.selectedCashier.id)
                    && Number(cloudSession.pos_terminal_id) === Number(terminalId)) {
                    await this.sessionService.restoreOpenSession(cloudSession);
                  }
                } catch (restoreError) {
                  console.warn('Could not restore an open cashier session from Cloud:', restoreError);
                }
              }
            } catch (err) {
              console.warn('No active session found or error checking active session on login:', err);
            }

            const saveRes = await this.deviceConfig.save();
            if (saveRes && !saveRes.ok) {
              const msg = saveRes.error || 'Failed to save device configuration';
              this.clearCashierSessionState();
              this.errorMsg = msg;
              this.toasty.error(msg);
              this.isLoggingInCashier = false;
              return;
            }

            const navUrl = `${this.apiUrl}/api/navigation/user/${loggedUserId}`;
            this.http.get<any>(navUrl).subscribe({
              next: (navRes) => {
                sessionStorage.setItem("UI-navigations", JSON.stringify(navRes));
                this.toasty.success("Cashier login successful");
                this.isLoggingInCashier = false;
                this.navigateToDashboard();
              },
              error: () => {
                sessionStorage.setItem("UI-navigations", "[]");
                this.toasty.warning("Failed to load user navigation");
                this.isLoggingInCashier = false;
                this.navigateToDashboard();
              },
            });
          } catch (err) {
            console.error('Unexpected error completing cashier login:', err);
            this.errorMsg = this.getLoadError(err, 'Cashier login failed.');
            this.toasty.error(this.errorMsg);
            this.isLoggingInCashier = false;
          }
        },
        error: (err) => {
          this.errorMsg = this.getLoadError(err, 'Cashier login failed.');
          this.toasty.error(this.errorMsg);
          this.cashierPin = "";
          this.isLoggingInCashier = false;
        },
      });
    } catch (err) {
      this.errorMsg = err instanceof Error && !('status' in err)
        ? err.message
        : this.getLoadError(err, 'Could not prepare cashier login.');
      this.toasty.error(this.errorMsg);
      this.isLoggingInCashier = false;
    }
  }

  onLogin() {
    if (!this.email || !this.password) {
      this.errorMsg = "Email and password are required";
      return;
    }

    const payload = { user_login: this.email, password: this.password };

    this.http.post<any>(this.loginUrl, payload).subscribe({
      next: async (res) => {
        const token =
          typeof res?.data === "string"
            ? res.data
            : (res?.data?.token ?? res?.token);
        if (!token || typeof token !== "string") {
          this.errorMsg = "Login failed";
          return;
        }

        const decoded: any = jwtDecode(token);
        const userId = decoded?.user_id;
        if (!userId) {
          this.errorMsg = "Login failed";
          return;
        }

        localStorage.setItem("token", token);
        localStorage.setItem("decoded", JSON.stringify(decoded));
        if (this.capabilities.usesLocalEngine && this.mobileEngine) {
          await this.mobileEngine.setJwt(token);
        }
        const adminOrgId = decoded?.organization_id ?? decoded?.organizationId ?? decoded?.org_id ?? decoded?.orgId;
        if (adminOrgId !== undefined && adminOrgId !== null) {
          localStorage.setItem("organization_id", String(adminOrgId));
        }
        this.authService.syncCurrencyAfterLogin(token, decoded, adminOrgId);
        this.storeService.refreshStorePriceLists();
        localStorage.removeItem("cashier_mode");
        localStorage.removeItem("cashier_id");
        if (!this.capabilities.isPos) {
          localStorage.removeItem("store_id");
          localStorage.removeItem("terminal_id");
          localStorage.removeItem("store_data");
        }
        this.sessionService.clearSession();

        const navUrl = `${this.apiUrl}/api/navigation/user/${userId}`;
        this.http.get<any>(navUrl).subscribe({
          next: (navRes) => {
            sessionStorage.setItem("UI-navigations", JSON.stringify(navRes));
            this.toasty.success("Login is successful");
            this.navigateToBackoffice();
          },
          error: () => {
            sessionStorage.setItem("UI-navigations", "[]");
            this.toasty.warning("Failed to load user navigation");
            this.navigateToBackoffice();
          },
        });
      },
      error: () => {
        this.errorMsg = "Invalid email or password";
        this.toasty.error("Invalid Credentials");
      },
    });
  }
}
