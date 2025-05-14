import { Component } from "@angular/core";
import { HeaderComponent } from "../../../layout/header/header.component";
import { SidebarComponent } from "../../../layout/sidebar/sidebar.component";
import { RouterOutlet } from "@angular/router";

@Component({
  selector: "app-dashboardlayout",
  imports: [HeaderComponent, SidebarComponent,RouterOutlet],
  templateUrl: "./dashboardlayout.component.html",
  styleUrl: "./dashboardlayout.component.scss",
})
export class DashboardlayoutComponent {}
