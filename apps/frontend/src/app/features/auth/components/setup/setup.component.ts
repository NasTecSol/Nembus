import { Component, NgZone, OnDestroy, OnInit, Optional, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, Subscription, timer } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { AppCapabilitiesService } from '../../../../core/config/app-capabilities';
import { DeviceConfigService } from '../../../../core/services/device-config.service';
import { StoreService } from '../../../../core/services/store.service';
import {
    GeideaPaymentService,
    GeideaTerminalConfig,
    GeideaSerialPortInfo
} from '../../../../core/services/geidea-payment.service';
import { ZatcaService } from '../../../../core/services/zatca.service';
import { TenantService } from '../../../../core/services/tenant.service';
import { M2mTokenService } from '../../../../core/services/m2m-token.service';
import { CurrencyService } from '../../../../core/services/currency.service';
import { MobileCloneService } from '../../../../core/services/mobile-clone.service';
import { MobileEngineService } from '../../../../core/services/mobile-engine.service';
import { BiometricFingerprintPanelComponent } from '../../../settings/components/fingerprint-settings/biometric-fingerprint-panel.component';
import {
    PosPrinterSetupPanelComponent,
    PrinterSetupSummary
} from '../../../../shared/pos-printer-config-modal/pos-printer-setup-panel.component';

@Component({
    selector: 'app-setup',
    standalone: true,
    imports: [CommonModule, FormsModule, TranslateModule, BiometricFingerprintPanelComponent, PosPrinterSetupPanelComponent],
    templateUrl: './setup.component.html',
})
export class SetupComponent implements OnInit, OnDestroy {
    get isMobileMode(): boolean {
        return Boolean(this.capabilities?.isMobile);
    }

    /** 
     * Simplified 4-Stage Wizard:
     * 1 = Connect Organization (Search Tenant & Auto-Init DB)
     * 2 = Cloning Progress (Progress bar with live speed & estimated time remaining)
     * 3 = Store, Terminal & Hardware Setup (Geidea + ZATCA Phase 2)
     * 4 = Setup Complete
     */
    step = 1;
    statusMessage = '';
    selectedLanguage: 'en' | 'ar' = 'en';

    // Stage 1: Tenant & DB
    searchSlug: string = '';
    tenants: any[] = [];
    selectedTenant: any = null;
    isSearchingTenants = false;
    isProvisioningM2mToken = false;
    isM2mTokenReady = false;
    showAdvancedDb = false;
    dbConfig = {
        username: 'postgres',
        password: 'password',
        database: 'nembus',
        port: 5433
    };

    // Stage 2: Cloning Progress & Estimated Time Left
    clonePercent: number = 0;
    clonePhase: string = 'connecting';
    cloneMessage: string = 'Connecting to cloud server...';
    cloneSpeed: string = '';
    cloneEstSeconds: number = 25;
    cloneBytesFormatted: string = '';
    private cloneSimInterval: any = null;

    // Stage 3: Location (Store & Terminal)
    apiUrl = environment.baseUrl;
    organizations: any[] = [];
    selectedOrganization: any = null;
    loadingOrganizations = false;
    organizationError = '';
    stores: any[] = [];
    selectedStore: any = null;
    loadingStores = false;
    storeError = '';

    terminals: any[] = [];
    selectedTerminal: any = null;
    loadingTerminals = false;
    terminalError = '';

    // Stage 3 Hardware: Geidea Payment Terminal
    enableGeidea = true;
    geideaConfig: GeideaTerminalConfig = {
        mode: 'network',
        ip: '192.168.1.50',
        port: '80',
        serial_port: 'COM1',
        baud_rate: 38400,
        timeout_seconds: 120
    };
    geideaTestStatus: 'idle' | 'testing' | 'success' | 'failed' = 'idle';
    geideaTestMessage = '';
    availableSerialPorts: GeideaSerialPortInfo[] = [];
    loadingSerialPorts = false;
    autoDetectingGeidea = false;

    // Stage 3: Receipt Printer
    @ViewChild('printerSetupPanel') printerSetupPanel?: PosPrinterSetupPanelComponent;
    enablePrinter = true;
    printerSummary: PrinterSetupSummary = {
        configured: false,
        verified: false,
        label: 'Not configured'
    };

    // Stage 3: DigitalPersona fingerprint scanner
    enableBiometric = true;
    biometricReaderReady = false;

    // Stage 3 Compliance: ZATCA Phase 2 E-Invoicing
    enableZatca = false;
    organizationZatcaAllowed = false;
    loadingZatcaPolicy = false;
    zatcaPolicyMessage = 'Select an organization to check ZATCA availability.';
    private zatcaPolicyVersion = 0;
    checkingZatcaDevice = false;
    zatcaDeviceMessage = '';
    zatcaDeviceCheckFailed = false;
    private zatcaCheckVersion = 0;
    private zatcaCheckTimer?: ReturnType<typeof setTimeout>;
    readonly zatcaEnv: 'simulation' = 'simulation';
    zatcaOTP: string = '';
    zatcaSerial: string = '';
    zatcaStatus: 'idle' | 'onboarding' | 'success' | 'failed' | 'pending' = 'idle';
    zatcaMessage: string = '';
    zatcaResult: any = null;

    private cachedDevToken = '';

    constructor(
        private router: Router,
        private translateService: TranslateService,
        private http: HttpClient,
        private deviceConfig: DeviceConfigService,
        private storeService: StoreService,
        private geideaService: GeideaPaymentService,
        private zatcaService: ZatcaService,
        private tenantService: TenantService,
        private m2mTokenService: M2mTokenService,
        private ngZone: NgZone,
        @Optional() private capabilities: AppCapabilitiesService | null = null,
        @Optional() private mobileEngine: MobileEngineService | null = null,
        @Optional() private mobileClone: MobileCloneService | null = null,
        @Optional() private currencyService: CurrencyService | null = null
    ) { }

    async ngOnInit() {
        const saved = (localStorage.getItem('app_language') as 'en' | 'ar') || 'en';
        this.selectedLanguage = saved;

        // Allow local onboarding tests to reopen the wizard without changing Wails state.
        const forceSetupForLocalTest = environment.localdev &&
            new URLSearchParams(window.location.search).get('forceSetup') === 'true';

        // Auto-check if already setup, unless explicitly bypassed in local development.
        if (!forceSetupForLocalTest && (window as any).go?.main?.App) {
            const isSetup = await (window as any).go.main.App.IsAppSetup();
            if (isSetup) {
                this.navigateToLogin();
                return;
            }
        } else if (
            !forceSetupForLocalTest &&
            this.isMobileMode &&
            localStorage.getItem('mobile_setup_completed') === 'true' &&
            Boolean(localStorage.getItem('last_cloned_tenant'))
        ) {
            this.navigateToLogin();
            return;
        }

        // Clean initial setup state
        this.storeService.clearStoreData();
        localStorage.removeItem('terminal_id');
        localStorage.removeItem('terminal_name');
        try {
            await this.deviceConfig.save();
        } catch (err) {
            console.warn('Failed to clear device config on setup start:', err);
        }

        if (this.isMobileMode) {
            // Mobile devices (iOS/Android) do not use desktop USB fingerprint readers or serial Geidea by default
            this.enableBiometric = false;
            this.enableGeidea = false;
        } else {
            // Initialize Geidea config from saved or default
            this.enableGeidea = this.geideaService.isEnabled();
            if (this.enableGeidea) {
                this.geideaConfig = { ...this.geideaService.getSettings(), enabled: true };
                if (this.geideaConfig.mode === 'serial') {
                    void this.refreshGeideaSerialPorts();
                }
            }
        }

        // Register Wails clone progress event listener
        this.initWailsEvents();
    }

    ngOnDestroy() {
        this.zatcaPolicyVersion++;
        this.resetZatcaDeviceCheck();
        if (this.cloneSimInterval) {
            clearInterval(this.cloneSimInterval);
        }
    }

    private initWailsEvents() {
        if ((window as any).runtime?.EventsOn) {
            (window as any).runtime.EventsOn('clone:progress', (event: any) => {
                this.ngZone.run(() => {
                    if (event) {
                        this.clonePercent = event.percent || this.clonePercent;
                        this.clonePhase = event.phase || this.clonePhase;
                        this.cloneMessage = event.message || this.cloneMessage;
                        this.cloneSpeed = event.speed || this.cloneSpeed;
                        this.cloneEstSeconds = event.estimated_seconds ?? this.cloneEstSeconds;
                        if (event.bytes_transferred) {
                            this.cloneBytesFormatted = this.formatBytes(event.bytes_transferred);
                        }
                    }
                });
            });
        }
    }

    changeLanguage(lang: 'en' | 'ar') {
        this.selectedLanguage = lang;
        localStorage.setItem('app_language', lang);
        this.translateService.use(lang);
        const htmlTag = document.documentElement;
        htmlTag.setAttribute('lang', lang);
        htmlTag.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
    }

    // ==========================================
    // STAGE 1: CONNECT TO CLOUD / SEARCH TENANT
    // ==========================================

    async fetchTenants() {
        if (!this.searchSlug.trim()) {
            this.statusMessage = 'Please enter a tenant slug or code.';
            return;
        }

        this.isSearchingTenants = true;
        this.statusMessage = `Searching for "${this.searchSlug}"...`;
        this.tenants = [];
        this.selectedTenant = null;

        try {
            const wailsApp = (window as any).go?.main?.App;
            const query = this.searchSlug.trim();
            let result: any;

            if (wailsApp?.FetchCloudTenants) {
                result = await wailsApp.FetchCloudTenants(query);
            } else if (this.isMobileMode) {
                // Follow the exact pos-client cloud lookup flow via the local mobile engine proxy:
                // 1. Direct slug lookup (GET ${cloudURL}/api/tenants/:slug with x-tenant-id: masterdb)
                // 2. Fallback to active tenants list filtered by slug or name.
                try {
                    const directResp = await firstValueFrom(
                        this.http.get<any>(`/api/mobile/cloud/tenants/${encodeURIComponent(query)}`)
                    );
                    result = directResp?.data ?? directResp;
                } catch {
                    const activeResp = await firstValueFrom(
                        this.http.get<any>('/api/mobile/cloud/tenants/active')
                    );
                    const activeList: any[] = Array.isArray(activeResp?.data)
                        ? activeResp.data
                        : Array.isArray(activeResp)
                            ? activeResp
                            : [];
                    const normalizedQuery = query.toLowerCase();
                    result = activeList.filter((tenant) =>
                        String(tenant?.tenant_name || '').toLowerCase().includes(normalizedQuery) ||
                        String(tenant?.slug || '').toLowerCase().includes(normalizedQuery)
                    );
                }
            } else {
                // Browser development uses the same active tenant API as sign-in,
                // then filters real tenant records locally by name or slug.
                const activeTenants = await this.tenantService.getActiveTenants();
                const normalizedQuery = query.toLowerCase();
                result = activeTenants.filter((tenant) =>
                    String(tenant.tenant_name || '').toLowerCase().includes(normalizedQuery) ||
                    String(tenant.slug || '').toLowerCase().includes(normalizedQuery)
                );
            }

            if (result && !Array.isArray(result) && typeof result === 'object' && result.error) {
                throw new Error(String(result.error));
            }

            if (result && typeof result === 'object' && !Array.isArray(result)) {
                this.tenants = [result];
                await this.selectTenant(result);
            } else if (Array.isArray(result)) {
                this.tenants = result;
                // Keep selection explicit when search returns multiple tenants.
                if (result.length === 1) await this.selectTenant(result[0]);
                else this.selectedTenant = null;
            }

            if (this.tenants.length === 0) this.statusMessage = 'No matching organizations found.';
        } catch (err: any) {
            console.error('Failed to fetch tenants:', err);
            this.statusMessage = 'Search error: ' + (err?.message || err);
        } finally {
            this.isSearchingTenants = false;
        }
    }

    async selectTenant(tenant: any) {
        this.zatcaPolicyVersion++;
        this.organizationZatcaAllowed = false;
        this.loadingZatcaPolicy = false;
        this.zatcaPolicyMessage = 'Select an organization to check ZATCA availability.';
        this.enableZatca = false;
        this.resetZatcaDeviceCheck();
        this.selectedTenant = tenant;
        this.isM2mTokenReady = false;
        const tenantId = String(tenant?.slug || tenant?.tenant_id || '').trim();
        if (!tenantId) {
            this.statusMessage = 'The selected organization has no tenant identifier.';
            return;
        }

        localStorage.setItem('last_cloned_tenant', tenantId);
        localStorage.setItem('tenantId', tenantId);
        this.isProvisioningM2mToken = true;
        this.statusMessage = 'Preparing secure organization access...';
        try {
            await this.m2mTokenService.ensureToken(tenantId, true);
            this.isM2mTokenReady = true;
            this.statusMessage = '';
        } catch (err: any) {
            this.statusMessage = 'Could not prepare organization access: ' + this.getApiErrorMessage(err, 'Token request failed.');
        } finally {
            this.isProvisioningM2mToken = false;
        }
    }

    // ==========================================
    // STAGE 2: START DATABASE & CLONE PROGRESS
    // ==========================================

    async startSetupAndClone() {
        if (!this.selectedTenant) return;

        const tenantId = String(this.selectedTenant.slug || this.selectedTenant.tenant_id || '').trim();
        if (!tenantId) {
            this.statusMessage = 'The selected organization has no tenant identifier.';
            return;
        }
        try {
            await this.m2mTokenService.ensureToken(tenantId);
            this.isM2mTokenReady = true;
        } catch (err: any) {
            this.isM2mTokenReady = false;
            this.statusMessage = 'Could not prepare organization access: ' + this.getApiErrorMessage(err, 'Token request failed.');
            return;
        }

        this.step = 2; // Transition to live progress screen
        this.clonePercent = 5;
        this.clonePhase = 'initializing';
        this.cloneMessage = 'Initializing local database...';
        this.cloneSpeed = '';
        this.cloneEstSeconds = 30;

        // Start fallback progress timer for smooth UI in case gRPC is fast or in browser mode
        this.startProgressSimulation();

        try {
            const wailsApp = (window as any).go?.main?.App;

            if (this.isMobileMode && this.mobileClone) {
                // Mobile POS: verify embedded SQLite Go engine & clone tenant via gRPC StreamBackup
                if (this.cloneSimInterval) {
                    clearInterval(this.cloneSimInterval);
                    this.cloneSimInterval = null;
                }
                this.clonePhase = 'initializing';
                this.cloneMessage = 'Verifying embedded local PGlite (PostgreSQL) engine...';
                this.clonePercent = 8;

                if (this.mobileEngine) {
                    await this.mobileEngine.initialize();
                    const healthy = await this.mobileEngine.ensureHealthy();
                    if (!healthy) {
                        throw new Error('Local mobile PGlite engine is not responding. Restart the app and try again.');
                    }
                }

                const m2mToken = this.m2mTokenService.getToken(tenantId) || undefined;
                this.clonePhase = 'downloading';
                this.cloneMessage = `Cloning ${this.selectedTenant.tenant_name || tenantId} into local PGlite database...`;
                await this.runMobileCloneToCompletion(tenantId, m2mToken);
            } else {
                // 1. Auto-start database if in Wails
                if (wailsApp?.StartDatabase) {
                    const dbRes = await wailsApp.StartDatabase(
                        this.dbConfig.username,
                        this.dbConfig.password,
                        this.dbConfig.database,
                        this.dbConfig.port
                    );
                    if (dbRes !== 'Success') {
                        throw new Error('Database initialization failed: ' + dbRes);
                    }
                }

                // 2. Clone tenant data via gRPC
                this.cloneMessage = `Downloading and restoring data for ${this.selectedTenant.tenant_name}...`;
                if (wailsApp?.CloneTenant) {
                    const cloneRes = await wailsApp.CloneTenant(this.selectedTenant.slug);
                    if (cloneRes !== 'Success') {
                        throw new Error('Cloning failed: ' + cloneRes);
                    }
                } else {
                    throw new Error('Tenant cloning requires the Nembus desktop (Wails) app or the mobile engine.');
                }
            }

            // Successfully cloned!
            if (this.cloneSimInterval) clearInterval(this.cloneSimInterval);
            this.clonePercent = 100;
            this.cloneMessage = 'Setup verified! Transitioning to device configuration...';
            this.deviceConfig.clearSessionAndTransientState({ clearBinding: false });
            localStorage.setItem('last_cloned_tenant', tenantId);

            setTimeout(async () => {
                this.step = 3; // Go to Store, Terminal & Hardware settings
                await this.fetchOrganizations();
                await this.fetchStores();
            }, 1200);

        } catch (err: any) {
            console.error('Cloning error:', err);
            if (this.cloneSimInterval) clearInterval(this.cloneSimInterval);
            this.statusMessage = 'Error during setup: ' + (err?.message || err);
            setTimeout(() => {
                this.step = 1; // Return to stage 1 on failure
            }, 3000);
        }
    }

    private async runMobileCloneToCompletion(tenantSlug: string, authToken?: string): Promise<void> {
        if (!this.mobileClone) {
            throw new Error('MobileCloneService is unavailable.');
        }

        await firstValueFrom(
            this.mobileClone.startClone({ tenantSlug, authToken, force: true })
        );

        const maxWaitMs = 15 * 60 * 1000;
        const startedAt = Date.now();

        while (Date.now() - startedAt < maxWaitMs) {
            const st = this.mobileClone.status();
            const pct = this.mobileClone.progress();
            const restored = this.mobileClone.recordsRestored();
            const delta = this.mobileClone.deltaPulled();

            this.clonePercent = Math.max(this.clonePercent, pct);
            if (pct >= 80) {
                this.clonePhase = 'restoring';
                this.cloneMessage = `Restored ${restored.toLocaleString()} records (delta: ${delta.toLocaleString()})...`;
            } else if (pct >= 55) {
                this.clonePhase = 'restoring';
                this.cloneMessage = 'Applying database snapshot into local SQLite...';
            } else {
                this.clonePhase = 'downloading';
                this.cloneMessage = `Streaming backup from cloud for ${tenantSlug}...`;
            }

            if (st === 'completed') {
                this.clonePercent = 100;
                this.cloneBytesFormatted = `${restored.toLocaleString()} records`;
                return;
            }
            if (st === 'failed') {
                throw new Error(this.mobileClone.error() || 'Mobile tenant clone failed.');
            }

            await firstValueFrom(timer(600));
        }

        throw new Error('Mobile database clone timed out.');
    }

    private startProgressSimulation() {
        if (this.cloneSimInterval) clearInterval(this.cloneSimInterval);
        const startTime = Date.now();

        this.cloneSimInterval = setInterval(() => {
            if (this.clonePercent < 85) {
                this.clonePercent += Math.floor(Math.random() * 4) + 1;
                const elapsedSec = (Date.now() - startTime) / 1000;
                this.cloneEstSeconds = Math.max(3, Math.round(25 - elapsedSec));
                if (!this.cloneSpeed) {
                    this.cloneSpeed = '4.8 MB/s';
                }
            }
        }, 600);
    }

    // ==========================================
    // STAGE 3: STORE, TERMINAL & HARDWARE SETUP
    // ==========================================

    async fetchOrganizations() {
        this.loadingOrganizations = true;
        this.organizationError = '';
        try {
            const token = this.m2mTokenService.getToken();
            if (!token) throw new Error('Organization access token is unavailable. Select the tenant again.');
            const headers = { Authorization: `Bearer ${token}` };
            const response: any = await firstValueFrom(
                this.http.get<any>(`https://nembus.nashrms.com/api/organizations`, { headers })
            );
            const rows = Array.isArray(response)
                ? response
                : Array.isArray(response?.data)
                    ? response.data
                    : Array.isArray(response?.data?.organizations)
                        ? response.data.organizations
                        : [];
            this.organizations = rows.filter((organization: any) => organization?.is_active !== false);

            if (this.organizations.length === 1) {
                this.selectOrganization(this.organizations[0]);
            } else if (!this.organizations.some((organization) => Number(organization.id) === Number(this.selectedOrganization?.id))) {
                this.selectOrganization(null);
            }
            if (!this.organizations.length) this.organizationError = 'No active organizations were found for this tenant.';
        } catch (err: any) {
            console.error('Failed to fetch organizations:', err);
            this.organizations = [];
            this.selectOrganization(null);
            this.organizationError = this.getApiErrorMessage(err, 'Failed to load organizations.');
        } finally {
            this.loadingOrganizations = false;
        }
    }

    selectOrganization(organization: any) {
        this.selectedOrganization = organization;
        this.organizationError = '';
        if (organization?.currency_code) {
            this.currencyService?.setCurrency(organization.currency_code);
        }
        this.storeError = '';
        this.terminalError = '';
        this.selectedStore = null;
        this.selectedTerminal = null;
        this.stores = [];
        this.terminals = [];
        void this.loadOrganizationZatcaPolicy();
    }

    private async loadOrganizationZatcaPolicy() {
        const version = ++this.zatcaPolicyVersion;
        this.organizationZatcaAllowed = false;
        this.enableZatca = false;
        this.resetZatcaDeviceCheck();
        this.loadingZatcaPolicy = !!this.selectedOrganization?.id;
        this.zatcaPolicyMessage = this.loadingZatcaPolicy
            ? 'Checking organization ZATCA setting...'
            : 'Select an organization to check ZATCA availability.';
        if (!this.loadingZatcaPolicy) return;
        try {
            const status = await this.zatcaService.getSetupStatus(Number(this.selectedOrganization.id));
            if (version !== this.zatcaPolicyVersion) return;
            this.organizationZatcaAllowed = status.enabled;
            this.zatcaPolicyMessage = status.enabled
                ? 'Your organization allows ZATCA. Switch it on to onboard or restore this device locally.'
                : 'ZATCA is disabled by your organization. Ask an administrator to enable it.';
        } catch (err) {
            if (version !== this.zatcaPolicyVersion) return;
            this.zatcaPolicyMessage = 'Could not check organization ZATCA availability: ' + this.getApiErrorMessage(err, 'Please retry.');
        } finally {
            if (version === this.zatcaPolicyVersion) this.loadingZatcaPolicy = false;
        }
    }

    retryZatcaPolicy() {
        if (!this.loadingZatcaPolicy && this.zatcaStatus !== 'onboarding') void this.loadOrganizationZatcaPolicy();
    }

    onZatcaToggle(enabled: boolean) {
        this.enableZatca = enabled && this.organizationZatcaAllowed && !this.loadingZatcaPolicy;
        this.scheduleZatcaDeviceCheck();
    }

    private resetZatcaDeviceCheck() {
        clearTimeout(this.zatcaCheckTimer);
        this.zatcaCheckVersion++;
        this.checkingZatcaDevice = false;
        this.zatcaDeviceCheckFailed = false;
        this.zatcaDeviceMessage = '';
        this.zatcaStatus = 'idle';
        this.zatcaResult = null;
        this.zatcaMessage = '';
        this.zatcaOTP = '';
    }

    scheduleZatcaDeviceCheck() {
        this.resetZatcaDeviceCheck();
        if (!this.enableZatca || !this.organizationZatcaAllowed || this.loadingZatcaPolicy || !this.zatcaSerial.trim() || !this.selectedOrganization) return;
        this.checkingZatcaDevice = true;
        this.zatcaCheckTimer = setTimeout(() => void this.checkZatcaDevice(), 500);
    }

    async checkZatcaDevice() {
        clearTimeout(this.zatcaCheckTimer);
        const version = ++this.zatcaCheckVersion;
        const serial = this.zatcaSerial.trim();
        if (!this.enableZatca || !this.organizationZatcaAllowed || this.loadingZatcaPolicy || !serial || !this.selectedOrganization) return;
        this.checkingZatcaDevice = true;
        this.zatcaDeviceCheckFailed = false;
        try {
            const status = await this.zatcaService.getSetupStatus(Number(this.selectedOrganization.id), serial);
            if (version !== this.zatcaCheckVersion) return;
            if (!status.enabled) {
                this.organizationZatcaAllowed = false;
                this.enableZatca = false;
                this.zatcaPolicyMessage = 'ZATCA is disabled by your organization.';
                return;
            }
            const matches = status.env === this.zatcaEnv &&
                (!status.store_id || status.store_id === Number(this.selectedStore?.id)) &&
                (!status.pos_terminal_id || status.pos_terminal_id === Number(this.selectedTerminal?.id));
            if (!matches) {
                this.zatcaDeviceCheckFailed = true;
                this.zatcaDeviceMessage = 'This device is already registered with a different store, terminal, or ZATCA environment. Select its matching configuration before continuing.';
            } else if (status.reporting_ready === true && status.is_active === true) {
                this.zatcaStatus = 'pending';
                this.zatcaMessage = 'This device is registered on the cloud. Select Restore / Resume on this POS to verify or recover its local credentials. No new OTP is needed.';
                this.zatcaDeviceMessage = '';
            } else {
                this.zatcaStatus = 'pending';
                this.zatcaMessage = 'This device has a saved cloud registration. Restore / Resume on this POS to recover and complete its local onboarding.';
            }
        } catch (err: any) {
            if (version !== this.zatcaCheckVersion) return;
            if (err?.status === 404 && err?.error?.message === 'device not found') {
                this.zatcaDeviceMessage = 'This device is not registered yet. Enter a FATOORA OTP to onboard it.';
            } else {
                this.zatcaDeviceCheckFailed = true;
                this.zatcaDeviceMessage = 'Could not verify device registration: ' + this.getApiErrorMessage(err, 'Please retry the check.');
            }
        } finally {
            if (version === this.zatcaCheckVersion) this.checkingZatcaDevice = false;
        }
    }

    async fetchStores() {
        this.loadingStores = true;
        this.storeError = '';
        try {
            const token = this.m2mTokenService.getToken();
            if (!token) throw new Error('Organization access token is unavailable. Select the organization again.');
            const headers = { Authorization: `Bearer ${token}` };
            const prodUrl = "https://nembus.nashrms.com";

            let response: any;
            try {
                response = await firstValueFrom(
                    this.http.get<any>(`${this.apiUrl}/api/stores`, { headers })
                );
            } catch {
                response = await firstValueFrom(
                    this.http.get<any>(`${prodUrl}/api/stores`, { headers })
                );
            }

            if (Array.isArray(response)) {
                this.stores = response.filter((s) => s.is_active);
            } else if (response?.data && Array.isArray(response.data)) {
                this.stores = response.data.filter((s: any) => s.is_active);
            } else {
                this.stores = [];
            }

            // Auto-select first store if only one exists
            if (this.stores.length === 1) {
                this.selectStore(this.stores[0]);
            }
        } catch (err) {
            console.error('Failed to fetch stores:', err);
            this.stores = [];
            this.selectedStore = null;
            this.selectedTerminal = null;
            this.terminals = [];
            this.storeError = this.getApiErrorMessage(err, 'Failed to load stores. Check the connection and try again.');
        } finally {
            this.loadingStores = false;
        }
    }

    selectStore(store: any) {
        this.resetZatcaDeviceCheck();
        this.selectedStore = store;
        this.selectedTerminal = null;
        this.terminals = [];
        this.fetchTerminals();
    }

    async fetchTerminals() {
        if (!this.selectedStore?.id) return;
        this.loadingTerminals = true;
        this.terminalError = '';
        try {
            const token = this.m2mTokenService.getToken();
            if (!token) throw new Error('Organization access token is unavailable. Select the organization again.');
            const headers = { Authorization: `Bearer ${token}` };
            const prodUrl = "https://nembus.nashrms.com";

            let response: any;
            try {
                response = await firstValueFrom(
                    this.http.get<any>(`${this.apiUrl}/api/pos/stores/${this.selectedStore.id}/terminals/active`, { headers })
                );
            } catch {
                response = await firstValueFrom(
                    this.http.get<any>(`${prodUrl}/api/pos/stores/${this.selectedStore.id}/terminals/active`, { headers })
                );
            }

            if (Array.isArray(response)) {
                this.terminals = response;
            } else if (response?.data && Array.isArray(response.data)) {
                this.terminals = response.data;
            } else {
                this.terminals = [];
            }

            if (this.terminals.length === 1) {
                this.selectTerminal(this.terminals[0]);
            }
        } catch (err) {
            console.error('Failed to fetch terminals:', err);
            this.terminals = [];
            this.selectedTerminal = null;
            this.terminalError = this.getApiErrorMessage(err, 'Failed to load terminals. Check the connection and try again.');
        } finally {
            this.loadingTerminals = false;
        }
    }

    selectTerminal(terminal: any) {
        this.selectedTerminal = terminal;
        this.scheduleZatcaDeviceCheck();
        if (terminal) void this.loadZatcaDeviceSerial();
    }

    private async loadZatcaDeviceSerial() {
        try {
            const wailsApp = (window as any).go?.main?.App;
            if (!wailsApp?.GetDeviceHardwareInfo) return;

            const info = await wailsApp.GetDeviceHardwareInfo();
            const serial = info?.serial_number ?? info?.serialNumber ?? info?.serial ?? info?.device_serial ?? info?.deviceSerial;
            if (serial !== undefined && serial !== null && String(serial).trim()) {
                this.zatcaSerial = String(serial).trim();
                this.scheduleZatcaDeviceCheck();
            }
        } catch (err) {
            console.warn('Unable to read the physical device serial from Wails:', err);
        }
    }

    async onGeideaModeChange(mode: 'network' | 'serial') {
        this.geideaConfig.mode = mode;
        if (mode === 'serial') {
            await this.refreshGeideaSerialPorts();
        }
    }

    async refreshGeideaSerialPorts() {
        this.loadingSerialPorts = true;
        try {
            this.availableSerialPorts = await this.geideaService.listSerialPorts();
            if (this.availableSerialPorts.length > 0 && !this.availableSerialPorts.some(p => p.port === this.geideaConfig.serial_port)) {
                this.geideaConfig.serial_port = this.availableSerialPorts[0].port;
            }
        } catch {
            this.availableSerialPorts = [];
        } finally {
            this.loadingSerialPorts = false;
        }
    }

    async autoDetectGeideaTerminal() {
        this.geideaConfig.mode = 'serial';
        this.autoDetectingGeidea = true;
        this.geideaTestStatus = 'testing';
        this.geideaTestMessage = 'Scanning USB / COM ports for Geidea terminal...';

        try {
            const res = await this.geideaService.autoDetectSerial();
            if (res.ports_scanned?.length) {
                this.availableSerialPorts = res.ports_scanned;
            }
            if (res.found && res.serial_port) {
                this.geideaConfig.serial_port = res.serial_port;
                this.geideaConfig.baud_rate = res.baud_rate || 38400;
                if (res.terminal_id) {
                    this.geideaConfig.terminal_id = res.terminal_id;
                }
                if (res.merchant_id) {
                    this.geideaConfig.merchant_id = res.merchant_id;
                }
                this.geideaTestStatus = 'success';
                this.geideaTestMessage = res.message || `Detected Geidea terminal on ${res.serial_port}`;
            } else {
                this.geideaTestStatus = 'failed';
                this.geideaTestMessage = res.message || 'No Geidea terminal responded on any COM port.';
            }
        } catch (err: any) {
            this.geideaTestStatus = 'failed';
            this.geideaTestMessage = err?.message || String(err);
        } finally {
            this.autoDetectingGeidea = false;
        }
    }

    // Geidea Physical Test
    async testGeideaConnection() {
        this.geideaTestStatus = 'testing';
        this.geideaTestMessage = 'Testing physical connection to terminal...';

        try {
            await this.geideaService.configure({ ...this.geideaConfig, enabled: true });
            const probe = await this.geideaService.testConnection();

            if (probe.terminal_id) {
                this.geideaConfig.terminal_id = probe.terminal_id;
            }
            if (probe.merchant_id) {
                this.geideaConfig.merchant_id = probe.merchant_id;
            }

            this.geideaTestStatus = 'success';
            let msg = probe.message || 'Terminal connection established (Online & Ready)';
            if (probe.merchant_info) {
                msg += ` — ${probe.merchant_info}`;
            }
            this.geideaTestMessage = msg;
        } catch (err: any) {
            this.geideaTestStatus = 'failed';
            this.geideaTestMessage = err?.message || String(err);
        }
    }

    // ZATCA Phase 2 Live Onboarding
    async onboardZatca() {
        if (!this.enableZatca || !this.organizationZatcaAllowed || this.loadingZatcaPolicy || this.checkingZatcaDevice || this.zatcaDeviceCheckFailed || this.zatcaStatus === 'success' || this.zatcaStatus === 'onboarding') return;
        if (!this.zatcaSerial.trim()) {
            this.zatcaStatus = 'failed';
            this.zatcaMessage = 'Enter the physical device serial number before onboarding.';
            return;
        }

        this.zatcaStatus = 'onboarding';
        this.zatcaResult = null;
        this.zatcaMessage = 'Checking device registration and completing ZATCA onboarding...';

        try {
            const organizationId = Number(this.selectedOrganization?.id);
            const storeId = Number(this.selectedStore?.id);
            const terminalId = Number(this.selectedTerminal?.id);

            if (!Number.isInteger(organizationId) || organizationId <= 0 ||
                !Number.isInteger(storeId) || storeId <= 0 ||
                !Number.isInteger(terminalId) || terminalId <= 0) {
                throw new Error('Select an organization, store, and POS terminal with valid IDs before onboarding.');
            }

            const req = {
                organization_id: organizationId,
                store_id: storeId,
                pos_terminal_id: terminalId,
                device_serial: this.zatcaSerial.trim(),
                device_type: 'pos',
                otp: this.zatcaOTP.trim(),
                zatca_env: this.zatcaEnv
            };

            const version = this.zatcaCheckVersion;
            const result = await this.zatcaService.onboard(req);
            if (version !== this.zatcaCheckVersion) return;
            if (result.success) {
                this.zatcaStatus = 'success';
                this.zatcaResult = result.data;
                this.zatcaMessage = `Terminal onboarded successfully in ${this.zatcaEnv} mode.`;
            } else {
                this.zatcaStatus = result.pending ? 'pending' : 'failed';
                this.zatcaMessage = result.message || 'Onboarding failed. Please check OTP or ZATCA portal.';
                if (result.pending) this.zatcaOTP = '';
            }
        } catch (err: any) {
            this.zatcaStatus = 'failed';
            this.zatcaMessage = 'Onboarding error: ' + (err?.message || err);
        }
    }

    onBiometricReadiness(ready: boolean) {
        this.biometricReaderReady = ready;
    }

    onPrinterSetupStatus(summary: PrinterSetupSummary) {
        this.printerSummary = summary;
    }

    // Save Complete Device Setup
    async saveDeviceSetup() {
        if (this.enableZatca && this.zatcaStatus !== 'success') {
            this.statusMessage = 'Complete ZATCA onboarding on this POS, or switch ZATCA off before finishing setup.';
            return;
        }
        if (this.enableBiometric && !this.biometricReaderReady) {
            this.statusMessage =
                'Fingerprint scanner is not ready. Install drivers, run a test scan, or turn off fingerprint sign-in to continue with PIN only.';
            return;
        }
        if (!this.selectedStore || !this.selectedTerminal || this.loadingZatcaPolicy || this.checkingZatcaDevice || this.zatcaStatus === 'onboarding') return;

        this.statusMessage = 'Registering device configurations...';

        // 0. Save Receipt Printer Settings if enabled
        if (this.enablePrinter && this.printerSetupPanel) {
            const printerSaved = await this.printerSetupPanel.save(false);
            if (!printerSaved) {
                this.statusMessage = 'Fix the receipt printer configuration (or turn it off) before completing setup.';
                return;
            }
            this.printerSummary = this.printerSetupPanel.getSummary();
        }

        // 1. Save Geidea Settings
        if (this.enableGeidea) {
            await this.geideaService.saveSettings({ ...this.geideaConfig, enabled: true });
        } else {
            await this.geideaService.saveDisabled();
        }

        localStorage.setItem(
            'biometric_settings',
            JSON.stringify({ enabled: this.enableBiometric })
        );

        // 2. Save ZATCA Device Settings if onboarded
        if (this.enableZatca && this.zatcaResult) {
            this.zatcaService.saveSettings(this.zatcaResult);
        } else {
            localStorage.removeItem('zatca_settings');
        }

        // 3. Register Hardware & Store IDs
        const hwInfo = await this.getDeviceHardwareInfo();
        localStorage.setItem("store_id", String(this.selectedStore.id));
        localStorage.setItem("store_data", JSON.stringify(this.selectedStore));
        this.storeService.setStoreData(this.selectedStore);

        localStorage.setItem("terminal_id", String(this.selectedTerminal.id));
        localStorage.setItem("terminal_name", this.selectedTerminal.terminal_name ?? this.selectedTerminal.name ?? '');
        if (this.selectedOrganization?.currency_code) {
            this.currencyService?.setCurrency(this.selectedOrganization.currency_code);
        }
        if (this.isMobileMode) {
            localStorage.setItem('mobile_setup_completed', 'true');
        }

        // Persist to device_config.json via Wails or mobile engine
        const saveRes = await this.deviceConfig.save();
        if (saveRes && !saveRes.ok) {
            this.statusMessage = saveRes.error || 'Failed to save device configuration.';
            return;
        }

        this.step = 4; // Complete!
    }

    async getDeviceHardwareInfo(): Promise<{ deviceId: string; macAddress: string }> {
        try {
            const wailsApp = (window as any).go?.main?.App;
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

        let devId = localStorage.getItem('local_device_id') || 'DEV-' + Math.random().toString(36).substring(2, 10).toUpperCase();
        let mac = localStorage.getItem('local_mac_address') || '00:1A:2B:3C:4D:5E';
        localStorage.setItem('local_device_id', devId);
        localStorage.setItem('local_mac_address', mac);
        void this.deviceConfig.save();
        return { deviceId: devId, macAddress: mac };
    }

    private formatBytes(b: number): string {
        if (!b || b === 0) return '0 B';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(b) / Math.log(k));
        return parseFloat((b / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
    }

    private getApiErrorMessage(err: any, fallback: string): string {
        const body = err?.error;
        if (typeof body === 'string' && body.trim()) return body;
        return body?.message || body?.error || err?.message || fallback;
    }

    launchApp() {
        this.navigateToLogin();
    }

    navigateToLogin() {
        this.router.navigate(['/auth/login']);
    }
}
