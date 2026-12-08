import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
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

export interface ProductOption {
  sku: string;
  name: string;
}

@Component({
  selector: 'app-quotations',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './quotations.component.html',
  styleUrl: './quotations.component.scss'
})
export class QuotationsComponent implements OnInit {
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

  // Mock Dropdown Options
  vendorOptions: string[] = [
    'Global Tech Solutions Inc.',
    'Prime Logistics Group',
    'MechSystems Inc.',
    'Apex Electronics',
    'FlowForce Tech',
    'Global Metals Corp'
  ];

  availableProducts: ProductOption[] = [
    { sku: 'IND-9042', name: 'Industrial Valve X-2' },
    { sku: 'RAW-5501', name: 'Copper Coil 5mm' },
    { sku: 'ELE-1102', name: 'Control Unit v3' },
    { sku: 'IND-2239', name: 'Hydraulic Pump L2' },
    { sku: 'RAW-6022', name: 'Steel Rods 10mm' },
    { sku: 'IND-8011', name: 'Pressure Gauge P1' },
    { sku: 'ELE-2204', name: 'Sensor Module S2' },
    { sku: 'PRD-0042', name: 'High Performance Ethernet Cable 50ft' },
    { sku: 'HW-9912', name: 'Smart Hub Controller v3.0' }
  ];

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
    this.loadRFQs();
  }

  loadRFQs(): void {
    const stored = localStorage.getItem('npos_rfqs');
    if (stored) {
      try {
        this.rfqs = JSON.parse(stored);
      } catch (e) {
        this.rfqs = this.getInitialMockRFQs();
        this.saveRFQs();
      }
    } else {
      this.rfqs = this.getInitialMockRFQs();
      this.saveRFQs();
    }
    this.applyFilter();
    this.calculateKPIs();
  }

  saveRFQs(): void {
    localStorage.setItem('npos_rfqs', JSON.stringify(this.rfqs));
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
    }
  }

  saveNewRfq(shouldIssue: boolean = false): void {
    // Validation
    if (!this.newRfq.vendorName) {
      this.toastr.warning('Please select a Vendor.');
      return;
    }
    if (!this.newRfq.deadline) {
      this.toastr.warning('Please set a Submission Deadline.');
      return;
    }

    const validLines = this.newRfq.items.filter(item => item.sku && item.qty > 0);
    if (validLines.length === 0) {
      this.toastr.warning('Please add at least one valid item with quantity greater than 0.');
      return;
    }

    const rfqId = `RFQ-2026-${String(this.rfqs.length + 1).padStart(3, '0')}`;
    const today = new Date().toISOString().split('T')[0];

    const rfq: RFQ = {
      id: rfqId,
      vendorName: this.newRfq.vendorName,
      dateCreated: today,
      deadline: this.newRfq.deadline,
      status: shouldIssue ? 'Issued' : 'Draft',
      items: validLines,
      internalNotes: this.newRfq.internalNotes
    };

    this.rfqs.unshift(rfq); // Add to the top
    this.saveRFQs();
    this.calculateKPIs();
    this.applyFilter();

    if (shouldIssue) {
      this.toastr.success(`RFQ ${rfqId} has been created and Issued successfully!`);
    } else {
      this.toastr.success(`RFQ ${rfqId} saved as Draft.`);
    }

    this.viewMode = 'list';
  }

  cancelCreate(): void {
    this.viewMode = 'list';
  }

  issueRfq(rfq: RFQ): void {
    rfq.status = 'Issued';
    this.saveRFQs();
    this.calculateKPIs();
    this.applyFilter();
    this.toastr.success(`RFQ ${rfq.id} has been issued. Public link is active.`);
  }

  deleteRfq(rfq: RFQ): void {
    if (confirm(`Are you sure you want to delete RFQ ${rfq.id}?`)) {
      this.rfqs = this.rfqs.filter(r => r.id !== rfq.id);
      this.saveRFQs();
      this.calculateKPIs();
      this.applyFilter();
      this.toastr.success(`RFQ ${rfq.id} deleted successfully.`);
    }
  }

  getPublicLink(rfq: RFQ): string {
    return `${window.location.origin}/public/quotation/${rfq.id}`;
  }

  copyPublicLink(rfq: RFQ): void {
    const link = this.getPublicLink(rfq);
    navigator.clipboard.writeText(link).then(() => {
      this.toastr.info(`Link copied: ${rfq.id}`, 'Clipboard');
    }).catch(err => {
      this.toastr.error('Failed to copy link.');
    });
  }

  openReview(rfq: RFQ): void {
    this.selectedRfqForReview = rfq;
    this.isReviewModalOpen = true;
    this.showRejectionInput = false;
    this.rejectionReason = '';
  }

  closeReviewModal(): void {
    this.isReviewModalOpen = false;
    this.selectedRfqForReview = null;
  }

  approveQuotation(rfq: RFQ): void {
    rfq.status = 'Approved';
    this.saveRFQs();
    this.calculateKPIs();
    this.applyFilter();
    this.toastr.success(`Quotation for RFQ ${rfq.id} has been Approved!`);
    this.closeReviewModal();
  }

  rejectQuotation(rfq: RFQ): void {
    if (!this.showRejectionInput) {
      this.showRejectionInput = true;
      return;
    }

    if (!this.rejectionReason.trim()) {
      this.toastr.warning('Please enter a rejection reason.');
      return;
    }

    rfq.status = 'Rejected';
    rfq.rejectionReason = this.rejectionReason;
    this.saveRFQs();
    this.calculateKPIs();
    this.applyFilter();
    this.toastr.error(`Quotation for RFQ ${rfq.id} has been Rejected.`);
    this.closeReviewModal();
  }

  getSubmissionSubtotal(rfq: RFQ): number {
    if (!rfq.items) return 0;
    return rfq.items.reduce((sum, item) => sum + ((item.unitPrice || 0) * item.qty), 0);
  }

  getSubmissionTax(rfq: RFQ): number {
    return this.getSubmissionSubtotal(rfq) * 0.08; // 8% standard tax
  }

  getSubmissionTotal(rfq: RFQ): number {
    return this.getSubmissionSubtotal(rfq) + this.getSubmissionTax(rfq);
  }

  private getInitialMockRFQs(): RFQ[] {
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

