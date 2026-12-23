import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../../core/services/auth.service';
import { NavDataService, NavModuleItem } from '../../core/services/nav-data.service';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [CommonModule, RouterLinkActive, RouterLink, TranslateModule],
  templateUrl: './sidebar.component.html',
})
export class SidebarComponent implements OnInit {
  private readonly navData = inject(NavDataService);
  private closeTimer: ReturnType<typeof setTimeout> | null = null;

  modules: NavModuleItem[] = [];
  expandedModuleId: string | null = null;
  hoveredModuleId: string | null = null;
  flyoutLeft = 0;
  flyoutTop = 0;

  constructor(
    private readonly authService: AuthService,
    private readonly router: Router,
    private readonly translate: TranslateService,
  ) {}

  ngOnInit(): void {
    // Use the shared profile-aware nav tree so legacy and modern layouts show
    // the same tenant modules, labels, and permission-filtered destinations.
    this.navData.invalidateCache();
    this.modules = this.navData.getModules();
  }

  get visibleModuleId(): string | null {
    return this.hoveredModuleId;
  }

  get visibleModule(): NavModuleItem | null {
    return this.modules.find((module) => module.id === this.visibleModuleId) ?? null;
  }

  getMenuName(key: string): string {
    if (!key) return '';
    const translated = this.translate.instant(key);
    if (typeof translated === 'object' && translated !== null) {
      return translated['TITLE'] || translated['NAME'] || key;
    }
    return typeof translated === 'string' ? translated : key;
  }

  isModuleActive(module: NavModuleItem): boolean {
    const path = this.router.url.split(/[?#]/)[0];
    return module.routes.some((route) => {
      const routePath = route.path.split(/[?#]/)[0];
      return routePath && (path === routePath || path.startsWith(`${routePath}/`));
    });
  }

  onModuleEnter(module: NavModuleItem, event: MouseEvent): void {
    this.cancelClose();
    const target = event.currentTarget as HTMLElement | null;
    if (!target) return;
    const rect = target.getBoundingClientRect();
    this.flyoutLeft = rect.right + 8;
    this.flyoutTop = Math.min(rect.top, Math.max(12, window.innerHeight - 520));
    this.hoveredModuleId = module.id;
  }

  onModuleLeave(moduleId: string): void {
    this.scheduleClose(moduleId);
  }

  toggleModule(module: NavModuleItem, event: MouseEvent): void {
    event.stopPropagation();
    this.cancelClose();
    this.expandedModuleId = this.expandedModuleId === module.id ? null : module.id;
    this.hoveredModuleId = null;
  }

  onFlyoutEnter(): void {
    this.cancelClose();
  }

  onFlyoutLeave(): void {
    const moduleId = this.hoveredModuleId;
    if (moduleId) this.scheduleClose(moduleId);
  }

  private scheduleClose(moduleId: string): void {
    this.cancelClose();
    this.closeTimer = setTimeout(() => {
      if (this.hoveredModuleId === moduleId) this.hoveredModuleId = null;
    }, 180);
  }

  private cancelClose(): void {
    if (this.closeTimer) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
  }

  closeFlyout(): void {
    this.cancelClose();
    this.hoveredModuleId = null;
  }

  closeExpandedModule(): void {
    this.expandedModuleId = null;
  }

  logout(): void {
    this.authService.logout();
    this.router.navigate(['/auth/login']);
  }
}
