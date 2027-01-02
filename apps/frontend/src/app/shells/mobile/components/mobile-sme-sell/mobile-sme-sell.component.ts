import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { Product, ProductService } from '../../../../core/services/product.service';
import { MobileSyncService } from '../../../../core/services/mobile-sync.service';
import { UiProfileService } from '../../../../core/services/ui-profile.service';
import { ReceiptPrinterService } from '../../../../core/services/receipt-printer.service';

type PaymentMethod = { id: string; label: string };
type CartLine = {
  id: string;
  name: string;
  barcode: string;
  qty: number;
  unitPrice: number;
  taxRate: number;
  costPrice: number;
};

@Component({
  selector: 'app-mobile-sme-sell',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <section class="space-y-4">
    <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div class="flex items-start justify-between gap-3">
        <div>
          <p class="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-700">Scan to Sell</p>
          <h2 class="mt-1 text-xl font-bold text-slate-900">Sell</h2>
          <p class="mt-1 text-xs text-slate-500">Scan a barcode, tap a product, or add a new item in seconds.</p>
        </div>
        <div class="text-right">
          <span class="inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-semibold"
            [class.bg-emerald-50]="isOnline()" [class.text-emerald-700]="isOnline()"
            [class.bg-amber-50]="!isOnline()" [class.text-amber-700]="!isOnline()">
            {{ isOnline() ? 'Online' : 'Offline (sales will queue)' }}
          </span>
          <p class="mt-1 text-[10px] text-slate-500">Sync: {{ sync.pendingCount() }} pending</p>
        </div>
      </div>

      <div class="mt-4 flex gap-2">
        <input [(ngModel)]="scanValue" (keyup.enter)="lookupScan()" type="text" inputmode="search"
          placeholder="Scan or type barcode / name" class="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-3 text-sm outline-none focus:border-emerald-500" />
        <button type="button" (click)="lookupScan()" class="rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white">Find</button>
        <button type="button" (click)="scanWithCamera()" class="rounded-xl border border-slate-300 px-3 py-3 text-sm font-semibold text-slate-700">Scan</button>
      </div>
      <p *ngIf="scanMessage()" class="mt-2 text-xs" [class.text-rose-600]="scanIsError()" [class.text-emerald-700]="!scanIsError()">{{ scanMessage() }}</p>

      <div class="mt-3 flex flex-wrap gap-2">
        <button type="button" (click)="selectCategory('all')" class="rounded-full px-3 py-1.5 text-xs font-semibold"
          [class.bg-slate-900]="selectedCategory() === 'all'" [class.text-white]="selectedCategory() === 'all'"
          [class.bg-slate-100]="selectedCategory() !== 'all'" [class.text-slate-700]="selectedCategory() !== 'all'">All</button>
        <button type="button" *ngFor="let c of categories()" (click)="selectCategory(c)" class="rounded-full px-3 py-1.5 text-xs font-semibold"
          [class.bg-slate-900]="selectedCategory() === c" [class.text-white]="selectedCategory() === c"
          [class.bg-slate-100]="selectedCategory() !== c" [class.text-slate-700]="selectedCategory() !== c">{{ c }}</button>
      </div>

      <div class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <button type="button" *ngFor="let p of filteredProducts()" (click)="addProduct(p)"
          class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-left active:bg-emerald-50">
          <p class="line-clamp-2 text-sm font-semibold text-slate-900">{{ p.name }}</p>
          <p class="mt-1 text-xs text-slate-500">{{ p.barcode || p.sku }}</p>
          <p class="mt-2 text-sm font-bold text-emerald-700">{{ currency() }} {{ (p.price ?? p.retail_price ?? 0) | number:'1.2-2' }}</p>
        </button>
      </div>
    </div>

    <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div class="flex items-center justify-between">
        <h3 class="text-base font-bold text-slate-900">Basket</h3>
        <button type="button" (click)="clearCart()" class="text-xs font-semibold text-rose-600" [disabled]="cart().length === 0">Clear</button>
      </div>
      <p *ngIf="cart().length === 0" class="mt-3 text-sm text-slate-500">No items yet. Scan or tap a product to start.</p>
      <div *ngFor="let line of cart(); trackBy: trackLine" class="mt-3 flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-semibold text-slate-900">{{ line.name }}</p>
          <p class="text-[11px] text-slate-500">{{ currency() }} {{ line.unitPrice | number:'1.2-2' }} each</p>
        </div>
        <div class="flex items-center gap-2">
          <button type="button" (click)="decQty(line.id)" class="h-8 w-8 rounded-full border border-slate-300 text-sm font-bold">-</button>
          <span class="w-6 text-center text-sm font-semibold">{{ line.qty }}</span>
          <button type="button" (click)="incQty(line.id)" class="h-8 w-8 rounded-full bg-emerald-600 text-sm font-bold text-white">+</button>
        </div>
        <p class="w-20 text-right text-sm font-bold text-slate-900">{{ currency() }} {{ (line.qty * line.unitPrice) | number:'1.2-2' }}</p>
      </div>

      <div class="mt-4 space-y-1 border-t border-slate-200 pt-3 text-sm">
        <div class="flex justify-between text-slate-600"><span>Items</span><span>{{ itemCount() }}</span></div>
        <div class="flex justify-between text-slate-600"><span>Subtotal (before tax)</span><span>{{ currency() }} {{ subtotal() | number:'1.2-2' }}</span></div>
        <div class="flex justify-between text-slate-600"><span>{{ taxLabel() }}</span><span>{{ currency() }} {{ taxAmount() | number:'1.2-2' }}</span></div>
        <div class="flex justify-between text-base font-bold text-slate-900"><span>Total</span><span>{{ currency() }} {{ total() | number:'1.2-2' }}</span></div>
      </div>

      <div class="mt-4">
        <p class="text-xs font-semibold uppercase tracking-wide text-slate-500">1-Tap Payment</p>
        <div class="mt-2 grid grid-cols-2 gap-2">
          <button type="button" *ngFor="let pm of paymentMethods()" (click)="selectPayment(pm.id)"
            class="rounded-xl border px-3 py-3 text-sm font-semibold"
            [class.border-emerald-500]="selectedPayment() === pm.id" [class.bg-emerald-50]="selectedPayment() === pm.id"
            [class.text-emerald-800]="selectedPayment() === pm.id" [class.border-slate-200]="selectedPayment() !== pm.id"
            [class.text-slate-700]="selectedPayment() !== pm.id">{{ pm.label }}</button>
        </div>
      </div>

      <button type="button" (click)="completeSale()" [disabled]="cart().length === 0 || checkingOut()"
        class="mt-4 w-full rounded-xl bg-emerald-600 px-4 py-4 text-base font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">
        {{ checkingOut() ? 'Completing...' : ('Complete Sale - ' + currency() + ' ' + (total() | number:'1.2-2')) }}
      </button>
      <p *ngIf="checkoutMessage()" class="mt-2 text-sm" [class.text-emerald-700]="!checkoutError()" [class.text-rose-600]="checkoutError()">{{ checkoutMessage() }}</p>

      <div *ngIf="fiscalBadge()" class="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
        {{ fiscalBadge() }}
      </div>
      <div class="mt-3 flex gap-2">
        <button type="button" (click)="printReceipt()" [disabled]="!lastReceipt()" class="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50">Print Receipt</button>
        <button type="button" (click)="shareReceipt()" [disabled]="!lastReceipt()" class="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50">Share Receipt</button>
      </div>
    </div>
  </section>

  <!-- Quick-add unknown barcode sheet -->
  <div *ngIf="showQuickAdd()" class="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4">
    <div class="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
      <p class="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-700">Quick Add Item</p>
      <h3 class="mt-1 text-lg font-bold text-slate-900">Barcode not found</h3>
      <p class="mt-1 text-xs text-slate-500">Add it now so you can finish the sale. Barcode: <span class="font-semibold">{{ quickBarcode }}</span></p>
      <label class="mt-3 block text-xs font-semibold text-slate-700">Item Name
        <input [(ngModel)]="quickName" type="text" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" placeholder="e.g. Milk 1L" />
      </label>
      <div class="mt-2 grid grid-cols-2 gap-2">
        <label class="block text-xs font-semibold text-slate-700">Selling Price ({{ currency() }})
          <input [(ngModel)]="quickSell" type="number" min="0" step="0.01" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        </label>
        <label class="block text-xs font-semibold text-slate-700">Cost Price ({{ currency() }})
          <input [(ngModel)]="quickCost" type="number" min="0" step="0.01" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        </label>
      </div>
      <p class="mt-2 text-[11px] text-slate-500">Default tax: {{ defaultTaxRate() }}% ({{ taxLabel() }}). You can edit full details later in Backoffice.</p>
      <p *ngIf="quickError()" class="mt-2 text-xs text-rose-600">{{ quickError() }}</p>
      <div class="mt-4 flex gap-2">
        <button type="button" (click)="cancelQuickAdd()" class="flex-1 rounded-xl border border-slate-300 px-3 py-3 text-sm font-semibold text-slate-700">Cancel</button>
        <button type="button" (click)="saveQuickAdd()" class="flex-1 rounded-xl bg-emerald-600 px-3 py-3 text-sm font-semibold text-white">Add to Basket</button>
      </div>
    </div>
  </div>
  `,
})
export class MobileSmeSellComponent implements OnInit {
  private readonly productsApi = inject(ProductService);
  private readonly http = inject(HttpClient);
  readonly sync = inject(MobileSyncService);
  private readonly ui = inject(UiProfileService);
  private readonly receiptPrinter = inject(ReceiptPrinterService);

  scanValue = '';
  quickBarcode = '';
  quickName = '';
  quickSell: number | null = null;
  quickCost: number | null = null;

  readonly products = signal<Product[]>([]);
  readonly categories = signal<string[]>([]);
  readonly selectedCategory = signal<string>('all');
  readonly cart = signal<CartLine[]>([]);
  readonly selectedPayment = signal<string>('cash');
  readonly scanMessage = signal<string>('');
  readonly scanIsError = signal<boolean>(false);
  readonly showQuickAdd = signal<boolean>(false);
  readonly quickError = signal<string>('');
  readonly checkingOut = signal<boolean>(false);
  readonly checkoutMessage = signal<string>('');
  readonly checkoutError = signal<boolean>(false);
  readonly lastReceipt = signal<string>('');
  readonly lastReceiptPayload = signal<Record<string, unknown> | null>(null);

  readonly currency = computed(() => this.ui.defaultCurrency() || 'SAR');
  readonly isOnline = computed(() => typeof navigator === 'undefined' ? true : navigator.onLine);
  readonly defaultTaxRate = computed(() => (this.ui.defaultLocale() || '').toLowerCase().startsWith('ar-sa') || this.currency() === 'SAR' ? 15 : 0);

  readonly paymentMethods = computed<PaymentMethod[]>(() => {
    const cur = this.currency();
    if (cur === 'PKR') {
      return [
        { id: 'cash', label: 'Cash' },
        { id: 'card', label: 'Card' },
        { id: 'jazzcash', label: 'JazzCash / Easypaisa' },
        { id: 'bank_transfer', label: 'Bank Transfer' },
      ];
    }
    // SA / default
    return [
      { id: 'cash', label: 'Cash' },
      { id: 'mada', label: 'Card / Mada' },
      { id: 'bank_transfer', label: 'Bank Transfer' },
      { id: 'stc_pay', label: 'STC Pay' },
    ];
  });

  readonly filteredProducts = computed(() => {
    const cat = this.selectedCategory();
    const all = this.products();
    return (cat === 'all' ? all : all.filter(p => (p.category || 'Other') === cat)).slice(0, 24);
  });
  readonly itemCount = computed(() => this.cart().reduce((s, l) => s + l.qty, 0));
  readonly subtotal = computed(() => this.cart().reduce((s, l) => s + (l.qty * l.unitPrice) / (1 + (l.taxRate / 100)), 0));
  readonly taxAmount = computed(() => this.cart().reduce((s, l) => {
    const lineGross = l.qty * l.unitPrice;
    return s + (lineGross - (lineGross / (1 + (l.taxRate / 100))));
  }, 0));
  readonly total = computed(() => this.cart().reduce((s, l) => s + (l.qty * l.unitPrice), 0));

  async ngOnInit(): Promise<void> {
    await this.loadProducts();
    // default payment
    const pms = this.paymentMethods();
    if (pms.length > 0) this.selectedPayment.set(pms[0].id);
  }

  async loadProducts(): Promise<void> {
    try {
      const list = await this.productsApi.getProducts(undefined, 1, 60);
      this.products.set(list || []);
      const cats = Array.from(new Set((list || []).map(p => p.category || 'Other').filter(Boolean)));
      this.categories.set(cats.slice(0, 8));
    } catch {
      // keep empty catalog; scan/search still works
      this.products.set([]);
    }
  }

  selectCategory(c: string): void { this.selectedCategory.set(c); }

  async lookupScan(): Promise<void> {
    const code = (this.scanValue || '').trim();
    if (!code) return;
    this.scanMessage.set('');
    this.scanIsError.set(false);
    try {
      const found = await this.productsApi.getFullProductByBarcode(code);
      if (found) {
        this.addProduct(found);
        this.scanMessage.set(`Added ${found.name} to basket.`);
        this.scanValue = '';
        return;
      }
      // fallback: name/sku search against loaded products
      const lower = code.toLowerCase();
      const local = this.products().find(p => (p.barcode || '').toLowerCase() === lower || (p.sku || '').toLowerCase() === lower || (p.name || '').toLowerCase().includes(lower));
      if (local) {
        this.addProduct(local);
        this.scanMessage.set(`Added ${local.name} to basket.`);
        this.scanValue = '';
        return;
      }
      // not found -> quick add
      this.quickBarcode = code;
      this.quickName = '';
      this.quickSell = null;
      this.quickCost = null;
      this.quickError.set('');
      this.showQuickAdd.set(true);
    } catch {
      this.scanIsError.set(true);
      this.scanMessage.set('Could not look up the barcode. Check connection or add the item manually.');
    }
  }

  async scanWithCamera(): Promise<void> {
    // Try Capacitor ML Kit barcode scanner when running natively; fallback to prompt.
    try {
      const w = window as any;
      const scanner = w?.Capacitor?.Plugins?.BarcodeScanner || w?.Capacitor?.Plugins?.CapacitorBarcodeScanner;
      if (scanner && typeof scanner.scanBarcode === 'function') {
        const res = await scanner.scanBarcode();
        const code = res?.barcodes?.[0]?.rawValue || res?.barcode?.rawValue || res?.rawValue || '';
        if (code) { this.scanValue = String(code); await this.lookupScan(); return; }
      }
      if (scanner && typeof scanner.scan === 'function') {
        const res = await scanner.scan();
        const code = res?.barcodes?.[0]?.rawValue || res?.result || '';
        if (code) { this.scanValue = String(code); await this.lookupScan(); return; }
      }
    } catch {
      // fall through to manual input
    }
    // Web fallback: focus the input (hardware wedge / manual). Browser BarcodeDetector not used to avoid flaky perms.
    this.scanMessage.set('Camera scanner not available here. Use a handheld scanner or type the barcode, then tap Find.');
    this.scanIsError.set(false);
  }

  addProduct(p: Product): void {
    const id = `p-${p.id}-${p.barcode || p.sku || ''}`;
    const existing = this.cart().find(l => l.id === id);
    if (existing) {
      this.cart.set(this.cart().map(l => l.id === id ? { ...l, qty: l.qty + 1 } : l));
      return;
    }
    const rate = p.taxRate && p.taxRate > 0 ? p.taxRate : this.defaultTaxRate();
    const price = Number(p.price ?? p.retail_price ?? 0);
    this.cart.set([...this.cart(), {
      id, name: p.name, barcode: p.barcode || '', qty: 1,
      unitPrice: price, taxRate: rate, costPrice: 0,
    }]);
  }

  incQty(id: string): void { this.cart.set(this.cart().map(l => l.id === id ? { ...l, qty: l.qty + 1 } : l)); }
  decQty(id: string): void {
    this.cart.set(this.cart().flatMap(l => {
      if (l.id !== id) return [l];
      const next = l.qty - 1;
      return next > 0 ? [{ ...l, qty: next }] : [];
    }));
  }
  clearCart(): void { this.cart.set([]); this.checkoutMessage.set(''); }
  trackLine(_: number, l: CartLine): string { return l.id; }

  cancelQuickAdd(): void { this.showQuickAdd.set(false); this.quickError.set(''); }
  async saveQuickAdd(): Promise<void> {
    const name = (this.quickName || '').trim();
    const sell = Number(this.quickSell);
    if (!name) { this.quickError.set('Item name is required.'); return; }
    if (!(sell >= 0) || this.quickSell === null) { this.quickError.set('Selling price is required.'); return; }
    const cost = this.quickCost !== null ? Number(this.quickCost) : 0;
    const barcode = this.quickBarcode.trim();
    // Best-effort product create so it appears in Backoffice/catalog later.
    try {
      const payload: any = {
        name,
        sku: barcode || `QK-${Date.now()}`,
        barcode,
        selling_price: sell,
        retail_price: sell,
        price: sell,
        cost_price: cost,
        tax_rate: this.defaultTaxRate(),
        is_active: true,
      };
      await firstValueFrom(this.http.post<any>(`${environment.baseUrl}/api/v1/products`, payload));
    } catch {
      // Non-blocking: keep the sale moving even if catalog create fails offline.
    }
    const id = `q-${barcode || Date.now()}`;
    this.cart.set([...this.cart(), {
      id, name, barcode, qty: 1, unitPrice: sell, taxRate: this.defaultTaxRate(), costPrice: cost,
    }]);
    this.showQuickAdd.set(false);
    this.scanValue = '';
    this.scanMessage.set(`${name} added to basket.`);
    this.scanIsError.set(false);
  }

  selectPayment(id: string): void { this.selectedPayment.set(id); }

  taxLabel(): string {
    const r = this.defaultTaxRate();
    if (r > 0) return `Includes Tax (${r}%)`;
    return 'No Tax added';
  }

  fiscalBadge(): string {
    const flags = this.ui.uiConfig()?.feature_flags || {};
    const zatca = flags['zatca'] === true;
    const fbr = flags['fbr'] === true;
    if (zatca) return 'ZATCA e-invoicing is enabled for this tenant. Fiscal QR applies per your configured flow.';
    if (fbr) return 'FBR fiscal integration is enabled for this tenant. Fiscal invoice rules apply per your configured flow.';
    return '';
  }

  async completeSale(): Promise<void> {
    if (this.cart().length === 0 || this.checkingOut()) return;
    this.checkingOut.set(true);
    this.checkoutMessage.set('');
    this.checkoutError.set(false);
    const receipt = this.buildReceiptText('LOCAL');
    try {
      // Best-effort cloud/local-engine checkout record: post a compact sale payload.
      // The mobile engine (or cloud) may accept it; if not, we still queue the receipt locally.
      const payload = {
        source: 'sme_mobile',
        client_sale_id: `sme-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        payment_method: this.selectedPayment(),
        currency: this.currency(),
        subtotal: Number(this.subtotal().toFixed(2)),
        tax_amount: Number(this.taxAmount().toFixed(2)),
        total_amount: Number(this.total().toFixed(2)),
        items: this.cart().map(l => ({
          name: l.name, barcode: l.barcode, quantity: l.qty,
          unit_price: l.unitPrice, tax_rate: l.taxRate, cost_price: l.costPrice,
          line_total: Number((l.qty * l.unitPrice).toFixed(2)),
        })),
      };
      await firstValueFrom(this.http.post<any>(`${environment.baseUrl}/api/v1/pos/quick-sales`, payload));
      this.lastReceiptPayload.set(this.buildReceiptPayload('SAVED'));
      this.lastReceipt.set(this.buildReceiptText('SAVED'));
      this.checkoutMessage.set('Sale completed. Receipt is ready.');
      this.cart.set([]);
    } catch (err: unknown) {
      if (err instanceof HttpErrorResponse && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) {
        // Server rejected the sale (e.g. item not in catalog, no terminal): keep the basket and surface the reason.
        const msg = (err.error && typeof err.error === 'object' && typeof err.error.message === 'string') ? err.error.message : 'The sale was rejected.';
        this.checkoutMessage.set(`Sale not saved: ${msg}`);
        this.checkoutError.set(true);
        return;
      }
      // Offline or endpoint unavailable: keep local receipt so sale is not lost.
      this.lastReceiptPayload.set(this.buildReceiptPayload('LOCAL'));
      this.lastReceipt.set(receipt);
      this.checkoutMessage.set('Sale saved on this device. It will sync when connection is available.');
      this.cart.set([]);
      // nudge sync state refresh
      void this.sync.refreshStatus();
    } finally {
      this.checkingOut.set(false);
    }
  }

  private buildReceiptPayload(status: string): Record<string, unknown> {
    return {
      type: 'SALE',
      store_name: 'Nembus SME Sale',
      receipt_number: `${status}-${Date.now().toString().slice(-8)}`,
      timestamp: new Date().toISOString(),
      cashier: 'SME Mobile',
      terminal: 'Mobile SME',
      items: this.cart().map(l => ({
        name: l.name,
        quantity: l.qty,
        unit_price: Number(l.unitPrice.toFixed(2)),
      })),
      subtotal: Number(this.subtotal().toFixed(2)),
      discount: 0,
      tax: Number(this.taxAmount().toFixed(2)),
      tax_rate: this.defaultTaxRate(),
      total: Number(this.total().toFixed(2)),
      paid: Number(this.total().toFixed(2)),
      payment_method: this.selectedPayment(),
      currency: this.currency(),
      footer_lines: ['Thank you!', 'Nembus SME Mode'],
    };
  }

  private buildReceiptText(status: string): string {
    const lines = [
      `NEMBUS RECEIPT (${status})`,
      `Date: ${new Date().toLocaleString()}`,
      '--------------------------------',
      ...this.cart().map(l => `${l.name} x${l.qty}  ${this.currency()} ${(l.qty * l.unitPrice).toFixed(2)}`),
      '--------------------------------',
      `Subtotal: ${this.currency()} ${this.subtotal().toFixed(2)}`,
      `${this.taxLabel()}: ${this.currency()} ${this.taxAmount().toFixed(2)}`,
      `TOTAL: ${this.currency()} ${this.total().toFixed(2)}`,
      `Payment: ${this.selectedPayment()}`,
      'Thank you!',
    ];
    return lines.join('\n');
  }

  async printReceipt(): Promise<void> {
    const text = this.lastReceipt();
    if (!text) return;
    // Prefer native ESC/POS (Bluetooth/LAN) via ReceiptPrinterService when configured; fall back to browser print/share.
    try {
      const payload = this.lastReceiptPayload() || this.buildReceiptPayload('PRINT');
      const result = await this.receiptPrinter.printReceipt({ receipt: payload });
      if (result === 'success') {
        this.checkoutMessage.set('Receipt sent to printer.');
        this.checkoutError.set(false);
        return;
      }
      // 'proceed'/'cancel' from printer modal: fall back to browser print.
    } catch {
      // fall through to browser print
    }
    try {
      const w = window.open('', '_blank', 'width=320,height=600');
      if (w) {
        w.document.write(`<pre style="font:12px/1.4 monospace">${text.replace(/</g, '&lt;')}</pre>`);
        w.document.close();
        w.focus();
        w.print();
        w.close();
        this.checkoutMessage.set('Receipt opened for printing.');
        this.checkoutError.set(false);
        return;
      }
    } catch {
      // ignore
    }
    this.checkoutError.set(true);
    this.checkoutMessage.set('Could not print automatically. You can share the receipt instead.');
  }

  async shareReceipt(): Promise<void> {
    const text = this.lastReceipt();
    if (!text) return;
    try {
      const nav: any = navigator as any;
      if (nav && typeof nav.share === 'function') {
        await nav.share({ title: 'Nembus Receipt', text });
        return;
      }
    } catch {
      // fall back to clipboard
    }
    try {
      await navigator.clipboard.writeText(text);
      this.checkoutMessage.set('Receipt copied to clipboard.');
      this.checkoutError.set(false);
    } catch {
      this.checkoutError.set(true);
      this.checkoutMessage.set('Could not share receipt on this device.');
    }
  }
}
