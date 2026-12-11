import { CommonModule } from "@angular/common";
import { Component, ElementRef, HostListener, ViewChild, OnInit, OnDestroy } from "@angular/core";
import { TranslateService, TranslateModule } from "@ngx-translate/core";
import { AuthService } from "../../core/services/auth.service";
import { Router, RouterLink } from "@angular/router";
import { TopNavComponent } from "../top-nav/top-nav.component";
import { LayoutThemeToggleComponent } from "../../shared/layout-theme-toggle/layout-theme-toggle.component";
import { HttpClient } from "@angular/common/http";
import { StoreService, StoreData } from "../../core/services/store.service";
import { NotificationService, AppNotification } from "../../core/services/notification.service";
import { environment } from "../../../environments/environment";
import { Observable, Subscription } from "rxjs";

@Component({
  selector: "app-header",
  standalone: true,
  imports: [TranslateModule, CommonModule, RouterLink, TopNavComponent, LayoutThemeToggleComponent],
  templateUrl: "./header.component.html",
})
export class HeaderComponent implements OnInit, OnDestroy {
  @ViewChild('searchInput') searchInput!: ElementRef;
  public currentLang: string = "en";
  public languageDropdownOpen: boolean = false;
  public userProfileOpen: boolean = false;
  public notificationDropdownOpen: boolean = false;
  // Search state
  searchExpanded = false;
  storeDropdownOpen = false;
  selectedStore = 'Select Store';
  stores: StoreData[] = [];
  private storeSub?: Subscription;

  public notifications$: Observable<AppNotification[]>;
  public unreadCount$: Observable<number>;

  constructor(
    private translate: TranslateService,
    private router: Router,
    private authService: AuthService,
    private storeService: StoreService,
    public notificationService: NotificationService,
    private http: HttpClient,
    private eRef: ElementRef
  ) {
    this.notifications$ = this.notificationService.notifications$;
    this.unreadCount$ = this.notificationService.unreadCount$;
    const savedLang = localStorage.getItem('preferredLanguage') || 'en';
    this.currentLang = savedLang;
    this.translate.setDefaultLang(savedLang);
    this.translate.use(savedLang);

    // Optional: Set direction for RTL languages
    document.documentElement.dir = savedLang === 'ar' ? 'rtl' : 'ltr';
  }

  ngOnInit() {
    this.fetchStores();
    this.storeSub = this.storeService.storeData$.subscribe(store => {
      if (store) {
        this.selectedStore = store.name;
      } else {
        this.selectedStore = 'Select Store';
      }
    });
  }

  ngOnDestroy() {
    this.storeSub?.unsubscribe();
  }

  fetchStores() {
    const baseUrl = environment.baseUrl;
    this.http.get<any>(`${baseUrl}/api/stores`).subscribe({
      next: (res) => {
        let storesList: StoreData[] = [];
        if (res && res.statusCode === 200 && Array.isArray(res.data)) {
          storesList = res.data;
        } else if (Array.isArray(res)) {
          storesList = res;
        } else if (res && Array.isArray(res.data)) {
          storesList = res.data;
        }

        this.stores = storesList;

        if (storesList.length > 0) {
          // 1. Check if there is already a store in StoreService
          const currentStore = this.storeService.getCurrentStore();
          if (currentStore && currentStore.id) {
            const matched = storesList.find(s => s.id === currentStore.id);
            if (matched) {
              this.selectedStore = matched.name;
              this.storeService.setStoreData(matched);
              return;
            }
          }

          // 2. Check store_data from localStorage
          try {
            const storeDataStr = localStorage.getItem('store_data');
            if (storeDataStr) {
              const storeData = JSON.parse(storeDataStr);
              if (storeData && storeData.id) {
                const matched = storesList.find(s => s.id === Number(storeData.id));
                if (matched) {
                  this.selectedStore = matched.name;
                  this.storeService.setStoreData(matched);
                  return;
                }
              }
            }
          } catch (e) {}

          // 3. Check store_id from localStorage
          const storedStoreId = localStorage.getItem('store_id');
          if (storedStoreId) {
            const matched = storesList.find(s => s.id === parseInt(storedStoreId, 10));
            if (matched) {
              this.selectedStore = matched.name;
              this.storeService.setStoreData(matched);
              return;
            }
          }

          // 4. Default Fallback: Select the first store in the list
          const firstStore = storesList[0];
          this.selectedStore = firstStore.name;
          this.storeService.setStoreData(firstStore);
        }
      },
      error: (err) => {
        console.error('Error fetching stores in header:', err);
      }
    });
  }

  toggleLanguageDropdown() {
    this.languageDropdownOpen = !this.languageDropdownOpen;
  }

  // Search methods
  toggleSearch() {
    this.searchExpanded = true;
    // Focus input after expansion
    setTimeout(() => {
      this.searchInput?.nativeElement.focus();
    }, 100);
  }

  closeSearch() {
    this.searchExpanded = false;
  }

  onSearchBlur() {
    // Delay to allow click events to fire
    setTimeout(() => {
      const searchValue = this.searchInput?.nativeElement.value;
      if (!searchValue || searchValue.trim() === '') {
        this.searchExpanded = false;
      }
    }, 200);
  }
  // Store dropdown
  toggleStoreDropdown() {
    this.storeDropdownOpen = !this.storeDropdownOpen;
    // Close other dropdowns
    this.languageDropdownOpen = false;
    this.userProfileOpen = false;
  }

  selectStore(store: StoreData) {
    const prevStoreId = localStorage.getItem('store_id');
    const nextStoreId = store?.id != null ? String(store.id) : '';
    this.selectedStore = store.name;
    this.storeDropdownOpen = false;
    this.storeService.setStoreData(store);
    if (prevStoreId && nextStoreId && prevStoreId !== nextStoreId) {
      localStorage.removeItem('terminal_id');
      localStorage.removeItem('pos_terminal_id');
      localStorage.removeItem('terminal_code');
      localStorage.removeItem('terminal_name');
    }
    console.log('Selected store:', store);
  }

  // User profile dropdown
  toggleUserProfile() {
    this.userProfileOpen = !this.userProfileOpen;
    // Close other dropdowns
    this.languageDropdownOpen = false;
    this.storeDropdownOpen = false;
  }

  navigateToProfile() {
    this.userProfileOpen = false;
    this.router.navigate(['/profile']);
  }

  navigateToSettings() {
    this.userProfileOpen = false;
    this.router.navigate(['/settings']);
  }
  logout() {
    this.authService.logout();
    this.router.navigate(['/auth/login']);
  }

  changeLang(lang: string) {
    this.currentLang = lang;
    this.translate.use(lang);
    localStorage.setItem('preferredLanguage', lang);
    this.languageDropdownOpen = false;

    // Optional: Set direction for RTL languages
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }

  toggleNotificationDropdown() {
    this.notificationDropdownOpen = !this.notificationDropdownOpen;
    this.languageDropdownOpen = false;
    this.userProfileOpen = false;
    this.storeDropdownOpen = false;
    if (this.notificationDropdownOpen) {
      this.notificationService.refresh();
    }
  }

  markAsRead(item: AppNotification, event?: Event) {
    if (event) {
      event.stopPropagation();
    }
    if (!item.is_read) {
      this.notificationService.markAsRead(item.id).subscribe();
    }
    if (item.action_url) {
      this.notificationDropdownOpen = false;
      this.router.navigateByUrl(item.action_url);
    }
  }

  markAllAsRead(event?: Event) {
    if (event) {
      event.stopPropagation();
    }
    this.notificationService.markAllAsRead().subscribe();
  }

  // 👇 Close dropdowns if click is outside the component
  @HostListener('document:click', ['$event'])
  onClickOutside(event: MouseEvent) {
    if (!this.eRef.nativeElement.contains(event.target)) {
      this.languageDropdownOpen = false;
      this.userProfileOpen = false;
      this.storeDropdownOpen = false;
      this.notificationDropdownOpen = false;
    }
  }
}