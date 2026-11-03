import { CommonModule } from "@angular/common";
import { Component } from "@angular/core";
import { CreateEmployeeModalComponent } from "../../../../shared/create-employee-modal/create-employee-modal.component";
import { TranslateModule } from "@ngx-translate/core";

@Component({
  selector: "employees",
  imports: [CommonModule, CreateEmployeeModalComponent, TranslateModule],
  templateUrl: "./employees.component.html",
})
export class EmployeesComponent {
  tableData: any[] = [];
  
  public showModal = false;

  openModal() {
    this.showModal = true;
  }

  confirmCreateEmployee(confirmed: boolean) {
    this.showModal = false;
    if (confirmed) {
      console.log("Employee is added");
    } else {
      console.log("Cancelled");
    }
  }
}
