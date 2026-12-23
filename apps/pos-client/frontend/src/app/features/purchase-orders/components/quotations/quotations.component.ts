import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { ToastrService } from 'ngx-toastr';
import { firstValueFrom } from 'rxjs';
import { RfqService } from '../../../../core/services/rfq.service';
import { PurchaseOrderService } from '../../../../core/services/purchase-order.service';
import { AuthService } from '../../../../core/services/auth.service';

export interface RFQItem {
  sku: string;
  productName: string;
  qty: number;
  productId?: number;
  uomId?: number;
  unitPrice?: number;
  totalPrice?: number;
}

export interface VendorSubmittedData {
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  deliveryDate: string;
  remarks: string;
  submittedAt: string;
}

export interface RFQ {
  id: string;
  rfqNumber?: string;
  token?: string;
  vendorName: string;
  dateCreated: string;
  deadline: string;
  status: 'Draft' | 'Issued' | 'Received' | 'Approved' | 'Rejected';
  items: RFQItem[];
  internalNotes?: string;
  vendorSubmission?: VendorSubmittedData;
  rejectionReason?: string;
}

export interface ProductOption {
  sku: string;
  name: string;
  productId: number;
  uomId: number;
}

@Component({
  selector: 'app-quotations',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './quotations.component.html',
  styleUrl: './quotations.component.scss'
})
export class QuotationsComponent implements OnInit {
  private readonly rfqService = inject(RfqService);
  private readonly poService = inject(PurchaseOrderService);
  private readonly authService = inject(AuthService);

  rfqs: RFQ[] = [];
  filteredRfqs: RFQ[] = [];
  searchQuery: string = '';
  statusFilter: string = 'all';
  viewMode: 'list' | 'create' = 'list';

  // Modal / Review States
  selectedRfqForReview: RFQ | null = null;
  isReviewModalOpen: boolean = false;
  rejectionReason: string = '';
  showRejectionInput: boolean = false;

  // Dropdown options (loaded from the API)
  vendorOptions: string[] = [];
  supplierIdByName: Record<string, number> = {};

  availableProducts: ProductOption[] = [];

  // New RFQ form model
  newRfq = {
    vendorName: '',
    deadline: '',
    internalNotes: '',
    items: [] as RFQItem[]
  };

  // KPIs
  kpis = {
    total: 0,
    active: 0,
    awaitingReview: 0,
    conversionRate: 0
  };

  constructor(private toastr: ToastrService) {}

  ngOnInit(): void {
    void this.loadDependencies();
    this.loadRFQs();
  }

  async loadDependencies(): Promise<void> {
    const orgId = this.authService.getOrganizationId();
    try {
      const [suppliers, products, uoms] = await Promise.all([
        firstValueFrom(this.poService.getSuppliers(orgId)),
        firstValueFrom(this.poService.getProducts(orgId)),
        firstValueFrom(this.poService.getUoms()),
      ]);
      const defaultUomId = Number(uoms?.[0]?.id || 1);
      const nextVendorNames: string[] = [];
      const nextSupplierMap: Record<string, number> = {};
      for (const s of suppliers || []) {
        const name = String(s.name || s.company_name || s.supplier_name || '').trim();
        if (name) {
          nextVendorNames.push(name);
          if (s.id) nextSupplierMap[name] = Number(s.id);
        }
      }
      this.vendorOptions = nextVendorNames;
      this.supplierIdByName = nextSupplierMap;
      this.availableProducts = (products || [])
        .map((p: any) => ({
          sku: String(p.sku || p.barcode || `PRD-${p.id || p.product_id}`),
          name: String(p.name || p.product_name || p.title || 'Product'),
          productId: Number(p.id || p.product_id || 0),
          uomId: Number(p.base_uom_id || p.uom_id || defaultUomId),
        }))
        .filter((p: ProductOption) => p.productId > 0);
    } catch (err) {
      console.error('Failed to load RFQ dependencies', err);
      this.toastr.error('Failed to load suppliers/products for RFQ creation.');
      this.vendorOptions = [];
      this.supplierIdByName = {};
      this.availableProducts = [];
    }
  }

  loadRFQs(): void {
    this.rfqService.list({ page: 1, limit: 50 }).subscribe({
      next: (res) => {
        const rows = Array.isArray(res?.data?.items)
          ? res.data.items
          : Array.isArray(res?.data)
            ? res.data
            : [];
        this.rfqs = rows.map((row: any) => this.mapApiRowToRFQ(row));
        this.applyFilter();
        this.calculateKPIs();
      },
      error: (err) => {
        this.rfqs = [];
        this.applyFilter();
        this.calculateKPIs();
        this.toastr.error(err?.error?.message || 'Failed to load RFQs from server.');
      },
    });
  }

  private mapApiRowToRFQ(row: any): RFQ {
    const rawStatus = String(row.status || 'draft').toLowerCase();
    const responseCount = Number(row.response_count || 0);
    let status: RFQ['status'] = 'Draft';
    if (rawStatus === 'published') {
      status = responseCount > 0 ? 'Received' : 'Issued';
    } else if (rawStatus === 'closed') {
      status = responseCount > 0 ? 'Approved' : 'Rejected';
    }
    const deadlineRaw = String(row.token_expires_at || row.expires_at || '');
    const createdRaw = String(row.created_at || new Date().toISOString());
    return {
      id: String(row.id || row.rfq_number || ''),
      rfqNumber: String(row.rfq_number || row.id || ''),
      token: String(row.token || ''),
      vendorName: String(row.vendor_name || row.supplier_name || 'Vendor'),
      dateCreated: createdRaw.slice(0, 10),
      deadline: deadlineRaw ? deadlineRaw.slice(0, 10) : '',
      status,
      items: [],
      internalNotes: String(row.description || ''),
    };
  }

  calculateKPIs(): void {
    const total = this.rfqs.length;
    const active = this.rfqs.filter(r => r.status === 'Issued').length;
    const awaitingReview = this.rfqs.filter(r => r.status === 'Received').length;
    const approved = this.rfqs.filter(r => r.status === 'Approved').length;
    const conversionRate = total > 0 ? Math.round((approved / total) * 100) : 0;

    this.kpis = { total, active, awaitingReview, conversionRate };
  }

  applyFilter(): void {
    this.filteredRfqs = this.rfqs.filter(rfq => {
      const matchesSearch = 
        rfq.vendorName.toLowerCase().includes(this.searchQuery.toLowerCase()) ||
        rfq.id.toLowerCase().includes(this.searchQuery.toLowerCase());
      
      const matchesStatus = this.statusFilter === 'all' || rfq.status === this.statusFilter;

      return matchesSearch && matchesStatus;
    });
  }

  onSearchChange(): void {
    this.applyFilter();
  }

  onStatusFilterChange(status: string): void {
    this.statusFilter = status;
    this.applyFilter();
  }

  createNewRfq(): void {
    this.newRfq = {
      vendorName: '',
      deadline: '',
      internalNotes: '',
      items: [
        { sku: '', productName: '', qty: 1 }
      ]
    };
    this.viewMode = 'create';
  }

  addRfqItem(): void {
    this.newRfq.items.push({ sku: '', productName: '', qty: 1 });
  }

  removeRfqItem(index: number): void {
    if (this.newRfq.items.length > 1) {
      this.newRfq.items.splice(index, 1);
    } else {
      this.toastr.warning('An RFQ must contain at least one item line.');
    }
  }

  onItemSelect(index: number, sku: string): void {
    const selected = this.availableProducts.find(p => p.sku === sku);
    if (selected) {
      this.newRfq.items[index].productName = selected.name;
      this.newRfq.items[index].productId = selected.productId;
      this.newRfq.items[index].uomId = selected.uomId;
    }
  }

  async saveNewRfq(shouldIssue: boolean = false): Promise<void> {
    // Validation
    if (!this.newRfq.vendorName) {
      this.toastr.warning('Please select a Vendor.');
      return;
    }
    if (!this.newRfq.deadline) {
      this.toastr.warning('Please set a Submission Deadline.');
      return;
    }

    const validLines = this.newRfq.items.filter(item => item.sku && item.qty > 0 && item.productId && item.uomId);
    if (validLines.length === 0) {
      this.toastr.warning('Please add at least one valid item with quantity greater than 0.');
      return;
    }

    const orgId = Number(this.authService.getOrganizationId());
    if (!Number.isFinite(orgId) || orgId <= 0) {
      this.toastr.error('Organization context is missing. Please re-select a store or sign in again.');
      return;
    }
    try {
      const createdRes = await firstValueFrom(
        this.rfqService.create({
          organization_id: orgId,
          vendor_name: this.newRfq.vendorName,
          title: `RFQ - ${this.newRfq.vendorName} (${this.newRfq.deadline})`,
          description: this.newRfq.internalNotes || '',
          invited_partner_id: this.supplierIdByName[this.newRfq.vendorName] || null,
          items: validLines.map(line => ({
            product_id: line.productId!,
            uom_id: line.uomId!,
            item_name: line.productName || line.sku,
            quantity: Number(line.qty),
            notes: line.sku,
          })),
        })
      );
      const createdId = String(createdRes?.data?.rfq?.id || createdRes?.data?.id || '');
      if (shouldIssue && createdId) {
        await firstValueFrom(this.rfqService.publish(createdId, `${this.newRfq.deadline}T23:59:59Z`));
        this.toastr.success('RFQ created and published!');
      } else {
        this.toastr.success('RFQ draft saved.');
      }
      this.viewMode = 'list';
      this.loadRFQs();
    } catch (err: any) {
      this.toastr.error(err?.error?.message || 'Failed to save RFQ.');
    }
  }

  cancelCreate(): void {
    this.viewMode = 'list';
  }

  async issueRfq(rfq: RFQ): Promise<void> {
    const deadlineDate = rfq.deadline || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    try {
      await firstValueFrom(this.rfqService.publish(rfq.id, `${deadlineDate}T23:59:59Z`));
      this.toastr.success(`RFQ ${rfq.rfqNumber || rfq.id} published. Supplier link is active.`);
      this.loadRFQs();
    } catch (err: any) {
      this.toastr.error(err?.error?.message || 'Failed to publish RFQ.');
    }
  }

  async deleteRfq(rfq: RFQ): Promise<void> {
    if (confirm(`Are you sure you want to close RFQ ${rfq.rfqNumber || rfq.id}?`)) {
      try {
        await firstValueFrom(this.rfqService.close(rfq.id));
        this.toastr.success(`RFQ ${rfq.rfqNumber || rfq.id} closed.`);
        this.loadRFQs();
      } catch (err: any) {
        this.toastr.error(err?.error?.message || 'Only published RFQs can be closed.');
      }
    }
  }

  getPublicLink(rfq: RFQ): string {
    const tenant = localStorage.getItem('tenantId') || localStorage.getItem('tenant_slug') || '';
    const suffix = tenant ? `?tenant=${encodeURIComponent(tenant)}` : '';
    return `${window.location.origin}/public/quotation/${encodeURIComponent(rfq.token || rfq.id)}${suffix}`;
  }

  copyPublicLink(rfq: RFQ): void {
    const link = this.getPublicLink(rfq);
    navigator.clipboard.writeText(link).then(() => {
      this.toastr.info(`Link copied: ${rfq.id}`, 'Clipboard');
    }).catch(err => {
      this.toastr.error('Failed to copy link.');
    });
  }

  async openReview(rfq: RFQ): Promise<void> {
    this.selectedRfqForReview = { ...rfq, items: [...rfq.items] };
    this.isReviewModalOpen = true;
    this.showRejectionInput = false;
    this.rejectionReason = '';
    try {
      const [detailRes, respRes] = await Promise.all([
        firstValueFrom(this.rfqService.get(rfq.id)),
        firstValueFrom(this.rfqService.responses(rfq.id)),
      ]);
      const items = detailRes?.data?.items ?? [];
      const firstResponseBundle = respRes?.data?.[0];
      const quoteItems: any[] = firstResponseBundle?.items ?? [];
      const mappedItems: RFQItem[] = items.map((it: any) => {
        const quoted = quoteItems.find((q) => q.rfq_item_id === it.id);
        const unitPrice = quoted ? Number(quoted.unit_price || 0) : undefined;
        const qty = Number(it.quantity || 0);
        return {
          sku: String(it.notes || it.item_name || ''),
          productName: String(it.item_name || ''),
          qty,
          productId: Number(it.product_id || 0),
          uomId: Number(it.uom_id || 0),
          unitPrice,
          totalPrice: unitPrice !== undefined ? unitPrice * qty : undefined,
        };
      });
      if (this.selectedRfqForReview) {
        this.selectedRfqForReview.items = mappedItems;
        if (firstResponseBundle?.response) {
          const r = firstResponseBundle.response;
          this.selectedRfqForReview.vendorSubmission = {
            contactName: String(r.supplier_name || ''),
            contactEmail: String(r.supplier_email || ''),
            contactPhone: String(r.supplier_phone || ''),
            deliveryDate: String(r.valid_until || '').slice(0, 10),
            remarks: String(r.notes || ''),
            submittedAt: String(r.created_at || ''),
          };
        }
      }
    } catch {
      // Non-blocking review detail load; the list row remains visible.
    }
  }

  closeReviewModal(): void {
    this.isReviewModalOpen = false;
    this.selectedRfqForReview = null;
  }

  async approveQuotation(rfq: RFQ): Promise<void> {
    try {
      await firstValueFrom(this.rfqService.close(rfq.id));
      this.toastr.success(`Quotation for RFQ ${rfq.rfqNumber || rfq.id} approved and closed.`);
      this.closeReviewModal();
      this.loadRFQs();
    } catch (err: any) {
      this.toastr.error(err?.error?.message || 'Failed to finalize quotation.');
    }
  }

  async rejectQuotation(rfq: RFQ): Promise<void> {
    if (!this.showRejectionInput) {
      this.showRejectionInput = true;
      return;
    }

    if (!this.rejectionReason.trim()) {
      this.toastr.warning('Please enter a rejection reason.');
      return;
    }

    try {
      await firstValueFrom(this.rfqService.close(rfq.id));
      this.toastr.info(`Quotation for RFQ ${rfq.rfqNumber || rfq.id} rejected and closed.`);
      this.closeReviewModal();
      this.loadRFQs();
    } catch (err: any) {
      this.toastr.error(err?.error?.message || 'Failed to close quotation.');
    }
  }

  getSubmissionSubtotal(rfq: RFQ): number {
    if (!rfq.items) return 0;
    return rfq.items.reduce((sum, item) => sum + ((item.unitPrice || 0) * item.qty), 0);
  }

  getSubmissionTax(rfq: RFQ): number {
    return this.getSubmissionSubtotal(rfq) * 0.15;
  }

  getSubmissionTotal(rfq: RFQ): number {
    return this.getSubmissionSubtotal(rfq) + this.getSubmissionTax(rfq);
  }
}

