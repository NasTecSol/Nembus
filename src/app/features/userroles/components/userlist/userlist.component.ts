import { CommonModule } from "@angular/common";
import { Component } from "@angular/core";
import { Router } from "@angular/router";
import { TranslateModule } from "@ngx-translate/core";

@Component({
  selector: "app-userlist",
  imports: [CommonModule,TranslateModule],
  templateUrl: "./userlist.component.html",
})
export class UserlistComponent {
  constructor(private router: Router) {}

  public roleTabs: string[] = ["ALL", "Cashiers", "Admin", "Managers"];
  public roleActiveTab: string = "ALL";

  public formTabs: string[] = [
    "User Details",
    "Permissions",
    "Shifts",
    "Cash Counters",
    "Employees",
  ];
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

  setActiveTab(tab: string) {
    this.roleActiveTab = tab;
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
