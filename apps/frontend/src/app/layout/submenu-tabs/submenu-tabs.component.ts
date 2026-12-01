import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { filter } from 'rxjs';
import { NavDataService } from '../../core/services/nav-data.service';

interface SubmenuTab {
  id: string;
  label: string;
  path: string;
  icon: string;
}

@Component({
  selector: 'app-submenu-tabs',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './submenu-tabs.component.html',
  styleUrl: './submenu-tabs.component.scss',
})
export class SubmenuTabsComponent {
  private readonly navData = inject(NavDataService);
  private readonly router = inject(Router);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly tabs = signal<SubmenuTab[]>([]);

  constructor() {
    this.syncTabs();

    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.syncTabs());

    this.translate.onLangChange
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncTabs());
  }

  private syncTabs(): void {
    const menu = this.navData.getActiveMenu(this.router.url);
    if (!menu || menu.children.length <= 1) {
      this.tabs.set([]);
      return;
    }

    this.tabs.set(
      menu.children.map((item) => ({
        id: item.id,
        label: this.resolveLabel(item.name),
        path: item.path,
        icon: item.icon,
      })),
    );
  }

  private resolveLabel(key: string): string {
    if (!key) return '';
    const translated = this.translate.instant(key);
    if (typeof translated === 'object' && translated !== null) {
      return translated['TITLE'] || translated['NAME'] || key;
    }
    return typeof translated === 'string' ? translated : key;
  }
}
