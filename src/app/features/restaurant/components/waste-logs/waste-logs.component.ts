import { Component, OnInit } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";

interface WasteLog {
  id: number;
  item: string;
  quantity: string;
  cost: number;
  reason: "SPOILED" | "BURNT" | "EXPIRED" | "SPILLED";
  date: string;
  loggedBy: string;
}

@Component({
  selector: "app-waste-logs",
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./waste-logs.component.html",
})
export class WasteLogsComponent implements OnInit {
  public searchTerm: string = "";
  public logs: WasteLog[] = [
    { id: 1, item: "Pizza Dough (Batches)", quantity: "3 Units", cost: 15.00, reason: "SPOILED", date: "2026-08-01", loggedBy: "Chef Ramirez" },
    { id: 2, item: "Chicken Breast", quantity: "1.5 kg", cost: 18.50, reason: "BURNT", date: "2026-08-01", loggedBy: "Cook David" },
    { id: 3, item: "Truffle Parmesan Sauce", quantity: "0.5 L", cost: 22.00, reason: "EXPIRED", date: "2026-07-31", loggedBy: "Chef Ramirez" },
    { id: 4, item: "Fresh Strawberries", quantity: "2 kg", cost: 12.00, reason: "SPOILED", date: "2026-07-30", loggedBy: "Prep Assistant Lisa" },
    { id: 5, item: "Fresh Milk", quantity: "4 L", cost: 6.80, reason: "SPILLED", date: "2026-07-29", loggedBy: "Cook David" },
  ];

  public filteredLogs: WasteLog[] = [];
  public showAddModal: boolean = false;

  // Form properties
  public newItem: string = "";
  public newQuantity: string = "";
  public newCost: number = 0;
  public newReason: "SPOILED" | "BURNT" | "EXPIRED" | "SPILLED" = "SPOILED";

  ngOnInit(): void {
    this.filterLogs();
  }

  filterLogs(): void {
    if (!this.searchTerm.trim()) {
      this.filteredLogs = [...this.logs];
    } else {
      this.filteredLogs = this.logs.filter(log =>
        log.item.toLowerCase().includes(this.searchTerm.toLowerCase())
      );
    }
  }

  getTotalWasteCost(): number {
    return this.logs.reduce((sum, log) => sum + log.cost, 0);
  }

  openLogWaste(): void {
    this.showAddModal = true;
  }

  closeLogWaste(): void {
    this.showAddModal = false;
    this.resetForm();
  }

  saveLog(): void {
    if (!this.newItem) return;

    const newId = this.logs.length ? Math.max(...this.logs.map(l => l.id)) + 1 : 1;
    const newLog: WasteLog = {
      id: newId,
      item: this.newItem,
      quantity: this.newQuantity || "1 Unit",
      cost: this.newCost,
      reason: this.newReason,
      date: new Date().toISOString().split('T')[0],
      loggedBy: "Chef Ramirez"
    };

    this.logs.unshift(newLog);
    this.filterLogs();
    this.closeLogWaste();
  }

  private resetForm(): void {
    this.newItem = "";
    this.newQuantity = "";
    this.newCost = 0;
    this.newReason = "SPOILED";
  }
}
