import { Component } from "@angular/core";
import { SidebarComponent } from "../../../layout/sidebar/sidebar.component";
import { HeaderComponent } from "../../../layout/header/header.component";
import { RouterOutlet } from "@angular/router";

@Component({
  selector: "app-dashboardlayout",
  imports: [SidebarComponent, HeaderComponent, RouterOutlet],
  templateUrl: "./dashboardlayout.component.html",
  styleUrl: "./dashboardlayout.component.scss",
})
export class DashboardlayoutComponent {}
