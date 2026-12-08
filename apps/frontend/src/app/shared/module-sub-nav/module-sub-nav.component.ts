import { CommonModule } from '@angular/common';
import { Component, Input, OnInit } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { filter } from 'rxjs/operators';
import { NavDataService, NavSubmenuItem } from '../../core/services/nav-data.service';

@Component({
  selector: 'app-module-sub-nav',
  standalone: true,
  imports: [CommonModule, RouterLink, RouterLinkActive, TranslateModule],
  templateUrl: './module-sub-nav.component.html',
})
export class ModuleSubNavComponent implements OnInit {
  /** Optional module code filter; auto-detects from route when omitted */
  @Input() moduleCode?: string;

  tabs: NavSubmenuItem[] = [];

  constructor(
    private navData: NavDataService,
    private router: Router,
    private translate: TranslateService,
  ) {}

  ngOnInit(): void {
    this.loadTabs();
    this.router.events
      .pipe(filter(e => e instanceof NavigationEnd))
      .subscribe(() => this.loadTabs());
  }

  private loadTabs(): void {
    const modules = this.navData.getModules();
    const activeModule = this.moduleCode
      ? modules.find(m => m.id === this.moduleCode)
      : this.navData.getActiveModule();

    this.tabs = activeModule?.routes ?? [];
  }

  getMenuName(key: string): string {
    if (!key) return '';
    const translated = this.translate.instant(key);
    if (typeof translated === 'object' && translated !== null) {
      return translated['TITLE'] || translated['NAME'] || key;
    }
    return typeof translated === 'string' ? translated : key;
  }
}