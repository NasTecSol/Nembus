import { CommonModule } from "@angular/common";
import { Component, OnInit } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { TranslateModule } from "@ngx-translate/core";
import { environment } from "../../../../../environments/environment";
import { UserSelectionService } from "../../../../core/services/user-selection.service";

@Component({
  selector: "permissions",
  imports: [CommonModule, TranslateModule],
  templateUrl: "./permissions.component.html",
})
export class PermissionsComponent implements OnInit {

  dropdownOpenIndex: number | null = null; 

  permissions: any[] = [];

  tableData: {
    module: string;
    permissions: string[];
  }[] = [];

  constructor(
    private http: HttpClient,
    private userSelectionService: UserSelectionService
  ) {}

  ngOnInit(): void {
    this.userSelectionService.selectedUserId$.subscribe(userId => {
      if (userId) {
        this.getPermissions(userId);
      } else {
        this.permissions = [];
        this.tableData = [];
      }
    });
  }

  getPermissions(userId: number): void {
    this.http
      .get<any>(`${environment.baseUrl}/api/permissions/user/${userId}`)
      .subscribe({
        next: (response) => {
          this.permissions = response.data || [];
          this.buildTableData();
        },
        error: (error) => {
          console.error("Error fetching permissions:", error);
          this.permissions = [];
          this.tableData = [];
        },
      });
  }

  buildTableData(): void {
    const grouped: Record<string, string[]> = {};

    this.permissions.forEach(permission => {
      const [module, action] = permission.code.split(":");

      if (!grouped[module]) {
        grouped[module] = [];
      }

      grouped[module].push(action);
    });

    this.tableData = Object.keys(grouped).map(module => ({
      module,
      permissions: grouped[module],
    }));
  }

  toggleDropdown(index: number): void {
    this.dropdownOpenIndex =
      this.dropdownOpenIndex === index ? null : index;
  }
}