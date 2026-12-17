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
  selector: 'app-kitchen-settings', standalone: true, imports: [CommonModule, FormsModule],
  template: `
    <main class="w-full max-w-none space-y-5 p-4 md:p-6">
      <header class="flex flex-wrap items-start justify-between gap-4">
        <div><h1 class="text-2xl font-bold">Kitchen stations</h1><p class="text-sm text-slate-600">Set station outputs and route each menu item to one or more stations.</p></div>
        <button type="button" class="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50" (click)="goBack()">← Back to active orders</button>
      </header>
      @if (showDeviceSettings) {
      <section class="rounded-xl border bg-white p-4">
        <h2 class="mb-2 font-semibold">Store LAN kitchen hub</h2>
        <p class="mb-3 text-sm text-slate-600">Enter the cashier computer's LAN address, such as http://192.168.1.20:8080. Mobile POS uses this hub, and station pairing QR codes use it to reach the cashier. Both devices must be on the same store network and the cashier POS must be running.</p>
        <div class="flex flex-wrap gap-2"><input class="min-w-0 flex-1 rounded border p-2" placeholder="http://cashier-ip:8080" [(ngModel)]="hubUrl"><button class="rounded border px-4 py-2" (click)="saveHub()">Save hub</button><button class="rounded border px-4 py-2" (click)="testHub()" [disabled]="testingHub">{{ testingHub ? 'Checking…' : 'Test hub' }}</button></div>
        @if (hubStatus) { <p class="mt-2 text-sm" [class.text-red-700]="hubStatusError" [class.text-green-700]="!hubStatusError">{{ hubStatus }}</p> }
      </section>
      <section class="rounded-xl border bg-white p-4">
        <h2 class="mb-2 font-semibold">This device's kitchen printer queue</h2>
        <p class="mb-3 text-sm text-slate-600">Set the device ID that matches the printer device ID on its station. The worker prints claimed tickets through this device's configured POS printer.</p>
        <div class="flex gap-2"><input class="min-w-0 flex-1 rounded border p-2" placeholder="e.g. grill-printer-1" [(ngModel)]="printerDeviceId"><button class="rounded border px-4 py-2" (click)="savePrinterDevice()">Save printer device</button></div>
      </section>
      }
      <section class="rounded-xl border bg-white p-4">
        <h2 class="mb-3 font-semibold">Add station</h2>
        <div class="grid gap-2 md:grid-cols-5">
          <input class="rounded border p-2" placeholder="Code (e.g. GRILL)" [(ngModel)]="draft.code">
          <input class="rounded border p-2" placeholder="Station name" [(ngModel)]="draft.name">
          <select class="rounded border p-2" [(ngModel)]="draft.output_mode"><option value="display">Display</option><option value="printer">Printer</option><option value="both">Display and printer</option></select>
          <input class="rounded border p-2" placeholder="Printer device ID" [(ngModel)]="draft.output_device_id" [disabled]="draft.output_mode === 'display'">
          <button class="rounded bg-primary px-3 py-2 font-semibold text-white" (click)="createStation()">Add</button>
        </div>
      </section>
      <section class="rounded-xl border bg-white p-4">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 class="font-semibold">Stations <span class="ml-1 text-sm font-normal text-slate-500">({{ stations.length }} configured)</span></h2><button type="button" class="rounded border px-3 py-1.5 text-sm" (click)="refresh()">Refresh</button></div>
        <div class="space-y-2">
          @for (station of stations; track station.id) {
            <div class="grid gap-2 rounded border p-3 md:grid-cols-[minmax(12rem,1.3fr)_minmax(10rem,0.8fr)_minmax(12rem,1fr)_auto_auto] md:items-center">
              <div><strong class="block">{{ station.name }}</strong><small class="text-slate-500">{{ station.code }} · Order {{ station.display_order }}</small></div>
              <select class="rounded border p-2" [(ngModel)]="station.output_mode"><option value="display">Display</option><option value="printer">Printer</option><option value="both">Display and printer</option></select>
              <input class="rounded border p-2" placeholder="Printer device ID" [(ngModel)]="station.output_device_id" [disabled]="station.output_mode === 'display'">
              <label class="flex items-center gap-2"><input type="checkbox" [(ngModel)]="station.is_active"> Active</label>
              <button class="rounded border px-3 py-2" (click)="saveStation(station)">Save</button>
            </div>
          } @empty {
            <p class="rounded border border-dashed p-5 text-sm text-slate-500">No stations are configured for this store yet. Add a station above to start routing menu items.</p>
          }
        </div>
      </section>
      <section class="rounded-xl border bg-white p-4">
        <div class="mb-3 flex items-center justify-between"><h2 class="font-semibold">Kitchen print jobs</h2><select class="rounded border p-2" [(ngModel)]="selectedPrintStationId" (ngModelChange)="loadPrintJobs()">@for (station of stations; track station.id) { <option [value]="station.id">{{ station.name }}</option> }</select></div>
        <div class="space-y-2">
          @for (job of printJobs; track job.id) {
            <div class="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-sm"><span><strong>{{ job.status }}</strong> · {{ job.device_id }} · {{ job.attempts }} attempt(s) @if (job.last_error) { · {{ job.last_error }} }</span><span class="flex gap-2">@if (job.status === 'failed') { <button class="rounded border px-3 py-1" (click)="retryJob(job.id)">Retry</button> } @if (job.status === 'printed') { <button class="rounded border px-3 py-1" (click)="reprintJob(job.id)">Reprint (may duplicate)</button> }</span></div>
          } @empty { <p class="text-sm text-slate-500">No print jobs for this station.</p> }
        </div>
      </section>
      <section class="rounded-xl border bg-white p-4">
        <h2 class="mb-3 font-semibold">Menu item routing</h2>
        <select class="mb-3 w-full rounded border p-2" [(ngModel)]="selectedMenuItemId" (ngModelChange)="loadRoutes()">
          <option [ngValue]="null">Choose a menu item</option>
          @for (item of menuItems; track item.id) { <option [ngValue]="item.id">{{ item.name }}</option> }
        </select>
        @if (selectedMenuItemId) {
          <div class="grid gap-2 md:grid-cols-3">
            @for (station of stations; track station.id) {
              <label class="flex items-center gap-2 rounded border p-3"><input type="checkbox" [checked]="selectedStationIds.includes(station.id)" (change)="toggleRoute(station.id, $any($event.target).checked)">{{ station.name }}</label>
            }
          </div>
          <button class="mt-3 rounded bg-primary px-4 py-2 font-semibold text-white" (click)="saveRoutes()">Save routing</button>
        }
      </section>
      @if (message) { <p class="rounded bg-slate-100 p-3 text-sm">{{ message }}</p> }
    </main>`
})
export class KitchenSettingsComponent implements OnInit {
  readonly showDeviceSettings = isPosMode(environment);
  storeId = 0;
  stations: KitchenStation[] = [];
  menuItems: MenuItem[] = [];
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

  constructor(private api: KitchenApiService, private restaurant: RestaurantApiService, private stores: StoreService, private router: Router) {}
  ngOnInit(): void {
    this.storeId = Number(this.stores.getStoreData()?.id || localStorage.getItem('store_id') || 0);
    if (!this.storeId) { this.message = 'Select a store to manage kitchen stations.'; return; }
    this.refresh();
    this.restaurant.getStoreMenu(this.storeId, undefined, true).subscribe(items => this.menuItems = items || []);
  }
  refresh(): void { this.api.listStations(this.storeId).subscribe({ next: r => { this.stations = r?.data || []; if (!this.selectedPrintStationId) this.selectedPrintStationId = this.stations[0]?.id || ''; this.loadPrintJobs(); }, error: () => this.message = 'Could not load stations.' }); }
  goBack(): void {
    const currentPath = this.router.url.split('?')[0];
    const target = currentPath.startsWith('/dashboard/')
      ? '/dashboard/kitchen-orders'
      : currentPath.startsWith('/backoffice/')
        ? '/backoffice/restaurant/dining/active-orders'
        : '/restaurant/dining/active-orders';
    void this.router.navigateByUrl(target);
  }
  loadPrintJobs(): void { if (!this.selectedPrintStationId) return; this.api.listPrintJobs(this.selectedPrintStationId).subscribe({ next: r => this.printJobs = r?.data || [], error: () => this.printJobs = [] }); }
  retryJob(jobId: string): void { this.api.retryPrintJob(jobId).subscribe({ next: () => { this.message = 'Print job queued for retry.'; this.loadPrintJobs(); }, error: e => this.message = e?.error?.message || 'Could not retry print job.' }); }
  reprintJob(jobId: string): void { if (!confirm('This explicitly reprints the ticket and may create a duplicate. Continue?')) return; this.api.reprintJob(jobId).subscribe({ next: () => { this.message = 'Explicit reprint queued.'; this.loadPrintJobs(); }, error: e => this.message = e?.error?.message || 'Could not queue reprint.' }); }
  saveHub(): void {
    const value = this.hubUrl.trim().replace(/\/$/, '');
    if (value && !/^https?:\/\//i.test(value)) { this.message = 'Hub address must start with http:// or https://.'; return; }
    if (value) localStorage.setItem('kitchen_hub_url', value); else localStorage.removeItem('kitchen_hub_url');
    this.hubUrl = value; this.message = value ? 'Store LAN hub saved.' : 'Using this device’s local engine.';
    this.hubStatus = '';
  }
  async testHub(): Promise<void> {
    const base = this.hubUrl.trim().replace(/\/$/, '');
    if (!base) { this.hubStatus = 'Enter and save the cashier POS LAN address first.'; this.hubStatusError = true; return; }
    this.testingHub = true;
    this.hubStatus = '';
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(`${base}/health`, { method: 'GET', cache: 'no-store', signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      this.hubStatus = `Hub is reachable (${base}/health).`;
      this.hubStatusError = false;
    } catch (error: any) {
      this.hubStatus = `Could not reach ${base}/health. Confirm this is the cashier PC's current Wi-Fi IPv4 address, the POS app is running on port 8080, both devices share the same LAN, and Windows Firewall allows the POS app. ${error?.name === 'AbortError' ? 'The request timed out.' : ''}`;
      this.hubStatusError = true;
    } finally {
      window.clearTimeout(timeout);
      this.testingHub = false;
    }
  }
  savePrinterDevice(): void {
    const value = this.printerDeviceId.trim();
    if (value) localStorage.setItem('kitchen_printer_device_id', value); else localStorage.removeItem('kitchen_printer_device_id');
    this.printerDeviceId = value; this.message = value ? 'Kitchen printer queue enabled for this device.' : 'Kitchen printer queue disabled.';
  }
  createStation(): void {
    this.api.createStation(this.storeId, this.draft).subscribe({ next: () => { this.message = 'Station created.'; this.draft = { code: '', name: '', output_mode: 'display', output_device_id: '', is_active: true }; this.refresh(); }, error: e => this.message = e?.error?.message || 'Could not create station.' });
  }
  saveStation(station: KitchenStation): void {
    this.api.updateStation(station.id, station).subscribe({ next: () => this.message = `${station.name} saved.`, error: e => this.message = e?.error?.message || 'Could not save station.' });
  }
  loadRoutes(): void {
    if (!this.selectedMenuItemId) { this.selectedStationIds = []; return; }
    this.api.getMenuItemRoutes(this.selectedMenuItemId).subscribe({ next: r => this.selectedStationIds = (r?.data || []).map((s: any) => s.id) });
  }
  toggleRoute(id: string, checked: boolean): void { this.selectedStationIds = checked ? [...new Set([...this.selectedStationIds, id])] : this.selectedStationIds.filter(value => value !== id); }
  saveRoutes(): void {
    if (!this.selectedMenuItemId || !this.selectedStationIds.length) { this.message = 'Select at least one station for this item.'; return; }
    this.api.setMenuItemRoutes(this.storeId, this.selectedMenuItemId, this.selectedStationIds).subscribe({ next: () => this.message = 'Menu item routing saved.', error: e => this.message = e?.error?.message || 'Could not save item routing.' });
  }
}
