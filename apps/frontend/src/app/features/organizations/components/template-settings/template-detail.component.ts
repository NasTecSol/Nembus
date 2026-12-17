import { CommonModule } from "@angular/common";
import { Component, OnInit } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, Router } from "@angular/router";
import { AuthService } from "../../../../core/services/auth.service";
import {
  Organization,
  OrganizationService,
  ReceiptTemplate,
  ReceiptTemplateConfig,
  ReceiptTemplateSavePayload,
} from "../../../../core/services/organization.service";
import { ToastyService } from "../../../../core/services/toasty.service";

function defaultReceiptTemplateConfig(): ReceiptTemplateConfig {
  return {
    version: 1,
    paper_width_mm: 80,
    header_lines: [],
    footer_lines: ["Thank you for your visit!", "Please keep this receipt for any exchange or return."],
    show_organization_name: true,
    show_legal_name: true,
    show_tax_id: true,
    show_receipt_number: true,
    show_date: true,
    show_cashier: true,
    show_terminal: true,
    show_customer: true,
    show_items: true,
    show_subtotal: true,
    show_discount: true,
    show_tax: true,
    show_total: true,
    show_payment_method: true,
    show_paid_change: true,
    show_barcode: true,
  };
}

@Component({
  selector: "app-template-detail",
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <section class="animate-fade-in space-y-5 px-3 py-1 pb-8">
      <button type="button" (click)="back()" class="inline-flex items-center gap-2 text-sm font-medium text-gray-500 transition hover:text-primary"><i class="fas fa-arrow-left"></i> Back to Template Settings</button>

      <header class="flex flex-col justify-between gap-4 rounded-2xl border border-gray-200 bg-white px-5 py-5 shadow-sm sm:flex-row sm:items-center">
        <div class="flex items-center gap-4">
          <span class="flex h-12 w-12 items-center justify-center rounded-xl bg-violet-100 text-violet-700"><i class="fas fa-receipt text-lg"></i></span>
          <div>
            <p class="text-xs font-medium text-gray-500">Organization Setup / Receipt Templates</p>
            <h1 class="mt-1 text-2xl font-bold text-gray-900">{{ isNew ? 'Create Template' : (draft.name || 'Receipt template') }}</h1>
            <p class="mt-1 text-sm text-gray-500">Organization: {{ organization?.name || ('#' + organizationId) }}</p>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="rounded-md bg-gray-100 px-3 py-1.5 text-xs font-semibold uppercase text-gray-700">{{ draft.type }}</span>
          <span class="rounded-full px-3 py-1.5 text-xs font-semibold" [ngClass]="draft.is_active ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-600'">{{ draft.is_active ? 'Active' : 'Inactive' }}</span>
          <span *ngIf="template?.is_default" class="rounded-full bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary"><i class="fas fa-star mr-1"></i>Org Default</span>
          <button
            *ngIf="!isNew && storeId && draft.is_active"
            type="button"
            [disabled]="settingStoreDefault || saving"
            (click)="setAsStoreDefault()"
            class="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
          >
            <i class="fas fa-store"></i>{{ settingStoreDefault ? 'Setting…' : 'Set as Store Default' }}
          </button>
          <button
            *ngIf="!loading"
            type="button"
            [disabled]="saving"
            (click)="save()"
            class="btn-submit inline-flex items-center gap-2 disabled:opacity-50"
          >
            <i class="fas" [ngClass]="saving ? 'fa-circle-notch fa-spin' : 'fa-save'"></i>
            <span>{{ saving ? 'Saving…' : (isNew ? 'Create Template' : 'Save Changes') }}</span>
          </button>
        </div>
      </header>

      <div *ngIf="loading" class="rounded-2xl border border-gray-200 bg-white px-6 py-16 text-center text-sm text-gray-500 shadow-sm"><i class="fas fa-circle-notch fa-spin mr-2 text-primary"></i>Loading receipt template…</div>
      <div *ngIf="error" class="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700"><i class="fas fa-circle-exclamation mr-2"></i>{{ error }}</div>

      <div *ngIf="!loading && !error" class="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_390px]">
        <div class="space-y-5">
          <article class="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
            <div class="border-b border-gray-100 bg-gradient-to-r from-violet-50/80 to-white px-5 py-4">
              <h2 class="font-semibold text-gray-900">Template details</h2>
              <p class="mt-1 text-xs text-gray-500">Receipt format, language, and status</p>
            </div>
            <div class="grid grid-cols-1 gap-5 p-5 sm:grid-cols-2">
              <label class="text-sm font-medium text-gray-700">
                Template name
                <input [(ngModel)]="draft.name" class="mt-2 block w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal focus:border-primary focus:outline-none" placeholder="e.g. Standard receipt" />
              </label>
              <label class="text-sm font-medium text-gray-700">
                Type
                <select [(ngModel)]="draft.type" [disabled]="!isNew" class="mt-2 block w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal focus:border-primary focus:outline-none disabled:bg-gray-50 disabled:text-gray-500">
                  <option value="receipt">Receipt</option>
                  <option value="return">Return</option>
                  <option value="z_report">Z-Report</option>
                </select>
              </label>
              <label class="text-sm font-medium text-gray-700">
                Language
                <select [(ngModel)]="draft.language" [disabled]="!isNew" class="mt-2 block w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal focus:border-primary focus:outline-none disabled:bg-gray-50 disabled:text-gray-500">
                  <option value="en">English (en)</option>
                  <option value="ar">Arabic (ar)</option>
                </select>
              </label>
              <label class="text-sm font-medium text-gray-700">
                Paper width
                <select [(ngModel)]="draft.config.paper_width_mm" class="mt-2 block w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal focus:border-primary focus:outline-none">
                  <option [ngValue]="80">80 mm</option>
                  <option [ngValue]="58">58 mm</option>
                </select>
              </label>
              <label class="flex items-center gap-3 pt-2 text-sm font-medium text-gray-700 sm:col-span-2">
                <input type="checkbox" [(ngModel)]="draft.is_active" class="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary" />
                <span>Active (available to assign as organization or store default)</span>
              </label>
            </div>
          </article>

          <article class="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
            <div class="border-b border-gray-100 px-5 py-4"><h2 class="font-semibold text-gray-900">Printed sections</h2><p class="mt-1 text-xs text-gray-500">Toggle fields and customize header/footer text</p></div>
            <div class="grid grid-cols-1 divide-y divide-gray-100 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              <div class="space-y-2.5 p-5">
                <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">Receipt information</p>
                <label *ngFor="let option of receiptOptions" class="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-1.5 transition hover:bg-gray-50">
                  <span class="text-sm text-gray-700">{{ option.label }}</span>
                  <input type="checkbox" [(ngModel)]="draft.config[option.key]" class="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary" />
                </label>
              </div>
              <div class="space-y-4 p-5">
                <label class="block">
                  <span class="text-xs font-semibold uppercase tracking-wide text-gray-500">Header lines (max 4 lines, one per line)</span>
                  <textarea
                    [ngModel]="headerLinesText"
                    (ngModelChange)="setLineList('header_lines', $event)"
                    rows="4"
                    placeholder="Optional header lines..."
                    class="mt-2 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
                  ></textarea>
                </label>
                <label class="block border-t border-gray-100 pt-4">
                  <span class="text-xs font-semibold uppercase tracking-wide text-gray-500">Footer lines (max 6 lines, one per line)</span>
                  <textarea
                    [ngModel]="footerLinesText"
                    (ngModelChange)="setLineList('footer_lines', $event)"
                    rows="5"
                    placeholder="Thank you for your visit!"
                    class="mt-2 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
                  ></textarea>
                </label>
              </div>
            </div>
          </article>
        </div>

        <aside class="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm xl:sticky xl:top-4">
          <div class="flex items-center justify-between border-b border-gray-100 px-5 py-4"><div><h2 class="font-semibold text-gray-900">POS receipt preview</h2><p class="mt-1 text-xs text-gray-500">Thermal paper · {{ draft.config.paper_width_mm }} mm</p></div><span class="flex h-9 w-9 items-center justify-center rounded-lg bg-gray-100 text-gray-500"><i class="fas fa-print"></i></span></div>
          <div class="bg-gray-100 p-4 sm:p-6">
            <div class="receipt-paper mx-auto max-w-full bg-white px-5 py-6 text-gray-900 shadow-lg" [style.width.mm]="draft.config.paper_width_mm || 80">
              <div class="text-center text-[11px] leading-4">
                <p *ngIf="draft.config.show_organization_name" class="text-sm font-extrabold uppercase">{{ organization?.name || 'Nash Retail Store' }}</p>
                <p *ngIf="draft.config.show_legal_name && organization?.legal_name" class="mt-0.5">{{ organization?.legal_name }}</p>
                <p *ngFor="let line of draft.config.header_lines" class="mt-0.5">{{ line }}</p>
                <p *ngIf="draft.config.show_tax_id && organization?.tax_id" class="mt-0.5">Tax ID: {{ organization?.tax_id }}</p>
                <p *ngIf="draft.config.show_date || draft.config.show_receipt_number" class="mt-2">{{ draft.config.show_date ? (previewDate | date:'medium') : '' }}<span *ngIf="draft.config.show_date && draft.config.show_receipt_number"> · </span><span *ngIf="draft.config.show_receipt_number">Receipt # POS-000184</span></p>
              </div>

              <div *ngIf="draft.config.show_cashier || draft.config.show_terminal || draft.config.show_customer" class="mt-3 space-y-0.5 border-y border-dashed border-gray-400 py-2 text-[10px]">
                <p *ngIf="draft.config.show_cashier" class="flex justify-between"><span>Cashier</span><span>Alex Morgan</span></p>
                <p *ngIf="draft.config.show_terminal" class="flex justify-between"><span>Terminal</span><span>POS-01</span></p>
                <p *ngIf="draft.config.show_customer" class="flex justify-between"><span>Customer</span><span>Walk-in</span></p>
              </div>

              <div *ngIf="draft.config.show_items" class="mt-3 text-[10px]">
                <div class="grid grid-cols-[1fr_auto] border-b border-dashed border-gray-400 pb-1 font-bold"><span>ITEM</span><span>AMOUNT</span></div>
                <div class="space-y-2 py-2"><div class="grid grid-cols-[1fr_auto] gap-2"><span>House blend coffee<br /><span class="text-gray-500">2 × 12.50</span></span><span>25.00</span></div><div class="grid grid-cols-[1fr_auto] gap-2"><span>Butter croissant<br /><span class="text-gray-500">1 × 8.00</span></span><span>8.00</span></div></div>
              </div>

              <div class="mt-2 space-y-1 border-t border-dashed border-gray-400 pt-2 text-[10px]">
                <p *ngIf="draft.config.show_subtotal" class="flex justify-between"><span>Subtotal</span><span>33.00</span></p>
                <p *ngIf="draft.config.show_discount" class="flex justify-between"><span>Discount</span><span>-3.00</span></p>
                <p *ngIf="draft.config.show_tax" class="flex justify-between"><span>Tax</span><span>4.50</span></p>
                <p *ngIf="draft.config.show_total" class="flex justify-between border-t border-gray-300 pt-1 text-xs font-extrabold"><span>TOTAL</span><span>34.50</span></p>
              </div>

              <div *ngIf="draft.config.show_payment_method || draft.config.show_paid_change" class="mt-2 space-y-1 text-[10px]">
                <p *ngIf="draft.config.show_payment_method" class="flex justify-between"><span>Payment</span><span>Card</span></p>
                <p *ngIf="draft.config.show_paid_change" class="flex justify-between"><span>Paid / Change</span><span>40.00 / 5.50</span></p>
              </div>
              <div *ngIf="draft.config.show_barcode" class="receipt-barcode mx-auto mt-4 h-9 w-4/5"></div>
              <p *ngIf="draft.config.show_barcode" class="mt-1 text-center font-mono text-[9px] tracking-[0.2em]">POS-000184</p>
              <div class="mt-4 text-center text-[10px] leading-4"><p *ngFor="let line of draft.config.footer_lines" class="mt-1">{{ line }}</p></div>
            </div>
          </div>
          <div class="flex items-center gap-2 border-t border-gray-100 px-5 py-3 text-xs text-gray-500"><i class="fas fa-circle-info text-primary"></i>Preview uses sample sale data to illustrate enabled fields.</div>
        </aside>
      </div>
    </section>
  `,
  styles: [`.receipt-barcode { background: repeating-linear-gradient(90deg, #111 0 2px, transparent 2px 4px, #111 4px 5px, transparent 5px 8px, #111 8px 11px, transparent 11px 13px); }`],
})
export class TemplateDetailComponent implements OnInit {
  readonly organizationId: number;
  readonly storeId: number | null;
  id: number;
  isNew: boolean;
  template: ReceiptTemplate | null = null;
  organization: Organization | null = null;
  loading = true;
  saving = false;
  settingStoreDefault = false;
  error = "";
  previewDate = new Date();
  headerLinesText = "";
  footerLinesText = "";

  draft: ReceiptTemplateSavePayload = {
    name: "",
    type: "receipt",
    language: "en",
    is_active: true,
    config: defaultReceiptTemplateConfig(),
  };

  readonly receiptOptions: { key: keyof ReceiptTemplateConfig; label: string }[] = [
    { key: "show_date", label: "Date and time" },
    { key: "show_receipt_number", label: "Receipt number" },
    { key: "show_organization_name", label: "Organization name" },
    { key: "show_legal_name", label: "Legal name" },
    { key: "show_tax_id", label: "Tax ID" },
    { key: "show_items", label: "Sale items" },
    { key: "show_subtotal", label: "Subtotal" },
    { key: "show_discount", label: "Discount" },
    { key: "show_tax", label: "Tax" },
    { key: "show_total", label: "Total" },
    { key: "show_payment_method", label: "Payment method" },
    { key: "show_paid_change", label: "Paid and change" },
    { key: "show_cashier", label: "Cashier" },
    { key: "show_terminal", label: "Terminal" },
    { key: "show_customer", label: "Customer" },
    { key: "show_barcode", label: "Barcode" },
  ];

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private authService: AuthService,
    private organizationService: OrganizationService,
    private toasty: ToastyService,
  ) {
    this.organizationId = this.authService.getOrganizationId();
    const storeId = Number(this.authService.getStoreId());
    this.storeId = Number.isSafeInteger(storeId) && storeId > 0 ? storeId : null;
    const routeId = this.route.snapshot.paramMap.get("id") || "";
    this.isNew = routeId === "new";
    this.id = Number(routeId);
  }

  ngOnInit(): void {
    this.organizationService.getOrganization(this.organizationId).subscribe({
      next: organization => this.organization = organization,
      error: error => console.warn("Could not load organization details for receipt preview:", error),
    });

    if (this.isNew) {
      this.syncLineTexts();
      this.loading = false;
      return;
    }

    this.organizationService.getReceiptTemplates(this.organizationId).subscribe({
      next: templates => {
        const found = templates.find(item => item.id === this.id) ?? null;
        this.loading = false;
        if (!found) {
          this.error = "This receipt template was not found for the selected organization.";
          return;
        }
        this.applyLoadedTemplate(found);
      },
      error: error => {
        console.error("Failed to load receipt template:", error);
        this.error = "Could not load this receipt template. Please return to the list and try again.";
        this.loading = false;
      },
    });
  }

  private applyLoadedTemplate(found: ReceiptTemplate): void {
    this.template = found;
    this.id = found.id;
    this.isNew = false;
    this.draft = {
      name: found.name,
      type: found.type || "receipt",
      language: found.language || "en",
      is_active: found.is_active,
      config: {
        ...defaultReceiptTemplateConfig(),
        ...(found.config || {}),
        header_lines: [...(found.config?.header_lines || [])],
        footer_lines: [...(found.config?.footer_lines || [])],
      },
    };
    this.syncLineTexts();
  }

  private syncLineTexts(): void {
    this.headerLinesText = (this.draft.config.header_lines || []).join("\n");
    this.footerLinesText = (this.draft.config.footer_lines || []).join("\n");
  }

  setLineList(key: "header_lines" | "footer_lines", value: string): void {
    if (key === "header_lines") this.headerLinesText = value;
    else this.footerLinesText = value;
    this.draft.config[key] = value
      .split("\n")
      .map(line => line.trim())
      .filter(Boolean);
  }

  save(): void {
    const name = this.draft.name.trim();
    if (!name) {
      this.toasty.error("Please enter a template name");
      return;
    }
    if ((this.draft.config.header_lines || []).length > 4) {
      this.toasty.error("Header supports at most 4 lines");
      return;
    }
    if ((this.draft.config.footer_lines || []).length > 6) {
      this.toasty.error("Footer supports at most 6 lines");
      return;
    }

    const payload: ReceiptTemplateSavePayload = {
      ...this.draft,
      name,
      config: {
        ...this.draft.config,
        version: 1,
        paper_width_mm: Number(this.draft.config.paper_width_mm) === 58 ? 58 : 80,
      },
    };

    const wasNew = this.isNew;
    this.saving = true;
    const request$ = wasNew
      ? this.organizationService.createReceiptTemplate(this.organizationId, payload)
      : this.organizationService.updateReceiptTemplate(this.organizationId, this.id, payload);

    request$.subscribe({
      next: saved => {
        this.saving = false;
        this.applyLoadedTemplate(saved);
        this.toasty.success(wasNew ? "Receipt template created" : "Receipt template updated");
        this.router.navigate(["/admin/organizations/templates/settings", saved.id], { replaceUrl: true });
      },
      error: err => {
        console.error("Failed to save receipt template:", err);
        this.saving = false;
        this.toasty.error(err?.error?.error || "Failed to save receipt template");
      },
    });
  }

  setAsStoreDefault(): void {
    if (!this.storeId || !this.id) return;
    this.settingStoreDefault = true;
    this.organizationService
      .setStoreDefaultReceiptTemplate(this.storeId, this.id, this.draft.type, this.draft.language)
      .subscribe({
        next: () => {
          this.settingStoreDefault = false;
          this.toasty.success(`“${this.draft.name}” is now the store default receipt template`);
        },
        error: err => {
          console.error("Failed to set store default receipt template:", err);
          this.settingStoreDefault = false;
          this.toasty.error(err?.error?.error || "Failed to set store default receipt template");
        },
      });
  }

  back(): void {
    this.router.navigate(["/admin/organizations/templates/settings"]);
  }
}
