import { CommonModule } from "@angular/common";
import { Component, OnInit, OnDestroy, HostListener } from "@angular/core";
import { RouterOutlet } from "@angular/router";
import { Subscription } from "rxjs";
import { HeaderComponent } from "../../../layout/pos-header/header/header.component";
import { CustomerDisplayService } from "../../../core/services/customer-display.service";
import { KitchenDisplayService } from "../../../core/services/kitchen-display.service";
import { StoreService } from "../../../core/services/store.service";
import { HeaderService } from "../../../core/services/header.service";
import { CheckPricingModalComponent } from "../../pos-dashboard/components/check-pricing-modal/check-pricing-modal.component";

@Component({
  selector: "app-pos-main-layout",
  standalone: true,
  imports: [CommonModule, HeaderComponent, RouterOutlet, CheckPricingModalComponent],
  templateUrl: "./pos-main-layout.component.html",
})
export class PosMainLayoutComponent implements OnInit, OnDestroy {
  public showCheckPricingModal: boolean = false;
  private subscriptions: Subscription[] = [];

  constructor(
    private customerDisplayService: CustomerDisplayService,
    private kitchenDisplayService: KitchenDisplayService,
    private storeService: StoreService,
    private headerService: HeaderService
  ) {}

  ngOnInit(): void {
    // 1. ALWAYS start listening to cart modifications and open the customer-facing display
    this.customerDisplayService.initBroadcasting();
    this.customerDisplayService.openCustomerDisplay();

    // 2. In restaurant mode, ALSO open the kitchen display window
    if (this.storeService.isRestaurantMode()) {
      setTimeout(() => {
        this.kitchenDisplayService.openKitchenDisplay();
      }, 500);
    }

    // Subscribe to restaurant mode in case store changes dynamically
    this.subscriptions.push(
      this.storeService.isRestaurantMode$.subscribe((isRest) => {
        if (isRest) {
          this.kitchenDisplayService.openKitchenDisplay();
        }
      })
    );

    // Listen to check pricing trigger requests
    this.subscriptions.push(
      this.headerService.openCheckPricingModalRequest$.subscribe(() => {
        this.showCheckPricingModal = true;
      })
    );
  }

  @HostListener("document:keydown", ["$event"])
  handleKeyDown(event: KeyboardEvent) {
    if (event.key === "F9") {
      event.preventDefault();
      this.showCheckPricingModal = true;
    }
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach(s => s.unsubscribe());
  }
}

