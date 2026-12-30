import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { ActivatedRoute } from '@angular/router';
import { ToastrService } from 'ngx-toastr';

export interface RFQItem {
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
  styleUrl: './public-quotation.component.scss'
})
export class PublicQuotationComponent implements OnInit {
  rfqId: string | null = null;
  rfq: RFQ | null = null;

  vendorDetails = {
    contactName: '',
    contactEmail: '',
    contactPhone: '',
    deliveryDate: '',
    remarks: ''
  };

  isSubmitting: boolean = false;
  submitSuccess: boolean = false;
  rfqNotFound: boolean = false;
  isClosed: boolean = false; // Closed if already submitted (Received, Approved, Rejected)

  constructor(
    private route: ActivatedRoute,
    private toastr: ToastrService
  ) {}

  ngOnInit(): void {
    this.rfqId = this.route.snapshot.paramMap.get('id');
    if (this.rfqId) {
      this.loadRFQ(this.rfqId);
    } else {
      this.rfqNotFound = true;
    }
  }

  loadRFQ(id: string): void {
    let rfqs: RFQ[] = [];
    const stored = localStorage.getItem('npos_rfqs');
    if (stored) {
      try {
        rfqs = JSON.parse(stored);
      } catch (e) {
        rfqs = this.getFallbackMockRFQs();
        localStorage.setItem('npos_rfqs', JSON.stringify(rfqs));
      }
    } else {
      rfqs = this.getFallbackMockRFQs();
      localStorage.setItem('npos_rfqs', JSON.stringify(rfqs));
    }

    const found = rfqs.find(r => r.id === id);
    if (found) {
      // Deep copy to prevent mutating localStorage prematurely
      this.rfq = JSON.parse(JSON.stringify(found));
      
      // Check if it is already submitted
      if (this.rfq && this.rfq.status !== 'Issued' && this.rfq.status !== 'Draft') {
        this.isClosed = true;
        if (this.rfq.vendorSubmission) {
          this.vendorDetails = {
            contactName: this.rfq.vendorSubmission.contactName || '',
            contactEmail: this.rfq.vendorSubmission.contactEmail || '',
            contactPhone: this.rfq.vendorSubmission.contactPhone || '',
            deliveryDate: this.rfq.vendorSubmission.deliveryDate || '',
            remarks: this.rfq.vendorSubmission.remarks || ''
          };
        }
      }
    } else {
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
    return this.rfq.items.reduce((sum, item) => sum + ((item.unitPrice || 0) * item.qty), 0);
  }

  get taxTotal(): number {
    return this.subtotal * 0.08; // 8% standard tax
  }

  get grandTotal(): number {
    return this.subtotal + this.taxTotal;
  }

  submitQuotation(): void {
    // Validations
    if (!this.rfq) return;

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

    // Check that all unit prices are filled and > 0
    const incompleteItems = this.rfq.items.some(item => item.unitPrice === undefined || item.unitPrice === null || item.unitPrice <= 0);
    if (incompleteItems) {
      this.toastr.warning('Please provide a valid Unit Price (greater than $0.00) for all requested products.');
      return;
    }

    this.isSubmitting = true;

    // Simulate Network Request
    setTimeout(() => {
      if (!this.rfq) return;

      // Update RFQ Model
      this.rfq.status = 'Received';
      this.rfq.items.forEach(item => {
        item.totalPrice = (item.unitPrice || 0) * item.qty;
      });
      this.rfq.vendorSubmission = {
        contactName: this.vendorDetails.contactName,
        contactEmail: this.vendorDetails.contactEmail,
        contactPhone: this.vendorDetails.contactPhone,
        deliveryDate: this.vendorDetails.deliveryDate,
        remarks: this.vendorDetails.remarks,
        submittedAt: new Date().toISOString()
      };

      // Save to localStorage database
      const stored = localStorage.getItem('npos_rfqs');
      if (stored) {
        try {
          const rfqs: RFQ[] = JSON.parse(stored);
          const currentRfqId = this.rfq.id;
          const index = rfqs.findIndex(r => r.id === currentRfqId);
          if (index !== -1) {
            rfqs[index] = this.rfq;
            localStorage.setItem('npos_rfqs', JSON.stringify(rfqs));
          }
        } catch (e) {
          this.toastr.error('Database write failed.');
        }
      }

      this.isSubmitting = false;
      this.submitSuccess = true;
      this.toastr.success('Your quotation has been submitted successfully!', 'Thank You');
    }, 1500);
  }

  private getFallbackMockRFQs(): RFQ[] {
    return [
      {
        id: 'RFQ-2026-001',
        vendorName: 'Global Metals Corp',
        dateCreated: '2026-08-08',
        deadline: '2026-08-15',
        status: 'Draft',
        items: [
          { sku: 'RAW-5501', productName: 'Copper Coil 5mm', qty: 500 },
          { sku: 'RAW-6022', productName: 'Steel Rods 10mm', qty: 200 }
        ],
        internalNotes: 'Requesting bulk metal rates for secondary warehouse stock.'
      },
      {
        id: 'RFQ-2026-002',
        vendorName: 'Apex Electronics',
        dateCreated: '2026-08-09',
        deadline: '2026-08-14',
        status: 'Issued',
        items: [
          { sku: 'ELE-1102', productName: 'Control Unit v3', qty: 50 },
          { sku: 'ELE-2204', productName: 'Sensor Module S2', qty: 150 }
        ],
        internalNotes: 'Need urgent dispatch by end of month.'
      },
      {
        id: 'RFQ-2026-003',
        vendorName: 'MechSystems Inc.',
        dateCreated: '2026-08-05',
        deadline: '2026-08-12',
        status: 'Received',
        items: [
          { sku: 'IND-9042', productName: 'Industrial Valve X-2', qty: 100, unitPrice: 45.00, totalPrice: 4500.00 },
          { sku: 'IND-8011', productName: 'Pressure Gauge P1', qty: 80, unitPrice: 22.50, totalPrice: 1800.00 }
        ],
        internalNotes: 'Primary supplier review for valves.',
        vendorSubmission: {
          contactName: 'John Miller',
          contactEmail: 'jmiller@mechsystems.com',
          contactPhone: '+1-555-0199',
          deliveryDate: '2026-08-20',
          remarks: 'Can deliver all items by Aug 20. Valve prices are fixed for 30 days.',
          submittedAt: '2026-08-09T14:30:00Z'
        }
      },
      {
        id: 'RFQ-2026-004',
        vendorName: 'FlowForce Tech',
        dateCreated: '2026-08-04',
        deadline: '2026-08-10',
        status: 'Approved',
        items: [
          { sku: 'IND-2239', productName: 'Hydraulic Pump L2', qty: 12, unitPrice: 320.00, totalPrice: 3840.00 }
        ],
        internalNotes: 'Hydraulic systems replenishments.',
        vendorSubmission: {
          contactName: 'Sarah Jenkins',
          contactEmail: 'sjenkins@flowforce.com',
          contactPhone: '+1-555-8812',
          deliveryDate: '2026-08-18',
          remarks: 'Express shipping included. Stock units have standard warranty.',
          submittedAt: '2026-08-06T10:15:00Z'
        }
      }
    ];
  }
}
