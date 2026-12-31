import { Component, OnInit, inject } from "@angular/core";
import { Router } from "@angular/router";
import { AuthService } from "../../../../core/services/auth.service";
import { FormsModule } from "@angular/forms";
import { CommonModule } from "@angular/common";
import { TranslateModule } from "@ngx-translate/core";
import { ToastyService } from "../../../../core/services/toasty.service";
import { HttpClient } from '@angular/common/http';
import { jwtDecode } from 'jwt-decode';
import { environment } from "../../../../../environments/environment";
import { TenantService, Tenant } from "../../../../core/services/tenant.service";
import { BiometricScannerService } from "../../../../core/services/biometric-scanner.service";
import { AppCapabilitiesService } from "../../../../core/config/app-capabilities";
import { BofcLayoutService } from "../../../../core/services/bofc-layout.service";
import { UiProfileService } from "../../../../core/services/ui-profile.service";
import { UiThemeService } from "../../../../core/services/ui-theme.service";

@Component({
  selector: "app-auth",
  templateUrl: "./sign-in.html",
  standalone: true,
  imports: [FormsModule, CommonModule, TranslateModule],
})
export class SignInComponent implements OnInit {
  private readonly capabilities = inject(AppCapabilitiesService);
  private readonly uiProfile = inject(UiProfileService);
  private readonly uiTheme = inject(UiThemeService);
  public email = "";
  public password = "";
  public errorMsg = "";
  apiUrl = environment.baseUrl;
  private loginUrl = `${this.apiUrl}/api/auth/login`;

  // Tenant selection variables
  public tenants: Tenant[] = [];
  public filteredTenants: Tenant[] = [];
  public selectedTenant: Tenant | null = null;
  public searchKeyword = "";
  public isLoadingTenants = false;
  public isLoggingIn = false;
  public isScanningBiometric = false;
  public biometricStatus = "";
  public biometricStage: 'reader' | 'capture' | 'verify' | '' = '';

  get biometricProgress(): number {
    switch (this.biometricStage) {
      case 'reader': return 25;
      case 'capture': return 60;
      case 'verify': return 88;
      default: return 0;
    }
  }

  constructor(
    private authService: AuthService,
    private router: Router,
    private toasty: ToastyService,
    private http: HttpClient,
    private tenantService: TenantService,
    private biometricService: BiometricScannerService,
    private bofcLayout: BofcLayoutService
  ) { }

  async ngOnInit() {
    this.isLoadingTenants = true;
    try {
      this.tenants = await this.tenantService.getActiveTenants();
      this.filteredTenants = [...this.tenants];
      
      const savedTenantSlug = localStorage.getItem('last_cloned_tenant');
      if (savedTenantSlug) {
        const matchingTenant = this.tenants.find(t => t.slug === savedTenantSlug);
        if (matchingTenant) {
          this.selectedTenant = matchingTenant;
        }
      }
    } catch (err) {
      console.error('Failed to load active tenants:', err);
      this.toasty.error('Failed to load active tenants');
    } finally {
      this.isLoadingTenants = false;
    }
  }

  filterTenants() {
    if (!this.searchKeyword) {
      this.filteredTenants = [...this.tenants];
    } else {
      const keyword = this.searchKeyword.toLowerCase();
      this.filteredTenants = this.tenants.filter(t => 
        t.tenant_name.toLowerCase().includes(keyword) || 
        t.slug.toLowerCase().includes(keyword)
      );
    }
  }

  selectTenant(tenant: Tenant) {
    this.selectedTenant = tenant;
    localStorage.setItem('last_cloned_tenant', tenant.slug);
    localStorage.setItem('tenantId', tenant.slug);
  }

  changeTenant() {
    this.selectedTenant = null;
    this.searchKeyword = '';
    this.filteredTenants = [...this.tenants];
    localStorage.removeItem('last_cloned_tenant');
    localStorage.removeItem('tenantId');
  }



  onLogin() {
    if (this.isLoggingIn) return;
    if (!this.email || !this.password) {
      this.errorMsg = 'Email and password are required';
      return;
    }
    this.isLoggingIn = true;
    this.errorMsg = '';
    const payload = {
      user_login: this.email,
      password: this.password
    };
    this.http.post<any>(this.loginUrl, payload).subscribe({
      next: (res) => {
        console.log('Login response:', res);
        const token = res?.data;
        if (!token) {
          console.error('Token not found in response', res);
          this.isLoggingIn = false;
          return;
        }
        const decoded: any = jwtDecode(token);
        console.log('Decoded token:', decoded);
        const userId = decoded?.user_id;
        if (!userId) {
          console.error('user_id not found in token');
          this.isLoggingIn = false;
          return;
        }
        this.authService.login(token, decoded);
        const orgId = decoded?.organization_id ?? decoded?.organizationId ?? decoded?.org_id ?? decoded?.orgId;
        if (orgId !== undefined && orgId !== null) {
          localStorage.setItem('organization_id', String(orgId));
        }
        // Cloud Back-Office requests its own surface so POS/mobile-only catalog
        // entries (e.g. restaurant POS → /pos-dashboard/*) never leak into the
        // back-office sidebar. POS/mobile shells keep the unfiltered payload.
        const navSurface = this.capabilities.isCloud ? "?surface=back_office" : "";
        const navUrl = `${this.apiUrl}/api/navigation/user/${userId}${navSurface}`;
        this.http.get<any>(navUrl).subscribe({
          next: (navRes) => {
            console.log('Navigation response:', navRes);
            sessionStorage.setItem('UI-navigations', JSON.stringify(navRes));
            this.uiTheme.applyFromNavigationStorage();
            this.bofcLayout.applyNavigationTheme(navRes);
            this.toasty.success('Login is successful');
            this.isLoggingIn = false;
            const postLoginRoute = this.capabilities.isMobile
              ? '/mobile/launch'
              : this.capabilities.backofficeRoute(this.uiProfile.landingFor('back_office'));
            this.router.navigateByUrl(postLoginRoute);
          },
          error: (navErr) => {
            console.error('Navigation API failed:', navErr);
            this.toasty.error('Failed to load user navigation');
            this.isLoggingIn = false;
          }
        });
      },
      error: (err) => {
        console.error('Login failed:', err);
        this.errorMsg = 'Invalid email or password';
        this.toasty.error('Invalid Credentials');
        this.isLoggingIn = false;
      }
    });
  }

  async onBiometricLogin(): Promise<void> {
    if (this.isScanningBiometric || this.isLoggingIn) return;
    if (!this.selectedTenant) {
      this.errorMsg = 'Select an organization before using fingerprint sign-in.';
      return;
    }
    this.isScanningBiometric = true;
    this.biometricStage = 'reader';
    this.errorMsg = '';
    this.biometricStatus = 'Checking fingerprint reader...';
    try {
      const reader = await this.biometricService.getReaderStatus();
      if (!reader.connected) throw new Error(reader.error || 'Fingerprint reader not available.');
      this.biometricStage = 'capture';
      this.biometricStatus = 'Place your finger on the scanner...';
      const capture = await this.biometricService.captureScan(15000);
      if (!capture.success || !capture.fmd_base64) {
        throw new Error(capture.message || 'Fingerprint capture failed.');
      }
      this.biometricStage = 'verify';
      this.biometricStatus = 'Verifying fingerprint...';
      const result = await this.biometricService.loginWithBiometric(
        capture.fmd_base64,
        this.email.trim() || undefined
      );
      const decoded: any = jwtDecode(result.token);
      const userId = decoded?.user_id || result.user_id;
      if (!userId) throw new Error('The biometric login response did not include a user ID.');
      this.authService.login(result.token, decoded);
      const organizationId = result.organization_id ?? decoded?.organization_id ?? decoded?.organizationId ?? decoded?.org_id ?? decoded?.orgId;
      if (organizationId !== undefined && organizationId !== null) {
        localStorage.setItem('organization_id', String(organizationId));
      }
      const navSurface = this.capabilities.isCloud ? "?surface=back_office" : "";
      const navRes = await new Promise<any>((resolve, reject) => {
        this.http.get<any>(`${this.apiUrl}/api/navigation/user/${userId}${navSurface}`).subscribe({ next: resolve, error: reject });
      });
      sessionStorage.setItem('UI-navigations', JSON.stringify(navRes));
      this.uiTheme.applyFromNavigationStorage();
      this.bofcLayout.applyNavigationTheme(navRes);
      this.toasty.success('Fingerprint sign-in successful');
      const postLoginRoute = this.capabilities.isMobile
        ? '/mobile/launch'
        : this.capabilities.backofficeRoute(this.uiProfile.landingFor('back_office'));
      await this.router.navigateByUrl(postLoginRoute);
    } catch (err: any) {
      this.errorMsg = err?.error?.message || err?.message || 'Fingerprint sign-in failed.';
      this.toasty.error(this.errorMsg);
    } finally {
      this.isScanningBiometric = false;
      this.biometricStatus = '';
      this.biometricStage = '';
    }
  }
}
