import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { MobileEngineService } from '../../../../core/services/mobile-engine.service';
import { MobileSyncService } from '../../../../core/services/mobile-sync.service';

@Component({
  selector: 'app-mobile-sync-drawer',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './mobile-sync-drawer.component.html',
  styleUrls: ['./mobile-sync-drawer.component.scss'],
})
export class MobileSyncDrawerComponent implements OnInit, OnDestroy {
  readonly mobileSync = inject(MobileSyncService);
  readonly mobileEngine = inject(MobileEngineService);

  readonly isOpen = signal<boolean>(false);

  readonly isOnline = this.mobileEngine.isOnline;
  readonly isEngineReady = this.mobileEngine.isReady;
  readonly pendingCount = this.mobileSync.pendingCount;
  readonly syncedCount = this.mobileSync.syncedCount;
  readonly failedCount = this.mobileSync.failedCount;
  readonly isSyncing = this.mobileSync.isSyncing;
  readonly pausedForAuth = this.mobileSync.pausedForAuth;
  readonly lastSyncAt = this.mobileSync.lastSyncAt;
  readonly lastError = this.mobileSync.lastError;

  readonly hasAttention = computed<boolean>(
    () => this.failedCount() > 0 || this.pausedForAuth() || !this.isOnline()
  );

  readonly statusLabel = computed<string>(() => {
    if (this.isSyncing()) {
      return 'Syncing…';
    }
    if (this.pausedForAuth()) {
      return 'Sign-in Required';
    }
    if (!this.isOnline()) {
      return 'Offline';
    }
    if (this.failedCount() > 0) {
      return `${this.failedCount()} Failed`;
    }
    if (this.pendingCount() > 0) {
      return `${this.pendingCount()} Pending`;
    }
    return 'Synced';
  });

  ngOnInit(): void {
    this.mobileSync.startPolling();
  }

  ngOnDestroy(): void {
    this.mobileSync.stopPolling();
  }

  toggleDrawer(): void {
    this.isOpen.update((open) => !open);
    if (this.isOpen()) {
      void this.mobileSync.refreshStatus();
    }
  }

  closeDrawer(): void {
    this.isOpen.set(false);
  }

  async triggerSyncNow(): Promise<void> {
    if (this.isSyncing() || !this.isOnline()) {
      return;
    }
    await this.mobileSync.syncNow();
  }

  requestReauth(): void {
    this.mobileEngine.markRequiresOnlineReauth(true);
    this.closeDrawer();
  }
}
