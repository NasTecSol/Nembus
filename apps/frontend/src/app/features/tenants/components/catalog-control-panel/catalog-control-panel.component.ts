import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import {
  CatalogProfileDetail,
  CatalogProfilePatch,
  CatalogReleaseInfo,
  CatalogRolloutReport,
  OnboardingService,
  TenantProfile,
  UpgradeDryRunReport,
} from '../../../../core/services/onboarding.service';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';

type CatalogTab = 'releases' | 'profiles' | 'rollout';

@Component({
  selector: 'app-catalog-control-panel',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, ...ERP_UI_KIT],
  template: `
    <app-erp-page-shell
      title="Master Catalog Control Panel"
      subtitle="Manage catalog releases, edit profile configurations, preview dry-runs and apply additive-only tenant rollouts"
    >
      <div actions class="flex flex-wrap items-center gap-2">
        <a
          routerLink="/admin/tenants/list"
          class="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          Tenants
        </a>
        <button
          type="button"
          (click)="reloadActiveTab()"
          class="rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-200"
        >
          Refresh
        </button>
      </div>

      <div filters class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap gap-1.5" role="tablist">
          <button
            *ngFor="let tab of tabs"
            type="button"
            role="tab"
            [attr.aria-selected]="activeTab === tab.id"
            [attr.data-testid]="'catalog-tab-' + tab.id"
            (click)="selectTab(tab.id)"
            [ngClass]="
              activeTab === tab.id
                ? 'bg-primary text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            "
            class="rounded-full px-3.5 py-1.5 text-xs font-semibold"
          >
            {{ tab.label }}
          </button>
        </div>
        <span *ngIf="latestRelease" class="text-xs text-slate-500" data-testid="catalog-latest-release">
          Latest release:
          <span class="font-mono font-semibold text-slate-700">v{{ latestRelease.version }}</span>
          · {{ shortHash(latestRelease.content_hash) }}
          · {{ latestRelease.templates_count }} profiles
        </span>
      </div>

      <!-- Releases -->
      <ng-container *ngIf="activeTab === 'releases'">
        <app-erp-table-card
          [loading]="releasesLoading"
          [empty]="!releasesLoading && releases.length === 0"
          [error]="releasesError"
          loadingText="Loading catalog releases..."
          emptyTitle="No catalog releases yet"
          emptyDescription="Publish the current v6 catalog snapshot to seed the master catalog."
          (retry)="loadReleases()"
        >
          <table class="min-w-full divide-y divide-slate-200 text-sm">
            <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th class="px-4 py-3">Version</th>
                <th class="px-4 py-3">Status</th>
                <th class="px-4 py-3">Content hash</th>
                <th class="px-4 py-3">Profiles</th>
                <th class="px-4 py-3">Published by</th>
                <th class="px-4 py-3">Published at</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 bg-white">
              <tr *ngFor="let rel of releases" [attr.data-testid]="'catalog-release-row-' + rel.version">
                <td class="px-4 py-3 font-mono font-semibold text-slate-900">v{{ rel.version }}</td>
                <td class="px-4 py-3">
                  <app-erp-status-pill [status]="rel.status"></app-erp-status-pill>
                </td>
                <td class="px-4 py-3 font-mono text-xs text-slate-500" [title]="rel.content_hash">
                  {{ shortHash(rel.content_hash) }}
                </td>
                <td class="px-4 py-3 text-slate-700">{{ rel.templates_count }}</td>
                <td class="px-4 py-3 text-slate-700">{{ rel.published_by || '—' }}</td>
                <td class="px-4 py-3 text-xs text-slate-500">{{ rel.published_at | date: 'medium' }}</td>
              </tr>
            </tbody>
          </table>
        </app-erp-table-card>
        <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p class="text-xs text-slate-500">
            Publishing snapshots the current Go catalog (8 profiles) into the master database. Existing releases stay untouched.
          </p>
          <button
            type="button"
            data-testid="catalog-publish-btn"
            [disabled]="publishing"
            (click)="publishRelease()"
            class="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40"
          >
            {{ publishing ? 'Publishing...' : 'Publish Catalog Release' }}
          </button>
        </div>
      </ng-container>

      <!-- Profiles -->
      <ng-container *ngIf="activeTab === 'profiles'">
        <app-erp-table-card
          [loading]="profilesLoading"
          [empty]="!profilesLoading && profiles.length === 0"
          [error]="profilesError"
          loadingText="Loading catalog profiles..."
          emptyTitle="No published profiles"
          emptyDescription="Publish a catalog release first to populate profile templates."
          (retry)="loadProfiles()"
        >
          <div class="grid grid-cols-1 gap-4 p-4 md:grid-cols-2 xl:grid-cols-3">
            <article
              *ngFor="let prof of profiles"
              [attr.data-testid]="'catalog-profile-card-' + prof.code"
              class="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div class="space-y-2">
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <h2 class="text-base font-bold text-slate-900">{{ prof.label }}</h2>
                    <div class="font-mono text-xs text-slate-500">{{ prof.code }}</div>
                  </div>
                  <app-erp-status-pill
                    *ngIf="prof.release_version"
                    [status]="'published'"
                    [label]="'v' + prof.release_version"
                    tone="info"
                  ></app-erp-status-pill>
                </div>
                <p class="text-xs text-slate-600">{{ prof.description }}</p>
                <div class="flex flex-wrap gap-1">
                  <span
                    *ngFor="let st of prof.store_types"
                    class="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                  >
                    {{ st }}
                  </span>
                </div>
                <p class="text-[11px] text-slate-500">
                  {{ prof.module_codes.length }} modules ·
                  <span *ngIf="prof.default_integrations?.['sap']">SAP</span>
                  <span *ngIf="prof.default_integrations?.['sap'] && prof.default_integrations?.['zatca']"> · </span>
                  <span *ngIf="prof.default_integrations?.['zatca']">ZATCA</span>
                  <span *ngIf="!prof.default_integrations?.['sap'] && !prof.default_integrations?.['zatca']">no default integrations</span>
                </p>
              </div>
              <div class="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                <span class="font-mono text-[11px] text-slate-400">{{ shortHash(prof.content_hash) }}</span>
                <button
                  type="button"
                  [attr.data-testid]="'catalog-profile-edit-' + prof.code"
                  (click)="openEditor(prof.code)"
                  class="rounded-lg border border-slate-300 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-200"
                >
                  Edit profile
                </button>
              </div>
            </article>
          </div>
        </app-erp-table-card>
      </ng-container>

      <!-- Tenant Rollout -->
      <ng-container *ngIf="activeTab === 'rollout'">
        <div class="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 class="text-base font-semibold text-slate-900">Additive Tenant Rollout</h2>
          <p class="mt-1 text-xs text-slate-500">
            A dry-run preview is mandatory before applying. Rollouts only add missing modules, menus, submenus and permissions;
            customized policies and role grants are preserved. Reserved tenants (nastecsol / master) are blocked with 403.
          </p>
          <div class="mt-4 flex flex-wrap items-end gap-3">
            <label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">
              Tenant slug
              <input
                type="text"
                data-testid="catalog-rollout-slug"
                [ngModel]="rolloutSlug"
                (ngModelChange)="onSlugChange($event)"
                placeholder="demo-retail"
                class="w-56 rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 outline-none focus:border-primary"
              />
            </label>
            <button
              type="button"
              data-testid="catalog-rollout-dryrun-btn"
              [disabled]="rolloutBusy === 'dry-run' || !rolloutSlug.trim()"
              (click)="runDryRun()"
              class="rounded-lg border border-slate-300 bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-200 disabled:opacity-40"
            >
              {{ rolloutBusy === 'dry-run' ? 'Running dry-run...' : 'Dry-run Preview' }}
            </button>
            <button
              type="button"
              data-testid="catalog-rollout-apply-btn"
              [disabled]="!canApplyRollout || rolloutBusy === 'apply'"
              (click)="applyRollout()"
              class="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40"
            >
              {{ rolloutBusy === 'apply' ? 'Applying...' : 'Apply Rollout' }}
            </button>
          </div>
          <p *ngIf="isReservedSlug" class="mt-2 text-xs font-semibold text-rose-600" data-testid="catalog-rollout-reserved">
            {{ rolloutSlug.trim().toLowerCase() }} is a reserved tenant — rollouts are blocked (403).
          </p>
          <div
            *ngIf="rolloutError"
            class="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
            role="alert"
            data-testid="catalog-rollout-error"
          >
            {{ rolloutError }}
          </div>
        </div>

        <div
          *ngIf="dryRunReport"
          class="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          data-testid="catalog-rollout-dryrun-report"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-semibold text-slate-900">Dry-run preview — {{ dryRunReport.slug }}</h3>
            <app-erp-status-pill
              [status]="dryRunReport.up_to_date ? 'up_to_date' : 'upgrade_available'"
              [label]="dryRunReport.up_to_date ? 'Up to date' : 'Upgrade available'"
              [tone]="dryRunReport.up_to_date ? 'success' : 'warning'"
            ></app-erp-status-pill>
          </div>
          <dl class="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div class="rounded-lg bg-slate-50 p-3">
              <dt class="text-[11px] uppercase tracking-wide text-slate-500">Current version</dt>
              <dd class="font-mono font-semibold text-slate-900">{{ dryRunReport.current_version }}</dd>
            </div>
            <div class="rounded-lg bg-slate-50 p-3">
              <dt class="text-[11px] uppercase tracking-wide text-slate-500">Target version</dt>
              <dd class="font-mono font-semibold text-slate-900">{{ dryRunReport.target_version }}</dd>
            </div>
            <div class="rounded-lg bg-slate-50 p-3">
              <dt class="text-[11px] uppercase tracking-wide text-slate-500">Unchanged policies</dt>
              <dd class="font-mono font-semibold text-slate-900">{{ dryRunReport.seeded_unchanged_policies }}</dd>
            </div>
            <div class="rounded-lg bg-slate-50 p-3">
              <dt class="text-[11px] uppercase tracking-wide text-slate-500">Customized preserved</dt>
              <dd class="font-mono font-semibold text-slate-900">{{ dryRunReport.customized_skipped_policies }}</dd>
            </div>
          </dl>
          <div *ngIf="dryRunReport.planned_actions?.length" class="mt-3">
            <p class="text-xs font-semibold uppercase tracking-wide text-slate-500">Planned actions</p>
            <ul class="mt-1 list-inside list-disc space-y-1 text-xs text-slate-700">
              <li *ngFor="let action of dryRunReport.planned_actions">{{ action }}</li>
            </ul>
          </div>
        </div>

        <div
          *ngIf="rolloutResult"
          class="rounded-xl border border-emerald-200 bg-emerald-50/60 p-5 shadow-sm"
          data-testid="catalog-rollout-result"
        >
          <h3 class="text-sm font-semibold text-emerald-900">Rollout applied — {{ rolloutResult.slug }}</h3>
          <dl class="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div>
              <dt class="text-[11px] uppercase tracking-wide text-emerald-700">Profile</dt>
              <dd class="font-mono font-semibold text-emerald-950">{{ rolloutResult.profile }}</dd>
            </div>
            <div>
              <dt class="text-[11px] uppercase tracking-wide text-emerald-700">Version</dt>
              <dd class="font-mono font-semibold text-emerald-950">
                {{ rolloutResult.previous_version }} → {{ rolloutResult.applied_version }}
              </dd>
            </div>
            <div>
              <dt class="text-[11px] uppercase tracking-wide text-emerald-700">Modules / permissions synced</dt>
              <dd class="font-mono font-semibold text-emerald-950">
                {{ rolloutResult.modules_synced }} / {{ rolloutResult.permissions_synced }}
              </dd>
            </div>
            <div>
              <dt class="text-[11px] uppercase tracking-wide text-emerald-700">Customized policies preserved</dt>
              <dd class="font-mono font-semibold text-emerald-950">{{ rolloutResult.customized_policies_preserved }}</dd>
            </div>
          </dl>
          <p class="mt-2 text-xs text-emerald-800">
            Additive-only: {{ rolloutResult.additive_only ? 'yes' : 'no' }} · Content hash
            <span class="font-mono">{{ shortHash(rolloutResult.content_hash) }}</span>
            · Applied by {{ rolloutResult.applied_by || '—' }}
          </p>
        </div>
      </ng-container>

      <!-- Profile editor drawer -->
      <app-erp-drawer
        [open]="drawerOpen"
        [title]="'Edit profile — ' + (editingDetail?.code || '')"
        [subtitle]="editingDetail ? 'Published release v' + editingDetail.release_version : 'Loading published template...'"
        widthClass="max-w-xl"
        (closed)="closeEditor()"
      >
        <div *ngIf="editorLoading" class="py-8 text-center text-sm text-slate-500">Loading profile template...</div>
        <div
          *ngIf="!editorLoading && editorError"
          class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          role="alert"
        >
          {{ editorError }}
        </div>
        <form *ngIf="!editorLoading && editingDetail" (ngSubmit)="saveProfile()" class="space-y-4">
          <label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Label
            <input
              type="text"
              name="label"
              data-testid="catalog-profile-label"
              [(ngModel)]="editLabel"
              maxlength="120"
              required
              class="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-primary"
            />
          </label>
          <label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Description
            <textarea
              name="description"
              data-testid="catalog-profile-description"
              [(ngModel)]="editDescription"
              rows="3"
              maxlength="1000"
              class="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-primary"
            ></textarea>
          </label>
          <label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Store types <span class="font-normal text-slate-400">(comma separated, lowercase snake_case)</span>
            <input
              type="text"
              name="storeTypes"
              data-testid="catalog-profile-store-types"
              [(ngModel)]="editStoreTypes"
              class="rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 outline-none focus:border-primary"
            />
          </label>
          <fieldset class="rounded-lg border border-slate-200 p-3">
            <legend class="px-1 text-xs font-semibold text-slate-600">Default integrations</legend>
            <div class="flex flex-wrap gap-4">
              <label class="flex items-center gap-2 text-sm text-slate-800">
                <input
                  type="checkbox"
                  name="sap"
                  data-testid="catalog-profile-sap"
                  [(ngModel)]="editSap"
                  class="h-4 w-4 rounded border-slate-300"
                />
                SAP
              </label>
              <label class="flex items-center gap-2 text-sm text-slate-800">
                <input
                  type="checkbox"
                  name="zatca"
                  data-testid="catalog-profile-zatca"
                  [(ngModel)]="editZatca"
                  class="h-4 w-4 rounded border-slate-300"
                />
                ZATCA
              </label>
            </div>
          </fieldset>
          <div>
            <p class="text-xs font-semibold text-slate-600">Modules (governed by the published snapshot)</p>
            <div class="mt-1 flex flex-wrap gap-1">
              <span
                *ngFor="let mod of editingDetail.module_codes"
                class="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
              >
                {{ mod }}
              </span>
            </div>
          </div>
          <div class="flex items-center justify-between border-t border-slate-100 pt-4">
            <button
              type="button"
              (click)="closeEditor()"
              class="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="catalog-profile-save"
              [disabled]="savingProfile || !editLabel.trim()"
              class="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40"
            >
              {{ savingProfile ? 'Saving...' : 'Save profile' }}
            </button>
          </div>
        </form>
      </app-erp-drawer>
    </app-erp-page-shell>
  `,
})
export class CatalogControlPanelComponent implements OnInit {
  private readonly onboarding = inject(OnboardingService);
  private readonly toasty = inject(ToastrService);

  readonly tabs: { id: CatalogTab; label: string }[] = [
    { id: 'releases', label: 'Releases' },
    { id: 'profiles', label: 'Profiles (8)' },
    { id: 'rollout', label: 'Tenant Rollout' },
  ];

  activeTab: CatalogTab = 'releases';

  releases: CatalogReleaseInfo[] = [];
  releasesLoading = false;
  releasesError = '';
  publishing = false;

  profiles: TenantProfile[] = [];
  profilesLoading = false;
  profilesError = '';

  drawerOpen = false;
  editorLoading = false;
  editorError = '';
  editingDetail: CatalogProfileDetail | null = null;
  editLabel = '';
  editDescription = '';
  editStoreTypes = '';
  editSap = false;
  editZatca = false;
  savingProfile = false;

  rolloutSlug = 'demo-retail';
  rolloutBusy: 'dry-run' | 'apply' | null = null;
  dryRunReport: UpgradeDryRunReport | null = null;
  dryRunSlug = '';
  rolloutResult: CatalogRolloutReport | null = null;
  rolloutError = '';

  ngOnInit(): void {
    void this.loadReleases();
    void this.loadProfiles();
  }

  get latestRelease(): CatalogReleaseInfo | undefined {
    return this.releases.length > 0 ? this.releases[0] : undefined;
  }

  get isReservedSlug(): boolean {
    const slug = this.rolloutSlug.trim().toLowerCase();
    return slug === 'nastecsol' || slug === 'master';
  }

  get canApplyRollout(): boolean {
    const slug = this.rolloutSlug.trim().toLowerCase();
    return (
      !!slug &&
      !this.isReservedSlug &&
      !!this.dryRunReport &&
      this.dryRunSlug === slug &&
      this.rolloutBusy !== 'dry-run'
    );
  }

  selectTab(tab: CatalogTab): void {
    this.activeTab = tab;
    if (tab === 'releases' && this.releases.length === 0) {
      void this.loadReleases();
    } else if (tab === 'profiles' && this.profiles.length === 0) {
      void this.loadProfiles();
    }
  }

  reloadActiveTab(): void {
    if (this.activeTab === 'releases') {
      void this.loadReleases();
    } else if (this.activeTab === 'profiles') {
      void this.loadProfiles();
    } else if (this.dryRunSlug) {
      void this.runDryRun();
    }
  }

  shortHash(hash?: string): string {
    if (!hash) return '—';
    return hash.length > 12 ? `${hash.slice(0, 8)}…${hash.slice(-4)}` : hash;
  }

  async loadReleases(): Promise<void> {
    this.releasesLoading = true;
    this.releasesError = '';
    try {
      this.releases = await this.onboarding.listCatalogReleases();
    } catch (err) {
      this.releases = [];
      this.releasesError = this.errorMessage(err, 'Failed to load catalog releases');
    } finally {
      this.releasesLoading = false;
    }
  }

  async loadProfiles(): Promise<void> {
    this.profilesLoading = true;
    this.profilesError = '';
    try {
      this.profiles = await this.onboarding.listProfiles();
    } catch (err) {
      this.profiles = [];
      this.profilesError = this.errorMessage(err, 'Failed to load catalog profiles');
    } finally {
      this.profilesLoading = false;
    }
  }

  async publishRelease(): Promise<void> {
    this.publishing = true;
    try {
      const rel = await this.onboarding.publishCatalog();
      this.toasty.success(
        rel.already_published
          ? `Catalog v${rel.version} already up to date`
          : `Catalog release v${rel.version} published`
      );
      await this.loadReleases();
      await this.loadProfiles();
    } catch (err) {
      this.toasty.error(this.errorMessage(err, 'Failed to publish catalog release'));
    } finally {
      this.publishing = false;
    }
  }

  async openEditor(code: string): Promise<void> {
    this.drawerOpen = true;
    this.editorLoading = true;
    this.editorError = '';
    this.editingDetail = null;
    try {
      const detail = await this.onboarding.getCatalogProfile(code);
      this.editingDetail = detail;
      this.editLabel = detail.label;
      this.editDescription = detail.description;
      this.editStoreTypes = (detail.store_types ?? []).join(', ');
      this.editSap = Boolean(detail.default_integrations?.['sap']);
      this.editZatca = Boolean(detail.default_integrations?.['zatca']);
    } catch (err) {
      this.editorError = this.errorMessage(err, 'Failed to load profile template');
    } finally {
      this.editorLoading = false;
    }
  }

  closeEditor(): void {
    this.drawerOpen = false;
    this.editingDetail = null;
    this.editorError = '';
  }

  async saveProfile(): Promise<void> {
    if (!this.editingDetail) return;
    const code = this.editingDetail.code;
    const patch: CatalogProfilePatch = {
      label: this.editLabel.trim(),
      description: this.editDescription.trim(),
      store_types: this.editStoreTypes
        .split(',')
        .map((v) => v.trim().toLowerCase())
        .filter((v) => v.length > 0),
      default_integrations: { sap: this.editSap, zatca: this.editZatca },
    };
    if (patch.store_types && patch.store_types.length === 0) {
      this.toasty.error('At least one store type is required');
      return;
    }
    this.savingProfile = true;
    try {
      const updated = await this.onboarding.updateCatalogProfile(code, patch);
      this.profiles = this.profiles.map((p) =>
        p.code === updated.code
          ? {
              ...p,
              label: updated.label,
              description: updated.description,
              store_types: updated.store_types,
              default_integrations: updated.default_integrations,
              release_version: updated.release_version,
              content_hash: updated.content_hash,
            }
          : p
      );
      this.toasty.success(`Profile ${updated.code} updated`);
      this.closeEditor();
    } catch (err) {
      this.toasty.error(this.errorMessage(err, `Failed to update profile ${code}`));
    } finally {
      this.savingProfile = false;
    }
  }

  onSlugChange(value: string): void {
    this.rolloutSlug = value;
    this.rolloutError = '';
    this.rolloutResult = null;
    if (this.dryRunReport && this.rolloutSlug.trim().toLowerCase() !== this.dryRunSlug) {
      this.dryRunReport = null;
    }
  }

  async runDryRun(): Promise<void> {
    const slug = this.rolloutSlug.trim().toLowerCase();
    if (!slug || this.isReservedSlug) {
      this.rolloutError = `${slug || 'tenant'} is a reserved tenant — rollouts are blocked (403).`;
      return;
    }
    this.rolloutBusy = 'dry-run';
    this.rolloutError = '';
    this.rolloutResult = null;
    try {
      const rep = await this.onboarding.upgradeDryRun(slug);
      this.dryRunReport = rep;
      this.dryRunSlug = slug;
    } catch (err) {
      this.dryRunReport = null;
      this.dryRunSlug = '';
      this.rolloutError = this.errorMessage(err, 'Dry-run preview failed');
    } finally {
      this.rolloutBusy = null;
    }
  }

  async applyRollout(): Promise<void> {
    const slug = this.rolloutSlug.trim().toLowerCase();
    if (!this.canApplyRollout) return;
    this.rolloutBusy = 'apply';
    this.rolloutError = '';
    try {
      const rep = await this.onboarding.rolloutCatalog(slug);
      this.rolloutResult = rep;
      this.toasty.success(
        rep.up_to_date
          ? `${rep.slug} already on catalog v${rep.applied_version}`
          : `Rollout applied to ${rep.slug} (v${rep.applied_version})`
      );
      await this.loadReleases();
    } catch (err) {
      this.rolloutError = this.errorMessage(err, 'Rollout failed');
    } finally {
      this.rolloutBusy = null;
    }
  }

  private errorMessage(err: unknown, fallback: string): string {
    const e = err as { error?: { message?: string }; message?: string } | null;
    return e?.error?.message || e?.message || fallback;
  }
}
