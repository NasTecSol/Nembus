import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../../../core/services/auth.service';
import { MobileCloneService } from '../../../../core/services/mobile-clone.service';

@Component({
  selector: 'app-mobile-clone-progress',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './mobile-clone-progress.component.html',
  styleUrls: ['./mobile-clone-progress.component.scss'],
})
export class MobileCloneProgressComponent implements OnInit {
  readonly cloneService = inject(MobileCloneService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly authService = inject(AuthService);

  readonly status = this.cloneService.status;
  readonly progress = this.cloneService.progress;
  readonly recordsRestored = this.cloneService.recordsRestored;
  readonly deltaPulled = this.cloneService.deltaPulled;
  readonly error = this.cloneService.error;
  readonly isCloning = this.cloneService.isCloning;

  readonly statusHeadline = computed<string>(() => {
    switch (this.status()) {
      case 'running':
        return 'Syncing Store Database';
      case 'completed':
        return 'Offline Database Ready';
      case 'failed':
        return 'Database Sync Failed';
      default:
        return 'Prepare Offline Database';
    }
  });

  readonly statusSubtitle = computed<string>(() => {
    switch (this.status()) {
      case 'running':
        return 'Downloading catalog, pricing, and store configuration for offline POS use.';
      case 'completed':
        return 'Your device is ready for offline sales, receipts, and background sync.';
      case 'failed':
        return 'We could not complete the local database snapshot. Check connectivity and retry.';
      default:
        return 'Clone your store database to enable fast offline-first POS checkout.';
    }
  });

  ngOnInit(): void {
    const autostart = this.route.snapshot.queryParamMap.get('autostart') === 'true';
    const tenantSlug = this.route.snapshot.queryParamMap.get('tenant') || undefined;
    const storeId = this.route.snapshot.queryParamMap.get('storeId') || undefined;

    if (autostart && this.status() === 'idle') {
      this.cloneService.startClone({ tenantSlug, storeId }).subscribe();
      return;
    }

    if (this.status() === 'idle') {
      this.cloneService.refreshStatus().subscribe();
    }
  }

  startOrRetry(): void {
    const tenantSlug = this.route.snapshot.queryParamMap.get('tenant') || undefined;
    const storeId = this.route.snapshot.queryParamMap.get('storeId') || undefined;
    this.cloneService.startClone({ tenantSlug, storeId, force: true }).subscribe();
  }

  continueToNext(): void {
    const target = this.authService.isLoggedIn() ? '/mobile/launch' : '/auth/login';
    void this.router.navigateByUrl(target);
  }
}
