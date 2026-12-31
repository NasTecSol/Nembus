import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ManufacturingApiService, WorkOrder } from '../../../../features/manufacturing/manufacturing-api.service';

type SmeJobStepId = 'received' | 'working' | 'ready' | 'delivered';

interface SmeJobStep {
  id: SmeJobStepId;
  label: string;
  status: string;
}

@Component({
  selector: 'app-mobile-sme-jobs',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <section class="space-y-4">
      <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-700">Work Orders</p>
            <h2 class="mt-2 text-xl font-bold text-slate-900">Jobs</h2>
            <p class="mt-2 text-sm leading-6 text-slate-600">
              Scan a job QR or search by job number, product, or customer note. Then tap the status to move the job forward.
            </p>
          </div>
          <button type="button" (click)="load()" [disabled]="loading"
            class="shrink-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">
            {{ loading ? 'Loading...' : 'Refresh' }}
          </button>
        </div>

        <div class="mt-4 flex gap-2">
          <input [(ngModel)]="search" (ngModelChange)="applyFilter()" (keyup.enter)="onSearchEnter()"
            type="text" inputmode="search" placeholder="Scan or type job number / customer / product"
            class="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-3 text-sm outline-none focus:border-emerald-500" />
          <button type="button" (click)="scanJob()"
            class="rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white">Scan</button>
        </div>

        <div *ngIf="scanMessage" class="mt-3 rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-700">{{ scanMessage }}</div>
        <div *ngIf="error" class="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{{ error }}</div>
        <div *ngIf="statusMessage" class="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{{ statusMessage }}</div>
      </div>

      <div *ngIf="!loading && filtered.length === 0" class="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600 shadow-sm">
        No jobs found. Create work orders in Backoffice, or clear the search.
      </div>

      <article *ngFor="let job of filtered" class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Job {{ job.work_order_number || job.id }}</p>
            <h3 class="mt-1 truncate text-base font-bold text-slate-900">{{ job.product_name || ('Product #' + (job.product_id || '-')) }}</h3>
            <p class="mt-1 text-xs text-slate-600">
              <span *ngIf="job.quantity">Qty {{ job.quantity }}</span>
              <span *ngIf="job.quantity && job.due_date"> · </span>
              <span *ngIf="job.due_date">Due {{ job.due_date | date:'mediumDate' }}</span>
            </p>
            <p *ngIf="job.notes" class="mt-1 text-xs text-slate-500">Note: {{ job.notes }}</p>
          </div>
          <span class="shrink-0 rounded-full px-2 py-1 text-[10px] font-bold uppercase tracking-wide" [ngClass]="statusBadgeClass(job.status)">
            {{ statusLabel(job.status) }}
          </span>
        </div>

        <div class="mt-4">
          <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Update status</p>
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <button *ngFor="let step of steps" type="button" (click)="setStatus(job, step)"
              [disabled]="savingId === job.id || isActiveStep(job, step)"
              class="rounded-xl px-3 py-3 text-sm font-semibold border transition-colors disabled:opacity-60"
              [ngClass]="isActiveStep(job, step)
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white text-slate-700 border-slate-200 active:bg-slate-50'">
              <span>{{ step.label }}</span>
              <span *ngIf="isActiveStep(job, step)" class="block text-[10px] font-medium opacity-90">Current</span>
            </button>
          </div>
          <p *ngIf="savingId === job.id" class="mt-2 text-xs text-slate-500">Saving status...</p>
        </div>
      </article>
    </section>
  `,
})
export class MobileSmeJobsComponent implements OnInit {
  private readonly api = inject(ManufacturingApiService);

  readonly steps: SmeJobStep[] = [
    { id: 'received', label: 'Received', status: 'received' },
    { id: 'working', label: 'Working', status: 'in_progress' },
    { id: 'ready', label: 'Ready', status: 'ready' },
    { id: 'delivered', label: 'Delivered', status: 'completed' },
  ];

  loading = false;
  error = '';
  statusMessage = '';
  scanMessage = '';
  search = '';
  savingId = '';
  workOrders: WorkOrder[] = [];
  filtered: WorkOrder[] = [];

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading = true;
    this.error = '';
    this.api.listWorkOrders({ limit: 100 }).subscribe({
      next: (res) => {
        this.workOrders = this.asArray<WorkOrder>(res);
        this.applyFilter();
        this.loading = false;
      },
      error: () => {
        this.workOrders = [];
        this.filtered = [];
        this.loading = false;
        this.error = this.online()
          ? 'Could not load jobs right now. Please try again.'
          : 'Connect to the internet to load jobs. You can still use Scan to Sell and Stock offline.';
      },
    });
  }

  onSearchEnter(): void {
    this.applyFilter();
    if (this.filtered.length === 1) {
      this.statusMessage = `Found job ${this.filtered[0].work_order_number || this.filtered[0].id}.`;
    }
  }

  applyFilter(): void {
    const q = (this.search || '').trim().toLowerCase();
    if (!q) {
      this.filtered = [...this.workOrders].slice(0, 50);
      return;
    }
    this.filtered = this.workOrders.filter((wo) => {
      const hay = [
        wo.work_order_number,
        wo.id,
        wo.product_name,
        wo.notes,
        wo.status,
        wo.priority,
        wo.product_id != null ? String(wo.product_id) : '',
        wo.sales_order_id != null ? String(wo.sales_order_id) : '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    }).slice(0, 50);
  }

  async scanJob(): Promise<void> {
    this.scanMessage = '';
    this.error = '';
    try {
      const scanned = await this.tryNativeBarcodeScan();
      if (scanned) {
        this.search = scanned;
        this.applyFilter();
        this.scanMessage = `Scanned job: ${scanned}`;
        if (this.filtered.length === 0) {
          this.scanMessage = `Scanned ${scanned}, but no matching job was found.`;
        }
        return;
      }
    } catch {
      // fall back to manual entry
    }
    this.scanMessage = 'Camera scan is not available here. Type the job number or use a barcode scanner.';
  }

  setStatus(job: WorkOrder, step: SmeJobStep): void {
    if (!job?.id || this.savingId) return;
    if (this.isActiveStep(job, step)) return;
    this.savingId = job.id;
    this.error = '';
    this.statusMessage = '';
    this.api.transitionWorkOrder(job.id, { status: step.status, notes: `SME mobile: ${step.label}` }).subscribe({
      next: () => {
        this.workOrders = this.workOrders.map((w) => (w.id === job.id ? { ...w, status: step.status } : w));
        this.applyFilter();
        this.savingId = '';
        this.statusMessage = `Job ${job.work_order_number || job.id} marked as ${step.label}.`;
      },
      error: () => {
        this.savingId = '';
        this.error = `Could not move this job to ${step.label}. Please try again.`;
      },
    });
  }

  isActiveStep(job: WorkOrder, step: SmeJobStep): boolean {
    return this.stepForStatus(job.status) === step.id;
  }

  statusLabel(status?: string): string {
    const step = this.stepForStatus(status);
    const found = this.steps.find((s) => s.id === step);
    return found ? found.label : (status || 'Unknown');
  }

  statusBadgeClass(status?: string): string {
    switch (this.stepForStatus(status)) {
      case 'received': return 'bg-slate-100 text-slate-700';
      case 'working': return 'bg-indigo-100 text-indigo-700';
      case 'ready': return 'bg-amber-100 text-amber-800';
      case 'delivered': return 'bg-emerald-100 text-emerald-700';
      default: return 'bg-slate-100 text-slate-700';
    }
  }

  private stepForStatus(status?: string): SmeJobStepId {
    const s = (status || '').toLowerCase().trim();
    if (['completed', 'delivered', 'closed', 'done'].includes(s)) return 'delivered';
    if (['ready', 'qa', 'packed', 'ready_for_pickup', 'ready_for_delivery'].includes(s)) return 'ready';
    if (['in_progress', 'working', 'released', 'processing', 'started'].includes(s)) return 'working';
    if (['received', 'draft', 'open', 'new', 'pending', 'created', ''].includes(s)) return 'received';
    return 'received';
  }

  private asArray<T>(res: any): T[] {
    const v = res?.data ?? res;
    if (Array.isArray(v)) return v as T[];
    if (v && Array.isArray(v.items)) return v.items as T[];
    if (v && Array.isArray(v.data)) return v.data as T[];
    return [];
  }

  private online(): boolean {
    return typeof navigator === 'undefined' ? true : navigator.onLine;
  }

  private async tryNativeBarcodeScan(): Promise<string | null> {
    const w = window as any;
    const isNative = !!(w?.Capacitor?.isNativePlatform?.() || w?.Capacitor?.getPlatform?.() === 'android' || w?.Capacitor?.getPlatform?.() === 'ios');
    if (!isNative) return null;

    const mlkit = w?.Capacitor?.Plugins?.BarcodeScanner;
    if (mlkit?.scan) {
      try {
        const perm = await mlkit.checkPermissions?.();
        const state = perm?.camera || perm?.barcodeScanner || perm?.display;
        if (state && state !== 'granted') {
          const req = await mlkit.requestPermissions?.();
          const granted = (req?.camera || req?.barcodeScanner || req?.display) === 'granted';
          if (!granted) return null;
        }
      } catch {
        // ignore permission preflight failure
      }
      const result = await mlkit.scan();
      const code = result?.barcodes?.[0]?.rawValue || result?.barcodes?.[0]?.displayValue || result?.rawValue || '';
      return String(code || '').trim() || null;
    }

    const legacy = w?.Capacitor?.Plugins?.BarcodeScannerPlugin || w?.Capacitor?.Plugins?.BarcodeScanner;
    if (legacy?.scanBarcode) {
      const result = await legacy.scanBarcode();
      const code = result?.code || result?.barcode || result?.rawValue || '';
      return String(code || '').trim() || null;
    }

    return null;
  }
}
