import { CommonModule } from "@angular/common";
import { Component } from "@angular/core";
import { TranslateService, TranslateModule } from "@ngx-translate/core";
@Component({
  selector: "app-header",
  imports: [TranslateModule, CommonModule],
  templateUrl: "./header.component.html",
})
export class HeaderComponent {
  public currentLang: string = "en";
  public languageDropdownOpen: boolean = false;

  constructor(private translate: TranslateService) {
    this.translate.setDefaultLang(this.currentLang);
    this.translate.use(this.currentLang);
  }

  toggleLanguageDropdown() {
    this.languageDropdownOpen = !this.languageDropdownOpen;
  }

  changeLang(lang: string) {
    this.currentLang = lang;
    this.translate.use(lang);
    // document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    this.languageDropdownOpen = false;
  }
}
