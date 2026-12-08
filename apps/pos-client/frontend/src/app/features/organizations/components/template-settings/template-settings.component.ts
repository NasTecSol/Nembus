import { CommonModule } from "@angular/common";
import { Component } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { AuthService } from "../../../../core/services/auth.service";
import { OrganizationService, ReceiptTemplate } from "../../../../core/services/organization.service";
import { ToastyService } from "../../../../core/services/toasty.service";

interface TemplateRow {
  id: number;
  name: string;
  code: string;
  description: string;
  updated: string;
  status: "Active" | "Draft" | "Inactive";
  organization?: string;
  stores?: number;
}

@Component({
  selector: "app-template-settings",
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: "./template-settings.component.html",
})
export class TemplateSettingsComponent {
  selectedSection: "templates" | "organizations" | "stores" = "templates";
  templateSearch = "";
  templateStatus = "All statuses";
  organizationSearch = "";
  organizationStatus = "All statuses";
  organizationTemplates: ReceiptTemplate[] = [];
  organizationTemplatesLoading = false;
  organizationTemplatesLoaded = false;
  organizationTemplatesError = "";
  readonly organizationId: number;
  storeSearch = "";
  storeStatus = "All statuses";

  readonly templates: TemplateRow[] = [
    { id: 101, name: "Standard Retail", code: "TPL-STD-001", description: "Default retail organization configuration", updated: "Nov 12, 2026", status: "Active" },
    { id: 102, name: "Quick Service", code: "TPL-QSR-002", description: "Streamlined setup for quick service operations", updated: "Nov 08, 2026", status: "Active" },
    { id: 103, name: "Wholesale Operations", code: "TPL-WHS-003", description: "Pricing and inventory defaults for wholesale", updated: "Oct 29, 2026", status: "Draft" },
    { id: 104, name: "Legacy Retail", code: "TPL-LGC-004", description: "Previous retail configuration", updated: "Oct 14, 2026", status: "Inactive" },
  ];

  readonly storeTemplates: TemplateRow[] = [
    { id: 301, name: "Downtown Flagship", code: "STR-DTF-001", description: "Northstar Trading · Standard Retail", updated: "Nov 16, 2026", status: "Active", organization: "Northstar Trading", stores: 4 },
    { id: 302, name: "Cedar Express", code: "STR-CDX-002", description: "Cedar Foods Group · Quick Service", updated: "Nov 09, 2026", status: "Active", organization: "Cedar Foods Group", stores: 12 },
    { id: 303, name: "Harbor Outlet", code: "STR-HBO-003", description: "Harbor Wholesale · Wholesale Operations", updated: "Oct 25, 2026", status: "Draft", organization: "Harbor Wholesale", stores: 2 },
  ];

  constructor(
    private router: Router,
    private organizationService: OrganizationService,
    private authService: AuthService,
    private toasty: ToastyService,
  ) {
    this.organizationId = this.authService.getOrganizationId();
  }

  selectSection(section: "templates" | "organizations" | "stores"): void {
    this.selectedSection = section;
    if (section === "organizations" && !this.organizationTemplatesLoaded) {
      this.loadOrganizationTemplates();
    }
  }

  get filteredTemplates(): TemplateRow[] {
    return this.filterRows(this.templates, this.templateSearch, this.templateStatus);
  }

  get filteredOrganizationTemplates(): ReceiptTemplate[] {
    const query = this.organizationSearch.trim().toLowerCase();
    return this.organizationTemplates.filter(template => {
      const matchesSearch = !query || [template.name, template.type, template.language]
        .some(value => value.toLowerCase().includes(query));
      const matchesStatus = this.organizationStatus === "All statuses" ||
        (this.organizationStatus === "Active" && template.is_active) ||
        (this.organizationStatus === "Inactive" && !template.is_active);
      return matchesSearch && matchesStatus;
    });
  }

  get filteredStoreTemplates(): TemplateRow[] {
    return this.filterRows(this.storeTemplates, this.storeSearch, this.storeStatus);
  }

  openTemplate(row: { id: number }): void {
    this.router.navigate(["/admin/organizations/templates/settings", row.id]);
  }

  loadOrganizationTemplates(): void {
    this.organizationTemplatesLoading = true;
    this.organizationTemplatesError = "";
    this.organizationService.getReceiptTemplates(this.organizationId).subscribe({
      next: templates => {
        this.organizationTemplates = templates;
        this.organizationTemplatesLoaded = true;
        this.organizationTemplatesLoading = false;
      },
      error: error => {
        console.error("Failed to load organization receipt templates:", error);
        this.organizationTemplatesError = "Could not load receipt templates. Please try again.";
        this.organizationTemplatesLoading = false;
        this.toasty.error("Failed to load organization receipt templates");
      },
    });
  }

  createTemplate(): void {
    this.router.navigate(["/admin/organizations/templates/settings", "new"]);
  }

  private filterRows(rows: TemplateRow[], query: string, status: string): TemplateRow[] {
    const search = query.trim().toLowerCase();
    return rows.filter(row => {
      const matchesSearch = !search || [row.name, row.code, row.description, row.organization || ""]
        .some(value => value.toLowerCase().includes(search));
      return matchesSearch && (status === "All statuses" || row.status === status);
    });
  }
}
