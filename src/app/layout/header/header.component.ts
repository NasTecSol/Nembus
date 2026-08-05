import { CommonModule } from "@angular/common";
import { Component, ElementRef, HostListener, ViewChild, OnInit } from "@angular/core";
import { TranslateService, TranslateModule } from "@ngx-translate/core";
import { AuthService } from "../../core/services/auth.service";
import { Router } from "@angular/router";
import { HttpClient } from "@angular/common/http";
import { StoreService, StoreData } from "../../core/services/store.service";
import { environment } from "../../../environments/environment";

@Component({
  selector: "app-header",
  standalone: true,
  imports: [TranslateModule, CommonModule],
  templateUrl: "./header.component.html",
})
export class HeaderComponent implements OnInit {
  @ViewChild('searchInput') searchInput!: ElementRef;
  public currentLang: string = "en";
  public languageDropdownOpen: boolean = false;
  public userProfileOpen: boolean = false;
  // Search state
  searchExpanded = false;
  storeDropdownOpen = false;
  selectedStore = 'Select Store';
  stores: StoreData[] = [];

  constructor(
    private translate: TranslateService,
    private router: Router,
    private authService: AuthService,
    private storeService: StoreService,
    private http: HttpClient,
    private eRef: ElementRef
  ) {
    const savedLang = localStorage.getItem('preferredLanguage') || 'en';
    this.currentLang = savedLang;
    this.translate.setDefaultLang(savedLang);
    this.translate.use(savedLang);

    // Optional: Set direction for RTL languages
    document.documentElement.dir = savedLang === 'ar' ? 'rtl' : 'ltr';
  }

  ngOnInit() {
    this.fetchStores();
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
          // Check if there is already a store in StoreService / localStorage
          const currentStore = this.storeService.getCurrentStore();
          if (currentStore) {
            // Check if it is in our fetched stores list
            const matched = storesList.find(s => s.id === currentStore.id);
            if (matched) {
              this.selectedStore = matched.name;
              return;
            }
          }

          // If no current store or not matched, check if there is a store_id in localStorage
          const storedStoreId = localStorage.getItem('store_id');
          if (storedStoreId) {
            const matched = storesList.find(s => s.id === parseInt(storedStoreId, 10));
            if (matched) {
              this.selectedStore = matched.name;
              this.storeService.setStoreData(matched);
              return;
            }
          }

          // Fallback to the first store in the list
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
    this.selectedStore = store.name;
    this.storeDropdownOpen = false;
    this.storeService.setStoreData(store);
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

  // 👇 Close dropdowns if click is outside the component
  @HostListener('document:click', ['$event'])
  onClickOutside(event: MouseEvent) {
    if (!this.eRef.nativeElement.contains(event.target)) {
      this.languageDropdownOpen = false;
      this.userProfileOpen = false;
    }
  }
}