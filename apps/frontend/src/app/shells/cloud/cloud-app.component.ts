import { Component, Inject, OnInit } from '@angular/core';
import { CommonModule, DOCUMENT } from '@angular/common';
import { RouterOutlet, Router, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs/operators';
import { TranslateService } from '@ngx-translate/core';
import { UiThemeService } from '../../core/services/ui-theme.service';
import { BofcLayoutService } from '../../core/services/bofc-layout.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet],
  template: `<router-outlet></router-outlet>`,
})
export class CloudAppComponent implements OnInit {
  constructor(
    private router: Router,
    private translateService: TranslateService,
    private uiTheme: UiThemeService,
    private bofcLayout: BofcLayoutService,
    @Inject(DOCUMENT) private document: Document
  ) {
    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe(() => {
        const root = this.document.documentElement;
        root.classList.remove('pos-theme');
        root.classList.add('bofc-theme');
        root.setAttribute('data-app-mode', 'bofc');
        this.bofcLayout.initDocumentClass();
      });
  }

  ngOnInit(): void {
    this.initPersistentLanguage();
    this.uiTheme.applyFromNavigationStorage();
    this.bofcLayout.initDocumentClass();
  }

  private initPersistentLanguage(): void {
    const savedLang = (localStorage.getItem('app_language') as 'en' | 'ar') || 'en';
    this.translateService.setDefaultLang('en');
    this.translateService.use(savedLang);

    const htmlTag = this.document.documentElement;
    htmlTag.setAttribute('lang', savedLang);
    htmlTag.setAttribute('dir', savedLang === 'ar' ? 'rtl' : 'ltr');
  }
}
