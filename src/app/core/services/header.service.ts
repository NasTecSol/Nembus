import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class HeaderService {
  private readonly TAB_KEY = 'activeTab';
  private readonly FIRST_LOAD_KEY = 'firstLoad';

  private activeTab = new BehaviorSubject<string>(this.getInitialTab());
  public activeTab$ = this.activeTab.asObservable();

  private itemViewMode = new BehaviorSubject<'list' | 'grid'>('list');
  public itemViewMode$ = this.itemViewMode.asObservable();

  constructor() {}

  private getInitialTab(): string {
    // Check if it's first load after browser restart
    const isFirstLoad = sessionStorage.getItem(this.FIRST_LOAD_KEY) === null;

    if (isFirstLoad) {
      // Mark session started
      sessionStorage.setItem(this.FIRST_LOAD_KEY, 'false');

      // Always reset to "items" on first app open
      localStorage.setItem(this.TAB_KEY, 'items');
      return 'items';
    }

    // Otherwise restore from localStorage
    return this.getStoredTab() || 'items';
  }

  setActiveTab(tab: string) {
    this.activeTab.next(tab);
    localStorage.setItem(this.TAB_KEY, tab);
  }

  setItemViewMode(mode: 'list' | 'grid') {
    this.itemViewMode.next(mode);
  }

  getCurrentTab() {
    return this.activeTab.getValue();
  }

  getCurrentViewMode() {
    return this.itemViewMode.getValue();
  }

  private getStoredTab(): string | null {
    return localStorage.getItem(this.TAB_KEY);
  }
}
