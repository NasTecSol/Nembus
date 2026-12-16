import { CommonModule } from "@angular/common";
import { Component, OnInit, OnDestroy, HostListener } from "@angular/core";
import { RouterOutlet } from "@angular/router";
import { Subscription } from "rxjs";
import { HeaderComponent } from "../../../layout/pos-header/header/header.component";
import { CustomerDisplayService } from "../../../core/services/customer-display.service";
import { HeaderService } from "../../../core/services/header.service";
import { KitchenPrintWorkerService } from "../../../core/services/kitchen-print-worker.service";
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
    private headerService: HeaderService,
    private kitchenPrintWorker: KitchenPrintWorkerService
  ) {}

  ngOnInit(): void {
    // Start customer display synchronization. The display is optional and opens on demand.
    this.customerDisplayService.initBroadcasting();
    this.kitchenPrintWorker.start();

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
    this.kitchenPrintWorker.stop();
  }
}

