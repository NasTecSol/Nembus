import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  HostListener,
  OnDestroy,
  OnInit,
} from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { filter, Subscription } from 'rxjs';
import { NavDataService, NavModuleItem, NavSubmenuItem } from '../../core/services/nav-data.service';

export interface MegaMenuColumn {
  label: string;
  items: NavSubmenuItem[];
}

export interface ModuleNavView {
  module: NavModuleItem;
  displayName: string;
  hasMegaMenu: boolean;
  directPath: string | null;
  columns: MegaMenuColumn[];
}

@Component({
  selector: 'app-top-nav',
  standalone: true,
  imports: [CommonModule, RouterLink, RouterLinkActive, TranslateModule],
  templateUrl: './top-nav.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TopNavComponent implements OnInit, OnDestroy {
  viewModels: ModuleNavView[] = [];
  activeModuleId: string | null = null;
  openModuleId: string | null = null;
  flyoutLeft = 0;
  flyoutTop = 0;
  flyoutModule: ModuleNavView | null = null;

  private readonly closeDelayMs = 200;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  private routerSub?: Subscription;

  constructor(
    private navData: NavDataService,
    private router: Router,
    private translate: TranslateService,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.refreshNavigation();
    this.routerSub = this.router.events
      .pipe(filter(e => e instanceof NavigationEnd))
      .subscribe(() => {
        this.syncActiveModule();
        this.cdr.markForCheck();
      });
  }

  ngOnDestroy(): void {
    this.routerSub?.unsubscribe();
    this.clearCloseTimer();
  }

  private refreshNavigation(): void {
    this.viewModels = this.navData.getModules().map(module => this.toViewModel(module));
    this.syncActiveModule();
    this.cdr.markForCheck();
  }

  private syncActiveModule(): void {
    const active = this.navData.getActiveModule();
    this.activeModuleId = active?.id ?? null;
  }

  private toViewModel(module: NavModuleItem): ModuleNavView {
    const columns: MegaMenuColumn[] = module.menus
      .filter(menu => menu.children.length > 0 || menu.path)
      .map(menu => ({
        label: this.resolveLabel(menu.name),
        items:
          menu.children.length > 0
            ? menu.children
            : menu.path
              ? [
                  {
                    id: menu.id,
                    name: menu.name,
                    path: menu.path,
                    icon: menu.icon,
                  },
                ]
              : [],
      }))
      .filter(col => col.items.length > 0);

    const routeCount = module.routes.length;
    const hasMegaMenu = routeCount > 1;

    return {
      module,
      displayName: this.resolveLabel(module.name),
      hasMegaMenu,
      directPath: hasMegaMenu ? null : (module.routes[0]?.path ?? null),
      columns: columns.length ? columns : this.defaultColumns(module),
    };
  }

  private defaultColumns(module: NavModuleItem): MegaMenuColumn[] {
    if (module.routes.length <= 3) {
      return [{ label: '', items: module.routes }];
    }
    const mid = Math.ceil(module.routes.length / 2);
    return [
      { label: 'STRUCTURE', items: module.routes.slice(0, mid) },
      { label: 'GOVERNANCE', items: module.routes.slice(mid) },
    ];
  }

  private resolveLabel(key: string): string {
    if (!key) return '';
    const translated = this.translate.instant(key);
    if (typeof translated === 'object' && translated !== null) {
      return translated['TITLE'] || translated['NAME'] || key;
    }
    return typeof translated === 'string' ? translated : key;
  }

  itemDescription(item: NavSubmenuItem): string {
    if (!item.parentMenu) return '';
    return this.resolveLabel(item.parentMenu);
  }

  itemLabel(item: NavSubmenuItem): string {
    return this.resolveLabel(item.name);
  }

  isModuleActive(vm: ModuleNavView): boolean {
    return this.activeModuleId === vm.module.id;
  }

  onModuleEnter(vm: ModuleNavView, event: MouseEvent): void {
    this.clearCloseTimer();
    if (!vm.hasMegaMenu) {
      return;
    }
    const el = event.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    this.openModuleId = vm.module.id;
    this.flyoutModule = vm;
    this.flyoutLeft = rect.left;
    this.flyoutTop = rect.bottom + 4;
    this.cdr.markForCheck();
  }

  onModuleLeave(): void {
    this.scheduleClose();
  }

  onFlyoutEnter(): void {
    this.clearCloseTimer();
  }

  onFlyoutLeave(): void {
    this.scheduleClose();
  }

  openFromClick(vm: ModuleNavView, event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (!vm.hasMegaMenu) {
      return;
    }
    if (this.openModuleId === vm.module.id) {
      this.closeFlyout();
      return;
    }
    this.onModuleEnter(vm, event);
  }

  closeFlyout(): void {
    this.openModuleId = null;
    this.flyoutModule = null;
    this.cdr.markForCheck();
  }

  private scheduleClose(): void {
    this.clearCloseTimer();
    this.closeTimer = setTimeout(() => this.closeFlyout(), this.closeDelayMs);
  }

  private clearCloseTimer(): void {
    if (this.closeTimer) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
  }

  onNavLinkClick(): void {
    this.closeFlyout();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    const target = event.target as Node;
    const nav = document.querySelector('nav[data-bofc-top-nav]');
    const flyout = document.querySelector('[data-bofc-mega-flyout]');
    if (nav?.contains(target) || flyout?.contains(target)) {
      return;
    }
    this.closeFlyout();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closeFlyout();
  }

  @HostListener('window:scroll')
  @HostListener('window:resize')
  onViewportChange(): void {
    if (this.openModuleId) {
      this.closeFlyout();
    }
  }
}