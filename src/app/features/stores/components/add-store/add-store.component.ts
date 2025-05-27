import { CommonModule, Location } from "@angular/common";
import { Component } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";

@Component({
  selector: "app-add-store",
  imports: [CommonModule, FormsModule,TranslateModule],
  templateUrl: "./add-store.component.html",
})
export class AddStoreComponent {
  public storeTabs: string[] = [
    "General",
    "Accounting",
    "Shifts",
    "Employees",
    "Cash Counters",
    "Inventory",
  ];

  public employees = [
    { id: "E001", name: "Amir Syafiq", surname: "Syafiq", position: "Manager" },
    {
      id: "E002",
      name: "Fatima Noor",
      surname: "Noor",
      position: "HR Officer",
    },
    {
      id: "E003",
      name: "Ali Khan",
      surname: "Khan",
      position: "Software Engineer",
    },
    { id: "E004", name: "Zainab Ali", surname: "Ali", position: "UX Designer" },
    {
      id: "E005",
      name: "Bilal Ahmed",
      surname: "Ahmed",
      position: "DevOps Engineer",
    },
    { id: "E006", name: "Sara Iqbal", surname: "Iqbal", position: "Recruiter" },
    { id: "E007", name: "Hamza Tariq", surname: "Tariq", position: "Intern" },
  ];

  public storeActiveTab: string = this.storeTabs[0];
  public currentActiveTabIndex: number = 0;
  constructor(private location: Location) {}

  setActiveTab(tab: string) {
    this.storeActiveTab = tab;
  }
  nextTab() {
    const index = this.storeTabs.indexOf(this.storeActiveTab);
    if (index < this.storeTabs.length - 1) {
      this.storeActiveTab = this.storeTabs[index + 1];
    }
  }
  previousTab() {
    const index = this.storeTabs.indexOf(this.storeActiveTab);
    if (index > 0) {
      this.storeActiveTab = this.storeTabs[index - 1];
    }
  }
  cancel() {
    alert("Cancelled");
  }

  finish() {
    alert("Finished!");
  }
  goBack() {
    this.location.back();
  }
}
