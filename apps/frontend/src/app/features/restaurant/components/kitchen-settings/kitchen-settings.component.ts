import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { environment } from '../../../../../environments/environment';
import { isPosMode } from '../../../../../environments/environment.model';
import { KitchenApiService, KitchenStation } from '../../../../core/services/kitchen-api.service';
import { RestaurantApiService, MenuItem } from '../../../../core/services/restaurant-api.service';
import { StoreService } from '../../../../core/services/store.service';

@Component({
  selector: 'app-kitchen-settings',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="min-h-full bg-slate-50">
      <main class="w-full max-w-none space-y-6 p-4 md:p-7">
        <header class="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-950 px-6 py-6 text-white shadow-lg md:px-8">
          <div>
            <div class="mb-2 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold tracking-wide text-indigo-100">
              <span class="h-2 w-2 rounded-full bg-emerald-400"></span> KITCHEN WORKFLOW
            </div>
            <h1 class="text-2xl font-bold md:text-3xl">Set up your kitchen</h1>
            <p class="mt-1 max-w-2xl text-sm text-slate-300">Create the places where food is prepared, choose how each one receives orders, and assign menu items.</p>
          </div>
          <button type="button" class="rounded-xl border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/20" (click)="goBack()">← Back to active orders</button>
        </header>

        <nav aria-label="Kitchen setup steps" class="grid gap-3 sm:grid-cols-3">
          <a href="#stations" class="group flex items-center gap-3 rounded-xl border border-indigo-100 bg-white p-4 shadow-sm transition hover:border-indigo-300 hover:shadow">
            <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-sm font-bold text-white">1</span>
            <span><strong class="block text-sm text-slate-900">Create stations</strong><small class="text-slate-500">Grill, drinks, bakery…</small></span>
          </a>
          <a href="#routing" class="group flex items-center gap-3 rounded-xl border border-indigo-100 bg-white p-4 shadow-sm transition hover:border-indigo-300 hover:shadow">
            <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-sm font-bold text-white">2</span>
            <span><strong class="block text-sm text-slate-900">Assign menu items</strong><small class="text-slate-500">Choose where each item goes</small></span>
          </a>
          <a href="#printing" class="group flex items-center gap-3 rounded-xl border border-indigo-100 bg-white p-4 shadow-sm transition hover:border-indigo-300 hover:shadow">
            <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-sm font-bold text-white">3</span>
            <span><strong class="block text-sm text-slate-900">Check printing</strong><small class="text-slate-500">Review ticket results</small></span>
          </a>
        </nav>

        @if (showDeviceSettings) {
          <section class="grid gap-4 xl:grid-cols-2">
            <article class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
              <div class="mb-3 flex items-start gap-3">
                <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-xl">🌐</span>
                <div><h2 class="text-lg font-bold text-slate-900">Connect other devices</h2><p class="mt-1 text-sm leading-5 text-slate-600">Only needed when a phone or another screen connects to this cashier computer over your store Wi-Fi.</p></div>
              </div>
              <label for="kitchen-hub" class="mb-1 block text-sm font-semibold text-slate-700">Cashier computer address on the store network</label>
              <div class="flex flex-col gap-2 sm:flex-row">
                <input id="kitchen-hub" class="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" placeholder="Example: http://192.168.1.20:8080" [(ngModel)]="hubUrl">
                <button type="button" class="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-700" (click)="saveHub()">Save address</button>
                <button type="button" class="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50" (click)="testHub()" [disabled]="testingHub">{{ testingHub ? 'Checking…' : 'Test connection' }}</button>
              </div>
              @if (hubStatus) { <p class="mt-3 rounded-lg px-3 py-2 text-sm" [class.bg-red-50]="hubStatusError" [class.text-red-700]="hubStatusError" [class.bg-emerald-50]="!hubStatusError" [class.text-emerald-700]="!hubStatusError">{{ hubStatus }}</p> }
            </article>

            <article class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
              <div class="mb-3 flex items-start gap-3">
                <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-xl">🖨️</span>
                <div><h2 class="text-lg font-bold text-slate-900">Which tickets should this POS print?</h2><p class="mt-1 text-sm leading-5 text-slate-600">This POS checks the queue for stations using the same ID. Its printer connection is configured separately in the POS Printer settings.</p></div>
              </div>
              <label for="printer-queue-id" class="mb-1 block text-sm font-semibold text-slate-700">Printer queue ID for this POS</label>
              <div class="flex flex-col gap-2 sm:flex-row">
                <input id="printer-queue-id" class="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" placeholder="Example: tea-corner-printer-1" [(ngModel)]="printerDeviceId">
                <button type="button" class="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700" (click)="savePrinterDevice()">Save printer queue</button>
              </div>
              <p class="mt-2 text-xs leading-5 text-slate-500">Use exactly the same ID as the station’s Printer device ID. This is a queue label—not a printer IP address or Windows printer name.</p>
              @if (printerDeviceId) { <p class="mt-3 inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800"><span class="h-2 w-2 rounded-full bg-emerald-500"></span> This POS is listening for “{{ printerDeviceId }}”</p> }
            </article>
          </section>
        }

        <section id="stations" class="scroll-mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
          <div class="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div class="flex items-start gap-3"><span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-lg font-bold text-indigo-700">1</span><div><h2 class="text-xl font-bold text-slate-900">Create kitchen stations</h2><p class="mt-1 text-sm text-slate-600">A station is a place or team that prepares part of an order, such as Tea Corner or Grill.</p></div></div>
            <span class="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">{{ stations.length }} {{ stations.length === 1 ? 'station' : 'stations' }}</span>
          </div>

          <div class="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4 md:p-5">
            <h3 class="mb-3 text-sm font-bold text-slate-900">Add a station</h3>
            <div class="grid gap-3 lg:grid-cols-[minmax(12rem,1.15fr)_minmax(14rem,1fr)_minmax(13rem,1fr)_auto] lg:items-end">
              <div><label for="station-name" class="mb-1 block text-xs font-semibold text-slate-700">Station name</label><input id="station-name" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" placeholder="Example: Tea Corner" [(ngModel)]="draft.name"><small class="mt-1 block text-xs text-slate-500">The station code is created for you.</small></div>
              <div><label for="station-output" class="mb-1 block text-xs font-semibold text-slate-700">How should it receive orders?</label><select id="station-output" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" [(ngModel)]="draft.output_mode"><option value="display">Show orders on a kitchen screen</option><option value="printer">Print kitchen tickets</option><option value="both">Show orders and print tickets</option></select></div>
              @if (draft.output_mode !== 'display') {
                <div><label for="station-device" class="mb-1 block text-xs font-semibold text-slate-700">Printer queue ID</label><input id="station-device" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" placeholder="Example: tea-corner-printer-1" [(ngModel)]="draft.output_device_id"><small class="mt-1 block text-xs text-slate-500">Not the printer’s IP or Windows name.</small></div>
              } @else {
                <div class="flex min-h-[68px] items-center rounded-xl border border-dashed border-slate-300 bg-white/70 px-3 text-xs leading-5 text-slate-500">No printer ID needed for screen-only stations.</div>
              }
              <button type="button" class="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50" (click)="createStation()" [disabled]="!draft.name?.trim()">＋ Add station</button>
            </div>
          </div>

          <div class="mt-5">
            <div class="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 class="font-bold text-slate-900">Your stations</h3><button type="button" class="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50" (click)="refresh()">↻ Refresh stations</button></div>
            <div class="grid gap-3 xl:grid-cols-2">
              @for (station of stations; track station.id) {
                <article class="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-indigo-200 hover:shadow-sm">
                  <div class="mb-3 flex flex-wrap items-start justify-between gap-2">
                    <div class="flex items-start gap-3"><span class="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-lg">{{ station.output_mode === 'display' ? '🖥️' : station.output_mode === 'printer' ? '🖨️' : '🍽️' }}</span><div><h4 class="font-bold text-slate-900">{{ station.name }}</h4><p class="mt-0.5 text-xs text-slate-500">{{ station.output_mode === 'display' ? 'Kitchen screen' : station.output_mode === 'printer' ? 'Printer tickets' : 'Kitchen screen and printer tickets' }}</p></div></div>
                    <span class="rounded-full px-2.5 py-1 text-xs font-semibold" [class.bg-emerald-50]="station.is_active" [class.text-emerald-700]="station.is_active" [class.bg-slate-100]="!station.is_active" [class.text-slate-500]="!station.is_active">{{ station.is_active ? 'Active' : 'Paused' }}</span>
                  </div>
                  <div class="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
                    <div><label class="mb-1 block text-xs font-semibold text-slate-600">Order delivery</label><select class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" [(ngModel)]="station.output_mode"><option value="display">Kitchen screen</option><option value="printer">Printer tickets</option><option value="both">Screen and printer</option></select></div>
                    @if (station.output_mode !== 'display') { <div><label class="mb-1 block text-xs font-semibold text-slate-600">Printer queue ID</label><input class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder="Example: tea-corner-printer-1" [(ngModel)]="station.output_device_id"><small class="mt-1 block text-[11px] text-slate-500">Must match the POS queue that prints it.</small></div> }
                    @else { <div class="flex h-10 items-center text-xs text-slate-500">Orders appear on the kitchen screen.</div> }
                    <div class="flex items-center justify-between gap-3"><label class="flex items-center gap-2 whitespace-nowrap text-xs font-medium text-slate-700"><input type="checkbox" class="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" [(ngModel)]="station.is_active"> Accept orders</label><button type="button" class="rounded-lg border border-indigo-200 px-3 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-50" (click)="saveStation(station)">Save</button></div>
                  </div>
                </article>
              } @empty {
                <div class="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center xl:col-span-2"><div class="mb-2 text-3xl">🍳</div><p class="font-semibold text-slate-800">No stations found</p><p class="mt-1 text-sm text-slate-500">Add your first station above to start routing orders.</p></div>
              }
            </div>
          </div>
        </section>

        <section id="routing" class="scroll-mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
          <div class="mb-5 flex items-start gap-3"><span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-lg font-bold text-emerald-700">2</span><div><h2 class="text-xl font-bold text-slate-900">Choose where menu items go</h2><p class="mt-1 text-sm text-slate-600">Select a menu item, then choose every station that should prepare it. One item can go to more than one station.</p></div></div>
          @if (!stations.length) {
            <div class="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Create a station above before assigning menu items.</div>
          } @else {
            <div class="grid gap-5 lg:grid-cols-[minmax(18rem,0.85fr)_minmax(0,1.4fr)]">
              <div>
                <label for="menu-search" class="mb-1 block text-sm font-semibold text-slate-700">Find a menu item</label>
                <div class="relative mb-3"><span class="pointer-events-none absolute left-3 top-2.5 text-slate-400">⌕</span><input id="menu-search" class="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" placeholder="Search by item or category" [(ngModel)]="menuSearch"></div>
                <div class="max-h-[390px] space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2">
                  @for (item of filteredMenuItems; track item.id) {
                    <button type="button" class="flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-3 text-left transition" [class.border-indigo-300]="selectedMenuItemId === item.id" [class.bg-indigo-50]="selectedMenuItemId === item.id" [class.border-transparent]="selectedMenuItemId !== item.id" [class.bg-white]="selectedMenuItemId !== item.id" [class.hover:border-slate-300]="selectedMenuItemId !== item.id" (click)="selectMenuItem(item)">
                      <span class="min-w-0"><strong class="block truncate text-sm text-slate-900">{{ item.name }}</strong><small class="mt-0.5 block truncate text-xs text-slate-500">{{ item.category_name || 'Menu item' }}</small></span>
                      <span class="shrink-0 text-slate-400">{{ selectedMenuItemId === item.id ? '✓' : '›' }}</span>
                    </button>
                  } @empty {
                    <p class="p-5 text-center text-sm text-slate-500">{{ menuItems.length ? 'No items match your search.' : 'No menu items found for this store.' }}</p>
                  }
                </div>
              </div>

              <div class="rounded-xl border border-slate-200 p-4 md:p-5">
                @if (selectedMenuItem) {
                  <div class="mb-4 flex flex-wrap items-start justify-between gap-2"><div><p class="text-xs font-bold uppercase tracking-wide text-indigo-600">Selected menu item</p><h3 class="mt-1 text-lg font-bold text-slate-900">{{ selectedMenuItem.name }}</h3><p class="text-sm text-slate-500">Choose the station or stations that prepare it.</p></div><span class="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">{{ selectedStationIds.length }} selected</span></div>
                  <div class="space-y-2">
                    @for (station of stations; track station.id) {
                      <label class="flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition hover:border-indigo-200" [class.border-indigo-300]="selectedStationIds.includes(station.id)" [class.bg-indigo-50]="selectedStationIds.includes(station.id)" [class.border-slate-200]="!selectedStationIds.includes(station.id)">
                        <input type="checkbox" class="h-5 w-5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" [checked]="selectedStationIds.includes(station.id)" (change)="toggleRoute(station.id, $any($event.target).checked)">
                        <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-lg shadow-sm">{{ station.output_mode === 'display' ? '🖥️' : station.output_mode === 'printer' ? '🖨️' : '🍽️' }}</span>
                        <span class="min-w-0 flex-1"><strong class="block text-sm text-slate-900">{{ station.name }}</strong><small class="text-xs text-slate-500">{{ station.output_mode === 'display' ? 'Kitchen screen' : station.output_mode === 'printer' ? 'Printer ticket' : 'Kitchen screen and printer ticket' }}</small></span>
                        @if (selectedStationIds.includes(station.id)) { <span class="text-xs font-bold text-indigo-700">Selected</span> }
                      </label>
                    }
                  </div>
                  <div class="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4"><p class="text-xs text-slate-500">At least one station is needed for kitchen orders.</p><button type="button" class="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50" (click)="saveRoutes()" [disabled]="!selectedStationIds.length">Save item routing</button></div>
                } @else {
                  <div class="flex min-h-[250px] flex-col items-center justify-center rounded-xl bg-slate-50 px-5 text-center"><span class="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-2xl shadow-sm">👈</span><h3 class="font-bold text-slate-800">Choose a menu item first</h3><p class="mt-1 max-w-xs text-sm text-slate-500">Select an item from the list. Then choose one or more stations for it.</p></div>
                }
              </div>
            </div>
          }
        </section>

        <section id="printing" class="scroll-mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
          <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-start gap-3"><span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-lg font-bold text-amber-700">3</span><div><h2 class="text-xl font-bold text-slate-900">Kitchen print history</h2><p class="mt-1 text-sm text-slate-600">See whether station tickets are waiting, printed, or need attention.</p></div></div>
            <div class="flex items-center gap-2"><label for="print-station" class="text-xs font-semibold text-slate-600">Station</label><select id="print-station" class="max-w-[200px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" [(ngModel)]="selectedPrintStationId" (ngModelChange)="loadPrintJobs()">@for (station of stations; track station.id) { <option [value]="station.id">{{ station.name }}</option> }</select><button type="button" class="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50" (click)="loadPrintJobs()">Refresh</button></div>
          </div>
          <div class="space-y-2">
            @for (job of printJobs; track job.id) {
              <article class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3">
                <div class="flex min-w-0 items-center gap-3"><span class="rounded-full px-2.5 py-1 text-xs font-bold capitalize" [class.bg-emerald-50]="job.status === 'printed'" [class.text-emerald-700]="job.status === 'printed'" [class.bg-amber-50]="job.status === 'pending' || job.status === 'printing'" [class.text-amber-700]="job.status === 'pending' || job.status === 'printing'" [class.bg-red-50]="job.status === 'failed'" [class.text-red-700]="job.status === 'failed'">{{ job.status }}</span><span class="min-w-0 text-sm text-slate-700"><strong class="font-semibold">{{ job.payload?.order_number || 'Kitchen order' }}</strong><span class="text-slate-400"> · </span>{{ job.payload?.item_name || 'Item' }}<small class="ml-2 text-xs text-slate-500">Queue: {{ job.device_id }} · {{ job.attempts }} attempt(s)</small>@if (job.last_error) { <small class="mt-1 block text-xs text-red-700">{{ job.last_error }}</small> }</span></div>
                <div class="flex gap-2">@if (job.status === 'failed') { <button type="button" class="rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50" (click)="retryJob(job.id)">Retry ticket</button> } @if (job.status === 'printed') { <button type="button" class="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50" (click)="reprintJob(job.id)">Reprint (may duplicate)</button> }</div>
              </article>
            } @empty { <div class="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">No print tickets for this station yet. Send a routed order to the kitchen to see its status here.</div> }
          </div>
        </section>

        @if (message) { <div role="status" class="sticky bottom-3 mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-800 shadow-lg">{{ message }}</div> }
      </main>
    </div>
  `
})
export class KitchenSettingsComponent implements OnInit {
  readonly showDeviceSettings = isPosMode(environment);
  storeId = 0;
  stations: KitchenStation[] = [];
  menuItems: MenuItem[] = [];
  menuSearch = '';
  selectedMenuItemId: number | null = null;
  selectedStationIds: string[] = [];
  selectedPrintStationId = '';
  printJobs: any[] = [];
  message = '';
  hubStatus = '';
  hubStatusError = false;
  testingHub = false;
  hubUrl = localStorage.getItem('kitchen_hub_url') || '';
  printerDeviceId = localStorage.getItem('kitchen_printer_device_id') || '';
  draft: Partial<KitchenStation> = { code: '', name: '', output_mode: 'display', output_device_id: '', display_order: 0, is_active: true };

  get filteredMenuItems(): MenuItem[] {
    const query = this.menuSearch.trim().toLocaleLowerCase();
    if (!query) return this.menuItems;
    return this.menuItems.filter(item =>
      `${item.name} ${item.category_name || ''}`.toLocaleLowerCase().includes(query)
    );
  }

  get selectedMenuItem(): MenuItem | null {
    return this.menuItems.find(item => item.id === this.selectedMenuItemId) || null;
  }

  constructor(private api: KitchenApiService, private restaurant: RestaurantApiService, private stores: StoreService, private router: Router) {}

  ngOnInit(): void {
    this.storeId = Number(this.stores.getStoreData()?.id || localStorage.getItem('store_id') || 0);
    if (!this.storeId) { this.message = 'Select a store before setting up kitchen stations.'; return; }
    this.refresh();
    this.restaurant.getStoreMenu(this.storeId, undefined, true).subscribe({
      next: items => this.menuItems = items || [],
      error: () => this.message = 'Could not load menu items. Refresh the page and try again.'
    });
  }

  refresh(): void {
    this.api.listStations(this.storeId).subscribe({
      next: r => {
        this.stations = r?.data || [];
        if (!this.selectedPrintStationId || !this.stations.some(station => station.id === this.selectedPrintStationId)) {
          this.selectedPrintStationId = this.stations[0]?.id || '';
        }
        this.loadPrintJobs();
      },
      error: e => this.message = e?.error?.message || 'Could not load stations. Check your connection and try again.'
    });
  }

  goBack(): void {
    const currentPath = this.router.url.split('?')[0];
    const target = currentPath.startsWith('/dashboard/')
      ? '/dashboard/kitchen-orders'
      : currentPath.startsWith('/backoffice/')
        ? '/backoffice/restaurant/dining/active-orders'
        : '/restaurant/dining/active-orders';
    void this.router.navigateByUrl(target);
  }

  loadPrintJobs(): void {
    if (!this.selectedPrintStationId) { this.printJobs = []; return; }
    this.api.listPrintJobs(this.selectedPrintStationId).subscribe({ next: r => this.printJobs = r?.data || [], error: () => this.printJobs = [] });
  }

  retryJob(jobId: string): void {
    this.api.retryPrintJob(jobId).subscribe({ next: () => { this.message = 'Ticket added back to the print queue.'; this.loadPrintJobs(); }, error: e => this.message = e?.error?.message || 'Could not retry this ticket.' });
  }

  reprintJob(jobId: string): void {
    if (!confirm('Print this ticket again? This may create a duplicate.')) return;
    this.api.reprintJob(jobId).subscribe({ next: () => { this.message = 'A reprint has been queued.'; this.loadPrintJobs(); }, error: e => this.message = e?.error?.message || 'Could not queue the reprint.' });
  }

  saveHub(): void {
    const value = this.hubUrl.trim().replace(/\/$/, '');
    if (value && !/^https?:\/\//i.test(value)) { this.message = 'Enter a full address starting with http:// or https://.'; return; }
    if (value) localStorage.setItem('kitchen_hub_url', value); else localStorage.removeItem('kitchen_hub_url');
    this.hubUrl = value;
    this.message = value ? 'Cashier computer address saved.' : 'No network address is saved.';
    this.hubStatus = '';
  }

  async testHub(): Promise<void> {
    const base = this.hubUrl.trim().replace(/\/$/, '');
    if (!base) { this.hubStatus = 'Enter the cashier computer address first.'; this.hubStatusError = true; return; }
    this.testingHub = true;
    this.hubStatus = '';
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(`${base}/health`, { method: 'GET', cache: 'no-store', signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      this.hubStatus = `Connection successful: ${base}`;
      this.hubStatusError = false;
    } catch (error: any) {
      this.hubStatus = `Could not connect to ${base}. Check the address, Wi-Fi, and that the cashier POS is running.`;
      this.hubStatusError = true;
    } finally {
      window.clearTimeout(timeout);
      this.testingHub = false;
    }
  }

  savePrinterDevice(): void {
    const value = this.printerDeviceId.trim();
    if (value) localStorage.setItem('kitchen_printer_device_id', value); else localStorage.removeItem('kitchen_printer_device_id');
    this.printerDeviceId = value;
    this.message = value ? `This POS will print tickets addressed to “${value}”.` : 'Kitchen ticket queue turned off on this POS.';
  }

  createStation(): void {
    const name = String(this.draft.name || '').trim();
    const code = this.toStationCode(name);
    if (!name || !code) { this.message = 'Enter a station name using letters or numbers.'; return; }
    const outputMode = this.draft.output_mode || 'display';
    const outputDeviceId = String(this.draft.output_device_id || '').trim();
    if (outputMode !== 'display' && !outputDeviceId) { this.message = 'Enter a printer queue ID for a station that prints tickets.'; return; }

    const station = { ...this.draft, code, name, output_mode: outputMode, output_device_id: outputDeviceId };
    this.api.createStation(this.storeId, station).subscribe({
      next: () => {
        this.message = `${name} station created.`;
        this.draft = { code: '', name: '', output_mode: 'display', output_device_id: '', is_active: true };
        this.refresh();
      },
      error: e => this.message = e?.error?.message || 'Could not create the station. Check whether its name is already in use.'
    });
  }

  private toStationCode(name: string): string {
    return name.toLocaleUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50);
  }

  saveStation(station: KitchenStation): void {
    if (station.output_mode !== 'display' && !station.output_device_id?.trim()) {
      this.message = `Add a printer queue ID for ${station.name}, or change it to screen-only.`;
      return;
    }
    this.api.updateStation(station.id, station).subscribe({
      next: () => this.message = `${station.name} settings saved.`,
      error: e => this.message = e?.error?.message || `Could not save ${station.name}.`
    });
  }

  selectMenuItem(item: MenuItem): void {
    this.selectedMenuItemId = item.id;
    this.loadRoutes();
  }

  loadRoutes(): void {
    if (!this.selectedMenuItemId) { this.selectedStationIds = []; return; }
    this.api.getMenuItemRoutes(this.selectedMenuItemId).subscribe({
      next: r => this.selectedStationIds = (r?.data || []).map((station: any) => station.id),
      error: () => { this.selectedStationIds = []; this.message = 'Could not load this item’s station assignments.'; }
    });
  }

  toggleRoute(id: string, checked: boolean): void {
    this.selectedStationIds = checked
      ? [...new Set([...this.selectedStationIds, id])]
      : this.selectedStationIds.filter(value => value !== id);
  }

  saveRoutes(): void {
    if (!this.selectedMenuItemId || !this.selectedStationIds.length) { this.message = 'Choose at least one station for this menu item.'; return; }
    this.api.setMenuItemRoutes(this.storeId, this.selectedMenuItemId, this.selectedStationIds).subscribe({
      next: () => this.message = `Routing saved for ${this.selectedMenuItem?.name || 'menu item'}.`,
      error: e => this.message = e?.error?.message || 'Could not save the menu item routing.'
    });
  }
}
