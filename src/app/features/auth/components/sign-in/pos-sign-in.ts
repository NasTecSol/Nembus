import { CommonModule } from "@angular/common";
import { HttpClient } from "@angular/common/http";
import { Component, OnInit } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { jwtDecode } from "jwt-decode";
import { firstValueFrom } from "rxjs";
import { environment } from "../../../../../environments/environment";
import { StoreService } from "../../../../core/services/store.service";
import { ToastyService } from "../../../../core/services/toasty.service";
import { TranslateModule } from "@ngx-translate/core";
import { AuthService } from "../../../../core/services/auth.service";
import { DeviceConfigService } from "../../../../core/services/device-config.service";
import { CashierSessionService } from "../../../../core/services/cashier-session.service";

@Component({
  selector: "app-auth",
  templateUrl: "./pos-sign-in.html",
  standalone: true,
  imports: [FormsModule, CommonModule, TranslateModule],
})
export class PosSignInComponent implements OnInit {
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

  terminals: any[] = [];
  selectedTerminal: any = null;
  loadingTerminals = false;

  cashiers: any[] = [];
  selectedCashier: any = null;
  loadingCashiers = false;
  cashierPin = "";

  // TODO: replace with real flow; kept to match provided POS code.
  hardcodedToken =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJjbGllbnRfaWQiOiJwb3MtQXBwIiwiY2xpZW50X25hbWUiOiJwb3MtQXBwIiwiZXhwIjoxOTQyMTMyNTE1LCJpYXQiOjE3ODQzNjYxMTUsImlzX20ybSI6dHJ1ZSwiaXNzIjoibmVtYnVzLWFwaSIsInNjb3BlcyI6WyJwcm9kdWN0czpyZWFkIiwib3JkZXJzOndyaXRlIl0sInN1YiI6InBvcy1BcHAiLCJ0ZW5hbnRfaWQiOiJxaXRhZiJ9.W0YuGhbRFwXUjGEQ8qbXLTuVmyQB0zjt8iRBdiSDDgw";
  private loginUrl = `${this.apiUrl}/api/auth/login`;

  constructor(
    private router: Router,
    private toasty: ToastyService,
    private http: HttpClient,
    private storeService: StoreService,
    private authService: AuthService,
    private deviceConfig: DeviceConfigService,
    private sessionService: CashierSessionService
  ) { }

  ngOnInit(): void {
    // Direct login view: no tenant selection/fetching.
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
    this.cashierStep = "store";
    this.errorMsg = "";
    this.fetchStores();
  }

  switchToNormalLogin() {
    this.showCashierLogin = false;
    this.cashierStep = "store";
    this.errorMsg = "";
    this.cashierPin = "";
    this.selectedStore = null;
    this.selectedTerminal = null;
    this.selectedCashier = null;
  }

  fetchStores() {
    this.loadingStores = true;
    const headers = { Authorization: `Bearer ${this.hardcodedToken}` };

    this.http.get<any>(`${this.apiUrl}/api/stores`, { headers }).subscribe({
      next: (response) => {
        if (Array.isArray(response)) {
          this.stores = response.filter((s) => s.is_active);
        } else if (response?.data && Array.isArray(response.data)) {
          this.stores = response.data.filter((s: any) => s.is_active);
        } else {
          this.stores = [];
        }
        this.loadingStores = false;
      },
      error: () => {
        this.errorMsg = "Failed to load stores. Please try again.";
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

  fetchTerminals() {
    if (!this.selectedStore?.id) return;

    this.loadingTerminals = true;
    const headers = { Authorization: `Bearer ${this.hardcodedToken}` };

    this.http
      .get<any>(`${this.apiUrl}/api/pos/stores/${this.selectedStore.id}/terminals/active`, {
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
          }
          this.loadingTerminals = false;
        },
        error: () => {
          this.errorMsg = "Failed to load terminals. Please try again.";
          this.loadingTerminals = false;
        },
      });
  }

  selectTerminal(terminal: any) {
    this.selectedTerminal = terminal;
    localStorage.setItem(
      "terminal_id",
      terminal.id?.toString?.() ?? String(terminal.id)
    );
    // Persist terminal_name so print receipts and session display work correctly
    localStorage.setItem(
      "terminal_name",
      terminal.terminal_name ?? terminal.name ?? ''
    );
    this.errorMsg = "";
    this.cashierStep = "cashier";
    this.fetchCashiers();
  }

  fetchCashiers() {
    this.loadingCashiers = true;
    const headers = { Authorization: `Bearer ${this.hardcodedToken}` };

    this.http.get<any>(`${this.apiUrl}/api/cashiers/all`, { headers }).subscribe({
      next: (response) => {
        if (Array.isArray(response)) {
          this.cashiers = response;
        } else if (response?.data && Array.isArray(response.data)) {
          this.cashiers = response.data;
        } else {
          this.cashiers = [];
        }
        this.loadingCashiers = false;
      },
      error: () => {
        this.errorMsg = "Failed to load cashiers. Please try again.";
        this.loadingCashiers = false;
      },
    });
  }

  selectCashier(cashier: any) {
    this.selectedCashier = cashier;
    this.errorMsg = "";
    this.cashierPin = "";
    this.cashierStep = "login";
  }

  goBackCashierStep() {
    if (this.cashierStep === "terminal") {
      this.cashierStep = "store";
      this.selectedStore = null;
      this.selectedTerminal = null;
      this.selectedCashier = null;
      localStorage.removeItem("store_id");
    } else if (this.cashierStep === "cashier") {
      this.cashierStep = "terminal";
      this.selectedTerminal = null;
      this.selectedCashier = null;
      localStorage.removeItem("terminal_id");
    } else if (this.cashierStep === "login") {
      this.cashierStep = "cashier";
      this.selectedCashier = null;
      this.cashierPin = "";
    }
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
      const headers = { Authorization: `Bearer ${this.hardcodedToken}` };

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

          // Check for any active session already open for this cashier on the backend
          try {
            await this.sessionService.fetchActiveSession(this.selectedCashier.id);
          } catch (err) {
            console.warn('No active session found or error checking active session on login:', err);
          }

          // Persist device-level setup to disk so it survives Wails restarts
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
        localStorage.removeItem("store_id");
        localStorage.removeItem("terminal_id");
        localStorage.removeItem("store_data");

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

