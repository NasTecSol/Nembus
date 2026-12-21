import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { ActivatedRoute } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { firstValueFrom } from 'rxjs';
import { RfqService } from '../../../../core/services/rfq.service';

export interface RFQItem {
  rfqItemId: string;
  productId: number;
  uomId: number;
  sku: string;
  productName: string;
  qty: number;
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
  vendorName: string;
  dateCreated: string;
  deadline: string;
  status: 'Draft' | 'Issued' | 'Received' | 'Approved' | 'Rejected';
  items: RFQItem[];
  internalNotes?: string;
  vendorSubmission?: VendorSubmittedData;
  rejectionReason?: string;
}

@Component({
  selector: 'app-public-quotation',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './public-quotation.component.html',
  styleUrl: './public-quotation.component.scss',
})
export class PublicQuotationComponent implements OnInit {
  private readonly rfqService = inject(RfqService);

  rfqId: string | null = null;
  tenantSlug: string = '';
  rfq: RFQ | null = null;

  vendorDetails = {
    contactName: '',
    contactEmail: '',
    contactPhone: '',
    deliveryDate: '',
    remarks: '',
  };

  isSubmitting: boolean = false;
  submitSuccess: boolean = false;
  rfqNotFound: boolean = false;
  isClosed: boolean = false;

  constructor(
    private route: ActivatedRoute,
    private toastr: ToastrService
  ) {}

  ngOnInit(): void {
    const idParam = this.route.snapshot.paramMap.get('id');
    this.rfqId = idParam && idParam !== ':id' && idParam !== ':token' ? idParam : null;
    this.tenantSlug =
      this.route.snapshot.queryParamMap.get('tenant') ||
      localStorage.getItem('tenantId') ||
      localStorage.getItem('tenant_slug') ||
      '';
    if (this.rfqId && this.tenantSlug) {
      void this.loadRFQ(this.rfqId, this.tenantSlug);
    } else {
      this.rfqNotFound = true;
    }
  }

  async loadRFQ(token: string, tenant: string): Promise<void> {
    try {
      const res = await firstValueFrom(this.rfqService.publicGet(token, tenant));
      const d = res?.data;
      if (!d) {
        this.rfqNotFound = true;
        return;
      }
      this.rfq = {
        id: String(d.rfq_number || token),
        vendorName: String(d.vendor_name || ''),
        dateCreated: '',
        deadline: '',
        status: d.is_expired ? 'Rejected' : 'Issued',
        internalNotes: String(d.description || ''),
        items: (d.items || []).map((it: any) => ({
          rfqItemId: String(it.id || ''),
          productId: Number(it.product_id || 0),
          uomId: Number(it.uom_id || 0),
          sku: String(it.uom || ''),
          productName: String(it.item_name || ''),
          qty: Number(it.quantity || 0),
        })),
      };
      if (d.is_expired) {
        this.isClosed = true;
      }
    } catch {
      this.rfqNotFound = true;
    }
  }

  updateItemTotal(item: RFQItem): void {
    const qty = item.qty || 0;
    const price = item.unitPrice || 0;
    item.totalPrice = qty * price;
  }

  get subtotal(): number {
    if (!this.rfq || !this.rfq.items) return 0;
    return this.rfq.items.reduce((sum, item) => sum + (item.unitPrice || 0) * item.qty, 0);
  }

  get taxTotal(): number {
    return this.subtotal * 0.15;
  }

  get grandTotal(): number {
    return this.subtotal + this.taxTotal;
  }

  async submitQuotation(): Promise<void> {
    if (!this.rfq || !this.rfqId || !this.tenantSlug) return;

    if (!this.vendorDetails.contactName.trim()) {
      this.toastr.warning('Please enter a Contact Person Name.');
      return;
    }
    if (!this.vendorDetails.contactEmail.trim() || !this.vendorDetails.contactEmail.includes('@')) {
      this.toastr.warning('Please enter a valid Contact Email Address.');
      return;
    }
    if (!this.vendorDetails.contactPhone.trim()) {
      this.toastr.warning('Please enter a Contact Phone Number.');
      return;
    }
    if (!this.vendorDetails.deliveryDate) {
      this.toastr.warning('Please select an Estimated Delivery Date.');
      return;
    }

    const incompleteItems = this.rfq.items.some(
      (item) => item.unitPrice === undefined || item.unitPrice === null || item.unitPrice <= 0
    );
    if (incompleteItems) {
      this.toastr.warning('Please provide a valid Unit Price (greater than 0) for all requested products.');
      return;
    }

    this.isSubmitting = true;
    try {
      await firstValueFrom(
        this.rfqService.publicSubmit(this.rfqId, this.tenantSlug, {
          supplier_name: this.vendorDetails.contactName.trim(),
          supplier_email: this.vendorDetails.contactEmail.trim(),
          supplier_phone: this.vendorDetails.contactPhone.trim(),
          valid_until: this.vendorDetails.deliveryDate,
          notes: this.vendorDetails.remarks.trim(),
          items: this.rfq.items.map((item) => ({
            rfq_item_id: item.rfqItemId,
            product_id: item.productId,
            uom_id: item.uomId,
            quantity: item.qty,
            unit_price: Number(item.unitPrice || 0),
            tax_amount: Number(((item.unitPrice || 0) * item.qty * 0.15).toFixed(2)),
          })),
        })
      );
      this.rfq.status = 'Received';
      this.submitSuccess = true;
      this.toastr.success('Your quotation has been submitted successfully!', 'Thank You');
    } catch (err: any) {
      this.toastr.error(err?.error?.message || 'Failed to submit supplier quotation.');
    } finally {
      this.isSubmitting = false;
    }
  }
}
