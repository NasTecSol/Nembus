import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import { firstValueFrom } from 'rxjs';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';
import { StorefrontAppsService, StorefrontApp } from '../../../../core/services/storefront-apps.service';

@Component({
  selector: 'app-storefront-apps',
  standalone: true,
  imports: [CommonModule, FormsModule, ...ERP_UI_KIT],
  template: `
    <app-erp-page-shell title="Storefront Apps" subtitle="Headless storefront API keys (sf_live_*)">
      <div class="flex justify-between items-center mb-6">
        <h2 class="text-lg font-semibold text-slate-900">Manage Keys</h2>
        <button type="button" (click)="load()" class="rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-200">Refresh</button>
      </div>
      <div class="mb-6 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <input type="text" [(ngModel)]="search" data-testid="storefront-search" placeholder="Search..." class="w-full max-w-sm rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-primary" />
        <div class="flex flex-col gap-2">
          <h3 class="text-xs font-bold text-slate-500 uppercase">Create New Key</h3>
          <div class="flex gap-2">
            <input type="text" [(ngModel)]="draft.name" data-testid="storefront-name" placeholder="App Name" class="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm" />
            <input type="text" [(ngModel)]="draft.origin" data-testid="storefront-origin" placeholder="Origins" class="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm" />
            <div class="flex items-center gap-2 pt-2">
              <input type="checkbox" [(ngModel)]="draft.catalogRead" id="cat" class="h-4 w-4" />
              <label for="cat" class="text-xs font-medium">Catalog</label>
              <button type="button" (click)="create()" [disabled]="saving || !draft.name.trim()" class="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40">Issue</button>
            </div>
          </div>
        </div>
      </div>
      <div *ngIf="issuedKey" class="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-4">
        <div class="flex items-center justify-between text-sm text-amber-800">
          <span>Warning: New keys are generated once.</span>
          <div class="flex items-center gap-4">
            <code class="font-mono bg-white px-2 py-1 rounded border border-amber-200" data-testid="issued-key">{{ issuedKey }}</code>
            <button (click)="copyKey()" class="text-xs font-bold underline">Copy</button>
          </div>
        </div>
      </div>
      <app-erp-table-card [loading]="loading" [empty]="filtered.length === 0" [error]="error" emptyTitle="No storefront apps" emptyDescription="Issue the first sf_live_* key." (retry)="load()">
        <table class="w-full text-left border-collapse">
          <thead><tr class="border-b border-slate-200"><th class="px-4 py-2 text-sm font-semibold">Name</th><th class="px-4 py-2 text-sm font-semibold">Prefix</th><th class="px-4 py-2 text-sm font-semibold">Origins</th><th class="px-4 py-2 text-sm font-semibold">Status</th><th class="px-4 py-2 text-sm font-semibold">Last Used</th><th class="px-4 py-2 text-sm font-semibold">Actions</th></tr></thead>
          <tbody>
            <tr *ngFor="let app of filtered" class="border-b border-slate-100 hover:bg-slate-50/50">
              <td class="px-4 py-3 text-sm">{{ app.name }}</td><td class="px-4 py-3 text-sm font-mono">{{ app.api_key_prefix }}</td><td class="px-4 py-3 text-sm">{{ app.allowed_origins?.length ? app.allowed_origins.join(', ') : 'any' }}</td><td class="px-4 py-3"><app-erp-status-pill [status]="app.is_active ? 'active' : 'inactive'"></app-erp-status-pill></td><td class="px-4 py-3 text-sm">{{ app.last_used_at ? (app.last_used_at | date:'short') : 'never' }}</td><td class="px-4 py-3 space-x-2"><button *ngIf="app.is_active" (click)="revoke(app)" class="text-red-600 hover:underline text-xs font-bold">Revoke</button><button (click)="purge(app)" class="text-slate-600 hover:underline text-xs font-bold">Purge</button></td>
            </tr>
          </tbody>
        </table>
      </app-erp-table-card>
    </app-erp-page-shell>
  `,
})
export class StorefrontAppsComponent implements OnInit {
  private readonly service = inject(StorefrontAppsService);
  private readonly toasty = inject(ToastrService);
  apps: StorefrontApp[] = [];
  search = '';
  loading = false;
  saving = false;
  error = '';
  issuedKey = '';
  draft = { name: '', origin: '', catalogRead: true };

  get filtered() {
    const q = this.search.trim().toLowerCase();
    return this.apps.filter(a => !q || a.name.toLowerCase().includes(q) || a.api_key_prefix.toLowerCase().includes(q));
  }

  ngOnInit(): void { void this.load(); }

  async load(): Promise<void> {
    this.loading = true;
    try {
      const res = await firstValueFrom(this.service.list());
      this.apps = res.apps;
    } catch (err: any) {
      this.error = 'Failed to load';
      this.toasty.error(err?.error?.message || 'Error');
    } finally { this.loading = false; }
  }

  async create(): Promise<void> {
    this.saving = true;
    try {
      const payload = { name: this.draft.name.trim(), scopes: this.draft.catalogRead ? ['catalog:read'] : [], allowed_origins: this.draft.origin.split(',').map(o => o.trim()).filter(Boolean) };
      const res = await firstValueFrom(this.service.create(payload));
      this.issuedKey = res.api_key;
      this.draft = { name: '', origin: '', catalogRead: true };
      await this.load();
      this.toasty.success('Issued');
    } catch (err: any) { this.toasty.error(err?.error?.message || 'Error'); } finally { this.saving = false; }
  }

  async revoke(app: StorefrontApp): Promise<void> {
    try { await firstValueFrom(this.service.revoke(app.id)); await this.load(); this.toasty.success('Revoked'); } catch (err: any) { this.toasty.error(err?.error?.message || 'Error'); }
  }

  async purge(app: StorefrontApp): Promise<void> {
    try { await firstValueFrom(this.service.purge(app.id)); await this.load(); this.toasty.success('Purged'); } catch (err: any) { this.toasty.error(err?.error?.message || 'Error'); }
  }

  copyKey(): void {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(this.issuedKey);
      this.toasty.success('Copied');
    }
  }
}
