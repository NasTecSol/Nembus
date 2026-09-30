import { Injectable } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class HeaderService {
  private readonly TAB_KEY = 'activeTab';
  private readonly FIRST_LOAD_KEY = 'firstLoad';

  private activeTab = new BehaviorSubject<string>(this.getInitialTab());
  public activeTab$ = this.activeTab.asObservable();

  private itemViewMode = new BehaviorSubject<'list' | 'grid'>('list');
  public itemViewMode$ = this.itemViewMode.asObservable();

  private searchQuery = new BehaviorSubject<string>('');
  public searchQuery$ = this.searchQuery.asObservable();

  private searchSubmit = new Subject<string>();
  public searchSubmit$ = this.searchSubmit.asObservable();

  private searchFocusRequest = new Subject<void>();
  public searchFocusRequest$ = this.searchFocusRequest.asObservable();

  private openSessionModalRequest = new Subject<void>();
  public openSessionModalRequest$ = this.openSessionModalRequest.asObservable();

  private openCheckPricingModalRequest = new Subject<void>();
  public openCheckPricingModalRequest$ = this.openCheckPricingModalRequest.asObservable();

  constructor() {}

  requestOpenCheckPricingModal() {
    this.openCheckPricingModalRequest.next();
  }

  private getInitialTab(): string {
    const path = window.location.pathname;
    if (path === '/dashboard' || path === '/dashboard/' || path === '') {
      return 'home';
    }
    if (path.includes('/items-grid') || path.includes('/items-list') || path.includes('/pos') || path.includes('/restaurant-tables') || path.includes('/restaurant-menu')) {
      return 'items';
    }
    if (path.includes('/bills')) {
      return 'bills';
    }
    if (path.includes('/kitchen-orders') || path.includes('/active-orders')) {
      return 'kitchen';
    }
    if (path.includes('/cashcollection')) {
      return 'cashcollection';
    }

    const isFirstLoad = sessionStorage.getItem(this.FIRST_LOAD_KEY) === null;

    if (isFirstLoad) {
      sessionStorage.setItem(this.FIRST_LOAD_KEY, 'false');
      return 'home';
    }

    return this.getStoredTab() || 'home';
  }

  setActiveTab(tab: string) {
    this.activeTab.next(tab);
    localStorage.setItem(this.TAB_KEY, tab);
  }

  setItemViewMode(mode: 'list' | 'grid') {
    this.itemViewMode.next(mode);
  }

  setSearchQuery(query: string) {
    this.searchQuery.next(query);
  }

  submitSearchQuery(query: string) {
    this.searchSubmit.next(query);
  }

  requestSearchFocus() {
    this.searchFocusRequest.next();
  }

  requestOpenSessionModal() {
    this.openSessionModalRequest.next();
  }

  getCurrentTab() {
    return this.activeTab.getValue();
  }

  getCurrentViewMode() {
    return this.itemViewMode.getValue();
  }

  getCurrentSearchQuery() {
    return this.searchQuery.getValue();
  }

  private getStoredTab(): string | null {
    return localStorage.getItem(this.TAB_KEY);
  }
}
