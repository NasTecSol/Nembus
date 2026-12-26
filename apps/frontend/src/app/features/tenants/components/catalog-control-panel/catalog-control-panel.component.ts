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
type EditorSection = 'identity' | 'theme' | 'localization' | 'navigation' | 'rbac' | 'labels' | 'flags' | 'landing';

interface OverrideRow {
  code: string;
  name: string;
  kind: 'module' | 'menu' | 'submenu';
  depth: number;
}

interface PermissionGroup {
  group: string;
  permissions: string[];
}

interface BrandToken {
  key: string;
  label: string;
  fallback: string;
}

interface ThemePalette {
  name: string;
  label: string;
  sidebar: string;
  primary: string;
  accent: string;
  surface: string;
}

@Component({
  selector: 'app-catalog-control-panel',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, ...ERP_UI_KIT],
  template: `
    <app-erp-page-shell
      title="Master Catalog Studio"
      subtitle="Golden Catalog control plane: {{ profiles.length }} profile envelopes (theme, localization, navigation, RBAC, labels, flags, landing) with additive tenant rollout"
      widthClass="max-w-none"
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
          @for (tab of tabs; track tab.id) {
            <button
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
              {{ tab.id === 'profiles' ? 'Profile Studio (' + profiles.length + ')' : tab.label }}
            </button>
          }
        </div>
        @if (latestRelease; as latest) {
          <span class="text-xs text-slate-500" data-testid="catalog-latest-release">
            Latest release:
            <span class="font-mono font-semibold text-slate-700">v{{ latest.version }}</span>
            · {{ shortHash(latest.content_hash) }}
            · {{ latest.templates_count }} profiles
          </span>
        }
      </div>

      <!-- Releases & Publish -->
      @if (activeTab === 'releases') {
        <app-erp-table-card
          [loading]="releasesLoading"
          [empty]="!releasesLoading && releases.length === 0"
          [error]="releasesError"
          loadingText="Loading catalog releases..."
          emptyTitle="No catalog releases yet"
          emptyDescription="Publish the current Golden Catalog snapshot to seed the master catalog."
          (retry)="loadReleases()"
        >
          <table class="min-w-full divide-y divide-slate-200 text-sm">
            <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th class="px-4 py-3">Version</th>
                <th class="px-4 py-3">Status</th>
                <th class="px-4 py-3">Content hash</th>
                <th class="px-4 py-3">Hash diff</th>
                <th class="px-4 py-3">Profiles</th>
                <th class="px-4 py-3">Published by</th>
                <th class="px-4 py-3">Published at</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 bg-white">
              @for (rel of releases; track rel.version; let i = $index) {
                <tr [attr.data-testid]="'catalog-release-row-' + rel.version">
                  <td class="px-4 py-3 font-mono font-semibold text-slate-900">v{{ rel.version }}</td>
                  <td class="px-4 py-3">
                    <app-erp-status-pill [status]="rel.status"></app-erp-status-pill>
                  </td>
                  <td class="px-4 py-3 font-mono text-xs text-slate-500" [title]="rel.content_hash">
                    {{ shortHash(rel.content_hash) }}
                  </td>
                  <td class="px-4 py-3">
                    @switch (hashDelta(i)) {
                      @case ('changed') {
                        <app-erp-status-pill status="changed" tone="warning"></app-erp-status-pill>
                      }
                      @case ('same') {
                        <app-erp-status-pill status="unchanged" tone="neutral"></app-erp-status-pill>
                      }
                      @default {
                        <app-erp-status-pill status="baseline" tone="info"></app-erp-status-pill>
                      }
                    }
                  </td>
                  <td class="px-4 py-3 text-slate-700">{{ rel.templates_count }}</td>
                  <td class="px-4 py-3 text-slate-700">{{ rel.published_by || '—' }}</td>
                  <td class="px-4 py-3 text-xs text-slate-500">{{ rel.published_at | date: 'medium' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </app-erp-table-card>

        @if (previousRelease; as prev) {
          <p class="text-xs text-slate-500" data-testid="catalog-hash-diff-summary">
            Hash diff vs previous release:
            <span class="font-mono">{{ shortHash(prev.content_hash) }}</span>
            →
            <span class="font-mono font-semibold text-slate-700">{{ shortHash(latestRelease?.content_hash) }}</span>
            @if (latestRelease && latestRelease.content_hash === prev.content_hash) {
              <span class="ml-1 font-semibold text-slate-600">(no content change)</span>
            } @else {
              <span class="ml-1 font-semibold text-amber-700">(catalog content changed)</span>
            }
          </p>
        }

        <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p class="text-xs text-slate-500">
            Publishing snapshots the current Go catalog ({{ profiles.length }} profiles, 4 surfaces) into the master database.
            Existing releases stay untouched.
          </p>
          <button
            type="button"
            data-testid="catalog-publish-btn"
            [disabled]="publishing"
            (click)="publishRelease()"
            class="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40"
          >
            {{ publishing ? 'Publishing...' : 'Publish New Release' }}
          </button>
        </div>
      }

      <!-- Profile Studio -->
      @if (activeTab === 'profiles') {
        <div class="w-full max-w-full min-w-0 overflow-x-hidden">
          <app-erp-table-card
            [loading]="profilesLoading"
            [empty]="!profilesLoading && profiles.length === 0"
            [error]="profilesError"
            loadingText="Loading catalog profiles..."
            emptyTitle="No published profiles"
            emptyDescription="Publish a catalog release first to populate profile templates."
            (retry)="loadProfiles()"
          >
            <div class="space-y-4 p-4">
              <div class="flex flex-wrap items-center gap-3">
                <label class="relative block w-full sm:w-80">
                  <span class="sr-only">Filter profiles</span>
                  <input
                    type="search"
                    name="profileSearch"
                    data-testid="catalog-profile-search"
                    [ngModel]="profileSearch"
                    (ngModelChange)="profileSearch = $event"
                    placeholder="Filter by name, integration, language, store type…"
                    class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-primary"
                  />
                </label>
                <span class="text-xs text-slate-500">
                  {{ filteredProfiles.length }} of {{ profiles.length }} profiles
                </span>
              </div>

              <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                @for (prof of filteredProfiles; track prof.code) {
                  <article
                    [attr.data-testid]="'catalog-profile-card-' + prof.code"
                    class="flex min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
                  >
                    <div class="h-1.5 w-full" [style.background]="profileAccentGradient(prof)"></div>
                    <div class="flex flex-1 flex-col justify-between p-4">
                      <div class="min-w-0 space-y-2">
                        <div class="flex items-start justify-between gap-2">
                          <div class="min-w-0">
                            <h2 class="truncate text-base font-bold text-slate-900" [title]="prof.label">{{ prof.label }}</h2>
                            <div class="truncate font-mono text-xs text-slate-500">{{ prof.code }}</div>
                          </div>
                          @if (prof.release_version) {
                            <app-erp-status-pill
                              [status]="'published'"
                              [label]="'v' + prof.release_version"
                              tone="info"
                            ></app-erp-status-pill>
                          }
                        </div>
                        <p class="line-clamp-2 text-xs text-slate-600" [title]="prof.description">{{ prof.description }}</p>

                        <div class="flex flex-wrap items-center gap-2">
                          <div class="flex items-center gap-1">
                            <span
                              class="h-4 w-4 rounded-full ring-1 ring-slate-200"
                              [style.background]="profileSidebar(prof)"
                              [title]="'Sidebar ' + profileSidebar(prof)"
                            ></span>
                            <span
                              class="h-4 w-4 rounded-full ring-1 ring-slate-200"
                              [style.background]="profilePrimary(prof)"
                              [title]="'Primary ' + profilePrimary(prof)"
                            ></span>
                            <span
                              class="h-4 w-4 rounded-full ring-1 ring-slate-200"
                              [style.background]="profileAccent(prof)"
                              [title]="'Accent ' + profileAccent(prof)"
                            ></span>
                          </div>
                          <span class="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                            {{ prof.theme_preset || 'default' }}
                          </span>
                          @if (profileLocalizationBadge(prof); as loc) {
                            <span class="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700" [title]="prof.default_locale || ''">
                              {{ loc }}
                            </span>
                          }
                        </div>

                        <div class="flex flex-wrap gap-1">
                          @for (st of prof.store_types; track st) {
                            <span class="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">{{ st }}</span>
                          }
                        </div>

                        <div class="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span>{{ prof.module_codes.length }} modules</span>
                          @if (prof.default_integrations?.['sap']) {
                            <span class="rounded-full bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700">SAP</span>
                          }
                          @if (prof.default_integrations?.['zatca']) {
                            <span class="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">ZATCA</span>
                          }
                          @if (!prof.default_integrations?.['sap'] && !prof.default_integrations?.['zatca']) {
                            <span>no default integrations</span>
                          }
                        </div>
                      </div>
                      <div class="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                        <span class="truncate font-mono text-[11px] text-slate-400">{{ shortHash(prof.content_hash) }}</span>
                        <button
                          type="button"
                          [attr.data-testid]="'catalog-profile-edit-' + prof.code"
                          (click)="openEditor(prof.code)"
                          class="shrink-0 rounded-lg border border-slate-300 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-200"
                        >
                          Open studio
                        </button>
                      </div>
                    </div>
                  </article>
                }
              </div>

              @if (!profilesLoading && profiles.length > 0 && filteredProfiles.length === 0) {
                <p class="rounded-lg border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">
                  No profiles match “{{ profileSearch }}”.
                </p>
              }
            </div>
          </app-erp-table-card>
        </div>
      }

      <!-- Tenant Rollout -->
      @if (activeTab === 'rollout') {
        <div class="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 class="text-base font-semibold text-slate-900">Additive Tenant Rollout</h2>
          <p class="mt-1 text-xs text-slate-500">
            A dry-run diff preview is mandatory before applying. Rollouts only add missing modules, menus, submenus and permissions;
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
                name="rolloutSlug"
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
              {{ rolloutBusy === 'dry-run' ? 'Running dry-run...' : 'Dry-run Diff Preview' }}
            </button>
            <button
              type="button"
              data-testid="catalog-rollout-apply-btn"
              [disabled]="!canApplyRollout || rolloutBusy === 'apply'"
              (click)="applyRollout()"
              class="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40"
            >
              {{ rolloutBusy === 'apply' ? 'Applying...' : 'Apply Additive Rollout' }}
            </button>
          </div>
          @if (isReservedSlug) {
            <p class="mt-2 text-xs font-semibold text-rose-600" data-testid="catalog-rollout-reserved">
              {{ rolloutSlug.trim().toLowerCase() }} is a reserved tenant — rollouts are blocked (403).
            </p>
          }
          @if (rolloutError) {
            <div
              class="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
              role="alert"
              data-testid="catalog-rollout-error"
            >
              {{ rolloutError }}
            </div>
          }
        </div>

        @if (dryRunReport; as preview) {
          <div class="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" data-testid="catalog-rollout-dryrun-report">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="text-sm font-semibold text-slate-900">Dry-run diff preview — {{ preview.slug }}</h3>
              <app-erp-status-pill
                [status]="preview.up_to_date ? 'up_to_date' : 'upgrade_available'"
                [label]="preview.up_to_date ? 'Up to date' : 'Upgrade available'"
                [tone]="preview.up_to_date ? 'success' : 'warning'"
              ></app-erp-status-pill>
            </div>
            <dl class="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div class="rounded-lg bg-slate-50 p-3">
                <dt class="text-[11px] uppercase tracking-wide text-slate-500">Current version</dt>
                <dd class="font-mono font-semibold text-slate-900">{{ preview.current_version }}</dd>
              </div>
              <div class="rounded-lg bg-slate-50 p-3">
                <dt class="text-[11px] uppercase tracking-wide text-slate-500">Target version</dt>
                <dd class="font-mono font-semibold text-slate-900">{{ preview.target_version }}</dd>
              </div>
              <div class="rounded-lg bg-slate-50 p-3">
                <dt class="text-[11px] uppercase tracking-wide text-slate-500">Unchanged policies</dt>
                <dd class="font-mono font-semibold text-slate-900">{{ preview.seeded_unchanged_policies }}</dd>
              </div>
              <div class="rounded-lg bg-slate-50 p-3">
                <dt class="text-[11px] uppercase tracking-wide text-slate-500">Customized preserved</dt>
                <dd class="font-mono font-semibold text-slate-900">{{ preview.customized_skipped_policies }}</dd>
              </div>
            </dl>
            @if (preview.planned_actions?.length) {
              <div class="mt-3">
                <p class="text-xs font-semibold uppercase tracking-wide text-slate-500">Planned actions</p>
                <ul class="mt-1 list-inside list-disc space-y-1 text-xs text-slate-700">
                  @for (action of preview.planned_actions; track action) {
                    <li>{{ action }}</li>
                  }
                </ul>
              </div>
            }
          </div>
        }

        @if (rolloutResult; as result) {
          <div class="rounded-xl border border-emerald-200 bg-emerald-50/60 p-5 shadow-sm" data-testid="catalog-rollout-result">
            <h3 class="text-sm font-semibold text-emerald-900">Rollout applied — {{ result.slug }}</h3>
            <dl class="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div>
                <dt class="text-[11px] uppercase tracking-wide text-emerald-700">Profile</dt>
                <dd class="font-mono font-semibold text-emerald-950">{{ result.profile }}</dd>
              </div>
              <div>
                <dt class="text-[11px] uppercase tracking-wide text-emerald-700">Version</dt>
                <dd class="font-mono font-semibold text-emerald-950">
                  {{ result.previous_version }} → {{ result.applied_version }}
                </dd>
              </div>
              <div>
                <dt class="text-[11px] uppercase tracking-wide text-emerald-700">Modules / permissions synced</dt>
                <dd class="font-mono font-semibold text-emerald-950">
                  {{ result.modules_synced }} / {{ result.permissions_synced }}
                </dd>
              </div>
              <div>
                <dt class="text-[11px] uppercase tracking-wide text-emerald-700">Customized policies preserved</dt>
                <dd class="font-mono font-semibold text-emerald-950">{{ result.customized_policies_preserved }}</dd>
              </div>
            </dl>
            <p class="mt-2 text-xs text-emerald-800">
              Additive-only: {{ result.additive_only ? 'yes' : 'no' }} · Content hash
              <span class="font-mono">{{ shortHash(result.content_hash) }}</span>
              · Applied by {{ result.applied_by || '—' }}
            </p>
          </div>
        }
      }

      <!-- Profile Studio drawer -->
      <app-erp-drawer
        [open]="drawerOpen"
        [title]="'Profile Studio — ' + (editingDetail?.label || editingCode)"
        [subtitle]="
          editingDetail
            ? 'Published release v' + editingDetail.release_version + ' · ' + editingDetail.code
            : 'Loading published template...'
        "
        widthClass="max-w-5xl"
        (closed)="closeEditor()"
      >
        @if (editorLoading) {
          <div class="py-8 text-center text-sm text-slate-500">Loading profile template...</div>
        } @else if (editorError) {
          <div class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
            {{ editorError }}
          </div>
        } @else if (editingDetail) {
          <form (ngSubmit)="saveProfile()" class="space-y-5">
            <div class="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1.5">
              @for (section of editorSections; track section.id) {
                <button
                  type="button"
                  [attr.data-testid]="'catalog-studio-section-' + section.id"
                  (click)="editorSection = section.id"
                  [ngClass]="
                    editorSection === section.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  "
                  class="rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  {{ section.label }}
                </button>
              }
            </div>

            <!-- Identity -->
            @if (editorSection === 'identity') {
              <div class="space-y-4">
                <label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                  Label
                  <input
                    type="text"
                    name="label"
                    data-testid="catalog-profile-label"
                    [ngModel]="editLabel"
                    (ngModelChange)="editLabel = $event"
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
                    [ngModel]="editDescription"
                    (ngModelChange)="editDescription = $event"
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
                    [ngModel]="editStoreTypes"
                    (ngModelChange)="editStoreTypes = $event"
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
                        [ngModel]="editSap"
                        (ngModelChange)="editSap = $event"
                        class="h-4 w-4 rounded border-slate-300"
                      />
                      SAP
                    </label>
                    <label class="flex items-center gap-2 text-sm text-slate-800">
                      <input
                        type="checkbox"
                        name="zatca"
                        data-testid="catalog-profile-zatca"
                        [ngModel]="editZatca"
                        (ngModelChange)="editZatca = $event"
                        class="h-4 w-4 rounded border-slate-300"
                      />
                      ZATCA
                    </label>
                  </div>
                </fieldset>
                <div>
                  <p class="text-xs font-semibold text-slate-600">Modules governed by the published snapshot</p>
                  <div class="mt-1 flex flex-wrap gap-1">
                    @for (mod of editingDetail.module_codes; track mod) {
                      <span class="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">{{ mod }}</span>
                    }
                  </div>
                </div>
              </div>
            }

            <!-- Theme -->
            @if (editorSection === 'theme') {
              <div class="space-y-4">
                <div class="grid gap-3 sm:grid-cols-2">
                  <label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                    Theme preset
                    <input
                      type="text"
                      name="themePreset"
                      data-testid="catalog-theme-preset"
                      [ngModel]="editThemePreset"
                      (ngModelChange)="editThemePreset = $event"
                      placeholder="emerald-light"
                      class="rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 outline-none focus:border-primary"
                    />
                  </label>
                  <label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                    Sidebar density
                    <select
                      name="sidebarDensity"
                      [ngModel]="editSidebarDensity"
                      (ngModelChange)="editSidebarDensity = $event"
                      class="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-primary"
                    >
                      @for (density of densities; track density) {
                        <option [value]="density">{{ density }}</option>
                      }
                    </select>
                  </label>
                </div>

                <div class="rounded-lg border border-slate-200 p-3">
                  <p class="text-xs font-semibold text-slate-700">Cool palette presets</p>
                  <p class="text-[11px] text-slate-400">One click applies sidebar, primary, accent and surface tint.</p>
                  <div class="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    @for (palette of themePalettes; track palette.name) {
                      <button
                        type="button"
                        [attr.data-testid]="'catalog-palette-' + palette.name"
                        (click)="applyPalette(palette)"
                        [ngClass]="
                          isPaletteActive(palette)
                            ? 'border-primary ring-1 ring-primary'
                            : 'border-slate-200 hover:border-slate-300'
                        "
                        class="flex items-center gap-2 rounded-lg border bg-white px-2.5 py-2 text-left"
                      >
                        <span class="flex shrink-0 items-center gap-0.5">
                          <span class="h-3 w-3 rounded-full" [style.background]="palette.sidebar"></span>
                          <span class="h-3 w-3 rounded-full" [style.background]="palette.primary"></span>
                          <span class="h-3 w-3 rounded-full" [style.background]="palette.accent"></span>
                        </span>
                        <span class="min-w-0">
                          <span class="block truncate text-[11px] font-semibold text-slate-800">{{ palette.label }}</span>
                          <span class="block truncate font-mono text-[10px] text-slate-400">{{ palette.name }}</span>
                        </span>
                      </button>
                    }
                  </div>
                </div>

                <div class="grid gap-3 sm:grid-cols-3">
                  @for (token of brandTokens; track token.key) {
                    <div class="rounded-lg border border-slate-200 p-3">
                      <p class="text-xs font-semibold text-slate-700">{{ token.label }}</p>
                      <code class="text-[10px] text-slate-400">{{ token.key }}</code>
                      <div class="mt-2 flex items-center gap-2">
                        <input
                          type="color"
                          [value]="tokenValue(token.key) || token.fallback"
                          (input)="setToken(token.key, $any($event.target).value)"
                          class="h-8 w-10 cursor-pointer rounded border border-slate-200"
                        />
                        <input
                          type="text"
                          [value]="tokenValue(token.key)"
                          (input)="setToken(token.key, $any($event.target).value)"
                          [placeholder]="token.fallback"
                          class="w-full rounded-lg border border-slate-200 px-2 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-primary"
                        />
                      </div>
                    </div>
                  }
                </div>

                <div class="rounded-lg border border-slate-200 p-3">
                  <p class="text-xs font-semibold text-slate-700">Additional tokens</p>
                  @for (entry of customTokenEntries; track entry.key) {
                    <div class="mt-2 flex items-center gap-2">
                      <code class="w-48 shrink-0 truncate text-[11px] text-slate-600">{{ entry.key }}</code>
                      <input
                        type="text"
                        [value]="entry.value"
                        (input)="setToken(entry.key, $any($event.target).value)"
                        class="w-full rounded-lg border border-slate-200 px-2 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-primary"
                      />
                      <button
                        type="button"
                        (click)="removeToken(entry.key)"
                        class="rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
                      >
                        Remove
                      </button>
                    </div>
                  }
                  @if (customTokenEntries.length === 0) {
                    <p class="mt-1 text-[11px] text-slate-400">No additional tokens.</p>
                  }
                  <div class="mt-3 flex items-center gap-2">
                    <input
                      type="text"
                      name="newTokenKey"
                      [ngModel]="newTokenKey"
                      (ngModelChange)="newTokenKey = $event"
                      placeholder="--custom-token"
                      class="w-56 rounded-lg border border-slate-200 px-2 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      [disabled]="!newTokenKey.trim().startsWith('--')"
                      (click)="addToken()"
                      class="rounded-lg border border-slate-300 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-200 disabled:opacity-40"
                    >
                      Add token
                    </button>
                  </div>
                </div>

                <div class="rounded-xl border border-slate-200 bg-slate-50 p-4" data-testid="catalog-theme-preview">
                  <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Live preview</p>
                  <div class="overflow-hidden rounded-lg border border-slate-200" [style.background]="previewSurface">
                    <header class="flex items-center justify-between px-3 py-2 text-white" [style.background]="previewSidebar">
                      <p class="text-xs font-bold">{{ editLabel || 'Profile' }}</p>
                      <span
                        class="rounded-full px-2 py-0.5 text-[10px] font-semibold text-white"
                        [style.background]="previewAccent"
                      >
                        {{ editThemePreset || 'preset' }}
                      </span>
                    </header>
                    <div class="flex gap-3 p-3">
                      <aside class="w-40 shrink-0 rounded-lg p-2 text-white" [style.background]="previewSidebar">
                        <p class="rounded px-2 py-1 text-[11px]" [style.background]="previewPrimary">Dashboard</p>
                        <p class="mt-1 px-2 py-1 text-[11px] opacity-75">Point of Sale</p>
                        <p class="mt-1 px-2 py-1 text-[11px] opacity-75">Inventory</p>
                      </aside>
                      <div class="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white p-3">
                        <div class="flex flex-wrap items-center gap-2">
                          <p class="text-sm font-semibold text-slate-900">Catalog preview</p>
                          <span class="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600">
                            {{ editThemePreset || 'preset' }}
                          </span>
                        </div>
                        <p class="mt-1 text-[11px] text-slate-500">
                          Density: <span class="font-mono">{{ editSidebarDensity }}</span> · Direction:
                          <span class="font-mono">{{ editTextDirection }}</span> ·
                          {{ editPrimaryLanguage.toUpperCase() }} · {{ editDefaultCurrency }}
                        </p>
                        <div class="mt-3 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            class="rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
                            [style.background]="previewPrimary"
                          >
                            Primary action
                          </button>
                          <button
                            type="button"
                            class="rounded-lg border px-3 py-1.5 text-xs font-semibold"
                            [style.borderColor]="previewAccent"
                            [style.color]="previewAccent"
                          >
                            Secondary
                          </button>
                        </div>
                        <div class="mt-3 flex items-center gap-1">
                          <span class="h-2.5 w-2.5 rounded-full" [style.background]="previewSidebar"></span>
                          <span class="h-2.5 w-2.5 rounded-full" [style.background]="previewPrimary"></span>
                          <span class="h-2.5 w-2.5 rounded-full" [style.background]="previewAccent"></span>
                          <span class="h-2.5 w-2.5 rounded-full border border-slate-200" [style.background]="previewSurface"></span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            }

            <!-- Localization -->
            @if (editorSection === 'localization') {
              <div class="space-y-4" data-testid="catalog-localization-section">
                <p class="text-xs text-slate-500">
                  Language, direction, locale and currency persisted on this profile's UI envelope. The Cloud shell applies
                  them on sign-in (a manual user language switch always wins).
                </p>

                <div class="grid gap-3 sm:grid-cols-2">
                  <label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                    Primary language
                    <select
                      name="primaryLanguage"
                      data-testid="catalog-primary-language"
                      [ngModel]="editPrimaryLanguage"
                      (ngModelChange)="editPrimaryLanguage = $event"
                      class="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-primary"
                    >
                      @for (lang of languageOptions; track lang.code) {
                        <option [value]="lang.code">{{ lang.label }}</option>
                      }
                    </select>
                  </label>
                  <label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                    Text direction
                    <select
                      name="textDirection"
                      data-testid="catalog-text-direction"
                      [ngModel]="editTextDirection"
                      (ngModelChange)="editTextDirection = $event"
                      class="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-primary"
                    >
                      @for (dir of directionOptions; track dir) {
                        <option [value]="dir">{{ dir.toUpperCase() }}</option>
                      }
                    </select>
                  </label>
                  <label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                    Default currency
                    <select
                      name="defaultCurrency"
                      data-testid="catalog-default-currency"
                      [ngModel]="editDefaultCurrency"
                      (ngModelChange)="editDefaultCurrency = $event"
                      class="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-primary"
                    >
                      @for (currency of currencyOptions; track currency) {
                        <option [value]="currency">{{ currency }}</option>
                      }
                    </select>
                  </label>
                  <label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                    Default locale
                    <input
                      type="text"
                      name="defaultLocale"
                      data-testid="catalog-default-locale"
                      list="catalog-locale-options"
                      [ngModel]="editDefaultLocale"
                      (ngModelChange)="editDefaultLocale = $event"
                      placeholder="ar-SA"
                      class="rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 outline-none focus:border-primary"
                    />
                    <datalist id="catalog-locale-options">
                      @for (locale of localeOptions; track locale) {
                        <option [value]="locale"></option>
                      }
                    </datalist>
                  </label>
                </div>

                <fieldset class="rounded-lg border border-slate-200 p-3">
                  <legend class="px-1 text-xs font-semibold text-slate-600">Supported languages</legend>
                  <div class="flex flex-wrap gap-4">
                    @for (lang of languageOptions; track lang.code) {
                      <label class="flex items-center gap-2 text-sm text-slate-800">
                        <input
                          type="checkbox"
                          [attr.data-testid]="'catalog-supported-language-' + lang.code"
                          [checked]="isLanguageSupported(lang.code)"
                          (change)="toggleSupportedLanguage(lang.code, $any($event.target).checked)"
                          class="h-4 w-4 rounded border-slate-300"
                        />
                        {{ lang.label }}
                      </label>
                    }
                  </div>
                </fieldset>

                <div class="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                  <span class="font-semibold text-slate-700">Envelope preview:</span>
                  <span class="rounded-full bg-white px-2 py-0.5 font-mono text-[11px] ring-1 ring-slate-200">
                    {{ editPrimaryLanguage.toUpperCase() }} · {{ editTextDirection.toUpperCase() }} ·
                    {{ editDefaultCurrency }}
                  </span>
                  <span class="rounded-full bg-white px-2 py-0.5 font-mono text-[11px] ring-1 ring-slate-200">
                    {{ editDefaultLocale || 'locale unset' }}
                  </span>
                  <span class="text-slate-400">supported: {{ editSupportedLanguages.length ? editSupportedLanguages.join(', ') : 'none' }}</span>
                </div>
              </div>
            }

            <!-- Navigation tree -->
            @if (editorSection === 'navigation') {
              <div class="space-y-3">
                <p class="text-xs text-slate-500">
                  Modules, menus and submenus shipped by this profile's published snapshot, with Cloud / POS / Mobile surface
                  badges. Hidden-in-nav detail routes are validated by route parity but never rendered in sidebars.
                </p>
                @for (mod of editingDetail.tree; track mod.code) {
                  <details open class="rounded-xl border border-slate-200">
                    <summary class="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3">
                      <span class="text-sm font-semibold text-slate-900">{{ mod.name }}</span>
                      <code class="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">{{ mod.code }}</code>
                      @for (badge of surfaceBadges(mod.surface); track badge) {
                        <span class="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">{{ badge }}</span>
                      }
                      @if (mod.hidden_in_nav) {
                        <span class="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">hidden</span>
                      }
                      <span class="ml-auto text-[11px] text-slate-400">{{ mod.menus.length }} menus</span>
                    </summary>
                    <div class="border-t border-slate-100 px-4 py-2">
                      @for (menu of mod.menus; track menu.code) {
                        <div class="border-l border-slate-200 py-1 pl-3">
                          <div class="flex flex-wrap items-center gap-2">
                            <span class="text-xs font-medium text-slate-800">{{ menu.name }}</span>
                            <code class="text-[10px] text-slate-400">{{ menu.route_path }}</code>
                            @for (badge of surfaceBadges(menu.surface); track badge) {
                              <span class="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600">{{ badge }}</span>
                            }
                            @if (menu.hidden_in_nav) {
                              <span class="rounded-full bg-amber-50 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700">hidden</span>
                            }
                          </div>
                          @for (sub of menu.submenus; track sub.code) {
                            <div class="ml-4 flex flex-wrap items-center gap-2 py-0.5">
                              <span class="text-[11px] text-slate-600">{{ sub.name }}</span>
                              <code class="text-[10px] text-slate-400">{{ sub.route_path }}</code>
                              @for (badge of surfaceBadges(sub.surface); track badge) {
                                <span class="rounded-full bg-slate-50 px-1.5 py-0.5 text-[9px] font-medium text-slate-500">{{ badge }}</span>
                              }
                              @if (sub.hidden_in_nav) {
                                <span class="rounded-full bg-amber-50 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700">hidden</span>
                              }
                            </div>
                          }
                        </div>
                      }
                    </div>
                  </details>
                }
              </div>
            }

            <!-- Role permissions matrix -->
            @if (editorSection === 'rbac') {
              <div class="space-y-4">
                <p class="text-xs text-slate-500">
                  Permission matrix per role. Module access permissions and fine-grained domain permissions come from the
                  published snapshot; unchecking a grant removes it from the persisted role overlay.
                </p>
                <div class="flex flex-wrap gap-1.5">
                  @for (role of editingDetail.roles; track role.code) {
                    <button
                      type="button"
                      (click)="selectedRole = role.code"
                      [ngClass]="
                        selectedRole === role.code
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      "
                      class="rounded-full border px-3 py-1.5 text-xs font-semibold"
                    >
                      {{ role.name }}
                      <span class="ml-1 font-mono text-[10px] text-slate-500">
                        {{ grantedCount(role.code) }}/{{ editingDetail.permissions.length }}
                      </span>
                    </button>
                  }
                </div>

                @if (selectedRoleDetail; as role) {
                  <div class="max-h-[26rem] overflow-y-auto rounded-xl border border-slate-200">
                    @for (group of permissionGroups; track group.group) {
                      <details class="border-b border-slate-100 last:border-b-0">
                        <summary class="flex cursor-pointer flex-wrap items-center gap-2 bg-slate-50 px-3 py-2">
                          <span class="text-xs font-semibold text-slate-800">{{ group.group }}</span>
                          <span class="text-[10px] text-slate-500">
                            {{ grantedInGroup(role.code, group) }}/{{ group.permissions.length }}
                          </span>
                          <label class="ml-auto flex items-center gap-1 text-[10px] font-semibold text-slate-600">
                            <input
                              type="checkbox"
                              [checked]="isGroupFullyGranted(role.code, group)"
                              (change)="toggleGroup(role.code, group, $any($event.target).checked)"
                            />
                            All
                          </label>
                        </summary>
                        <div class="grid gap-1 p-3 sm:grid-cols-2 lg:grid-cols-3">
                          @for (perm of group.permissions; track perm) {
                            <label class="flex items-center gap-2 text-[11px] text-slate-700">
                              <input
                                type="checkbox"
                                [checked]="isPermGranted(role.code, perm)"
                                (change)="togglePerm(role.code, perm, $any($event.target).checked)"
                              />
                              <span class="font-mono">{{ perm }}</span>
                            </label>
                          }
                        </div>
                      </details>
                    }
                  </div>
                }
              </div>
            }

            <!-- Label overrides -->
            @if (editorSection === 'labels') {
              <div class="space-y-3">
                <p class="text-xs text-slate-500">
                  Domain label overrides ({{ overrideCount }} active). Empty value clears the override; keys are module, menu and
                  submenu codes from the navigation tree.
                </p>
                <div class="max-h-[26rem] space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-3">
                  @for (row of overrideRows; track row.code) {
                    <div class="flex items-center gap-2" [style.paddingLeft.px]="row.depth * 12">
                      <span class="w-16 shrink-0 text-[9px] uppercase tracking-wide text-slate-400">{{ row.kind }}</span>
                      <code class="w-52 shrink-0 truncate text-[10px] text-slate-500">{{ row.code }}</code>
                      <span class="flex-1 truncate text-xs text-slate-600">{{ row.name }}</span>
                      <input
                        type="text"
                        [value]="editLabelOverrides[row.code] || ''"
                        [placeholder]="row.name"
                        (input)="setOverride(row.code, $any($event.target).value)"
                        class="w-44 rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-900 outline-none focus:border-primary"
                      />
                    </div>
                  }
                </div>
              </div>
            }

            <!-- Feature flags -->
            @if (editorSection === 'flags') {
              <div class="space-y-4">
                <p class="text-xs text-slate-500">
                  Feature flags gate modules, menus and mobile tabs at runtime (fail-open for unknown flags).
                </p>
                <div class="space-y-1 rounded-xl border border-slate-200 p-3">
                  @for (flag of flagEntries; track flag.key) {
                    <div class="flex items-center gap-2">
                      <input
                        type="checkbox"
                        [checked]="flag.value"
                        (change)="toggleFlag(flag.key, $any($event.target).checked)"
                        class="h-4 w-4 rounded border-slate-300"
                      />
                      <code class="text-xs text-slate-700">{{ flag.key }}</code>
                      <button
                        type="button"
                        (click)="removeFlag(flag.key)"
                        class="ml-auto rounded-lg border border-slate-200 px-2 py-0.5 text-[10px] text-slate-500 hover:bg-slate-50"
                      >
                        Remove
                      </button>
                    </div>
                  }
                  @if (flagEntries.length === 0) {
                    <p class="text-[11px] text-slate-400">No feature flags set.</p>
                  }
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    name="newFlagKey"
                    [ngModel]="newFlagKey"
                    (ngModelChange)="newFlagKey = $event"
                    placeholder="new_feature_flag"
                    class="w-56 rounded-lg border border-slate-200 px-2 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    [disabled]="!newFlagKey.trim()"
                    (click)="addFlag()"
                    class="rounded-lg border border-slate-300 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-200 disabled:opacity-40"
                  >
                    Add flag
                  </button>
                </div>
                @if (suggestedFlags.length) {
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="text-[11px] font-semibold text-slate-500">Suggestions:</span>
                    @for (flag of suggestedFlags; track flag) {
                      <button
                        type="button"
                        (click)="addSuggestedFlag(flag)"
                        class="rounded-full border border-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-50"
                      >
                        + {{ flag }}
                      </button>
                    }
                  </div>
                }
              </div>
            }

            <!-- Landing routes -->
            @if (editorSection === 'landing') {
              <div class="space-y-4">
                <p class="text-xs text-slate-500">
                  Default post-login landing route per surface. Routes must be absolute paths served by this profile's surfaces.
                </p>
                @for (surface of landingSurfaces; track surface.key) {
                  <label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                    {{ surface.label }}
                    <div class="flex items-center gap-2">
                      <input
                        type="text"
                        [value]="editLandingRoutes[surface.key] || ''"
                        (input)="setLanding(surface.key, $any($event.target).value)"
                        placeholder="/dashboard"
                        class="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 outline-none focus:border-primary"
                      />
                      @if (surfaceEnabled(surface.key)) {
                        <span class="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">enabled</span>
                      } @else {
                        <span class="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">not in profile</span>
                      }
                    </div>
                  </label>
                }
              </div>
            }

            <div class="flex items-center justify-between border-t border-slate-100 pt-4">
              <button
                type="button"
                (click)="closeEditor()"
                class="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <div class="flex items-center gap-3">
                <span class="font-mono text-[11px] text-slate-400">hash {{ shortHash(editingDetail.content_hash) }}</span>
                <button
                  type="submit"
                  data-testid="catalog-profile-save"
                  [disabled]="savingProfile || !editLabel.trim()"
                  class="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40"
                >
                  {{ savingProfile ? 'Saving...' : 'Save profile' }}
                </button>
              </div>
            </div>
          </form>
        }
      </app-erp-drawer>
    </app-erp-page-shell>
  `,
})
export class CatalogControlPanelComponent implements OnInit {
  private readonly onboarding = inject(OnboardingService);
  private readonly toasty = inject(ToastrService);

  readonly tabs: { id: CatalogTab; label: string }[] = [
    { id: 'releases', label: 'Releases & Publish' },
    { id: 'profiles', label: 'Profile Studio' },
    { id: 'rollout', label: 'Tenant Rollout' },
  ];

  readonly editorSections: { id: EditorSection; label: string }[] = [
    { id: 'identity', label: 'Identity' },
    { id: 'theme', label: 'Theme & Colors' },
    { id: 'localization', label: 'Localization' },
    { id: 'navigation', label: 'Modules & Menus' },
    { id: 'rbac', label: 'Roles & Permissions' },
    { id: 'labels', label: 'Label Overrides' },
    { id: 'flags', label: 'Feature Flags' },
    { id: 'landing', label: 'Landing Routes' },
  ];

  readonly brandTokens: BrandToken[] = [
    { key: '--brand-primary', label: 'Brand primary', fallback: '#0f766e' },
    { key: '--brand-accent', label: 'Brand accent', fallback: '#38bdf8' },
    { key: '--sidebar-bg', label: 'Sidebar background', fallback: '#0f172a' },
    { key: '--surface-tint', label: 'Surface tint', fallback: '#f0fdfa' },
  ];

  readonly themePalettes: ThemePalette[] = [
    { name: 'midnight-slate', label: 'Enterprise · Midnight Slate', sidebar: '#0f172a', primary: '#0f766e', accent: '#38bdf8', surface: '#f0fdfa' },
    { name: 'saudia-emerald', label: 'Saudia Enterprise · Emerald', sidebar: '#052e22', primary: '#047857', accent: '#10b981', surface: '#ecfdf5' },
    { name: 'ocean-teal', label: 'Retail · Ocean Teal', sidebar: '#0c2233', primary: '#0284c7', accent: '#06b6d4', surface: '#f0f9ff' },
    { name: 'nordic-indigo', label: 'Wholesale · Nordic Indigo', sidebar: '#131736', primary: '#4338ca', accent: '#6366f1', surface: '#eef2ff' },
    { name: 'cobalt-slate', label: 'Retail + Wholesale · Cobalt Slate', sidebar: '#111b33', primary: '#1d4ed8', accent: '#3b82f6', surface: '#eff6ff' },
    { name: 'espresso-sage', label: 'Coffee Shop · Espresso Sage', sidebar: '#1f1916', primary: '#b45309', accent: '#059669', surface: '#fffbeb' },
    { name: 'terracotta-noir', label: 'Restaurant · Terracotta Noir', sidebar: '#1c1917', primary: '#c2410c', accent: '#f59e0b', surface: '#fff7ed' },
    { name: 'clinical-mint', label: 'Pharmacy · Clinical Mint', sidebar: '#082f49', primary: '#0891b2', accent: '#14b8a6', surface: '#ecfeff' },
    { name: 'atelier-plum', label: 'Clothing · Atelier Plum', sidebar: '#1e1333', primary: '#7c3aed', accent: '#a855f7', surface: '#f5f3ff' },
    { name: 'atelier-forest', label: 'Clothing · Atelier Forest', sidebar: '#1e1333', primary: '#7c3aed', accent: '#a855f7', surface: '#faf5ff' },
    { name: 'nembus-lite-retail', label: 'Retail SME · Nembus Lite Retail', sidebar: '#0f172b', primary: '#009689', accent: '#10b981', surface: '#f5f6f8' },
    { name: 'nembus-lite-cafe', label: 'Cafe SME · Nembus Lite Cafe', sidebar: '#18181b', primary: '#d97706', accent: '#10b981', surface: '#fafaf9' },
  ];

  readonly languageOptions = [
    { code: 'en', label: 'English' },
    { code: 'ar', label: 'Arabic (العربية)' },
    { code: 'ur', label: 'Urdu (اردو)' },
    { code: 'fr', label: 'French (Français)' },
  ];

  readonly currencyOptions = ['SAR', 'USD', 'AED', 'EUR', 'GBP'];
  readonly localeOptions = ['ar-SA', 'en-US', 'en-GB', 'ar-AE', 'ur-PK', 'fr-FR'];
  readonly directionOptions = ['ltr', 'rtl'];

  readonly densities = ['compact', 'comfortable', 'spacious'];

  readonly landingSurfaces = [
    { key: 'back_office', label: 'Cloud Backoffice' },
    { key: 'pos', label: 'POS' },
    { key: 'mobile', label: 'Mobile' },
  ];

  private readonly suggestedFlagPool = [
    'mobile_kds',
    'table_service',
    'pos_offline',
    'advanced_reports',
    'loyalty',
    'wholesale_pricing',
    'zatca_phase2',
    'multi_store',
  ];

  activeTab: CatalogTab = 'releases';

  releases: CatalogReleaseInfo[] = [];
  releasesLoading = false;
  releasesError = '';
  publishing = false;

  profiles: TenantProfile[] = [];
  profilesLoading = false;
  profilesError = '';
  profileSearch = '';

  // Studio editor state
  drawerOpen = false;
  editorLoading = false;
  editorError = '';
  editingCode = '';
  editingDetail: CatalogProfileDetail | null = null;
  editorSection: EditorSection = 'identity';

  editLabel = '';
  editDescription = '';
  editStoreTypes = '';
  editSap = false;
  editZatca = false;

  editThemePreset = '';
  editSidebarDensity = 'comfortable';
  editThemeTokens: Record<string, string> = {};
  editPrimaryLanguage = 'en';
  editSupportedLanguages: string[] = [];
  editTextDirection = 'ltr';
  editDefaultLocale = 'en-US';
  editDefaultCurrency = 'USD';
  editLabelOverrides: Record<string, string> = {};
  editFeatureFlags: Record<string, boolean> = {};
  editLandingRoutes: Record<string, string> = {};
  editRolePermissions: Record<string, string[]> = {};
  selectedRole = '';

  permissionGroups: PermissionGroup[] = [];
  overrideRows: OverrideRow[] = [];

  newTokenKey = '';
  newFlagKey = '';
  savingProfile = false;

  // Rollout state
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

  get previousRelease(): CatalogReleaseInfo | undefined {
    return this.releases.length > 1 ? this.releases[1] : undefined;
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

  get previewPrimary(): string {
    return this.editThemeTokens['--brand-primary'] || '#0f766e';
  }

  get previewAccent(): string {
    return this.editThemeTokens['--brand-accent'] || '#38bdf8';
  }

  get previewSidebar(): string {
    return this.editThemeTokens['--sidebar-bg'] || '#0f172a';
  }

  get previewSurface(): string {
    return this.editThemeTokens['--surface-tint'] || '#f0fdfa';
  }

  get filteredProfiles(): TenantProfile[] {
    const q = this.profileSearch.trim().toLowerCase();
    if (!q) return this.profiles;
    return this.profiles.filter((prof) => {
      const integrations = Object.entries(prof.default_integrations ?? {})
        .filter(([, on]) => on)
        .map(([key]) => key);
      const haystack = [
        prof.code,
        prof.label,
        prof.description,
        prof.theme_preset ?? '',
        prof.primary_language ?? '',
        prof.text_direction ?? '',
        prof.default_locale ?? '',
        prof.default_currency ?? '',
        ...(prof.supported_languages ?? []),
        ...(prof.store_types ?? []),
        ...integrations,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }

  profileSidebar(prof: TenantProfile): string {
    return prof.theme_tokens?.['--sidebar-bg'] || '#0f172a';
  }

  profilePrimary(prof: TenantProfile): string {
    return prof.theme_tokens?.['--brand-primary'] || '#0f766e';
  }

  profileAccent(prof: TenantProfile): string {
    return prof.theme_tokens?.['--brand-accent'] || '#38bdf8';
  }

  profileAccentGradient(prof: TenantProfile): string {
    return `linear-gradient(90deg, ${this.profilePrimary(prof)}, ${this.profileAccent(prof)})`;
  }

  profileLocalizationBadge(prof: TenantProfile): string {
    const parts: string[] = [];
    if (prof.primary_language) parts.push(prof.primary_language.toUpperCase());
    if (prof.text_direction) parts.push(prof.text_direction.toUpperCase());
    if (prof.default_currency) parts.push(prof.default_currency);
    return parts.join(' · ');
  }

  get enabledSurfacesLabel(): string {
    const surfaces = this.editingDetail?.ui_config?.enabled_surfaces ?? [];
    return surfaces.length ? surfaces.map((s) => this.surfaceLabel(s)).join(', ') : 'all';
  }

  get customTokenEntries(): { key: string; value: string }[] {
    const brand = new Set(this.brandTokens.map((t) => t.key));
    return Object.entries(this.editThemeTokens)
      .filter(([key]) => !brand.has(key))
      .map(([key, value]) => ({ key, value }));
  }

  get flagEntries(): { key: string; value: boolean }[] {
    return Object.entries(this.editFeatureFlags).map(([key, value]) => ({ key, value }));
  }

  get suggestedFlags(): string[] {
    return this.suggestedFlagPool.filter((flag) => !(flag in this.editFeatureFlags));
  }

  get overrideCount(): number {
    return Object.values(this.editLabelOverrides).filter((v) => v.trim().length > 0).length;
  }

  get selectedRoleDetail() {
    return this.editingDetail?.roles.find((role) => role.code === this.selectedRole);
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

  hashDelta(index: number): 'baseline' | 'same' | 'changed' {
    const current = this.releases[index];
    const older = this.releases[index + 1];
    if (!current || !older) return 'baseline';
    return current.content_hash === older.content_hash ? 'same' : 'changed';
  }

  surfaceLabel(surface: string): string {
    switch (surface) {
      case 'back_office':
        return 'Cloud';
      case 'pos':
        return 'POS';
      case 'mobile':
        return 'Mobile';
      case 'both':
        return 'Cloud + POS';
      default:
        return surface || 'Cloud';
    }
  }

  surfaceBadges(surface: string): string[] {
    switch (surface) {
      case 'back_office':
        return ['Cloud'];
      case 'pos':
        return ['POS'];
      case 'mobile':
        return ['Mobile'];
      case 'both':
        return ['Cloud', 'POS'];
      default:
        return [this.surfaceLabel(surface)];
    }
  }

  surfaceEnabled(surface: string): boolean {
    const surfaces = this.editingDetail?.ui_config?.enabled_surfaces ?? [];
    return surfaces.length === 0 || surfaces.includes(surface) || surfaces.includes('both');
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
    this.editingCode = code;
    this.editorSection = 'identity';
    try {
      const detail = await this.onboarding.getCatalogProfile(code);
      this.editingDetail = detail;
      this.initEditorState(detail);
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

  private initEditorState(detail: CatalogProfileDetail): void {
    this.editLabel = detail.label;
    this.editDescription = detail.description;
    this.editStoreTypes = (detail.store_types ?? []).join(', ');
    this.editSap = Boolean(detail.default_integrations?.['sap']);
    this.editZatca = Boolean(detail.default_integrations?.['zatca']);

    const ui = detail.ui_config;
    this.editThemePreset = ui?.theme_preset ?? '';
    this.editThemeTokens = { ...(ui?.theme_tokens ?? {}) };
    this.editSidebarDensity = ui?.sidebar_density || 'comfortable';
    this.editPrimaryLanguage = ui?.primary_language || 'en';
    this.editSupportedLanguages = [...(ui?.supported_languages ?? [])];
    this.editTextDirection = ui?.text_direction || 'ltr';
    this.editDefaultLocale = ui?.default_locale || 'en-US';
    this.editDefaultCurrency = ui?.default_currency || 'USD';
    this.editLandingRoutes = { back_office: '', pos: '', mobile: '', ...(ui?.default_landing_route ?? {}) };
    this.editLabelOverrides = { ...(ui?.label_overrides ?? {}) };
    this.editFeatureFlags = { ...(ui?.feature_flags ?? {}) };
    this.editRolePermissions = {};
    for (const role of detail.roles ?? []) {
      const fromUI = ui?.role_permissions?.[role.code];
      this.editRolePermissions[role.code] = [...(fromUI ?? role.permissions ?? [])].sort();
    }
    this.selectedRole = detail.roles?.[0]?.code ?? '';

    const groups = new Map<string, string[]>();
    for (const perm of detail.permissions ?? []) {
      const group = perm.includes(':') ? perm.split(':')[0] : 'general';
      groups.set(group, [...(groups.get(group) ?? []), perm]);
    }
    this.permissionGroups = [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([group, permissions]) => ({ group, permissions: permissions.sort() }));

    const rows: OverrideRow[] = [];
    for (const mod of detail.tree ?? []) {
      rows.push({ code: mod.code, name: mod.name, kind: 'module', depth: 0 });
      for (const menu of mod.menus ?? []) {
        rows.push({ code: menu.code, name: menu.name, kind: 'menu', depth: 1 });
        for (const sub of menu.submenus ?? []) {
          rows.push({ code: sub.code, name: sub.name, kind: 'submenu', depth: 2 });
        }
      }
    }
    this.overrideRows = rows;
    this.newTokenKey = '';
    this.newFlagKey = '';
  }

  tokenValue(key: string): string {
    return this.editThemeTokens[key] ?? '';
  }

  setToken(key: string, value: string): void {
    this.editThemeTokens = { ...this.editThemeTokens, [key]: value };
  }

  applyPalette(palette: ThemePalette): void {
    this.editThemePreset = palette.name;
    this.editThemeTokens = {
      ...this.editThemeTokens,
      '--sidebar-bg': palette.sidebar,
      '--brand-primary': palette.primary,
      '--brand-accent': palette.accent,
      '--surface-tint': palette.surface,
    };
  }

  isPaletteActive(palette: ThemePalette): boolean {
    return (
      this.editThemeTokens['--brand-primary'] === palette.primary &&
      this.editThemeTokens['--brand-accent'] === palette.accent &&
      this.editThemeTokens['--sidebar-bg'] === palette.sidebar
    );
  }

  isLanguageSupported(code: string): boolean {
    return this.editSupportedLanguages.includes(code);
  }

  toggleSupportedLanguage(code: string, checked: boolean): void {
    const current = new Set(this.editSupportedLanguages);
    if (checked) {
      current.add(code);
    } else {
      current.delete(code);
    }
    this.editSupportedLanguages = [...current];
  }

  removeToken(key: string): void {
    const { [key]: _removed, ...rest } = this.editThemeTokens;
    this.editThemeTokens = rest;
  }

  addToken(): void {
    const key = this.newTokenKey.trim();
    if (!key.startsWith('--') || key in this.editThemeTokens) return;
    this.editThemeTokens = { ...this.editThemeTokens, [key]: '#000000' };
    this.newTokenKey = '';
  }

  toggleFlag(key: string, checked: boolean): void {
    this.editFeatureFlags = { ...this.editFeatureFlags, [key]: checked };
  }

  removeFlag(key: string): void {
    const { [key]: _removed, ...rest } = this.editFeatureFlags;
    this.editFeatureFlags = rest;
  }

  addFlag(): void {
    const key = this.newFlagKey.trim();
    if (!key || key in this.editFeatureFlags) return;
    this.editFeatureFlags = { ...this.editFeatureFlags, [key]: true };
    this.newFlagKey = '';
  }

  addSuggestedFlag(flag: string): void {
    this.editFeatureFlags = { ...this.editFeatureFlags, [flag]: true };
  }

  setOverride(code: string, value: string): void {
    const trimmed = value.trim();
    if (trimmed) {
      this.editLabelOverrides = { ...this.editLabelOverrides, [code]: value };
      return;
    }
    const { [code]: _removed, ...rest } = this.editLabelOverrides;
    this.editLabelOverrides = rest;
  }

  setLanding(surface: string, route: string): void {
    this.editLandingRoutes = { ...this.editLandingRoutes, [surface]: route };
  }

  isPermGranted(roleCode: string, perm: string): boolean {
    return (this.editRolePermissions[roleCode] ?? []).includes(perm);
  }

  grantedCount(roleCode: string): number {
    return this.editRolePermissions[roleCode]?.length ?? 0;
  }

  grantedInGroup(roleCode: string, group: PermissionGroup): number {
    return group.permissions.filter((perm) => this.isPermGranted(roleCode, perm)).length;
  }

  isGroupFullyGranted(roleCode: string, group: PermissionGroup): boolean {
    return group.permissions.length > 0 && group.permissions.every((perm) => this.isPermGranted(roleCode, perm));
  }

  togglePerm(roleCode: string, perm: string, checked: boolean): void {
    const current = new Set(this.editRolePermissions[roleCode] ?? []);
    if (checked) {
      current.add(perm);
    } else {
      current.delete(perm);
    }
    this.editRolePermissions = { ...this.editRolePermissions, [roleCode]: [...current].sort() };
  }

  toggleGroup(roleCode: string, group: PermissionGroup, checked: boolean): void {
    const current = new Set(this.editRolePermissions[roleCode] ?? []);
    for (const perm of group.permissions) {
      if (checked) {
        current.add(perm);
      } else {
        current.delete(perm);
      }
    }
    this.editRolePermissions = { ...this.editRolePermissions, [roleCode]: [...current].sort() };
  }

  async saveProfile(): Promise<void> {
    if (!this.editingDetail) return;
    const code = this.editingDetail.code;
    const storeTypes = this.editStoreTypes
      .split(',')
      .map((v) => v.trim().toLowerCase())
      .filter((v) => v.length > 0);
    if (storeTypes.length === 0) {
      this.toasty.error('At least one store type is required');
      return;
    }
    const cleanTokens = Object.fromEntries(
      Object.entries(this.editThemeTokens).filter(([key, value]) => key.trim() && value.trim())
    );
    const cleanLabels = Object.fromEntries(
      Object.entries(this.editLabelOverrides).filter(([, value]) => value.trim())
    );
    const patch: CatalogProfilePatch = {
      label: this.editLabel.trim(),
      description: this.editDescription.trim(),
      store_types: storeTypes,
      default_integrations: { sap: this.editSap, zatca: this.editZatca },
      theme_preset: this.editThemePreset.trim(),
      theme_tokens: cleanTokens,
      sidebar_density: this.editSidebarDensity,
      primary_language: this.editPrimaryLanguage,
      supported_languages: this.editSupportedLanguages,
      text_direction: this.editTextDirection,
      default_locale: this.editDefaultLocale.trim(),
      default_currency: this.editDefaultCurrency,
      default_landing_route: this.editLandingRoutes,
      label_overrides: cleanLabels,
      feature_flags: this.editFeatureFlags,
      role_permissions: this.editRolePermissions,
    };
    this.savingProfile = true;
    try {
      const updated = await this.onboarding.updateCatalogProfile(code, patch);
      const section = this.editorSection;
      const role = this.selectedRole;
      this.editingDetail = updated;
      this.initEditorState(updated);
      this.editorSection = section;
      if (updated.roles.some((r) => r.code === role)) {
        this.selectedRole = role;
      }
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
              theme_preset: updated.ui_config?.theme_preset,
              theme_tokens: updated.ui_config?.theme_tokens,
              primary_language: updated.ui_config?.primary_language,
              supported_languages: updated.ui_config?.supported_languages,
              text_direction: updated.ui_config?.text_direction,
              default_locale: updated.ui_config?.default_locale,
              default_currency: updated.ui_config?.default_currency,
            }
          : p
      );
      this.toasty.success(`Profile ${updated.code} studio saved`);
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
