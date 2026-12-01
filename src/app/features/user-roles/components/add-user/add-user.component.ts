import { Component, OnInit, inject } from "@angular/core";
import { countries } from "../../../../utils/country-codes";
import { Location } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { ToastyService } from "../../../../core/services/toasty.service";
import { Router } from "@angular/router";
import { HttpClient } from "@angular/common/http";
import { environment } from "../../../../../environments/environment";

interface SelectOption {
  id: number;
  name: string;
}

@Component({
  selector: "app-add-user",
  imports: [FormsModule, TranslateModule],
  templateUrl: "./add-user.component.html",
})
export class AddUserComponent implements OnInit {
  private readonly location = inject(Location);
  private readonly router = inject(Router);
  private readonly toasty = inject(ToastyService);
  private readonly http = inject(HttpClient);

  public readonly countries = countries;
  public selectedDialCode = "+92";
  public phoneNumber = "";
  private readonly baseUrl = environment.baseUrl;

  public firstName = "";
  public lastName = "";
  public email = "";
  public loginId = "";
  public password = "";
  public showPassword = false;

  public address = "";
  public address2 = "";
  public city = "";
  public state = "";
  public zip = "";

  public roles: SelectOption[] = [];
  public selectedRole: number | null = null;
  public stores: SelectOption[] = [];
  public selectedStore: number | null = null;
  public isSubmitting = false;

  ngOnInit(): void {
    this.fetchRoles();
    this.fetchStores();
  }

  get isFormValid(): boolean {
    return (
      !!this.firstName.trim() &&
      !!this.lastName.trim() &&
      !!this.email.trim() &&
      !!this.password.trim() &&
      this.selectedRole !== null &&
      this.selectedStore !== null
    );
  }

  fetchRoles(): void {
    this.http.get<any>(`${this.baseUrl}/api/roles`).subscribe({
      next: (res) => {
        const list = Array.isArray(res?.data) ? res.data : [];
        this.roles = list.map((role: any) => ({
          id: role.id,
          name: role.name,
        }));
      },
      error: (err) => {
        console.error("Error fetching roles", err);
      },
    });
  }

  fetchStores(): void {
    this.http.get<any>(`${this.baseUrl}/api/stores`).subscribe({
      next: (res) => {
        const list = Array.isArray(res?.data) ? res.data : [];
        this.stores = list.map((store: any) => ({
          id: store.id,
          name: store.name,
        }));
      },
      error: (err) => {
        console.error("Error fetching stores", err);
      },
    });
  }

  togglePasswordVisibility(): void {
    this.showPassword = !this.showPassword;
  }

  submit(): void {
    if (!this.isFormValid || this.isSubmitting) {
      this.toasty.error("Please fill in all required fields.");
      return;
    }

    this.isSubmitting = true;
    const first = this.firstName.trim();
    const last = this.lastName.trim();
    const metadata: Record<string, string> = {};

    if (this.phoneNumber.trim()) {
      metadata["phone_number"] = `${this.selectedDialCode}${this.phoneNumber.trim()}`;
    }
    if (this.address.trim()) metadata["address"] = this.address.trim();
    if (this.address2.trim()) metadata["address2"] = this.address2.trim();
    if (this.city.trim()) metadata["city"] = this.city.trim();
    if (this.state.trim()) metadata["state"] = this.state.trim();
    if (this.zip.trim()) metadata["zip"] = this.zip.trim();

    const payload = {
      email: this.email.trim(),
      employee_code: this.loginId.trim(),
      first_name: first,
      is_active: true,
      last_name: last,
      password: this.password,
      username: `${first}${last}`.replace(/\s+/g, "").toLowerCase(),
      metadata,
    };

    this.http.post<any>(`${this.baseUrl}/api/users`, payload).subscribe({
      next: (res) => {
        const userId = res?.data?.id;
        if (!userId) {
          this.isSubmitting = false;
          this.toasty.error("User created but ID not returned.");
          return;
        }

        const rolePayload = {
          role_id: this.selectedRole,
          store_id: this.selectedStore,
          metadata: {},
        };

        this.http
          .post(`${this.baseUrl}/api/users/addUserRoles/${userId}`, rolePayload)
          .subscribe({
            next: () => {
              this.isSubmitting = false;
              this.toasty.success("User and role assigned successfully.");
              this.router.navigate(["/admin/users/list"]);
            },
            error: (err) => {
              console.error("ROLE API ERROR:", err);
              this.isSubmitting = false;
              this.toasty.error(
                err?.error?.message || "User created but role assignment failed."
              );
            },
          });
      },
      error: (err) => {
        console.error("USER API ERROR:", err);
        this.isSubmitting = false;
        this.toasty.error(err?.error?.message || "Failed to create user.");
      },
    });
  }

  goBack(): void {
    this.location.back();
  }
}
