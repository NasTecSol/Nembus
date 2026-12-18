import { CommonModule } from "@angular/common";
import { Component, OnInit } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { AuthService } from "../../../../core/services/auth.service";
import { OrganizationService, ReceiptTemplate } from "../../../../core/services/organization.service";
import { ToastyService } from "../../../../core/services/toasty.service";

@Component({
  selector: "app-template-settings",
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: "./template-settings.component.html",
})
export class TemplateSettingsComponent implements OnInit {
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
  readonly storeId: number | null;
  storeDefaultTemplate: ReceiptTemplate | null = null;
  storeTemplateSource = "";
  storeDefaultTemplateLoading = false;
  storeDefaultTemplateLoaded = false;
  storeDefaultTemplateError = "";
  settingDefaultTemplateId: number | null = null;

  constructor(
    private router: Router,
    private organizationService: OrganizationService,
    private authService: AuthService,
    private toasty: ToastyService,
  ) {
    this.organizationId = this.authService.getOrganizationId();
    const storeId = Number(this.authService.getStoreId());
    this.storeId = Number.isSafeInteger(storeId) && storeId > 0 ? storeId : null;
  }

  ngOnInit(): void {
    this.loadOrganizationTemplates();
  }

  selectSection(section: "templates" | "organizations" | "stores"): void {
    this.selectedSection = section;
    if (section === "organizations" && !this.organizationTemplatesLoaded && !this.organizationTemplatesLoading) {
      this.loadOrganizationTemplates();
    }
    if (section === "stores" && !this.storeDefaultTemplateLoaded) {
      this.loadStoreDefaultTemplate();
    }
    if (section === "stores" && !this.organizationTemplatesLoaded && !this.organizationTemplatesLoading) {
      this.loadOrganizationTemplates();
    }
  }

  get filteredTemplates(): ReceiptTemplate[] {
    const query = this.templateSearch.trim().toLowerCase();
    return this.organizationTemplates.filter(template => {
      const matchesSearch = !query || [template.name, template.type, template.language, String(template.id)]
        .some(value => value.toLowerCase().includes(query));
      const matchesStatus = this.templateStatus === "All statuses" ||
        (this.templateStatus === "Active" && template.is_active) ||
        (this.templateStatus === "Inactive" && !template.is_active);
      return matchesSearch && matchesStatus;
    });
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

  loadStoreDefaultTemplate(): void {
    if (!this.storeId) {
      this.storeDefaultTemplateError = "No store is selected.";
      this.storeDefaultTemplateLoaded = true;
      return;
    }

    this.storeDefaultTemplateLoading = true;
    this.storeDefaultTemplateError = "";
    this.organizationService.getStoreDefaultReceiptTemplate(this.storeId).subscribe({
      next: result => {
        this.storeDefaultTemplate = result.template;
        this.storeTemplateSource = result.source;
        this.storeDefaultTemplateLoaded = true;
        this.storeDefaultTemplateLoading = false;
      },
      error: error => {
        console.error("Failed to load store default receipt template:", error);
        this.storeDefaultTemplateError = "Could not load the store default receipt template. Please try again.";
        this.storeDefaultTemplateLoading = false;
        this.toasty.error("Failed to load store default receipt template");
      },
    });
  }

  openStoreTemplate(template: ReceiptTemplate): void {
    this.openTemplate(template);
  }

  setOrganizationDefault(template: ReceiptTemplate): void {
    this.settingDefaultTemplateId = template.id;
    this.organizationService.setOrganizationDefaultReceiptTemplate(this.organizationId, template.id).subscribe({
      next: () => {
        this.organizationTemplates = this.organizationTemplates.map(item => ({ ...item, is_default: item.id === template.id }));
        this.settingDefaultTemplateId = null;
        this.toasty.success(`“${template.name}” is now the organization default receipt template`);
      },
      error: error => {
        console.error("Failed to set organization default receipt template:", error);
        this.settingDefaultTemplateId = null;
        this.toasty.error("Failed to set organization default receipt template");
      },
    });
  }

  setStoreDefault(template: ReceiptTemplate): void {
    if (!this.storeId) {
      this.toasty.error("No store is selected");
      return;
    }
    this.settingDefaultTemplateId = template.id;
    this.organizationService
      .setStoreDefaultReceiptTemplate(this.storeId, template.id, template.type, template.language)
      .subscribe({
        next: () => {
          this.storeDefaultTemplate = { ...template, is_default: true };
          this.storeTemplateSource = "store";
          this.settingDefaultTemplateId = null;
          this.toasty.success(`“${template.name}” is now the store default receipt template`);
        },
        error: error => {
          console.error("Failed to set store default receipt template:", error);
          this.settingDefaultTemplateId = null;
          this.toasty.error("Failed to set store default receipt template");
        },
      });
  }

  inheritOrganizationDefault(): void {
    if (!this.storeId) {
      this.toasty.error("No store is selected");
      return;
    }
    const type = this.storeDefaultTemplate?.type || "receipt";
    const language = this.storeDefaultTemplate?.language || "en";
    this.settingDefaultTemplateId = -1;
    this.organizationService.setStoreDefaultReceiptTemplate(this.storeId, null, type, language).subscribe({
      next: () => {
        this.settingDefaultTemplateId = null;
        this.toasty.success("Store now inherits the organization default receipt template");
        this.loadStoreDefaultTemplate();
      },
      error: error => {
        console.error("Failed to clear store default receipt template:", error);
        this.settingDefaultTemplateId = null;
        this.toasty.error("Failed to inherit organization default receipt template");
      },
    });
  }

  createTemplate(): void {
    this.router.navigate(["/admin/organizations/templates/settings", "new"]);
  }

}
