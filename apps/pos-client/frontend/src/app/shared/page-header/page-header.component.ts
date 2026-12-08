import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

export interface BreadcrumbItem {
  label: string;
  /** Omit on the last segment */
  link?: string;
}

@Component({
  selector: 'app-page-header',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './page-header.component.html',
})
export class PageHeaderComponent {
  @Input() breadcrumbs: BreadcrumbItem[] = [];
  @Input() title = '';
  @Input() subtitle = '';
  @Input() icon = 'fas fa-briefcase';
  @Input() showSearch = false;
  @Input() searchPlaceholder = 'Search…';
  @Input() showNewButton = false;
  @Input() newButtonLabel = 'New';
  @Input() searchValue = '';

  @Output() searchChange = new EventEmitter<string>();
  @Output() newClick = new EventEmitter<void>();

  onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.searchChange.emit(value);
  }
}