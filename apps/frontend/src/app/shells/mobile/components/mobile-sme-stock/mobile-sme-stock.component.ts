import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { UiProfileService } from '../../../../core/services/ui-profile.service';
import { Product, ProductService } from '../../../../core/services/product.service';
import { StockAlertsService } from '../../../../core/services/stock-alerts.service';
import { MobileSyncService } from '../../../../core/services/mobile-sync.service';

interface StockQueueItem {
  id: string;
  created_at: string;
  kind: 'receive' | 'count';
  payload: Record<string, unknown>;
  note: string;
}

@Component({
  selector: 'app-mobile-sme-stock',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <section class="space-y-4 pb-2">
      <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-700">Scan to Stock</p>
            <h2 class="mt-1 text-xl font-bold text-slate-900">Stock</h2>
            <p class="mt-1 text-sm text-slate-600">Scan a barcode or search by name/SKU. See stock, cost, price and margin.</p>
          </div>
          <div class="text-right text-[11px]">
            <p [class]="isOnline ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'">{{ isOnline ? 'Online' : 'Offline' }}</p>
            <p class="text-slate-500">{{ pendingSync() }} queued</p>
          </div>
        </div>

        <div class="mt-4 flex gap-2">
          <input [(ngModel)]="scanInput" name="scanInput" (keyup.enter)="lookup()" type="text"
            class="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-3 text-sm outline-none focus:border-emerald-500"
            placeholder="Scan barcode or type name / SKU" autocomplete="off" />
          <button type="button" (click)="scanBarcode()" class="rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white">Scan</button>
        </div>
        <div class="mt-2 flex gap-2">
          <button type="button" (click)="lookup()" class="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white">Find product</button>
          <button type="button" (click)="clear()" class="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700">Clear</button>
        </div>
        <p *ngIf="statusMessage" class="mt-3 rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-700">{{ statusMessage }}</p>
        <p *ngIf="errorMessage" class="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{{ errorMessage }}</p>
      </div>

      <div *ngIf="selected as p" class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">{{ p.sku || p.barcode || 'Product' }}</p>
            <h3 class="mt-1 text-lg font-bold text-slate-900">{{ p.name }}</h3>
            <p class="mt-1 text-xs text-slate-500">Barcode: {{ p.barcode || '—' }} · Store #{{ storeId }}</p>
          </div>
          <span [class]="stockPillClass(p)" class="rounded-full px-3 py-1 text-[11px] font-semibold">{{ stockPillLabel(p) }}</span>
        </div>

        <div class="mt-4 grid grid-cols-2 gap-3">
          <div class="rounded-xl bg-slate-50 p-3">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">On hand</p>
            <p class="mt-1 text-2xl font-bold text-slate-900">{{ onHand(p) }}</p>
          </div>
          <div class="rounded-xl bg-slate-50 p-3">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Profit margin</p>
            <p class="mt-1 text-2xl font-bold" [class]="marginPct(p) >= 0 ? 'text-emerald-700' : 'text-rose-700'">{{ marginPct(p) | number:'1.0-1' }}%</p>
          </div>
          <div class="rounded-xl bg-slate-50 p-3">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Cost price</p>
            <p class="mt-1 text-lg font-bold text-slate-900">{{ costPrice(p) | number:'1.2-2' }} <span class="text-xs font-medium text-slate-500">{{ currency }}</span></p>
          </div>
          <div class="rounded-xl bg-slate-50 p-3">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Selling price</p>
            <p class="mt-1 text-lg font-bold text-slate-900">{{ sellPrice(p) | number:'1.2-2' }} <span class="text-xs font-medium text-slate-500">{{ currency }}</span></p>
          </div>
        </div>

        <p class="mt-3 text-sm text-slate-600">Low-stock alert at: <span class="font-semibold text-slate-900">{{ reorderLevel == null ? 'not set' : reorderLevel }}</span></p>

        <div class="mt-4 grid grid-cols-1 gap-2">
          <button type="button" (click)="openSheet('receive')" class="rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white">Add stock (Quick Receive)</button>
          <button type="button" (click)="openSheet('count')" class="rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800">Fix count</button>
          <button type="button" (click)="openSheet('threshold')" class="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">Set low-stock alert at</button>
        </div>
      </div>

      <div *ngIf="!selected" class="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-600">
        No product selected yet. Scan a barcode to see the stock card and quick actions.
      </div>

      <div *ngIf="sheet !== 'none'" class="fixed inset-0 z-40 flex items-end bg-slate-900/40 p-0 sm:items-center sm:p-4">
        <div class="w-full rounded-t-3xl bg-white p-5 shadow-xl sm:mx-auto sm:max-w-lg sm:rounded-2xl">
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-700">Quick action</p>
              <h3 class="mt-1 text-lg font-bold text-slate-900">
                {{ sheet === 'receive' ? 'Add stock (Quick Receive)' : sheet === 'count' ? 'Fix shelf count' : 'Low-stock alert level' }}
              </h3>
              <p class="mt-1 text-sm text-slate-600">{{ selected?.name }}</p>
            </div>
            <button type="button" (click)="closeSheet()" class="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-600">Close</button>
          </div>

          <div *ngIf="sheet === 'receive'" class="mt-4 space-y-3">
            <label class="block text-sm font-medium text-slate-700">Quantity received
              <input [(ngModel)]="receiveQty" name="receiveQty" type="number" min="1" step="1" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-3 text-sm" />
            </label>
            <label class="block text-sm font-medium text-slate-700">New unit cost (optional, {{ currency }})
              <input [(ngModel)]="receiveCost" name="receiveCost" type="number" min="0" step="0.01" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-3 text-sm" />
            </label>
            <p class="text-xs text-slate-500">Saves to inventory and syncs to the Backoffice when online.</p>
            <button type="button" (click)="submitReceive()" [disabled]="saving" class="w-full rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60">{{ saving ? 'Saving…' : 'Add stock now' }}</button>
          </div>

          <div *ngIf="sheet === 'count'" class="mt-4 space-y-3">
            <p class="text-sm text-slate-600">Current on hand: <span class="font-semibold text-slate-900">{{ selected ? onHand(selected) : 0 }}</span></p>
            <label class="block text-sm font-medium text-slate-700">Actual shelf count
              <input [(ngModel)]="countQty" name="countQty" type="number" min="0" step="1" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-3 text-sm" />
            </label>
            <p class="text-xs text-slate-500">This will adjust stock by the difference ({{ countDelta() >= 0 ? '+' : '' }}{{ countDelta() }}).</p>
            <button type="button" (click)="submitCount()" [disabled]="saving" class="w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60">{{ saving ? 'Saving…' : 'Save shelf count' }}</button>
          </div>

          <div *ngIf="sheet === 'threshold'" class="mt-4 space-y-3">
            <label class="block text-sm font-medium text-slate-700">Alert me when stock is at or below
              <div class="mt-2 flex items-center gap-2">
                <button type="button" (click)="thresholdValue = Math.max(0, (thresholdValue || 0) - 1)" class="rounded-xl border border-slate-300 px-4 py-3 text-lg font-semibold">-</button>
                <input [(ngModel)]="thresholdValue" name="thresholdValue" type="number" min="0" step="1" class="w-full rounded-xl border border-slate-300 px-3 py-3 text-center text-lg font-semibold" />
                <button type="button" (click)="thresholdValue = (thresholdValue || 0) + 1" class="rounded-xl border border-slate-300 px-4 py-3 text-lg font-semibold">+</button>
              </div>
            </label>
            <p class="text-xs text-slate-500">This updates the SME Backoffice reorder alert for this product.</p>
            <button type="button" (click)="submitThreshold()" [disabled]="saving" class="w-full rounded-xl bg-amber-500 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60">{{ saving ? 'Saving…' : 'Save alert level' }}</button>
          </div>

          <p *ngIf="sheetError" class="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{{ sheetError }}</p>
        </div>
      </div>
    </section>
  `,
})
export class MobileSmeStockComponent implements OnInit, OnDestroy {
  scanInput = '';
  statusMessage = '';
  errorMessage = '';
  sheetError = '';
  saving = false;
  sheet: 'none' | 'receive' | 'count' | 'threshold' = 'none';
  selected: Product | null = null;
  products: Product[] = [];
  storeId = 0;
  reorderLevel: number | null = null;
  selectedCost = 0;
  selectedSell = 0;
  receiveQty = 1;
  receiveCost: number | null = null;
  countQty = 0;
  thresholdValue = 0;
  readonly Math = Math;
  private readonly queueKey = 'nembus.mobile.sme.stock.queue.v1';

  constructor(
    private readonly route: ActivatedRoute,
    private readonly http: HttpClient,
    private readonly productsApi: ProductService,
    private readonly stockAlerts: StockAlertsService,
    private readonly sync: MobileSyncService,
    private readonly ui: UiProfileService,
  ) {}

  ngOnInit(): void {
    try { this.storeId = this.productsApi.getStoreId(); } catch { this.storeId = 0; }
    this.loadProducts();
    this.route.queryParamMap.subscribe((pm) => {
      const barcode = (pm.get('barcode') || '').trim();
      if (barcode) {
        this.scanInput = barcode;
        this.lookup();
      }
    });
  }

  ngOnDestroy(): void {}

  get currency(): string { return this.ui.defaultCurrency() || 'SAR'; }
  get isOnline(): boolean { return typeof navigator !== 'undefined' ? navigator.onLine : true; }
  pendingSync(): number { return this.sync.pendingCount(); }

  async loadProducts(): Promise<void> {
    try {
      this.products = await this.productsApi.getProducts(this.storeId || undefined);
    } catch {
      this.products = [];
    }
  }

  async lookup(): Promise<void> {
    this.errorMessage = '';
    this.statusMessage = '';
    const q = this.scanInput.trim().toLowerCase();
    if (!q) { this.errorMessage = 'Enter a barcode, name, or SKU to find a product.'; return; }
    let found: Product | null = null;
    try {
      const byBarcode = await this.productsApi.getFullProductByBarcode(this.scanInput.trim());
      if (byBarcode && byBarcode.id) found = byBarcode;
    } catch {
      found = null;
    }
    if (!found) {
      found = this.products.find((p) => (p.barcode || '').toLowerCase() === q || (p.sku || '').toLowerCase() === q
        || (p.name || '').toLowerCase().includes(q)) || null;
    }
    if (!found) {
      this.selected = null;
      this.errorMessage = 'Product not found. Check the barcode or name and try again.';
      return;
    }
    this.selected = found;
    this.selectedCost = 0;
    this.selectedSell = Number(found.retail_price ?? found.price ?? 0) || 0;
    this.countQty = this.onHand(found);
    this.receiveCost = this.selectedCost;
    this.statusMessage = `Showing stock for ${found.name}.`;
    await this.refreshThreshold(found);
    this.receiveCost = this.costPrice(this.selected);
  }

  async scanBarcode(): Promise<void> {
    this.errorMessage = '';
    const scanned = await this.tryNativeScan();
    if (scanned) {
      this.scanInput = scanned;
      await this.lookup();
      return;
    }
    this.statusMessage = 'Use your barcode scanner, or type the barcode and press Find.';
  }

  private async tryNativeScan(): Promise<string | null> {
    const w = window as any;
    const scanner = w?.Capacitor?.Plugins?.BarcodeScanner || w?.Capacitor?.Plugins?.CapacitorBarcodeScanner;
    if (!scanner || typeof scanner.scan !== 'function') return null;
    try {
      const perm = typeof scanner.checkPermissions === 'function' ? await scanner.checkPermissions() : null;
      if (perm && perm.camera && perm.camera !== 'granted' && typeof scanner.requestPermissions === 'function') {
        const req = await scanner.requestPermissions();
        if (req?.camera && req.camera !== 'granted') return null;
      }
      const result = await scanner.scan();
      const code = result?.barcodes?.[0]?.rawValue || result?.barcodes?.[0]?.displayValue || result?.content || null;
      return typeof code === 'string' && code.trim() ? code.trim() : null;
    } catch {
      return null;
    }
  }

  clear(): void {
    this.scanInput = '';
    this.selected = null;
    this.errorMessage = '';
    this.statusMessage = '';
    this.sheet = 'none';
    this.reorderLevel = null;
  }

  onHand(p: Product): number {
    const n = Number(p.stockOnHand ?? p.stockQuantity ?? 0);
    return Number.isFinite(n) ? n : 0;
  }
  costPrice(_p: Product): number { return Number(this.selectedCost) || 0; }
  sellPrice(p: Product): number {
    const n = Number(this.selectedSell || p.retail_price || p.price || 0);
    return Number.isFinite(n) ? n : 0;
  }
  marginPct(p: Product): number {
    const sell = this.sellPrice(p);
    const cost = this.costPrice(p);
    if (sell <= 0) return 0;
    return ((sell - cost) / sell) * 100;
  }
  stockPillLabel(p: Product): string {
    const q = this.onHand(p);
    const threshold = this.reorderLevel ?? 0;
    if (q <= 0) return 'Out of stock';
    if (threshold > 0 && q <= threshold) return 'Running low';
    return 'In stock';
  }
  stockPillClass(p: Product): string {
    const label = this.stockPillLabel(p);
    if (label === 'Out of stock') return 'bg-rose-100 text-rose-700';
    if (label === 'Running low') return 'bg-amber-100 text-amber-800';
    return 'bg-emerald-100 text-emerald-700';
  }

  openSheet(kind: 'receive' | 'count' | 'threshold'): void {
    if (!this.selected) return;
    this.sheetError = '';
    this.sheet = kind;
    if (kind === 'receive') { this.receiveQty = 1; this.receiveCost = this.costPrice(this.selected); }
    if (kind === 'count') { this.countQty = this.onHand(this.selected); }
    if (kind === 'threshold') { this.thresholdValue = this.reorderLevel ?? 0; }
  }
  closeSheet(): void { this.sheet = 'none'; this.sheetError = ''; }
  countDelta(): number { return Math.round((Number(this.countQty) - (this.selected ? this.onHand(this.selected) : 0)) * 1000) / 1000; }

  async refreshThreshold(p: Product): Promise<void> {
    this.reorderLevel = null;
    try {
      const res = await firstValueFrom(this.stockAlerts.getStockAlerts({ store_id: this.storeId || undefined, severity: 'all' }));
      const report = (res as any)?.data ?? res;
      const items = (report?.items || []) as Array<{ product_id: number; reorder_level: number; cost_price?: number; selling_price?: number; on_hand_qty?: number }>;
      const match = items.find((i) => Number(i.product_id) === Number(p.id));
      if (match) {
        if (Number(match.reorder_level) > 0) this.reorderLevel = Number(match.reorder_level);
        if (Number(match.cost_price) > 0) this.selectedCost = Number(match.cost_price);
        if (Number(match.selling_price) > 0) this.selectedSell = Number(match.selling_price);
        if (Number(match.on_hand_qty) >= 0 && this.selected && Number(this.selected.id) === Number(p.id)) {
          this.selected = { ...this.selected, stockOnHand: Number(match.on_hand_qty), stockQuantity: Number(match.on_hand_qty) } as Product;
        }
      }
    } catch {
      // keep unknown threshold/cost without blocking the screen
    }
  }

  private movementPayload(delta: number, movementType: string, referenceType: string, cost: number): Record<string, unknown> {
    const p = this.selected!;
    const now = new Date().toISOString();
    const ref = `SME-${Date.now()}`;
    return {
      batch_number: null,
      cost_per_unit: String(cost || 0),
      from_location_id: 0,
      from_store_id: this.storeId || 0,
      metadata: { source: 'mobile_sme_stock', action: referenceType },
      movement_date: now,
      movement_type: movementType,
      posted_by: 0,
      product_id: p.id || 0,
      product_variant_id: null,
      quantity: String(delta),
      reference_id: ref,
      reference_type: referenceType,
      serial_number: null,
      status: 'Pending',
      to_location_id: 0,
      to_store_id: this.storeId || 0,
      total_value: String((cost || 0) * delta),
      uom_id: 0,
    };
  }

  private queueLocal(kind: 'receive' | 'count', payload: Record<string, unknown>, note: string): void {
    const raw = localStorage.getItem(this.queueKey);
    let list: StockQueueItem[] = [];
    if (raw) { try { list = JSON.parse(raw) as StockQueueItem[]; } catch { list = []; } }
    list.unshift({ id: `stk_${Date.now()}`, created_at: new Date().toISOString(), kind, payload, note });
    localStorage.setItem(this.queueKey, JSON.stringify(list.slice(0, 100)));
  }

  async submitReceive(): Promise<void> {
    if (!this.selected) return;
    const qty = Math.max(0, Number(this.receiveQty) || 0);
    if (qty <= 0) { this.sheetError = 'Enter a quantity greater than 0.'; return; }
    const cost = this.receiveCost == null ? this.costPrice(this.selected) : Number(this.receiveCost) || 0;
    const payload = this.movementPayload(qty, 'Receipt', 'SME Quick Receive', cost);
    this.saving = true;
    this.sheetError = '';
    try {
      await firstValueFrom(this.http.post(`${environment.baseUrl}/api/stock-movements`, payload));
      this.selected = { ...this.selected, stockOnHand: this.onHand(this.selected) + qty, stockQuantity: this.onHand(this.selected) + qty } as Product;
      this.statusMessage = `Added ${qty} to ${this.selected.name}. Stock updated.`;
      this.closeSheet();
    } catch {
      this.queueLocal('receive', payload, `+${qty} ${this.selected.name}`);
      this.selected = { ...this.selected, stockOnHand: this.onHand(this.selected) + qty, stockQuantity: this.onHand(this.selected) + qty } as Product;
      this.statusMessage = `Saved on this device: +${qty} for ${this.selected.name}. It will sync when online.`;
      this.closeSheet();
      this.sync.refreshStatus().catch(() => undefined);
    } finally {
      this.saving = false;
    }
  }

  async submitCount(): Promise<void> {
    if (!this.selected) return;
    const newCount = Math.max(0, Number(this.countQty) || 0);
    const delta = Math.round((newCount - this.onHand(this.selected)) * 1000) / 1000;
    if (delta === 0) { this.sheetError = 'Count is the same as current stock. No change needed.'; return; }
    const payload = this.movementPayload(delta, 'Adjustment', 'SME Fix Count', this.costPrice(this.selected));
    this.saving = true;
    this.sheetError = '';
    try {
      await firstValueFrom(this.http.post(`${environment.baseUrl}/api/stock-movements`, payload));
      this.selected = { ...this.selected, stockOnHand: newCount, stockQuantity: newCount } as Product;
      this.statusMessage = `Shelf count saved for ${this.selected.name}. On hand is now ${newCount}.`;
      this.closeSheet();
    } catch {
      this.queueLocal('count', payload, `Count ${this.selected.name} -> ${newCount}`);
      this.selected = { ...this.selected, stockOnHand: newCount, stockQuantity: newCount } as Product;
      this.statusMessage = `Saved on this device: count ${newCount} for ${this.selected.name}. It will sync when online.`;
      this.closeSheet();
      this.sync.refreshStatus().catch(() => undefined);
    } finally {
      this.saving = false;
    }
  }

  async submitThreshold(): Promise<void> {
    if (!this.selected) return;
    const level = Math.max(0, Math.floor(Number(this.thresholdValue) || 0));
    this.saving = true;
    this.sheetError = '';
    try {
      await firstValueFrom(this.stockAlerts.updateThresholds({
        product_id: this.selected.id,
        store_id: this.storeId || undefined,
        reorder_level: level,
        min_stock_level: level,
      }));
      this.reorderLevel = level;
      this.statusMessage = `Low-stock alert set to ${level} for ${this.selected.name}.`;
      this.closeSheet();
    } catch {
      this.sheetError = 'Could not save the alert level right now. Check connection and try again.';
    } finally {
      this.saving = false;
    }
  }
}

