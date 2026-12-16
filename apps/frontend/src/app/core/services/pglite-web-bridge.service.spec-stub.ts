import { Injectable, OnDestroy } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class PGliteWebBridgeService implements OnDestroy {
  async connectAndInit(_port: number, _localToken: string): Promise<void> {
    // No-op stub for unit tests (avoids bundling @electric-sql/pglite node:module in Karma)
  }

  disconnect(): void {
    // No-op stub
  }

  ngOnDestroy(): void {
    // No-op stub
  }
}
