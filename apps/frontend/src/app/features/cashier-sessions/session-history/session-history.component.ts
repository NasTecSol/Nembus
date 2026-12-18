import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { CashierSessionService, CashierSession } from '../../../core/services/cashier-session.service';
import { CurrencyService } from '../../../core/services/currency.service';
import { formatLocalTime } from '../../../core/utils/date-time.utils';

interface HistoricalSession {
  id: string;
  session_number: string;
  opened_at: string;
  closed_at: string | null;
  opening_balance: number;
  closing_balance: number | null;
  expected_balance: number | null;
  variance: number | null;
  total_sales: number;
  transaction_count: number;
  status: 'open' | 'closed';
}

@Component({
  selector: 'app-session-history',
  standalone: true,
  imports: [CommonModule, TranslateModule, FormsModule],
  template: `
    <div class="min-h-screen bg-slate-50 p-6">
      <!-- Header -->
      <div class="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 class="text-3xl font-bold text-slate-800 tracking-tight flex items-center gap-3">
            <span class="p-2.5 bg-primary/10 text-primary rounded-xl">
              <i class="fas fa-history"></i>
            </span>
            {{ 'POS.SESSION_HISTORY.TITLE' | translate }}
          </h1>
          <p class="text-slate-500 mt-1.5 text-sm">
            {{ 'POS.SESSION_HISTORY.DESCRIPTION' | translate }}
          </p>
        </div>

        <div class="flex items-center gap-2 self-start sm:self-auto">
          <button 
            (click)="navigateToZReport()" 
            class="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-semibold text-sm transition-colors flex items-center gap-2 shadow-sm"
          >
            <i class="fas fa-file-invoice-dollar"></i>
            {{ 'CASHIERS.GENERATE_Z_REPORT' | translate }}
          </button>
          <button 
            (click)="goBack()" 
            class="px-4 py-2.5 border border-slate-200 bg-white text-slate-700 rounded-xl font-semibold text-sm hover:bg-slate-50 transition-colors flex items-center gap-2"
          >
            <i class="fas fa-arrow-left"></i>
            {{ 'POS.SESSION_HISTORY.BACK' | translate }}
          </button>
        </div>
      </div>

      <!-- Loading state -->
      <div *ngIf="isLoading" class="flex flex-col items-center justify-center py-24">
        <i class="fas fa-spinner fa-spin text-5xl text-primary mb-4"></i>
        <p class="text-slate-500 font-medium">{{ 'POS.SESSION_HISTORY.LOADING' | translate }}</p>
      </div>

      <!-- Content -->
      <div *ngIf="!isLoading" class="space-y-6">
        
        <!-- Live / Active Session Alert -->
        <div *ngIf="activeSession" class="bg-gradient-to-r from-emerald-500/10 to-teal-500/10 border border-emerald-500/20 rounded-2xl p-6 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div class="flex items-start gap-4">
            <div class="p-3.5 bg-emerald-500 text-white rounded-xl shadow-md">
              <i class="fas fa-cash-register text-xl"></i>
            </div>
            <div>
              <div class="flex items-center gap-2 mb-1">
                <h3 class="text-lg font-bold text-slate-800">{{ 'POS.SESSION_HISTORY.CURRENT_SESSION' | translate }}</h3>
                <span class="inline-flex items-center gap-1 px-2.5 py-0.5 bg-emerald-100 text-emerald-800 rounded-full text-xs font-semibold uppercase">
                  <span class="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  {{ 'POS.SESSION_HISTORY.ACTIVE' | translate }}
                </span>
              </div>
              <p class="text-sm font-semibold text-slate-700">{{ activeSession.session_number }}</p>
              <p class="text-xs text-slate-500 mt-1">
                Opened at: {{ formatTime(activeSession.opening_time || activeSession.opened_at) }}
              </p>
            </div>
          </div>

          <button 
            (click)="viewActiveSession()" 
            class="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm rounded-xl transition-colors shadow-md hover:shadow-lg flex items-center gap-2"
          >
            {{ 'POS.SESSION_HISTORY.MANAGE_SESSION' | translate }}
            <i class="fas fa-external-link-alt text-xs"></i>
          </button>
        </div>

        <!-- History Table Card -->
        <div class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div class="p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <h3 class="text-lg font-bold text-slate-800 flex items-center gap-2">
              <i class="fas fa-list text-slate-400"></i>
              {{ 'POS.SESSION_HISTORY.PAST_SHIFTS' | translate }}
            </h3>
            
            <!-- Filters -->
            <div class="flex items-center gap-2">
              <span class="text-xs text-slate-500 font-semibold uppercase">{{ 'POS.SESSION_HISTORY.FILTER_STATUS' | translate }}:</span>
              <select 
                [(ngModel)]="statusFilter" 
                (change)="applyFilter()"
                class="border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
              >
                <option value="all">All</option>
                <option value="closed">Closed</option>
                <option value="open">Open</option>
              </select>
            </div>
          </div>

          <!-- History Table -->
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr class="bg-slate-50 text-slate-500 text-xs font-bold uppercase tracking-wider border-b border-slate-100">
                  <th class="px-6 py-4">{{ 'POS.SESSION_HISTORY.COL_DATE' | translate }}</th>
                  <th class="px-6 py-4 text-right">{{ 'POS.SESSION_HISTORY.COL_OPENING' | translate }}</th>
                  <th class="px-6 py-4 text-right">{{ 'POS.SESSION_HISTORY.COL_SALES' | translate }}</th>
                  <th class="px-6 py-4 text-right">{{ 'POS.SESSION_HISTORY.COL_CLOSING' | translate }}</th>
                  <th class="px-6 py-4 text-right">{{ 'POS.SESSION_HISTORY.COL_VARIANCE' | translate }}</th>
                  <th class="px-6 py-4 text-center">{{ 'POS.SESSION_HISTORY.COL_STATUS' | translate }}</th>
                  <th class="px-6 py-4 text-center">{{ 'POS.SESSION_HISTORY.COL_ACTIONS' | translate }}</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 text-sm text-slate-700">
                <tr *ngFor="let item of filteredSessions" class="hover:bg-slate-50/50 transition-colors">
                  <td class="px-6 py-4">
                    <span class="block text-slate-800 font-medium">{{ formatDate(item.opened_at) }}</span>
                    <span class="block text-xs text-slate-400 mt-0.5">{{ formatTime(item.opened_at) }}</span>
                  </td>
                  <td class="px-6 py-4 text-right font-mono">{{ currencyCode }} {{ item.opening_balance | number:'1.2-2' }}</td>
                  <td class="px-6 py-4 text-right font-mono text-sky-600 font-semibold">{{ currencyCode }} {{ item.total_sales | number:'1.2-2' }}</td>
                  <td class="px-6 py-4 text-right font-mono">
                    <span *ngIf="item.closing_balance !== null">{{ currencyCode }} {{ item.closing_balance | number:'1.2-2' }}</span>
                    <span *ngIf="item.closing_balance === null" class="text-slate-400 italic">--</span>
                  </td>
                  <td class="px-6 py-4 text-right font-mono">
                    <span 
                      *ngIf="item.variance !== null"
                      [ngClass]="item.variance === 0 ? 'text-slate-700' : item.variance > 0 ? 'text-green-600 font-semibold' : 'text-rose-600 font-semibold'"
                    >
                      {{ currencyCode }} {{ item.variance | number:'1.2-2' }}
                    </span>
                    <span *ngIf="item.variance === null" class="text-slate-400 italic">--</span>
                  </td>
                  <td class="px-6 py-4 text-center">
                    <span 
                      [ngClass]="item.status === 'open' ? 'bg-emerald-100 text-emerald-800 border-emerald-200' : 'bg-slate-100 text-slate-800 border-slate-200'"
                      class="inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold border"
                    >
                      {{ item.status === 'open' ? 'Open' : 'Closed' }}
                    </span>
                  </td>
                  <td class="px-6 py-4 text-center">
                    <div class="flex items-center justify-center gap-1">
                      <button 
                        (click)="generateZReport(item)"
                        class="p-2 text-slate-400 hover:text-emerald-600 transition-colors hover:bg-slate-100 rounded-lg"
                        [title]="'CASHIERS.GENERATE_Z_REPORT' | translate"
                      >
                        <i class="fas fa-file-invoice-dollar text-base"></i>
                      </button>
                      <button 
                        (click)="showDetails(item)"
                        class="p-2 text-slate-400 hover:text-primary transition-colors hover:bg-slate-100 rounded-lg"
                        [title]="'POS.SESSION_HISTORY.VIEW_DETAILS' | translate"
                      >
                        <i class="fas fa-eye text-base"></i>
                      </button>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Empty History -->
          <div *ngIf="filteredSessions.length === 0" class="p-12 text-center text-slate-400">
            <i class="fas fa-folder-open text-4xl mb-3 block"></i>
            <p class="font-medium text-sm">No historical sessions found.</p>
          </div>
        </div>
      </div>
    </div>

    <!-- Session Details Dialog Modal -->
    <div *ngIf="selectedSession" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div class="bg-white rounded-2xl shadow-2xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <!-- Header -->
        <div class="p-6 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 class="text-xl font-bold text-slate-800 flex items-center gap-2">
              <i class="fas fa-receipt text-slate-400"></i>
              Session Details
            </h3>
            <p class="text-xs text-slate-400 mt-0.5">{{ selectedSession.session_number }}</p>
          </div>
          <button (click)="closeDetails()" class="text-slate-400 hover:text-slate-600 p-2 hover:bg-slate-100 rounded-xl transition-colors">
            <i class="fas fa-times text-lg"></i>
          </button>
        </div>

        <!-- Scrollable details -->
        <div class="p-6 overflow-y-auto space-y-6 flex-1 text-sm text-slate-700">
          
          <!-- Summary Cards Grid -->
          <div class="grid grid-cols-2 gap-4">
            <div class="p-4 bg-slate-50 rounded-xl border border-slate-100">
              <span class="text-slate-400 text-xs font-bold uppercase tracking-wider block mb-1">Status</span>
              <span class="inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold uppercase"
                [ngClass]="selectedSession.status === 'open' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-800'"
              >
                {{ selectedSession.status }}
              </span>
            </div>
            <div class="p-4 bg-slate-50 rounded-xl border border-slate-100">
              <span class="text-slate-400 text-xs font-bold uppercase tracking-wider block mb-1">Shift Orders</span>
              <span class="text-lg font-bold text-slate-800">{{ selectedSession.transaction_count }} Orders</span>
            </div>
          </div>

          <!-- Time tracking -->
          <div class="bg-slate-50 rounded-xl p-4 border border-slate-100 space-y-2.5">
            <div class="flex justify-between">
              <span class="text-slate-500">Opened At:</span>
              <span class="font-semibold">{{ formatDateTimeFull(selectedSession.opened_at) }}</span>
            </div>
            <div class="flex justify-between" *ngIf="selectedSession.closed_at">
              <span class="text-slate-500">Closed At:</span>
              <span class="font-semibold">{{ formatDateTimeFull(selectedSession.closed_at) }}</span>
            </div>
          </div>

          <!-- Financial Reconciliation -->
          <div class="space-y-3">
            <h4 class="text-xs font-bold uppercase tracking-wider text-slate-400">Financial Summary</h4>
            <div class="divide-y divide-slate-100 border border-slate-100 rounded-xl overflow-hidden bg-white">
              <div class="flex justify-between p-3.5">
                <span class="text-slate-600">Opening Balance:</span>
                <span class="font-mono font-semibold">SAR {{ selectedSession.opening_balance | number:'1.2-2' }}</span>
              </div>
              <div class="flex justify-between p-3.5">
                <span class="text-slate-600">Sales revenue:</span>
                <span class="font-mono font-semibold text-sky-600">{{ currencyCode }} {{ selectedSession.total_sales | number:'1.2-2' }}</span>
              </div>
              <div class="flex justify-between p-3.5 bg-slate-50/50">
                <span class="text-slate-800 font-semibold">Expected Balance:</span>
                <span class="font-mono font-bold text-slate-800">{{ currencyCode }} {{ (selectedSession.expected_balance || (selectedSession.opening_balance + selectedSession.total_sales)) | number:'1.2-2' }}</span>
              </div>
              <div class="flex justify-between p-3.5" *ngIf="selectedSession.closing_balance !== null">
                <span class="text-slate-600">Actual Closing Balance:</span>
                <span class="font-mono font-semibold text-slate-800">{{ currencyCode }} {{ selectedSession.closing_balance | number:'1.2-2' }}</span>
              </div>
              <div class="flex justify-between p-3.5 bg-slate-50/50" *ngIf="selectedSession.variance !== null">
                <span class="text-slate-800 font-semibold">Variance:</span>
                <span class="font-mono font-bold"
                  [ngClass]="selectedSession.variance === 0 ? 'text-slate-700' : selectedSession.variance > 0 ? 'text-green-600' : 'text-rose-600'"
                >
                  {{ currencyCode }} {{ selectedSession.variance | number:'1.2-2' }}
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- Footer -->
        <div class="p-6 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-3">
          <button 
            (click)="generateZReport(selectedSession)" 
            class="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm rounded-xl transition-colors shadow-sm flex items-center gap-2"
          >
            <i class="fas fa-file-invoice-dollar"></i>
            {{ 'CASHIERS.GENERATE_Z_REPORT' | translate }}
          </button>
          <button (click)="closeDetails()" class="px-5 py-2.5 bg-white border border-slate-200 text-slate-700 rounded-xl font-semibold text-sm hover:bg-slate-50 transition-colors">
            Close
          </button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    :host {
      display: block;
    }
  `]
})
export class SessionHistoryComponent implements OnInit {
  private readonly currencyService = inject(CurrencyService);

  public activeSession: CashierSession | null = null;
  public historicalSessions: HistoricalSession[] = [];
  public filteredSessions: HistoricalSession[] = [];
  public isLoading = true;
  public currencyCode = 'SAR';

  public statusFilter = 'all';
  public selectedSession: HistoricalSession | null = null;

  constructor(
    private sessionService: CashierSessionService,
    private router: Router
  ) {}

  async ngOnInit(): Promise<void> {
    this.currencyCode = this.currencyService.code || 'SAR';
    await this.loadSessionsData();
  }

  async loadSessionsData(): Promise<void> {
    this.isLoading = true;
    try {
      this.activeSession = await this.sessionService.fetchActiveSession();
      const cashierId = this.sessionService.getCashierId();
      const storeId = Number(localStorage.getItem('store_id') || '0');
      let rawRows: any[] = [];
      if (cashierId) {
        rawRows = await this.sessionService.getCashierSessionHistory(cashierId);
      } else if (Number.isInteger(storeId) && storeId > 0) {
        rawRows = await this.sessionService.getStoreSessionHistory(storeId);
      }

      this.historicalSessions = (rawRows || []).map((row: any): HistoricalSession => {
        const opening = Number(row.opening_balance ?? 0);
        const closing = row.closing_balance !== null && row.closing_balance !== undefined ? Number(row.closing_balance) : null;
        const expected = row.expected_balance !== null && row.expected_balance !== undefined ? Number(row.expected_balance) : null;
        const variance = row.variance !== null && row.variance !== undefined ? Number(row.variance) : null;
        const sales = Number(row.total_sales ?? (expected !== null ? expected - opening : 0));
        const status: 'open' | 'closed' = String(row.status || '').toLowerCase() === 'open' ? 'open' : 'closed';
        return {
          id: String(row.id || ''),
          session_number: String(row.session_number || ''),
          opened_at: String(row.opened_at || row.opening_time || new Date().toISOString()),
          closed_at: row.closed_at ? String(row.closed_at) : null,
          opening_balance: Number.isFinite(opening) ? opening : 0,
          closing_balance: closing !== null && Number.isFinite(closing) ? closing : null,
          expected_balance: expected !== null && Number.isFinite(expected) ? expected : null,
          variance: variance !== null && Number.isFinite(variance) ? variance : null,
          total_sales: Number.isFinite(sales) ? sales : 0,
          transaction_count: Number(row.transaction_count ?? 0),
          status,
        };
      });

      // Merge the active open session at the top if not already in the history response
      if (this.activeSession && !this.historicalSessions.some((s) => s.id === this.activeSession!.id)) {
        const liveSummary = await this.sessionService.fetchSessionSummary(this.activeSession.id);
        const liveOpening = parseFloat(String(this.activeSession.opening_balance)) || 0;
        const liveSales = parseFloat(String(liveSummary?.total_sales)) || 0;

        const liveSession: HistoricalSession = {
          id: this.activeSession.id,
          session_number: this.activeSession.session_number,
          opened_at: this.activeSession.opened_at || this.activeSession.opening_time || new Date().toISOString(),
          closed_at: null,
          opening_balance: liveOpening,
          closing_balance: null,
          expected_balance: liveOpening + liveSales,
          variance: null,
          total_sales: liveSales,
          transaction_count: liveSummary?.transaction_count || 0,
          status: 'open'
        };
        this.historicalSessions.unshift(liveSession);
      }

      this.applyFilter();
    } catch (e) {
      console.error('Failed to load session history:', e);
    } finally {
      this.isLoading = false;
    }
  }

  applyFilter(): void {
    if (this.statusFilter === 'all') {
      this.filteredSessions = [...this.historicalSessions];
    } else {
      this.filteredSessions = this.historicalSessions.filter(s => s.status === this.statusFilter);
    }
  }

  viewActiveSession(): void {
    this.router.navigate(['/dashboard/sessions/active']);
  }

  showDetails(session: HistoricalSession): void {
    this.selectedSession = session;
  }

  closeDetails(): void {
    this.selectedSession = null;
  }

  // Helpers
  formatDate(dateStr?: string | null): string {
    if (!dateStr) return '';
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  }

  formatTime(dateStr?: string | null): string {
    if (!dateStr) return '';
    return new Date(dateStr).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  formatDateTimeFull(dateStr?: string | null): string {
    if (!dateStr) return '';
    return `${this.formatDate(dateStr)} at ${this.formatTime(dateStr)}`;
  }

  goBack(): void {
    this.router.navigate(['/dashboard']);
  }

  navigateToZReport(): void {
    this.router.navigate(['/reports/inventory/z-report']);
  }

  generateZReport(session: HistoricalSession | null): void {
    if (!session) return;
    this.router.navigate(['/reports/inventory/z-report'], {
      state: {
        session_id: session.id
      }
    });
  }
}
