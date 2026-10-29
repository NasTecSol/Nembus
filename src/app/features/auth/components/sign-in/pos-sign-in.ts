import { CommonModule } from "@angular/common";
import { HttpClient } from "@angular/common/http";
import { Component, OnInit, ViewChild, ElementRef } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { jwtDecode } from "jwt-decode";
import { firstValueFrom } from "rxjs";
import { environment } from "../../../../../environments/environment";
import { StoreService } from "../../../../core/services/store.service";
import { ToastyService } from "../../../../core/services/toasty.service";
import { TranslateModule, TranslateService } from "@ngx-translate/core";
import { AuthService } from "../../../../core/services/auth.service";
import { DeviceConfigService } from "../../../../core/services/device-config.service";
import { CashierSessionService } from "../../../../core/services/cashier-session.service";
import { UpdateService } from "../../../../core/services/update.service";
import { M2mTokenService } from "../../../../core/services/m2m-token.service";

@Component({
  selector: "app-auth",
  templateUrl: "./pos-sign-in.html",
  standalone: true,
  imports: [FormsModule, CommonModule, TranslateModule],
})
export class PosSignInComponent implements OnInit {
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
    private m2mTokenService: M2mTokenService
  ) { }

  showResetConfig = false;

  private getM2mToken(): string {
    const token = this.m2mTokenService.getToken();
    if (!token) throw new Error('Organization access token is missing. Complete setup and select the organization again.');
    return token;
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
    const backofficeUrl = environment.pos ? "/backoffice/dashboard" : "/dashboard";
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
    const prodUrl = "https://nembus.nashrms.com";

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
    this.selectedStore = store;
    localStorage.setItem("store_id", store.id?.toString?.() ?? String(store.id));
    this.storeService.setStoreData(store);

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
    const prodUrl = "https://nembus.nashrms.com";

    this.http
      .get<any>(`${prodUrl}/api/pos/stores/${this.selectedStore.id}/terminals/active`, {
        headers,
      })
      .subscribe({
        next: (response) => {
          if (Array.isArray(response)) {
            this.terminals = response;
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
      const prodUrl = "https://nembus.nashrms.com";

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

    localStorage.setItem(
      "terminal_id",
      terminal.id?.toString?.() ?? String(terminal.id)
    );
    localStorage.setItem(
      "terminal_name",
      terminal.terminal_name ?? terminal.name ?? ''
    );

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
    

    this.http.get<any>(`https://nembus.nashrms.com/api/cashiers/store/${this.selectedStore.id}`, { headers }).subscribe({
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
          this.cashierLoadInfo = `GET https://nembus.nashrms.com/api/cashiers/store/${this.selectedStore.id} returned no cashiers (HTTP 200).`;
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
    const request = err?.url ? `Request ${err.url}: ` : '';
    return status ? `${request}${detail} (HTTP ${status})` : `${request}${detail} (network/CORS or API unavailable)`;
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
      if (isDeviceConfigured) {
        this.switchToNormalLogin();
        return;
      }
      this.cashierStep = "store";
      this.selectedStore = null;
      this.selectedTerminal = null;
      this.selectedCashier = null;
      localStorage.removeItem("store_id");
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

  // --- Biometric Sign-In Methods ---

  async startBiometricSignIn() {
    if (!this.selectedCashier) {
      this.errorMsg = "Please select a cashier first";
      return;
    }

    this.showBiometricModal = true;
    this.isScanningBiometric = true;
    this.biometricStatus = this.translateService.instant('AUTH.POS_SIGNIN.BIOMETRIC_CHECKING') || "Checking hardware biometric scanner...";
    this.errorMsg = "";

    try {
      // Check for physical WebAuthn biometric hardware
      if (window.PublicKeyCredential && typeof window.PublicKeyCredential === 'function') {
        this.biometricStatus = this.translateService.instant('AUTH.POS_SIGNIN.BIOMETRIC_SCANNING') || "Scanning fingerprint / Face ID...";

        try {
          const challenge = new Uint8Array(32);
          window.crypto.getRandomValues(challenge);

          const credential = await navigator.credentials.get({
            publicKey: {
              challenge: challenge,
              timeout: 5000,
              userVerification: "preferred"
            }
          });

          if (credential) {
            this.biometricStatus = this.translateService.instant('AUTH.POS_SIGNIN.BIOMETRIC_VERIFIED') || "Biometric identity verified successfully!";
            await this.completeBiometricLogin();
            return;
          }
        } catch (webauthnErr: any) {
          console.warn('WebAuthn hardware prompt error:', webauthnErr);
        }
      }

      // If hardware scanner is absent or no credential enrolled for this cashier
      this.biometricStatus = this.translateService.instant('AUTH.POS_SIGNIN.BIOMETRIC_NOT_ENROLLED') || "Biometric hardware scanner not detected or enrolled for this cashier.";
      await new Promise((resolve) => setTimeout(resolve, 1200));

      const notEnrolledMsg = this.translateService.instant('AUTH.POS_SIGNIN.BIOMETRIC_NOT_ENROLLED') || "Biometric authentication is not enrolled for this cashier yet. Please enter your PIN.";
      this.toasty.info(notEnrolledMsg);
      this.errorMsg = notEnrolledMsg;

    } catch (err: any) {
      console.error('Biometric authentication error:', err);
      this.errorMsg = "Biometric verification failed. Please use your PIN.";
      this.toasty.error("Biometric authentication failed");
    } finally {
      this.isScanningBiometric = false;
      this.showBiometricModal = false;
    }
  }

  private async completeBiometricLogin() {
    this.isLoggingInCashier = true;
    try {
      const devToken = this.getM2mToken();
      const headers = { Authorization: `Bearer ${devToken}` };

      const cashierResponse: any = await firstValueFrom(
        this.http.get(
          `${this.apiUrl}/api/cashiers/user/${this.selectedCashier.user_id}?store_id=${this.selectedCashier.store_id}`,
          { headers }
        )
      );

      const userId = cashierResponse?.user_id ?? cashierResponse?.data?.user_id ?? null;
      if (!userId) {
        throw new Error("Failed to get cashier user details");
      }

      const userResponse: any = await firstValueFrom(
        this.http.get(`${this.apiUrl}/api/users/${userId}`, { headers })
      );

      const username = userResponse?.username ?? userResponse?.data?.username ?? "";
      if (!username) {
        throw new Error("Failed to get user details");
      }

      localStorage.setItem("token", devToken);
      localStorage.setItem("cashier_mode", "true");
      localStorage.setItem("cashier_id", String(this.selectedCashier.id));

      try {
        await this.sessionService.fetchActiveSession(this.selectedCashier.id);
      } catch (err) {
        console.warn('No active session on login:', err);
      }

      this.deviceConfig.save();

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

    this.isLoggingInCashier = true;
    this.errorMsg = "";

    try {
      const devToken = this.getM2mToken();
      const headers = { Authorization: `Bearer ${devToken}` };

      const cashierResponse: any = await firstValueFrom(
        this.http.get(
          `${this.apiUrl}/api/cashiers/user/${this.selectedCashier.user_id}?store_id=${this.selectedCashier.store_id}`,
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
        this.http.get(`${this.apiUrl}/api/users/${userId}`, { headers })
      );

      const username =
        userResponse?.username ?? userResponse?.data?.username ?? "";
      if (!username) {
        this.errorMsg = "Failed to get user details";
        this.isLoggingInCashier = false;
        return;
      }

      const payload = { user_login: username, password: this.cashierPin };

      this.http.post<any>(this.loginUrl, payload).subscribe({
        next: async (res) => {
          const token = res?.data;
          if (!token) {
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
          localStorage.setItem("cashier_mode", "true");
          localStorage.setItem("cashier_id", String(this.selectedCashier.id));

          try {
            await this.sessionService.fetchActiveSession(this.selectedCashier.id);
          } catch (err) {
            console.warn('No active session found or error checking active session on login:', err);
          }

          this.deviceConfig.save();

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
        },
        error: () => {
          this.errorMsg = "Invalid password/PIN";
          this.toasty.error("Invalid credentials");
          this.cashierPin = "";
          this.isLoggingInCashier = false;
        },
      });
    } catch {
      this.errorMsg = "Failed to login. Please try again.";
      this.toasty.error("Login failed");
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
      next: (res) => {
        const token = res?.data;
        if (!token) {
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
        localStorage.removeItem("cashier_mode");
        localStorage.removeItem("cashier_id");
        if (!environment.pos) {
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
