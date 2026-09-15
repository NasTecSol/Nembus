import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { OnInit } from '@angular/core';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { DeviceConfigService } from '../../../../core/services/device-config.service';
import { StoreService } from '../../../../core/services/store.service';

@Component({
    selector: 'app-setup',
    standalone: true,
    imports: [CommonModule, FormsModule, TranslateModule],
    templateUrl: './setup.component.html',
    // styleUrl: './setup.component.scss'
})
export class SetupComponent implements OnInit {
    step = 1;
    statusMessage = '';
    tenants: any[] = [];
    selectedTenant: any = null;
    searchSlug: string = '';
    selectedLanguage: 'en' | 'ar' = 'en';

    apiUrl = environment.baseUrl;
    stores: any[] = [];
    selectedStore: any = null;
    loadingStores = false;

    terminals: any[] = [];
    selectedTerminal: any = null;
    loadingTerminals = false;

    private cachedDevToken = '';

    dbConfig = {
        username: 'postgres',
        password: 'password',
        database: 'nembus',
        port: 5433
    };

    constructor(
        private router: Router,
        private translateService: TranslateService,
        private http: HttpClient,
        private deviceConfig: DeviceConfigService,
        private storeService: StoreService
    ) { }

    async ngOnInit() {
        const saved = (localStorage.getItem('app_language') as 'en' | 'ar') || 'en';
        this.selectedLanguage = saved;

        // @ts-ignore
        if (window.go && window.go.main && window.go.main.App) {
            // @ts-ignore
            const isSetup = await window.go.main.App.IsAppSetup();
            if (isSetup) {
                this.navigateToLogin();
                return;
            }
        }

        // Fresh setup / wizard start - clear old configurations to prevent contamination
        this.storeService.clearStoreData();
        localStorage.removeItem('terminal_id');
        localStorage.removeItem('terminal_name');
        try {
            await this.deviceConfig.save();
        } catch (err) {
            console.warn('Failed to clear device config on setup start:', err);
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

    nextStep() {
        this.step++;
        if (this.step === 4) {
            this.fetchTenants();
        }
    }

    prevStep() {
        this.step--;
    }

    async startSetup() {
        this.step = 3;
        this.statusMessage = 'Starting embedded database...';

        try {
            // @ts-ignore
            const result = await window.go.main.App.StartDatabase(
                this.dbConfig.username,
                this.dbConfig.password,
                this.dbConfig.database,
                this.dbConfig.port
            );

            if (result === 'Success') {
                this.statusMessage = 'Database ready. Fetching Cloud Tenants...';
                setTimeout(() => {
                    this.nextStep();
                    this.statusMessage = '';
                }, 1500);
            } else {
                this.statusMessage = 'Error: ' + result;
                setTimeout(() => {
                    this.step = 2;
                }, 3000);
            }
        } catch (err) {
            this.statusMessage = 'Error: ' + err;
            setTimeout(() => {
                this.step = 2;
            }, 3000);
        }
    }

    async fetchTenants() {
        if (!this.searchSlug) {
            this.statusMessage = 'Please enter a tenant slug to search.';
            return;
        }

        this.statusMessage = `Searching for tenant "${this.searchSlug}"...`;
        try {
            // @ts-ignore
            const result = await window.go.main.App.FetchCloudTenants(this.searchSlug);
            if (result && typeof result === 'object' && !Array.isArray(result)) {
                this.tenants = [result];
                this.selectedTenant = result;
            } else if (Array.isArray(result)) {
                this.tenants = result;
            } else {
                this.tenants = [];
                this.statusMessage = 'Error: ' + result;
            }
        } catch (err) {
            this.statusMessage = 'Error: ' + err;
        }
        this.statusMessage = '';
    }

    selectTenant(tenant: any) {
        this.selectedTenant = tenant;
    }

    async confirmClone() {
        if (!this.selectedTenant) return;

        this.step = 5; // Transition to cloning progress
        this.statusMessage = `Cloning tenant: ${this.selectedTenant.tenant_name}...`;

        try {
            // @ts-ignore
            const result = await window.go.main.App.CloneTenant(this.selectedTenant.slug);
            if (result === 'Success') {
                this.statusMessage = 'Cloning complete!';
                // Save slug for automated selection in Login
                localStorage.setItem('last_cloned_tenant', this.selectedTenant.slug);
                setTimeout(() => {
                    this.step = 6; // Go to Store & Terminal selection
                    this.statusMessage = '';
                    this.fetchStores();
                }, 2000);
            } else {
                this.statusMessage = 'Error: ' + result;
                setTimeout(() => {
                    this.step = 4;
                }, 3000);
            }
        } catch (err) {
            this.statusMessage = 'Error: ' + err;
            setTimeout(() => {
                this.step = 4;
            }, 3000);
        }
    }

    async getDevToken(): Promise<string> {
        if (this.cachedDevToken) {
            return this.cachedDevToken;
        }
        try {
            // @ts-ignore
            const wailsApp = window.go?.main?.App;
            if (wailsApp?.GetDevToken) {
                const token = await wailsApp.GetDevToken();
                if (token) {
                    this.cachedDevToken = token;
                    return token;
                }
            }
        } catch (err) {
            console.warn("Wails GetDevToken unavailable in setup:", err);
        }
        try {
            const res = await firstValueFrom(
                this.http.get<{ token: string }>(`${this.apiUrl}/dev/token`)
            );
            if (res?.token) {
                this.cachedDevToken = res.token;
                return res.token;
            }
        } catch (err) {
            console.error("Failed to fetch dev token in setup:", err);
        }
        return "";
    }

    async getDeviceHardwareInfo(): Promise<{ deviceId: string; macAddress: string }> {
        try {
            // @ts-ignore
            const wailsApp = window.go?.main?.App;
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

        // Fallback for browser dev testing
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
        try {
            const token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJjbGllbnRfaWQiOiJwb3MtQXBwIiwiY2xpZW50X25hbWUiOiJwb3MtQXBwIiwiZXhwIjoxOTQ3MjQyMTI2LCJpYXQiOjE3ODk0NzU3MjYsImlzX20ybSI6dHJ1ZSwiaXNzIjoibmVtYnVzLWFwaSIsInNjb3BlcyI6WyJwcm9kdWN0czpyZWFkIiwib3JkZXJzOndyaXRlIl0sInN1YiI6InBvcy1BcHAiLCJ0ZW5hbnRfaWQiOiJxaXRhZjIifQ.xodYBs5gw-zHQqWGxSfZpJGU9SA_dWXLaS1U1HrCqI0";
            const headers = { Authorization: `Bearer ${token}` };
            const prodUrl = "https://nembus.nashrms.com";
            const response: any = await firstValueFrom(
                this.http.get<any>(`${prodUrl}/api/stores`, { headers })
            );
            if (Array.isArray(response)) {
                this.stores = response.filter((s) => s.is_active);
            } else if (response?.data && Array.isArray(response.data)) {
                this.stores = response.data.filter((s: any) => s.is_active);
            } else {
                this.stores = [];
            }
        } catch (err) {
            console.error('Failed to fetch stores in setup:', err);
            this.statusMessage = 'Failed to load stores. Please try again.';
        } finally {
            this.loadingStores = false;
        }
    }

    selectStore(store: any) {
        this.selectedStore = store;
        this.selectedTerminal = null;
        this.terminals = [];
        this.fetchTerminals();
    }

    async fetchTerminals() {
        if (!this.selectedStore?.id) return;
        this.loadingTerminals = true;
        try {
            const token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJjbGllbnRfaWQiOiJwb3MtQXBwIiwiY2xpZW50X25hbWUiOiJwb3MtQXBwIiwiZXhwIjoxOTQ3MjQyMTI2LCJpYXQiOjE3ODk0NzU3MjYsImlzX20ybSI6dHJ1ZSwiaXNzIjoibmVtYnVzLWFwaSIsInNjb3BlcyI6WyJwcm9kdWN0czpyZWFkIiwib3JkZXJzOndyaXRlIl0sInN1YiI6InBvcy1BcHAiLCJ0ZW5hbnRfaWQiOiJxaXRhZjIifQ.xodYBs5gw-zHQqWGxSfZpJGU9SA_dWXLaS1U1HrCqI0";
            const headers = { Authorization: `Bearer ${token}` };
            const prodUrl = "https://nembus.nashrms.com";
            const response: any = await firstValueFrom(
                this.http.get<any>(`${prodUrl}/api/pos/stores/${this.selectedStore.id}/terminals/active`, { headers })
            );
            if (Array.isArray(response)) {
                this.terminals = response;
            } else if (response?.data && Array.isArray(response.data)) {
                this.terminals = response.data;
            } else {
                this.terminals = [];
            }
        } catch (err) {
            console.error('Failed to fetch terminals in setup:', err);
            this.statusMessage = 'Failed to load terminals. Please try again.';
        } finally {
            this.loadingTerminals = false;
        }
    }

    selectTerminal(terminal: any) {
        this.selectedTerminal = terminal;
    }

    async saveDeviceSetup() {
        if (!this.selectedStore || !this.selectedTerminal) return;

        this.statusMessage = 'Registering device with terminal...';
        try {
            const hwInfo = await this.getDeviceHardwareInfo();
            const token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJjbGllbnRfaWQiOiJwb3MtQXBwIiwiY2xpZW50X25hbWUiOiJwb3MtQXBwIiwiZXhwIjoxOTQ3MjQyMTI2LCJpYXQiOjE3ODk0NzU3MjYsImlzX20ybSI6dHJ1ZSwiaXNzIjoibmVtYnVzLWFwaSIsInNjb3BlcyI6WyJwcm9kdWN0czpyZWFkIiwib3JkZXJzOndyaXRlIl0sInN1YiI6InBvcy1BcHAiLCJ0ZW5hbnRfaWQiOiJxaXRhZjIifQ.xodYBs5gw-zHQqWGxSfZpJGU9SA_dWXLaS1U1HrCqI0";
            const headers = { Authorization: `Bearer ${token}` };
            const prodUrl = "https://nembus.nashrms.com";

            const updatePayload = {
                terminal_name: this.selectedTerminal.terminal_name || this.selectedTerminal.name || '',
                is_active: this.selectedTerminal.is_active !== undefined ? this.selectedTerminal.is_active : true,
                device_id: hwInfo.deviceId,
                metadata: {
                    device_id: hwInfo.deviceId,
                    mac_address: hwInfo.macAddress
                }
            };

            await firstValueFrom(
                this.http.put<any>(`${prodUrl}/api/pos/terminals/${this.selectedTerminal.id}`, updatePayload, { headers })
            );
            console.log('Successfully registered terminal on production:', hwInfo);
        } catch (err) {
            console.error('Failed to update terminal association on production:', err);
        }

        localStorage.setItem("store_id", this.selectedStore.id?.toString() ?? String(this.selectedStore.id));
        localStorage.setItem("store_data", JSON.stringify(this.selectedStore));
        this.storeService.setStoreData(this.selectedStore);

        localStorage.setItem("terminal_id", this.selectedTerminal.id?.toString() ?? String(this.selectedTerminal.id));
        localStorage.setItem("terminal_name", this.selectedTerminal.terminal_name ?? this.selectedTerminal.name ?? '');

        await this.deviceConfig.save();
        this.step = 7; // Go to complete
    }

    launchApp() {
        console.log('App launched - navigating to login');
        this.router.navigate(['/auth/login']);
    }

    navigateToLogin() {
        console.log('Navigating to login from setup...');
        this.router.navigate(['/auth/login']).then(success => {
            console.log('Navigation success:', success);
            console.log('Current URL:', this.router.url);
        });
    }
}
