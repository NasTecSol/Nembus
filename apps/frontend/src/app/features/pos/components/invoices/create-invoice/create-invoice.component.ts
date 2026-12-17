import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { StoreService, StoreData } from '../../../../../core/services/store.service';
import { AuthService } from '../../../../../core/services/auth.service';
import { InvoiceService, CreateInvoicePayload, InvoiceLinePayload } from '../../../../../core/services/invoice.service';
import { ToastyService } from '../../../../../core/services/toasty.service';
import { AppCapabilitiesService } from '../../../../../core/config/app-capabilities';
import { CurrencyService } from '../../../../../core/services/currency.service';

export interface InvoiceLineItem {
  id: string;
  product_id?: number;
  product_name: string;
  product_sku: string;
  quantity: number;
  unit_price: number;
  discount_amount: number;
  tax_rate: number;
  tax_amount: number;
  line_total: number;
  barcode?: string;
  notes?: string;
}

@Component({
  selector: 'app-create-invoice',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, RouterModule],
  templateUrl: './create-invoice.component.html',
  styleUrl: './create-invoice.component.scss'
})
export class CreateInvoiceComponent implements OnInit, OnDestroy {
  public readonly currencyService = inject(CurrencyService);
  private readonly capabilities = inject(AppCapabilitiesService);
  submenuId = 141;
  submenuName = 'Create Invoice';
  submenuCode = 'invoice_create';

  // Store & Session
  public selectedStore: StoreData | null = null;
  public storeId: number = 1;
  public organizationId: number = 1;
  public storeName: string = 'Default Store';
  public storesList: any[] = [];
  public terminalsList: any[] = [
    { id: 1, name: 'Terminal #01 (Front Desk)' },
    { id: 2, name: 'Terminal #02 (Express)' },
    { id: 3, name: 'Terminal #03 (Wholesale / Back)' }
  ];

  // Invoice Form State
  public invoiceNumber: string = '';
  public invoiceDate: string = new Date().toISOString().substring(0, 10);
  public dueDate: string = new Date(Date.now() + 86400000 * 30).toISOString().substring(0, 10);
  public selectedTerminalId: number = 1;
  public cashierName: string = 'Cashier Desk';
  public invoiceType: string = 'standard'; // standard, simplified
  public paymentTerms: string = 'immediate'; // immediate, net15, net30, cod

  // Customer State
  public customerType: 'walkin' | 'existing' = 'walkin';
  public customerName: string = 'Walk-in Customer';
  public customerPhone: string = '';
  public customerEmail: string = '';
  public customerTaxId: string = '';
  public customerAddress: string = '';

  // Items State
  public items: InvoiceLineItem[] = [];
  public productSearchInput: string = '';
  public isSubmitting: boolean = false;

  // Payment State
  public paymentMethod: string = 'Cash'; // Cash, Card, Bank Transfer, Credit
  public amountPaid: number = 0;
  public invoiceNotes: string = 'Thank you for your business!';

  // Catalog for quick selection
  public catalogProducts: any[] = [
    { id: 101, name: 'Optoelectronic Transceiver Module 10Gbps', sku: 'SKU-IC-9021', price: 250.00, barcode: '628100192831' },
    { id: 102, name: 'High-Speed Industrial Fiber Patchcord LC-LC 5m', sku: 'SKU-HD-1044', price: 31.25, barcode: '628100192832' },
    { id: 103, name: 'Precision Ball Bearings 6205-2RS', sku: 'SKU-BRG-2209', price: 140.00, barcode: '628100192833' },
    { id: 104, name: 'Cast Iron Gate Valves 2-Inch 350-BAR', sku: 'SKU-VLV-4401', price: 420.00, barcode: '628100192834' },
    { id: 105, name: 'Redundant Power Supply 750W Titanium', sku: 'SKU-PW-3301', price: 580.00, barcode: '628100192835' }
  ];

  private storeSub: Subscription | null = null;

  constructor(
    private router: Router,
    private http: HttpClient,
    private storeService: StoreService,
    private authService: AuthService,
    private invoiceService: InvoiceService,
    private toasty: ToastyService
  ) {}

  ngOnInit(): void {
    this.generateNewInvoiceNumber();
    this.storeSub = this.storeService.storeData$.subscribe((store) => {
      if (store && store.id) {
        this.selectedStore = store;
        this.storeId = Number(store.id);
        this.organizationId = (store as any).organization_id || this.organizationId;
        this.storeName = store.name || this.storeName;
      } else {
        this.initSessionData();
      }
    });

    // Add initial item
    this.addItem(this.catalogProducts[0]);
  }

  ngOnDestroy(): void {
    this.storeSub?.unsubscribe();
  }

  private initSessionData(): void {
    try {
      const storeDataStr = localStorage.getItem('store_data');
      if (storeDataStr) {
        const storeData = JSON.parse(storeDataStr);
        if (storeData) {
          if (storeData.id) this.storeId = Number(storeData.id);
          if (storeData.organization_id) this.organizationId = Number(storeData.organization_id);
          if (storeData.name) this.storeName = storeData.name;
        }
      }
      if (!this.organizationId) {
        this.organizationId = this.authService.getOrganizationId();
      }
    } catch (e) {
      console.error('Error in CreateInvoiceComponent initSessionData', e);
    }
  }

  public generateNewInvoiceNumber(): void {
    const timestamp = Date.now().toString().slice(-6);
    this.invoiceNumber = `INV-2026-${timestamp}`;
  }

  public onCustomerTypeChange(): void {
    if (this.customerType === 'walkin') {
      this.customerName = 'Walk-in Customer';
      this.customerPhone = '';
      this.customerTaxId = '';
      this.customerAddress = '';
    } else {
      this.customerName = 'Al-Mansoor Trading Co.';
      this.customerPhone = '+966 50 123 4567';
      this.customerTaxId = '300098765400003';
      this.customerAddress = 'Olaya District, Riyadh 12211';
    }
  }

  // Items Management
  public addItem(product?: any): void {
    const prod = product || {
      id: Date.now(),
      name: 'Custom Service / Product',
      sku: `SKU-${Math.floor(1000 + Math.random() * 9000)}`,
      price: 100.00
    };

    const newItem: InvoiceLineItem = {
      id: String(Date.now() + Math.floor(Math.random() * 1000)),
      product_id: prod.id,
      product_name: prod.name,
      product_sku: prod.sku,
      quantity: 1,
      unit_price: prod.price || 0,
      discount_amount: 0,
      tax_rate: 15,
      tax_amount: 0,
      line_total: 0,
      barcode: prod.barcode || ''
    };

    this.recalculateLine(newItem);
    this.items.push(newItem);
    this.recalculateTotals();
  }

  public removeItem(index: number): void {
    if (this.items.length === 1) {
      this.toasty.warning('An invoice must have at least one line item.');
      return;
    }
    this.items.splice(index, 1);
    this.recalculateTotals();
  }

  public onSearchProductSelect(): void {
    if (!this.productSearchInput.trim()) return;
    const term = this.productSearchInput.toLowerCase().trim();
    const found = this.catalogProducts.find(
      (p) =>
        p.name.toLowerCase().includes(term) ||
        p.sku.toLowerCase().includes(term) ||
        (p.barcode && p.barcode.includes(term))
    );

    if (found) {
      this.addItem(found);
      this.productSearchInput = '';
      this.toasty.success(`Added ${found.name} to invoice.`);
    } else {
      // Add custom line
      this.addItem({
        name: this.productSearchInput,
        sku: `SKU-${Math.floor(1000 + Math.random() * 9000)}`,
        price: 50.00
      });
      this.productSearchInput = '';
    }
  }

  public recalculateLine(item: InvoiceLineItem): void {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const price = Math.max(0, Number(item.unit_price) || 0);
    const disc = Math.max(0, Number(item.discount_amount) || 0);
    const taxableSubtotal = Math.max(0, qty * price - disc);
    const tax = Number((taxableSubtotal * (item.tax_rate / 100)).toFixed(2));
    
    item.quantity = qty;
    item.unit_price = price;
    item.discount_amount = disc;
    item.tax_amount = tax;
    item.line_total = Number((taxableSubtotal + tax).toFixed(2));

    this.recalculateTotals();
  }

  // Summary Totals
  public get subtotal(): number {
    return this.items.reduce((sum, it) => sum + (it.quantity * it.unit_price), 0);
  }

  public get totalDiscount(): number {
    return this.items.reduce((sum, it) => sum + it.discount_amount, 0);
  }

  public get totalTax(): number {
    return this.items.reduce((sum, it) => sum + it.tax_amount, 0);
  }

  public get grandTotal(): number {
    return this.items.reduce((sum, it) => sum + it.line_total, 0);
  }

  public recalculateTotals(): void {
    if (this.amountPaid === 0 || this.paymentTerms === 'immediate') {
      this.amountPaid = this.grandTotal;
    }
  }

  public navigateBack(): void {
    this.router.navigate([this.capabilities.backofficeRoute('/pos/invoices/list')]);
  }

  // Submit Invoice
  public saveInvoice(isDraft: boolean = false): void {
    if (!this.customerName.trim()) {
      this.toasty.warning('Please enter customer name.');
      return;
    }

    if (this.items.length === 0) {
      this.toasty.warning('Please add at least one line item to the invoice.');
      return;
    }

    this.isSubmitting = true;

    const user = this.authService.getCurrentUser();
    const userId = user?.id || user?.user_id || 1;
    const effectiveOrgId = this.organizationId || this.authService.getOrganizationId() || 1;
    const currencyCode = localStorage.getItem('currency_code') || 'SAR';

    const lines: InvoiceLinePayload[] = this.items.map((it, idx) => ({
      description: it.product_name || `Item ${idx + 1}`,
      discount_amount: (Number(it.discount_amount) || 0).toFixed(2),
      item_type: 'product',
      line_number: idx + 1,
      line_total: (Number(it.line_total) || 0).toFixed(2),
      metadata: {},
      order_line_id: null,
      product_id: Number(it.product_id) || 0,
      product_sku: it.product_sku || '',
      product_variant_id: null,
      quantity: (Number(it.quantity) || 1).toFixed(3),
      tax_amount: (Number(it.tax_amount) || 0).toFixed(2),
      tax_category_id: 1,
      tax_rate: (Number(it.tax_rate) || 15).toFixed(2),
      unit_price: (Number(it.unit_price) || 0).toFixed(6),
      uom_id: 1
    }));

    const payload: CreateInvoicePayload = {
      billing_address: {
        address: this.customerAddress || ''
      },
      created_by_user_id: Number(userId) || 1,
      currency_code: currencyCode,
      customer_email: this.customerEmail || '',
      customer_id: '',
      customer_name: this.customerName,
      customer_phone: this.customerPhone || '',
      customer_tax_id: this.customerTaxId || '',
      due_date: new Date(this.dueDate).toISOString(),
      exchange_rate: '1.0000',
      internal_notes: this.invoiceNotes || '',
      invoice_date: new Date(this.invoiceDate).toISOString(),
      invoice_number: this.invoiceNumber,
      invoice_status: isDraft ? 'draft' : 'paid',
      invoice_type: this.invoiceType || 'standard',
      is_recurring: false,
      lines: lines,
      metadata: {},
      notes: this.invoiceNotes || '',
      organization_id: Number(effectiveOrgId),
      payment_terms: this.paymentTerms || 'immediate',
      reference_number: this.invoiceNumber,
      shipping_address: {
        address: this.customerAddress || ''
      },
      store_id: Number(this.storeId) || 1,
      tags: []
    };

    this.invoiceService.createInvoice(payload).subscribe({
      next: (res) => {
        this.isSubmitting = false;
        const statusMsg = isDraft ? 'Draft Invoice Saved' : 'Tax Invoice Created & Issued';
        this.toasty.success(`Invoice ${this.invoiceNumber} has been created successfully!`, statusMsg);
        this.navigateBack();
      },
      error: (err) => {
        this.isSubmitting = false;
        console.error('Error creating invoice:', err);
        const errMsg = err?.error?.message || err?.message || 'Failed to create invoice. Please try again.';
        this.toasty.error(errMsg, 'Invoice Creation Failed');
      }
    });
  }
}
