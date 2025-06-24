import { CommonModule } from "@angular/common";
import { Component,ElementRef, HostListener } from "@angular/core";
import { TranslateService, TranslateModule } from "@ngx-translate/core";
import { AuthService } from "../../core/services/auth.service";
import { Router } from "@angular/router";

@Component({
  selector: "app-header",
  standalone: true,
  imports: [TranslateModule, CommonModule],
  templateUrl: "./header.component.html",
})
export class HeaderComponent {
  public currentLang: string = "en";
  public languageDropdownOpen: boolean = false;
  public userProfileOpen: boolean = false;

  constructor(
    private translate: TranslateService,
    private router: Router,
    private authService: AuthService,
     private eRef: ElementRef 
  ) {
    const savedLang = localStorage.getItem('preferredLanguage') || 'en';
    this.currentLang = savedLang;
    this.translate.setDefaultLang(savedLang);
    this.translate.use(savedLang);

    // Optional: Set direction for RTL languages
    document.documentElement.dir = savedLang === 'ar' ? 'rtl' : 'ltr';
  }

  toggleLanguageDropdown() {
    this.languageDropdownOpen = !this.languageDropdownOpen;
  }

  toggleUserProfile() {
    this.userProfileOpen = !this.userProfileOpen;
  }

  logout() {
    this.authService.logout();
    this.router.navigate(['/login']);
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
