import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { LayoutThemeToggleComponent } from '../../../../shared/layout-theme-toggle/layout-theme-toggle.component';

@Component({
  selector: 'app-appearance-settings',
  standalone: true,
  imports: [CommonModule, LayoutThemeToggleComponent],
  template: `
    <section class="mt-4 space-y-4">
      <app-layout-theme-toggle [compact]="false" [showSwitchButton]="true"></app-layout-theme-toggle>
      <p class="text-xs text-gray-500">
        Your choice is saved on this device. Classic layout uses the left sidebar; modern layout uses the top bar and
        mega-menu from the new design.
      </p>
    </section>
  `,
})
export class AppearanceSettingsComponent {}