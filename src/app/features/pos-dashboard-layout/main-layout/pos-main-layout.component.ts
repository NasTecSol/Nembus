import { CommonModule } from "@angular/common";
import { Component, OnInit } from "@angular/core";
import { RouterOutlet } from "@angular/router";
import { HeaderComponent } from "../../../layout/pos-header/header/header.component";
import { CustomerDisplayService } from "../../../core/services/customer-display.service";

@Component({
  selector: "app-pos-main-layout",
  standalone: true,
  imports: [CommonModule, HeaderComponent, RouterOutlet],
  templateUrl: "./pos-main-layout.component.html",
})
export class PosMainLayoutComponent implements OnInit {
  constructor(private customerDisplayService: CustomerDisplayService) {}

  ngOnInit(): void {
    // Start listening to cart modifications and broadcasting them
    this.customerDisplayService.initBroadcasting();

    // Automatically open the customer-facing secondary display window
    this.customerDisplayService.openCustomerDisplay();
  }
}

