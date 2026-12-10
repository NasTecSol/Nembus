import { Injectable } from '@angular/core';

export type ApprovalView = 'pending' | 'requests' | 'history';
export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type ExecutionStatus = 'not_applied' | 'queued' | 'applied' | 'failed';
import type { ApprovalStructuredDetail } from './approval-payload.parser';

export interface ApprovalRequest {
  apiId?: number;
  requesterId?: number;
  reviewerId?: number;
  id: string;
  title: string;
  domain: string;
  reference: string;
  requester: string;
  location: string;
  submitted: string;
  priority: 'Normal' | 'High';
  status: RequestStatus;
  execution: ExecutionStatus;
  policy: string;
  reviewerRole: string;
  reason: string;
  changes: { label: string; current: string; proposed: string }[];
  structuredDetail?: ApprovalStructuredDetail;
  rawPayload?: Record<string, unknown> | null;
  reviewer?: string;
  decided?: string;
  decisionNote?: string;
  executionNote?: string;
  action?: string;
}

@Injectable({ providedIn: 'root' })
export class ApprovalPreviewService {
  readonly currentUser = 'Sara Ahmed';
  readonly domains = ['Transfer Requests', 'Purchase Orders', 'Goods Receipts', 'Price Changes', 'Oversell Invoices'];
  readonly statusLabels: Record<RequestStatus, string> = { pending: 'Pending review', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled' };
  readonly executionLabels: Record<ExecutionStatus, string> = { not_applied: 'Not applied', queued: 'Awaiting application', applied: 'Applied', failed: 'Application failed' };
  requests: ApprovalRequest[] = [
    {
      id: 'APR-1044',
      title: 'Price revision for SKU INV00006',
      domain: 'catalog',
      reference: 'CAT-2026-118',
      requester: 'Sara Ahmed',
      location: 'All retail branches',
      submitted: '2026-11-20T08:30:00+05:00',
      priority: 'Normal',
      status: 'pending',
      execution: 'not_applied',
      policy: 'Catalog pricing review',
      reviewerRole: 'Pricing Manager',
      reason: 'Selling price increased within policy threshold.',
      changes: [],
      rawPayload: {
        price_changes: [
          {
            product_sku: 'INV00006',
            product_name: 'Premium roasted beans 1 kg',
            uom_code: 'PCS',
            old_price: 12.3,
            new_price: 12.6,
          },
        ],
      },
    },
    {
      id: 'APR-1043',
      title: 'SAP Stock Shortage on TXN-ORD-2026-992',
      domain: 'sap_invoice',
      reference: 'SAP-INV-992',
      requester: 'Hassan Ali',
      location: 'Dammam Branch',
      submitted: '2026-11-20T07:15:00+05:00',
      priority: 'High',
      status: 'pending',
      execution: 'not_applied',
      policy: 'SAP invoice shortage review',
      reviewerRole: 'Sales Supervisor',
      reason: '1 item(s) below required quantity on posted invoice.',
      changes: [],
      rawPayload: {
        reason: 'SAP Stock Shortage on TXN-ORD-2026-992: 1 item(s) below required quantity in warehouse 03',
        store_id: 3,
        total_amount: 1.75,
        shortage_items: [
          {
            quantity: 1,
            product_id: 33125,
            product_sku: 'INV16086',
            sap_on_hand: 0,
            product_name: 'Indomie fried noodles hot chicken 8×5×83g',
            uom_code: 'CTN',
          },
        ],
        transaction_id: '00000000-0000-4000-8000-000000653869',
        warehouse_code: '03',
        transaction_number: 'TXN-ORD-2026-992',
      },
    },
    { id: 'APR-1042', title: 'Replenish Riyadh branch stock', domain: 'Transfer Requests', reference: 'TR-2026-084', requester: 'Omar Farooq', location: 'Central Warehouse → Riyadh', submitted: '2026-10-13T09:15:00+05:00', priority: 'High', status: 'pending', execution: 'not_applied', policy: 'Stock transfer review', reviewerRole: 'Inventory Manager', reason: 'The branch needs additional stock for the weekend promotion.', changes: [{ label: 'Arabica coffee beans', current: 'No stock reserved', proposed: 'Transfer 120 units' }, { label: 'Dispatch', current: 'Not scheduled', proposed: 'Central Warehouse to Riyadh branch' }] },
    { id: 'APR-1041', title: 'Packaging supplier order', domain: 'Purchase Orders', reference: 'PO-2026-218', requester: 'Aisha Khan', location: 'Head Office', submitted: '2026-10-13T08:40:00+05:00', priority: 'Normal', status: 'pending', execution: 'not_applied', policy: 'Purchase order spending limit', reviewerRole: 'Procurement Manager', reason: 'Restock packaging materials. The order exceeds the 500 SAR approval limit.', changes: [{ label: 'Supplier', current: 'No order issued', proposed: 'Al Noor Packaging' }, { label: 'Order total', current: '0 SAR committed', proposed: '4,850 SAR' }, { label: 'Items', current: 'None ordered', proposed: '1,000 takeaway boxes; 2,000 paper cups' }] },
    { id: 'APR-1040', title: 'Review damaged delivery', domain: 'Goods Receipts', reference: 'GRN-2026-116', requester: 'Bilal Hassan', location: 'Jeddah Warehouse', submitted: '2026-10-12T16:20:00+05:00', priority: 'High', status: 'pending', execution: 'not_applied', policy: 'Goods receipt verification', reviewerRole: 'Warehouse Supervisor', reason: 'Six cartons arrived damaged. Please confirm the accepted quantity before posting.', changes: [{ label: 'Expected delivery', current: '100 cartons ordered', proposed: '100 cartons received' }, { label: 'Accepted quantity', current: 'No receipt posted', proposed: '94 cartons' }, { label: 'Damaged quantity', current: 'Not recorded', proposed: '6 cartons excluded from stock' }] },
    { id: 'APR-1039', title: 'Update retail coffee prices', domain: 'Price Changes', reference: 'PRC-2026-032', requester: 'Sara Ahmed', location: 'All retail branches', submitted: '2026-10-12T14:10:00+05:00', priority: 'Normal', status: 'pending', execution: 'not_applied', policy: 'Product price protection', reviewerRole: 'Pricing Manager', reason: 'Supplier costs increased. Proposed adjustments exceed the 10% review threshold.', changes: [{ label: 'Arabica beans · 1 kg', current: '80 SAR', proposed: '92 SAR (+15%)' }, { label: 'House blend · 500 g', current: '40 SAR', proposed: '46 SAR (+15%)' }] },
    { id: 'APR-1038', title: 'Authorize wholesale stock shortage', domain: 'Oversell Invoices', reference: 'INV-2026-409', requester: 'Hassan Ali', location: 'Dammam Branch', submitted: '2026-10-12T11:05:00+05:00', priority: 'High', status: 'pending', execution: 'not_applied', policy: 'Negative stock authorization', reviewerRole: 'Sales Supervisor', reason: 'The customer requests 30 units; 18 are available. Replenishment is expected tomorrow.', changes: [{ label: 'Requested quantity', current: '18 units available', proposed: 'Sell 30 units' }, { label: 'Stock override', current: 'Negative stock blocked', proposed: 'Permit shortage of 12 units' }] },
    { id: 'APR-1037', title: 'Branch inventory transfer', domain: 'Transfer Requests', reference: 'TR-2026-080', requester: 'Sara Ahmed', location: 'Riyadh → Dammam', submitted: '2026-10-11T10:00:00+05:00', priority: 'Normal', status: 'approved', execution: 'applied', policy: 'Stock transfer review', reviewerRole: 'Inventory Manager', reason: 'Balance stock between branches.', changes: [{ label: 'Transfer quantity', current: 'No reservation', proposed: '45 units reserved for transfer' }], reviewer: 'Khalid Mahmoud', decided: '2026-10-11T12:30:00+05:00', decisionNote: 'Branch stock levels verified. Approved.', executionNote: 'Sample transfer reservation completed.' },
    { id: 'APR-1036', title: 'Premium blend price adjustment', domain: 'Price Changes', reference: 'PRC-2026-029', requester: 'Sara Ahmed', location: 'All retail branches', submitted: '2026-10-10T09:25:00+05:00', priority: 'Normal', status: 'rejected', execution: 'not_applied', policy: 'Product price protection', reviewerRole: 'Pricing Manager', reason: 'Align prices with the premium range.', changes: [{ label: 'Premium blend · 1 kg', current: '100 SAR', proposed: '125 SAR (+25%)' }], reviewer: 'Nadia Saleem', decided: '2026-10-10T15:00:00+05:00', decisionNote: 'Please provide a supplier cost breakdown before proposing this increase.' },
    { id: 'APR-1035', title: 'Supplier replenishment order', domain: 'Purchase Orders', reference: 'PO-2026-205', requester: 'Aisha Khan', location: 'Head Office', submitted: '2026-10-09T13:45:00+05:00', priority: 'Normal', status: 'approved', execution: 'failed', policy: 'Purchase order spending limit', reviewerRole: 'Procurement Manager', reason: 'Replenish essential supplies.', changes: [{ label: 'Order total', current: 'No order issued', proposed: '2,400 SAR' }], reviewer: 'Khalid Mahmoud', decided: '2026-10-09T16:15:00+05:00', decisionNote: 'Budget available. Approved.', executionNote: 'Sample failure: supplier account is inactive. The order was not issued.' },
    { id: 'APR-1034', title: 'Receive monthly supplies', domain: 'Goods Receipts', reference: 'GRN-2026-108', requester: 'Bilal Hassan', location: 'Central Warehouse', submitted: '2026-10-08T08:30:00+05:00', priority: 'Normal', status: 'approved', execution: 'applied', policy: 'Goods receipt verification', reviewerRole: 'Warehouse Supervisor', reason: 'Delivery verified against the purchase order.', changes: [{ label: 'Inventory receipt', current: 'Not posted', proposed: '200 units accepted' }], reviewer: 'Nadia Saleem', decided: '2026-10-08T10:10:00+05:00', decisionNote: 'Quantities match. No damage reported.', executionNote: 'Sample receipt posted successfully.' },
    { id: 'APR-1033', title: 'Seasonal price proposal', domain: 'Price Changes', reference: 'PRC-2026-025', requester: 'Sara Ahmed', location: 'Riyadh Branch', submitted: '2026-10-07T14:00:00+05:00', priority: 'Normal', status: 'cancelled', execution: 'not_applied', policy: 'Product price protection', reviewerRole: 'Pricing Manager', reason: 'Seasonal assortment update.', changes: [{ label: 'Seasonal blend', current: '60 SAR', proposed: '69 SAR (+15%)' }], reviewer: 'Sara Ahmed', decided: '2026-10-07T15:00:00+05:00', decisionNote: 'Withdrawn because the promotion dates changed.' },
  ];
  decide(request: ApprovalRequest, decision: 'approved' | 'rejected', note: string): boolean {
    if (request.status !== 'pending' || request.requester === this.currentUser || (decision === 'rejected' && !note.trim())) return false;
    request.status = decision;
    request.execution = decision === 'approved' ? 'queued' : 'not_applied';
    request.reviewer = this.currentUser;
    request.decided = new Date().toISOString();
    request.decisionNote = note.trim() || 'Approved in sample preview.';
    return true;
  }
  withdraw(request: ApprovalRequest, note: string): boolean {
    if (request.status !== 'pending' || request.requester !== this.currentUser || !note.trim()) return false;
    request.status = 'cancelled';
    request.reviewer = this.currentUser;
    request.decided = new Date().toISOString();
    request.decisionNote = note.trim();
    return true;
  }
}
