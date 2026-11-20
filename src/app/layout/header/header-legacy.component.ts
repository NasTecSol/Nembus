import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { LayoutThemeToggleComponent } from '../../shared/layout-theme-toggle/layout-theme-toggle.component';
import { HeaderComponent } from './header.component';

@Component({
  selector: 'app-header-legacy',
  standalone: true,
  imports: [TranslateModule, CommonModule, RouterLink, LayoutThemeToggleComponent],
  templateUrl: './header-legacy.component.html',
})
export class HeaderLegacyComponent extends HeaderComponent {}