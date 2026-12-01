import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { environment } from '../../../../../environments/environment';
import { UserSelectionService } from '../../../../core/services/user-selection.service';

@Component({
  selector: 'permissions',
  imports: [CommonModule, TranslateModule],
  templateUrl: './permissions.component.html',
})
export class PermissionsComponent implements OnInit {
  dropdownOpenIndex: number | null = null;

  permissions: any[] = [];
  expandedCards: boolean[] = [];
  showAllModules = false;

  tableData: {
    module: string;
    icon: string;
    permissions: string[];
  }[] = [];

  constructor(
    private http: HttpClient,
    private userSelectionService: UserSelectionService,
  ) {}

  ngOnInit(): void {
    this.userSelectionService.selectedUserId$.subscribe((userId) => {
      if (userId) {
        this.getPermissions(userId);
      } else {
        this.permissions = [];
        this.tableData = [];
      }
    });
  }

  private mapIcon(apiIcon: string): string {
    const iconMap: Record<string, string> = {
      dashboard: 'fas fa-tachometer-alt',
      building: 'fas fa-building',
      briefcase: 'fas fa-briefcase',
      users: 'fas fa-users',
      store: 'fas fa-store',
      'shopping-cart': 'fas fa-shopping-cart',
      'user-check': 'fas fa-user-check',
      package: 'fas fa-box',
      box: 'fas fa-cube',
      'user-circle': 'fas fa-user-circle',
      truck: 'fas fa-truck',
      'file-text': 'fas fa-file-alt',
      'shopping-bag': 'fas fa-shopping-bag',
      'bar-chart': 'fas fa-chart-bar',
      settings: 'fas fa-cog',
      home: 'fas fa-home',
      'trending-up': 'fas fa-chart-line',
      layout: 'fas fa-th-large',
      list: 'fas fa-list',
      plus: 'fas fa-plus',
      shield: 'fas fa-shield-alt',
      grid: 'fas fa-th',
      'user-plus': 'fas fa-user-plus',
      activity: 'fas fa-chart-area',
      'map-pin': 'fas fa-map-marker-alt',
      'credit-card': 'fas fa-credit-card',
      monitor: 'fas fa-desktop',
      calendar: 'fas fa-calendar-alt',
      award: 'fas fa-trophy',
      clock: 'fas fa-clock',
      history: 'fas fa-history',
      unlock: 'fas fa-unlock',
      lock: 'fas fa-lock',
      'alert-triangle': 'fas fa-exclamation-triangle',
      'arrow-right': 'fas fa-arrow-right',
      clipboard: 'fas fa-clipboard',
      upload: 'fas fa-upload',
      tag: 'fas fa-tag',
      'dollar-sign': 'fas fa-dollar-sign',
      'check-circle': 'fas fa-check-circle',
      'refresh-cw': 'fas fa-sync-alt',
      percent: 'fas fa-percent',
      eye: 'fas fa-eye',
      menu: 'fas fa-bars',
      'x-circle': 'fas fa-times-circle',
    };

    return iconMap[apiIcon] || `fas fa-${apiIcon}`;
  }

  getPermissions(userId: number): void {
    this.http
      .get<any>(`${environment.baseUrl}/api/permissions/user/${userId}`)
      .subscribe({
        next: (response) => {
          this.permissions = response.data || [];
          this.buildTableData();
        },
        error: (error) => {
          console.error('Error fetching permissions:', error);
          this.permissions = [];
          this.tableData = [];
        },
      });
  }

  private getModuleIcons(): Record<string, string> {
    const icons: Record<string, string> = {};

    const navigationData = sessionStorage.getItem('UI-navigations');

    if (!navigationData) {
      return icons;
    }

    const parsed = JSON.parse(navigationData);

    parsed.data.forEach((module: any) => {
      // Use the module icon
      icons[module.module_code] = module.module_icon;
    });

    // Permission groups that don't have their own module
    icons['roles'] = 'shield';
    icons['permissions'] = 'shield';

    return icons;
  }

  buildTableData(): void {
    const grouped: Record<string, string[]> = {};
    const moduleIcons = this.getModuleIcons();

    this.permissions.forEach((permission) => {
      const code = String(permission?.code || '').trim();
      const parts = code.split(/[:.]/).filter(Boolean);
      const module = parts[0] || 'other';
      const action = parts.slice(1).join(' ') || permission?.name || code;

      if (!action) {
        return;
      }

      if (!grouped[module]) {
        grouped[module] = [];
      }

      grouped[module].push(action);
    });

    this.tableData = Object.keys(grouped).map((module) => ({
      module,
      icon: this.mapIcon(moduleIcons[module] || 'menu'),
      permissions: grouped[module].sort(),
    }));
  }

  toggleDropdown(index: number): void {
    this.dropdownOpenIndex = this.dropdownOpenIndex === index ? null : index;
  }

  toggleCard(index: number) {
    this.expandedCards[index] = !this.expandedCards[index];
  }

  toggleModules(): void {
    this.showAllModules = !this.showAllModules;
  }
}
