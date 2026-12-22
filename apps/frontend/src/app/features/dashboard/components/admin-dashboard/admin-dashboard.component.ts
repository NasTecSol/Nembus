import { CommonModule, DecimalPipe } from '@angular/common';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subject, takeUntil } from 'rxjs';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';
import {
  AdminSnapshot,
  DashboardService,
  UserSummary,
} from '../../../../core/services/dashboard.service';

@Component({
  selector: 'app-admin-dashboard',
  standalone: true,
  imports: [CommonModule, DecimalPipe, ...ERP_UI_KIT],
  templateUrl: './admin-dashboard.component.html',
  styleUrl: './admin-dashboard.component.scss',
})
export class AdminDashboardComponent implements OnInit, OnDestroy {
  loading = true;
  error = '';
  snapshot: AdminSnapshot | null = null;

  private readonly destroy$ = new Subject<void>();

  constructor(private readonly dashboardService: DashboardService) {}

  ngOnInit(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  load(): void {
    this.loading = true;
    this.error = '';
    this.dashboardService
      .getAdminSnapshot()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (snapshot) => {
          this.snapshot = snapshot;
          this.loading = false;
        },
        error: (err: unknown) => {
          this.error = this.describeError(err);
          this.loading = false;
        },
      });
  }

  trackByStoreId(_index: number, store: { id: number }): number {
    return store.id;
  }

  trackByUserId(_index: number, user: { id: number }): number {
    return user.id;
  }

  trackByDocIndex(index: number): number {
    return index;
  }

  userDisplayName(user: UserSummary): string {
    const first = user.first_name ?? '';
    const last = user.last_name ?? '';
    const full = `${first} ${last}`.trim();
    return full || user.username;
  }

  userRoles(user: UserSummary): string {
    const roles = user.roles ?? [];
    return roles.length ? roles.map((role) => role.name || role.code).join(', ') : '—';
  }

  zatcaEnabledLabel(): string {
    const enabled = this.snapshot?.zatcaStatus?.enabled;
    if (enabled === null || enabled === undefined) {
      return 'Not configured';
    }
    return enabled ? 'Enabled' : 'Disabled';
  }

  private describeError(err: unknown): string {
    if (err && typeof err === 'object') {
      const maybe = err as { error?: { message?: string }; message?: string; status?: number };
      const message = maybe.error?.message || maybe.message;
      if (message) {
        return `Could not load admin dashboard: ${message}`;
      }
      if (maybe.status) {
        return `Could not load admin dashboard (HTTP ${maybe.status}).`;
      }
    }
    return 'Could not load admin dashboard.';
  }
}
