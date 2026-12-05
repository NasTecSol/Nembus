import { Injectable } from '@angular/core';

export interface StockMovementViewState {
  organizationId: number;
  view: Record<string, unknown>;
  scrollY: number;
}

@Injectable({ providedIn: 'root' })
export class StockMovementStateService {
  private savedState: StockMovementViewState | null = null;

  save(state: StockMovementViewState): void {
    this.savedState = state;
  }

  take(organizationId: number): StockMovementViewState | null {
    const state = this.savedState;
    this.savedState = null;
    return state?.organizationId === organizationId ? state : null;
  }
}
