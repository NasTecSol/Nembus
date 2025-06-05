import { CommonModule } from "@angular/common";
import { Component } from "@angular/core";
import { Router } from "@angular/router";
import { TranslateModule } from "@ngx-translate/core";
import { UserDetailsComponent } from "../user-details/user-details.component";
import { PermissionsComponent } from "../permissions/permissions.component";
import { ShiftsComponent } from "../shifts/shifts.component";
import { CashCountersComponent } from "../cash-counters/cash-counters.component";
import { EmployeesComponent } from "../employees/employees.component";

@Component({
  selector: "app-userlist",
  imports: [
    CommonModule,
    TranslateModule,
    UserDetailsComponent,
    PermissionsComponent,
    ShiftsComponent,
    CashCountersComponent,
    EmployeesComponent,
  ],
  templateUrl: "./userlist.component.html",
})
export class UserlistComponent {
  constructor(private router: Router) {
    this.setVisibleFormTabs(this.roleActiveTab);
  }

  public roleTabs: string[] = ["ALL", "Cashiers", "Admin", "Managers"];
  public roleActiveTab: string = "ALL";

  // All possible form tabs:
  public allFormTabs: string[] = [
    "User Details",
    "Permissions",
    "Shifts",
    "Cash Counters",
    "Employees",
  ];

  // Visible form tabs depending on role:
  public visibleFormTabs: string[] = [];

  public formActiveTab: string = "User Details";

  public selectedUser: any = null;
  public users: any[] = [
    { id: "12345678", name: "Ali", sName: "Khan" },
    { id: "23456789", name: "Sara", sName: "Raza" },
    { id: "34567890", name: "Ahmed", sName: "Malik" },
    { id: "45678901", name: "Hina", sName: "Iqbal" },
    { id: "56789012", name: "Usman", sName: "Sheikh" },
    { id: "67890123", name: "Nadia", sName: "Farooq" },
    { id: "78901234", name: "Bilal", sName: "Zahid" },
    { id: "89012345", name: "Zara", sName: "Ali" },
    { id: "90123456", name: "Danish", sName: "Hussain" },
    { id: "01234567", name: "Sana", sName: "Rafiq" },
  ];

  // Map of roles to allowed form tabs:
  private roleFormTabsMap: { [key: string]: string[] } = {
    ALL: this.allFormTabs,
    Cashiers: ["User Details", "Shifts", "Cash Counters"],
    Admin: this.allFormTabs,
    Managers: ["User Details","Permission", "Shifts", "Employees"],
  };

  setActiveTab(tab: string) {
    this.roleActiveTab = tab;
    this.setVisibleFormTabs(tab);
  }

  // Update visibleFormTabs based on role
  setVisibleFormTabs(role: string) {
    this.visibleFormTabs = this.roleFormTabsMap[role] || [];
    // Reset active form tab if current one is not visible anymore
    if (!this.visibleFormTabs.includes(this.formActiveTab)) {
      this.formActiveTab = this.visibleFormTabs.length > 0 ? this.visibleFormTabs[0] : "";
    }
  }

  setFormActiveTab(tab: string) {
    this.formActiveTab = tab;
  }

  selectUser(user: any) {
    this.selectedUser = user;
  }

  navigateToAddUser() {
    this.router.navigate(["/users/create"]);
  }
}
