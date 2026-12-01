import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Subscription } from 'rxjs';
import { BofcLayoutService } from '../../../core/services/bofc-layout.service';
import { HeaderComponent } from '../../../layout/header/header.component';
import { HeaderLegacyComponent } from '../../../layout/header/header-legacy.component';
import { SidebarComponent } from '../../../layout/sidebar/sidebar.component';
import { SubmenuTabsComponent } from '../../../layout/submenu-tabs/submenu-tabs.component';

@Component({
  selector: 'app-main-layout',
  imports: [
    CommonModule,
    HeaderComponent,
    HeaderLegacyComponent,
    SidebarComponent,
    SubmenuTabsComponent,
    RouterOutlet,
  ],
  templateUrl: './main-layout.component.html',
})
export class MainLayoutComponent implements OnInit, OnDestroy {
  isModern = false;
  private sub?: Subscription;

  constructor(private layout: BofcLayoutService) {}

  ngOnInit(): void {
    this.isModern = this.layout.isModern;
    this.sub = this.layout.layout$.subscribe(mode => {
      this.isModern = mode === 'modern';
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }
}