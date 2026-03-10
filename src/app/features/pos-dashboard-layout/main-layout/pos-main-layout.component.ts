import { CommonModule } from "@angular/common";
import { Component } from "@angular/core";
import { RouterOutlet } from "@angular/router";
import { HeaderComponent } from "../../../layout/pos-header/header/header.component";

@Component({
  selector: "app-pos-main-layout",
  standalone: true,
  imports: [CommonModule, HeaderComponent, RouterOutlet],
  templateUrl: "./pos-main-layout.component.html",
})
export class PosMainLayoutComponent {}

