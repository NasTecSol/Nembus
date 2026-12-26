# Tier 0 Angular Deterministic Scan

- **Timestamp:** `2026-12-26T18:06:54Z`
- **Repo:** `/Users/nastecsol/Development/harness/worktrees/sprint-sync-17-12-2026`
- **Target:** `apps/frontend/src/app`
- **Files scanned:** `831` · **Findings:** `99` (high=`6`, medium=`78`, low=`15`)

## Counts by Rule
| Rule | Category | Count |
| :--- | :--- | :---: |
| `localstorage-data-mock` | stubs | 64 |
| `silent-catch-error` | stubs | 14 |
| `legacy-ui-markers` | ui_debt | 10 |
| `cloud-pos-boundary-leak` | architecture | 5 |
| `orphan-component` | architecture | 5 |
| `fake-export-save` | stubs | 1 |

## Findings (Top 80 by Severity)

### [HIGH] `cloud-pos-boundary-leak` — `apps/frontend/src/app/app.component.ts:3`
- Cloud Web file imports POS/Wails/PGlite-only module.
```
   1 | // Backwards-compatible root component alias (POS shell).
   2 | // Prefer PosAppComponent (src/app/shells/pos) or CloudAppComponent (src/app/shells/cloud).
   3 | export { PosAppComponent as AppComponent } from './shells/pos/pos-app.component';
```

### [HIGH] `cloud-pos-boundary-leak` — `apps/frontend/src/app/core/services/mobile-engine.service.ts:7`
- Cloud Web file imports POS/Wails/PGlite-only module.
```
   5 | import { environment } from '../../../environments/environment';
   6 | import { APP_CAPABILITIES, AppCapabilities } from '../config/app-capabilities';
   7 | import { PGliteWebBridgeService } from './pglite-web-bridge.service';
   8 | 
   9 | export interface NembusEngineStartOptions {
```

### [HIGH] `cloud-pos-boundary-leak` — `apps/frontend/src/app/core/services/pglite-web-bridge.service.ts:2`
- Cloud Web file imports POS/Wails/PGlite-only module.
```
   1 | import { Injectable, OnDestroy } from '@angular/core';
   2 | import { PGlite } from '@electric-sql/pglite';
   3 | 
   4 | const PGLITE_DATA_DIR = 'idb://nembus-pos';
```

### [HIGH] `fake-export-save` — `apps/frontend/src/app/features/admin/components/org-policies/org-policies.component.ts:235` `[FROZEN]`
- Method `saveTypedPolicy()` shows toast/log without real HTTP, Blob download, or service call.
```
 233 |   }
 234 | 
 235 |   async saveTypedPolicy(policy: OrgPolicyOutput): Promise<void> {
 236 |     const raw = this.draftValues[policy.policy_key] ?? '';
 237 |     let parsed: unknown = raw;
```

### [HIGH] `cloud-pos-boundary-leak` — `apps/frontend/src/app/layout/pos-header/header/header.component.ts:28`
- Cloud Web file imports POS/Wails/PGlite-only module.
```
  26 | import { ClearCart } from '../../../core/store/cart/cart.actions';
  27 | import { ClearRestaurantOrder } from '../../../core/store/restaurant/restaurant-order.actions';
  28 | import { CloseSessionModalComponent } from "../../../features/pos-dashboard/components/close-session-modal/close-session-modal.component";
  29 | import { CashierSessionModalComponent } from "../../../features/pos-dashboard/components/cashier-session-modal/cashier-session-modal.component";
  30 | import { NavMenuItem, NavPermissionService } from '../../../core/services/nav-permission.service';
```

### [HIGH] `cloud-pos-boundary-leak` — `apps/frontend/src/app/layout/pos-header/header/header.component.ts:29`
- Cloud Web file imports POS/Wails/PGlite-only module.
```
  27 | import { ClearRestaurantOrder } from '../../../core/store/restaurant/restaurant-order.actions';
  28 | import { CloseSessionModalComponent } from "../../../features/pos-dashboard/components/close-session-modal/close-session-modal.component";
  29 | import { CashierSessionModalComponent } from "../../../features/pos-dashboard/components/cashier-session-modal/cashier-session-modal.component";
  30 | import { NavMenuItem, NavPermissionService } from '../../../core/services/nav-permission.service';
  31 | import { TranslateModule, TranslateService } from '@ngx-translate/core';
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/auth.service.ts:33`
- Non-session `localStorage.setItem('decoded')` — verify it is not mocking backend persistence.
```
  31 |       if (email === this.mockEmail && password === this.mockPassword) {
  32 |         localStorage.setItem('token', 'mock-jwt-token');
  33 |         localStorage.setItem('decoded', JSON.stringify({ user_id: 'mock', organization_id: 1 }));
  34 |         localStorage.setItem('organization_id', '1');
  35 |         return true;
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/auth.service.ts:44`
- Non-session `localStorage.setItem('decoded')` — verify it is not mocking backend persistence.
```
  42 |     const decodedToken = b;
  43 |     localStorage.setItem('token', token);
  44 |     localStorage.setItem('decoded', JSON.stringify(decodedToken));
  45 |     const orgId = decodedToken?.organization_id ?? decodedToken?.organizationId ?? decodedToken?.org_id ?? decodedToken?.orgId;
  46 |     if (orgId !== undefined && orgId !== null) {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/auth.service.ts:171`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 169 | 
 170 |   getDecodedToken(): any {
 171 |     const decoded = localStorage.getItem('decoded');
 172 |     if (decoded) {
 173 |       try {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/auth.service.ts:190`
- Non-session `localStorage.setItem('decoded')` — verify it is not mocking backend persistence.
```
 188 |         );
 189 |         const decodedObj = JSON.parse(jsonPayload);
 190 |         localStorage.setItem('decoded', JSON.stringify(decodedObj));
 191 |         const orgId = decodedObj?.organization_id ?? decodedObj?.organizationId ?? decodedObj?.org_id ?? decodedObj?.orgId;
 192 |         if (orgId !== undefined && orgId !== null) {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/auth.service.ts:265`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 263 |   isAuthenticated(): boolean {
 264 |     const token = localStorage.getItem('token');
 265 |     const decoded = localStorage.getItem('decoded');
 266 |     return !!(token && decoded);
 267 |   }
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/cart-api.service.ts:44`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
  42 | 
  43 |   private getDecodedToken(): any {
  44 |     const raw = localStorage.getItem('decoded');
  45 |     if (!raw) return {};
  46 |     try {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/cashier-session.service.ts:368`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 366 |       const url = `${this.apiUrl}/api/cashier-sessions/${sessionId}/close`;
 367 |       
 368 |       const decoded = localStorage.getItem('decoded');
 369 |       let closedBy = 1; // Default
 370 |       if (decoded) {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/customer.service.ts:34`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
  32 | 
  33 |   private getOrganizationId(): number {
  34 |     const raw = localStorage.getItem('decoded');
  35 |     if (!raw) return 1;
  36 |     try {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/geidea-payment.service.ts:163`
- Non-session `localStorage.getItem('geidea_settings')` — verify it is not mocking backend persistence.
```
 161 |   public isEnabled(): boolean {
 162 |     try {
 163 |       const raw = localStorage.getItem('geidea_settings');
 164 |       if (!raw) {
 165 |         return true;
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/geidea-payment.service.ts:176`
- Non-session `localStorage.getItem('geidea_settings')` — verify it is not mocking backend persistence.
```
 174 |   public getSettings(): GeideaTerminalConfig {
 175 |     try {
 176 |       const raw = localStorage.getItem('geidea_settings');
 177 |       if (raw) {
 178 |         const parsed = JSON.parse(raw) as GeideaTerminalConfig;
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/geidea-payment.service.ts:190`
- Non-session `localStorage.setItem('geidea_settings')` — verify it is not mocking backend persistence.
```
 188 |   public async saveSettings(cfg: GeideaTerminalConfig): Promise<void> {
 189 |     const payload: GeideaTerminalConfig = { ...cfg, enabled: true };
 190 |     localStorage.setItem('geidea_settings', JSON.stringify(payload));
 191 |     await this.configure(payload);
 192 |     await this.deviceConfig.save();
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/geidea-payment.service.ts:197`
- Non-session `localStorage.setItem('geidea_settings')` — verify it is not mocking backend persistence.
```
 195 |   /** Persist Geidea as disabled without applying hardware configuration. */
 196 |   public async saveDisabled(): Promise<void> {
 197 |     localStorage.setItem('geidea_settings', JSON.stringify({ enabled: false }));
 198 |     if (this.isWails()) {
 199 |       await this.getWailsApp().GeideaConfigure({ enabled: false, mode: 'network' });
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/geidea-payment.service.ts:205`
- Non-session `localStorage.setItem('geidea_settings')` — verify it is not mocking backend persistence.
```
 203 | 
 204 |   public async configure(cfg: GeideaTerminalConfig): Promise<string> {
 205 |     localStorage.setItem('geidea_settings', JSON.stringify(cfg));
 206 |     if (!this.isWails()) {
 207 |       throw new Error('Geidea hardware configuration requires the Nembus POS desktop app (Wails).');
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/geidea-payment.service.ts:274`
- Non-session `localStorage.setItem('geidea_settings')` — verify it is not mocking backend persistence.
```
 272 |         merchant_id: res.merchant_id || this.getSettings().merchant_id
 273 |       };
 274 |       localStorage.setItem('geidea_settings', JSON.stringify(updated));
 275 |       await this.deviceConfig.save();
 276 |     }
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/kitchen-api.service.ts:48`
- Non-session `localStorage.getItem('kitchen_hub_url')` — verify it is not mocking backend persistence.
```
  46 |   private get baseUrl(): string {
  47 |     const paired = !!sessionStorage.getItem('kitchen_display_token');
  48 |     const hub = localStorage.getItem('kitchen_hub_url')?.trim().replace(/\/$/, '');
  49 |     // Cloud Back Office must always write station configuration to cloud. The
  50 |     // LAN hub is a mobile-POS transport only; desktop POS talks to its own API.
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/kitchen-api.service.ts:69`
- Non-session `localStorage.getItem('kitchen_hub_url')` — verify it is not mocking backend persistence.
```
  67 |     const send = (url: string) => this.http.request(method, `${url}${path}`, options);
  68 |     return send(this.baseUrl).pipe(catchError(error => {
  69 |       const hub = localStorage.getItem('kitchen_hub_url')?.trim().replace(/\/$/, '');
  70 |       if (displaySession || error?.status !== 0 || !hub || hub === environment.baseUrl.replace(/\/$/, '')) return throwError(() => error);
  71 |       return send(`${environment.baseUrl.replace(/\/$/, '')}/api/kitchen`);
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/kitchen-display.service.ts:72`
- Non-session `localStorage.getItem('kitchen_hub_url')` — verify it is not mocking backend persistence.
```
  70 |       ? await wailsApp.GetLocalDisplayBaseURL()
  71 |       : (window.location.origin.startsWith('http') ? window.location.origin : environment.baseUrl);
  72 |     let lanBaseUrl = localStorage.getItem('kitchen_hub_url')?.trim().replace(/\/$/, '') || '';
  73 |     if (!lanBaseUrl && wailsApp?.GetDisplayLANBaseURL) {
  74 |       try { lanBaseUrl = (await wailsApp.GetDisplayLANBaseURL())?.trim().replace(/\/$/, '') || ''; }
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/zatca.service.ts:266`
- Non-session `localStorage.getItem('zatca_settings')` — verify it is not mocking backend persistence.
```
 264 |   getSettings(): ZatcaDeviceConfig | null {
 265 |     try {
 266 |       const raw = localStorage.getItem('zatca_settings');
 267 |       if (!raw) return null;
 268 |       return JSON.parse(raw);
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/core/services/zatca.service.ts:278`
- Non-session `localStorage.setItem('zatca_settings')` — verify it is not mocking backend persistence.
```
 276 |    */
 277 |   saveSettings(cfg: ZatcaDeviceConfig): void {
 278 |     localStorage.setItem('zatca_settings', JSON.stringify(cfg));
 279 |     void this.deviceConfig.save();
 280 |   }
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/auth/components/setup/setup.component.ts:162`
- Non-session `localStorage.getItem('mobile_setup_completed')` — verify it is not mocking backend persistence.
```
 160 |             !forceSetupForLocalTest &&
 161 |             this.isMobileMode &&
 162 |             localStorage.getItem('mobile_setup_completed') === 'true' &&
 163 |             Boolean(localStorage.getItem('last_cloned_tenant'))
 164 |         ) {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/auth/components/setup/setup.component.ts:961`
- Non-session `localStorage.setItem('mobile_setup_completed')` — verify it is not mocking backend persistence.
```
 959 |         }
 960 |         if (this.isMobileMode) {
 961 |             localStorage.setItem('mobile_setup_completed', 'true');
 962 |         }
 963 | 
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/auth/components/setup/setup.component.ts:991`
- Non-session `localStorage.getItem('local_mac_address')` — verify it is not mocking backend persistence.
```
 989 | 
 990 |         let devId = localStorage.getItem('local_device_id') || 'DEV-' + Math.random().toString(36).substring(2, 10).toUpperCase();
 991 |         let mac = localStorage.getItem('local_mac_address') || '00:1A:2B:3C:4D:5E';
 992 |         localStorage.setItem('local_device_id', devId);
 993 |         localStorage.setItem('local_mac_address', mac);
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/auth/components/setup/setup.component.ts:993`
- Non-session `localStorage.setItem('local_mac_address')` — verify it is not mocking backend persistence.
```
 991 |         let mac = localStorage.getItem('local_mac_address') || '00:1A:2B:3C:4D:5E';
 992 |         localStorage.setItem('local_device_id', devId);
 993 |         localStorage.setItem('local_mac_address', mac);
 994 |         void this.deviceConfig.save();
 995 |         return { deviceId: devId, macAddress: mac };
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/auth/components/sign-in/pos-sign-in-nembus.ts:259`
- Non-session `localStorage.getItem('local_mac_address')` — verify it is not mocking backend persistence.
```
 257 |       localStorage.setItem('local_device_id', devId);
 258 |     }
 259 |     let mac = localStorage.getItem('local_mac_address');
 260 |     if (!mac) {
 261 |       mac = '00:1A:2B:3C:4D:5E';
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/auth/components/sign-in/pos-sign-in-nembus.ts:262`
- Non-session `localStorage.setItem('local_mac_address')` — verify it is not mocking backend persistence.
```
 260 |     if (!mac) {
 261 |       mac = '00:1A:2B:3C:4D:5E';
 262 |       localStorage.setItem('local_mac_address', mac);
 263 |     }
 264 |     void this.deviceConfig.save();
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/auth/components/sign-in/pos-sign-in-nembus.ts:598`
- Non-session `localStorage.setItem('decoded')` — verify it is not mocking backend persistence.
```
 596 | 
 597 |       localStorage.setItem("token", token);
 598 |       localStorage.setItem("decoded", JSON.stringify(decoded));
 599 |       this.authService.syncCurrencyAfterLogin(token, decoded);
 600 |       this.storeService.refreshStorePriceLists();
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/auth/components/sign-in/pos-sign-in-nembus.ts:748`
- Non-session `localStorage.setItem('decoded')` — verify it is not mocking backend persistence.
```
 746 |     try {
 747 |       localStorage.setItem("token", token);
 748 |       localStorage.setItem("decoded", JSON.stringify(decoded));
 749 |       this.authService.syncCurrencyAfterLogin(token, decoded);
 750 |       this.storeService.refreshStorePriceLists();
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/auth/components/sign-in/pos-sign-in-nembus.ts:880`
- Non-session `localStorage.setItem('decoded')` — verify it is not mocking backend persistence.
```
 878 | 
 879 |             localStorage.setItem("token", token);
 880 |             localStorage.setItem("decoded", JSON.stringify(decoded));
 881 |             if (this.capabilities.usesLocalEngine && this.mobileEngine) {
 882 |               await this.mobileEngine.setJwt(token);
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/auth/components/sign-in/pos-sign-in-nembus.ts:974`
- Non-session `localStorage.setItem('decoded')` — verify it is not mocking backend persistence.
```
 972 | 
 973 |         localStorage.setItem("token", token);
 974 |         localStorage.setItem("decoded", JSON.stringify(decoded));
 975 |         if (this.capabilities.usesLocalEngine && this.mobileEngine) {
 976 |           await this.mobileEngine.setJwt(token);
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/auth/components/sign-in/pos-sign-in.ts:259`
- Non-session `localStorage.getItem('local_mac_address')` — verify it is not mocking backend persistence.
```
 257 |       localStorage.setItem('local_device_id', devId);
 258 |     }
 259 |     let mac = localStorage.getItem('local_mac_address');
 260 |     if (!mac) {
 261 |       mac = '00:1A:2B:3C:4D:5E';
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/auth/components/sign-in/pos-sign-in.ts:262`
- Non-session `localStorage.setItem('local_mac_address')` — verify it is not mocking backend persistence.
```
 260 |     if (!mac) {
 261 |       mac = '00:1A:2B:3C:4D:5E';
 262 |       localStorage.setItem('local_mac_address', mac);
 263 |     }
 264 |     void this.deviceConfig.save();
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/auth/components/sign-in/pos-sign-in.ts:598`
- Non-session `localStorage.setItem('decoded')` — verify it is not mocking backend persistence.
```
 596 | 
 597 |       localStorage.setItem("token", token);
 598 |       localStorage.setItem("decoded", JSON.stringify(decoded));
 599 |       this.authService.syncCurrencyAfterLogin(token, decoded);
 600 |       this.storeService.refreshStorePriceLists();
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/auth/components/sign-in/pos-sign-in.ts:749`
- Non-session `localStorage.setItem('decoded')` — verify it is not mocking backend persistence.
```
 747 |     try {
 748 |       localStorage.setItem("token", token);
 749 |       localStorage.setItem("decoded", JSON.stringify(decoded));
 750 |       this.authService.syncCurrencyAfterLogin(token, decoded);
 751 |       this.storeService.refreshStorePriceLists();
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/auth/components/sign-in/pos-sign-in.ts:882`
- Non-session `localStorage.setItem('decoded')` — verify it is not mocking backend persistence.
```
 880 | 
 881 |             localStorage.setItem("token", token);
 882 |             localStorage.setItem("decoded", JSON.stringify(decoded));
 883 |             if (this.capabilities.usesLocalEngine && this.mobileEngine) {
 884 |               await this.mobileEngine.setJwt(token);
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/auth/components/sign-in/pos-sign-in.ts:1001`
- Non-session `localStorage.setItem('decoded')` — verify it is not mocking backend persistence.
```
 999 | 
1000 |         localStorage.setItem("token", token);
1001 |         localStorage.setItem("decoded", JSON.stringify(decoded));
1002 |         if (this.capabilities.usesLocalEngine && this.mobileEngine) {
1003 |           await this.mobileEngine.setJwt(token);
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/cashier-sessions/active-sessions/active-sessions.component.ts:345`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 343 | 
 344 |   private loadCashierName(): void {
 345 |     const decoded = localStorage.getItem('decoded');
 346 |     if (decoded) {
 347 |       try {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/cashier-sessions/active-sessions/active-sessions.component.ts:459`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 457 | 
 458 |       const decoded = (() => {
 459 |         try { return JSON.parse(localStorage.getItem('decoded') ?? '{}'); } catch { return {}; }
 460 |       })();
 461 |       const printerSettings = (() => {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/customers/components/customer-history/customer-history.component.ts:370`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 368 |         return storeData.organization_id;
 369 |       }
 370 |       const rawDecoded = localStorage.getItem('decoded');
 371 |       if (rawDecoded) {
 372 |         const decoded = JSON.parse(rawDecoded);
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/customers/components/receipt/receipt.component.ts:166`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 164 |         }
 165 |       }
 166 |       const decodedStr = localStorage.getItem('decoded');
 167 |       if (decodedStr) {
 168 |         const decoded = JSON.parse(decodedStr);
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/goods-receipts/components/add-goods-receipt/add-goods-receipt.component.ts:126`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 124 | 
 125 |       // 2. User Info from token
 126 |       const decodedStr = localStorage.getItem('decoded');
 127 |       if (decodedStr) {
 128 |         const decoded = JSON.parse(decodedStr);
```

### [MEDIUM] `silent-catch-error` — `apps/frontend/src/app/features/organizations/components/approvals/approval-reference-resolver.service.ts:140`
- Silent `catchError(() => of(...))` swallows backend failures without logging or user feedback.
```
 138 |         }),
 139 |         map(() => undefined),
 140 |         catchError(() => of(undefined)),
 141 |       );
 142 |   }
```

### [MEDIUM] `silent-catch-error` — `apps/frontend/src/app/features/organizations/components/approvals/approval-reference-resolver.service.ts:154`
- Silent `catchError(() => of(...))` swallows backend failures without logging or user feedback.
```
 152 |       }),
 153 |       map(() => undefined),
 154 |       catchError(() => of(undefined)),
 155 |     );
 156 |   }
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/pos-dashboard/bills/components/bill-sidebar/bill-sidebar.component.ts:241`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 239 |             const t = this.transaction as any;
 240 |             const decoded = (() => {
 241 |                 try { return JSON.parse(localStorage.getItem('decoded') ?? '{}'); } catch { return {}; }
 242 |             })();
 243 |             const items = (t.lines || []).map((line: any) => ({
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/pos-dashboard/bills/components/return-modal/return-modal.component.ts:513`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 511 |     try {
 512 |       const decoded = (() => {
 513 |         try { return JSON.parse(localStorage.getItem('decoded') ?? '{}'); } catch { return {}; }
 514 |       })();
 515 |       const printerSettings = (() => {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/pos-dashboard/components/cashier-session-modal/cashier-session-modal.component.ts:211`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 209 |   private loadSessionInfo(): void {
 210 |     // Get cashier name from decoded token or localStorage
 211 |     const decoded = localStorage.getItem('decoded');
 212 |     if (decoded) {
 213 |       try {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/pos-dashboard/components/checkout/checkout.component.ts:795`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 793 |       // Generate QR code for the order receipt and pass it to the display
 794 |       const decoded = (() => {
 795 |         try { return JSON.parse(localStorage.getItem('decoded') ?? '{}'); } catch { return {}; }
 796 |       })();
 797 |       const storeName = decoded?.org_name_en || decoded?.organization_name || '';
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/pos-dashboard/components/checkout/checkout.component.ts:803`
- Non-session `localStorage.getItem('business_type')` — verify it is not mocking backend persistence.
```
 801 |         cartSnapshot?.orderType ||
 802 |         cartSnapshot?.tableName ||
 803 |         (localStorage.getItem('business_type') || '').toLowerCase().includes('restaurant') ||
 804 |         (localStorage.getItem('business_type') || '').toLowerCase().includes('cafe')
 805 |       );
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/pos-dashboard/components/checkout/checkout.component.ts:804`
- Non-session `localStorage.getItem('business_type')` — verify it is not mocking backend persistence.
```
 802 |         cartSnapshot?.tableName ||
 803 |         (localStorage.getItem('business_type') || '').toLowerCase().includes('restaurant') ||
 804 |         (localStorage.getItem('business_type') || '').toLowerCase().includes('cafe')
 805 |       );
 806 |       if (isRestaurantOrder) {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/pos-dashboard/components/checkout/checkout.component.ts:838`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 836 |         try {
 837 |           const decoded = (() => {
 838 |             try { return JSON.parse(localStorage.getItem('decoded') ?? '{}'); } catch { return {}; }
 839 |           })();
 840 |           const madaReceiptData = {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/pos-dashboard/components/checkout/checkout.component.ts:902`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 900 |     // ── Org / printer info from localStorage ────────────────────────────────
 901 |     const decoded = (() => {
 902 |       try { return JSON.parse(localStorage.getItem('decoded') ?? '{}'); } catch { return {}; }
 903 |     })();
 904 |     const printerSettings = (() => {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/pos-dashboard/components/close-session-modal/close-session-modal.component.ts:818`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 816 |       this.cashierName = session.cashier_name || '';
 817 |       if (!this.cashierName) {
 818 |         const decoded = localStorage.getItem('decoded');
 819 |         if (decoded) {
 820 |           try {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/pos-dashboard/components/close-session-modal/close-session-modal.component.ts:1021`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
1019 |       // ── Build thermal printer payload matching receipt structure ──
1020 |       const decoded = (() => {
1021 |         try { return JSON.parse(localStorage.getItem('decoded') ?? '{}'); } catch { return {}; }
1022 |       })();
1023 |       const printerSettings = (() => {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/pos/components/add-terminal/add-terminal.component.ts:261`
- Non-session `localStorage.setItem('geidea_settings')` — verify it is not mocking backend persistence.
```
 259 |           timeout_seconds: 120
 260 |         });
 261 |         localStorage.setItem('geidea_settings', JSON.stringify(eftConfig));
 262 |       }
 263 | 
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/purchase-orders/components/approve-po/approve-po.component.ts:144`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 142 |   getApprovedByUserId(): number {
 143 |     try {
 144 |       const decodedStr = localStorage.getItem('decoded');
 145 |       if (decodedStr) {
 146 |         const decoded = JSON.parse(decodedStr);
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/purchase-orders/components/create-po/create-po.component.ts:128`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 126 |   getCreatedByUserId(): number {
 127 |     try {
 128 |       const decodedStr = localStorage.getItem('decoded');
 129 |       if (decodedStr) {
 130 |         const decoded = JSON.parse(decodedStr);
```

### [MEDIUM] `silent-catch-error` — `apps/frontend/src/app/features/purchase-orders/components/po-detail/po-detail.component.ts:170`
- Silent `catchError(() => of(...))` swallows backend failures without logging or user feedback.
```
 168 |     // Load stores, suppliers, products in parallel then fetch the PO
 169 |     forkJoin({
 170 |       stores: this.poService.getStores(this.organizationId).pipe(catchError(() => of([]))),
 171 |       suppliers: this.poService.getSuppliers(this.organizationId).pipe(catchError(() => of([]))),
 172 |       products: this.poService.getProducts(this.organizationId).pipe(catchError(() => of([])))
```

### [MEDIUM] `silent-catch-error` — `apps/frontend/src/app/features/purchase-orders/components/po-detail/po-detail.component.ts:171`
- Silent `catchError(() => of(...))` swallows backend failures without logging or user feedback.
```
 169 |     forkJoin({
 170 |       stores: this.poService.getStores(this.organizationId).pipe(catchError(() => of([]))),
 171 |       suppliers: this.poService.getSuppliers(this.organizationId).pipe(catchError(() => of([]))),
 172 |       products: this.poService.getProducts(this.organizationId).pipe(catchError(() => of([])))
 173 |     }).subscribe({
```

### [MEDIUM] `silent-catch-error` — `apps/frontend/src/app/features/purchase-orders/components/po-detail/po-detail.component.ts:172`
- Silent `catchError(() => of(...))` swallows backend failures without logging or user feedback.
```
 170 |       stores: this.poService.getStores(this.organizationId).pipe(catchError(() => of([]))),
 171 |       suppliers: this.poService.getSuppliers(this.organizationId).pipe(catchError(() => of([]))),
 172 |       products: this.poService.getProducts(this.organizationId).pipe(catchError(() => of([])))
 173 |     }).subscribe({
 174 |       next: ({ stores, suppliers, products }) => {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/purchase-orders/components/po-detail/po-detail.component.ts:494`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 492 |     let userId = 1;
 493 |     try {
 494 |       const decoded = JSON.parse(localStorage.getItem('decoded') || '{}');
 495 |       userId = Number(decoded.id || decoded.user_id || 1);
 496 |     } catch {}
```

### [MEDIUM] `silent-catch-error` — `apps/frontend/src/app/features/reports/components/stock-valuation/stock-valuation.component.ts:1249`
- Silent `catchError(() => of(...))` swallows backend failures without logging or user feedback.
```
1247 |       .pipe(
1248 |         map((res) => (res?.data ?? res) as InventoryTotals),
1249 |         catchError(() => of(null))
1250 |       );
1251 |   }
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/reports/components/z-report/z-report.component.ts:163`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
 161 |     if (fromTenant) return fromTenant;
 162 |     try {
 163 |       const decoded = JSON.parse(localStorage.getItem('decoded') ?? '{}');
 164 |       return String(decoded?.organization_id ?? decoded?.user_id ?? '1');
 165 |     } catch {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/restaurant/components/active-orders/active-orders.component.ts:100` `[FROZEN]`
- Non-session `localStorage.setItem('kitchen_hub_url')` — verify it is not mocking backend persistence.
```
  98 |     const lanBaseUrl = urlParams.get('lan_base_url')?.trim().replace(/\/$/, '');
  99 |     if (lanBaseUrl && /^https?:\/\//i.test(lanBaseUrl)) {
 100 |       localStorage.setItem('kitchen_hub_url', lanBaseUrl);
 101 |     }
 102 |     this.stationId = sessionStorage.getItem('kitchen_display_station_id') || urlParams.get('station_id');
```

### [MEDIUM] `silent-catch-error` — `apps/frontend/src/app/features/restaurant/components/active-orders/active-orders.component.ts:245` `[FROZEN]`
- Silent `catchError(() => of(...))` swallows backend failures without logging or user feedback.
```
 243 |     this.isLoading = true;
 244 |     forkJoin({
 245 |       tables: this.restaurantApi.getStoreTables(this.storeId).pipe(catchError(() => of([]))),
 246 |       orders: this.restaurantApi
 247 |         .getKdsOrders(this.storeId, 'pending,confirmed,preparing,ready,served')
```

### [MEDIUM] `silent-catch-error` — `apps/frontend/src/app/features/restaurant/components/active-orders/active-orders.component.ts:248` `[FROZEN]`
- Silent `catchError(() => of(...))` swallows backend failures without logging or user feedback.
```
 246 |       orders: this.restaurantApi
 247 |         .getKdsOrders(this.storeId, 'pending,confirmed,preparing,ready,served')
 248 |         .pipe(catchError(() => of([]))),
 249 |       menuItems: this.restaurantApi.getStoreMenu(this.storeId).pipe(catchError(() => of([])))
 250 |     }).subscribe({
```

### [MEDIUM] `silent-catch-error` — `apps/frontend/src/app/features/restaurant/components/active-orders/active-orders.component.ts:249` `[FROZEN]`
- Silent `catchError(() => of(...))` swallows backend failures without logging or user feedback.
```
 247 |         .getKdsOrders(this.storeId, 'pending,confirmed,preparing,ready,served')
 248 |         .pipe(catchError(() => of([]))),
 249 |       menuItems: this.restaurantApi.getStoreMenu(this.storeId).pipe(catchError(() => of([])))
 250 |     }).subscribe({
 251 |       next: ({ tables, orders, menuItems }) => {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/restaurant/components/active-orders/active-orders.component.ts:344` `[FROZEN]`
- Non-session `localStorage.getItem('kitchen_hub_url')` — verify it is not mocking backend persistence.
```
 342 |         // back to the phone when scanned on another device.
 343 |         let base = displayParams.get('lan_base_url')?.trim().replace(/\/$/, '') ||
 344 |           localStorage.getItem('kitchen_hub_url')?.trim().replace(/\/$/, '') || '';
 345 |         const bridge = (window as any)?.go?.main?.App;
 346 |         if (!base && bridge?.GetDisplayLANBaseURL) {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/restaurant/components/kitchen-settings/kitchen-settings.component.ts:196` `[FROZEN]`
- Non-session `localStorage.getItem('kitchen_hub_url')` — verify it is not mocking backend persistence.
```
 194 |   hubStatusError = false;
 195 |   testingHub = false;
 196 |   hubUrl = localStorage.getItem('kitchen_hub_url') || '';
 197 |   printerDeviceId = localStorage.getItem('kitchen_printer_device_id') || '';
 198 |   draft: Partial<KitchenStation> = { code: '', name: '', output_mode: 'display', output_device_id: '', display_order: 0, is_active: true };
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/restaurant/components/kitchen-settings/kitchen-settings.component.ts:264` `[FROZEN]`
- Non-session `localStorage.setItem('kitchen_hub_url')` — verify it is not mocking backend persistence.
```
 262 |     const value = this.hubUrl.trim().replace(/\/$/, '');
 263 |     if (value && !/^https?:\/\//i.test(value)) { this.message = 'Enter a full address starting with http:// or https://.'; return; }
 264 |     if (value) localStorage.setItem('kitchen_hub_url', value); else localStorage.removeItem('kitchen_hub_url');
 265 |     this.hubUrl = value;
 266 |     this.message = value ? 'Cashier computer address saved.' : 'No network address is saved.';
```

### [MEDIUM] `silent-catch-error` — `apps/frontend/src/app/features/restaurant/components/menu-items/menu-items.component.ts:410`
- Silent `catchError(() => of(...))` swallows backend failures without logging or user feedback.
```
 408 |     // 1. Fetch recipes & products catalog in parallel using searchMasterProductCatalog
 409 |     forkJoin({
 410 |       recipes: this.restaurantService.getRecipes(this.storeId).pipe(catchError(() => of([]))),
 411 |       products: this.restaurantService.searchMasterProductCatalog(this.organizationId, "").pipe(catchError(() => of([])))
 412 |     }).subscribe({
```

### [MEDIUM] `silent-catch-error` — `apps/frontend/src/app/features/restaurant/components/menu-items/menu-items.component.ts:411`
- Silent `catchError(() => of(...))` swallows backend failures without logging or user feedback.
```
 409 |     forkJoin({
 410 |       recipes: this.restaurantService.getRecipes(this.storeId).pipe(catchError(() => of([]))),
 411 |       products: this.restaurantService.searchMasterProductCatalog(this.organizationId, "").pipe(catchError(() => of([])))
 412 |     }).subscribe({
 413 |       next: ({ recipes, products }) => {
```

### [MEDIUM] `silent-catch-error` — `apps/frontend/src/app/features/restaurant/components/restaurant-promotions/create-promotion/create-promotion.component.ts:191`
- Silent `catchError(() => of(...))` swallows backend failures without logging or user feedback.
```
 189 |     this.loading = true;
 190 |     forkJoin({
 191 |       items: this.restaurantService.getStoreMenu(this.storeId).pipe(catchError(() => of([]))),
 192 |       categories: this.restaurantService.getMenuCategories(this.storeId).pipe(catchError(() => of([]))),
 193 |       modifiers: this.restaurantService.getModifierGroupsByStore(this.storeId).pipe(catchError(() => of([]))),
```

### [MEDIUM] `silent-catch-error` — `apps/frontend/src/app/features/restaurant/components/restaurant-promotions/create-promotion/create-promotion.component.ts:192`
- Silent `catchError(() => of(...))` swallows backend failures without logging or user feedback.
```
 190 |     forkJoin({
 191 |       items: this.restaurantService.getStoreMenu(this.storeId).pipe(catchError(() => of([]))),
 192 |       categories: this.restaurantService.getMenuCategories(this.storeId).pipe(catchError(() => of([]))),
 193 |       modifiers: this.restaurantService.getModifierGroupsByStore(this.storeId).pipe(catchError(() => of([]))),
 194 |     }).subscribe({
```

### [MEDIUM] `silent-catch-error` — `apps/frontend/src/app/features/restaurant/components/restaurant-promotions/create-promotion/create-promotion.component.ts:193`
- Silent `catchError(() => of(...))` swallows backend failures without logging or user feedback.
```
 191 |       items: this.restaurantService.getStoreMenu(this.storeId).pipe(catchError(() => of([]))),
 192 |       categories: this.restaurantService.getMenuCategories(this.storeId).pipe(catchError(() => of([]))),
 193 |       modifiers: this.restaurantService.getModifierGroupsByStore(this.storeId).pipe(catchError(() => of([]))),
 194 |     }).subscribe({
 195 |       next: (res) => {
```

### [MEDIUM] `localstorage-data-mock` — `apps/frontend/src/app/features/settings/components/print-settings/print-settings.component.ts:30`
- Non-session `localStorage.getItem('decoded')` — verify it is not mocking backend persistence.
```
  28 |       const store = JSON.parse(localStorage.getItem('store_data') || '{}');
  29 |       this.storeId = Number(localStorage.getItem('store_id') || store.id || 0);
  30 |       const decoded = JSON.parse(localStorage.getItem('decoded') || '{}') || {};
  31 |       this.organizationId = Number(store.organization_id || decoded.organization_id || 0);
  32 |       if (!this.organizationId || !this.storeId) throw new Error('Select a store before managing receipt templates.');
```

_... 19 more findings in `angular-scan.json`._
