import { Component, OnInit, OnDestroy, NgZone, ViewChild, ElementRef, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { CartStateModel } from '../../core/store/cart/cart.model';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { CFD_STORAGE_KEY } from '../../core/services/customer-display.service';

@Component({
  selector: 'app-customer-display',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './customer-display.component.html',
  styleUrls: ['./customer-display.component.scss']
})
export class CustomerDisplayComponent implements OnInit, OnDestroy {
  @ViewChild('scrollContainer') private scrollContainer?: ElementRef;
  private channel = new BroadcastChannel('npos_customer_display');
  public cart: CartStateModel | null = null;
  
  // Dynamic display states
  public displayState: 'welcome' | 'cart' | 'thankyou' = 'welcome';
  public completedCart: CartStateModel | null = null;
  public orderQrDataUrl: string | null = null;
  public orderQrUrl: string | null = null;
  public orderQrMode: 'order_tracker' | 'receipt' = 'receipt';
  private thankyouTimeout: any = null;
  public terminalName = '';
  public storeName = '';

  // Conveyor Belt Animations State
  public activePackageAnimations: Array<{
    id: string;
    name: string;
    price: number;
    quantity: number;
    delayMs: number;
    durationMs: number;
  }> = [];
  public activePricePops: Array<{
    id: string;
    formattedPrice: string;
    delayMs: number;
    durationMs: number;
  }> = [];
  public isBeltMoving = false;
  public beltDurationMs = 1200;
  private beltTimeout: any = null;
  private isInitialLoad = true;
  private lastTriggerTime = 0;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private lastApiStateSignature = '';

  constructor(
    private ngZone: NgZone,
    private translate: TranslateService,
    private http: HttpClient
  ) {}

  ngOnInit(): void {
    const savedLang = localStorage.getItem('app_language') || 'en';
    this.applyLanguage(savedLang);
    this.terminalName = localStorage.getItem('terminal_name') || 'NasPOS-01';

    try {
      const storeDataStr = localStorage.getItem('store_data');
      if (storeDataStr) {
        const storeData = JSON.parse(storeDataStr);
        this.storeName = storeData?.name || '';
      }
    } catch (e) {
      console.error('Error parsing store data from localStorage:', e);
    }

    // Register listener for BroadcastChannel updates from the cashier app
    this.channel.onmessage = (event) => {
      if (!event.data) return;

      this.ngZone.run(() => {
        this.handleDisplayMessage(event.data);
      });
    };

    // Hydrate from recent localStorage snapshot in case CFD opened after the initial broadcast
    this.hydrateFromStorage();

    // Request current cart state immediately from the cashier app on startup
    this.channel.postMessage({ type: 'REQUEST_CURRENT_CART' });
    this.pollDisplayState();
    this.pollTimer = setInterval(() => this.pollDisplayState(), 1000);
  }

  private pollDisplayState(): void {
    this.http.get<any>(`${window.location.origin || environment.baseUrl}/api/customer-display/state`).subscribe({
      next: state => {
        const signature = JSON.stringify(state);
        if (signature === this.lastApiStateSignature) return;
        this.lastApiStateSignature = signature;
        this.handleDisplayEvent(state);
      },
      error: () => undefined
    });
  }

  private handleDisplayEvent(event: any): void {
    if (!event?.type) return;
    this.ngZone.run(() => {
      this.handleDisplayMessage(event);
    });
  }

  private hydrateFromStorage(): void {
    try {
      const raw = localStorage.getItem(CFD_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      // Only hydrate snapshots from the last 5 minutes
      if (parsed?.timestamp && Date.now() - Number(parsed.timestamp) > 5 * 60 * 1000) {
        return;
      }
      if (parsed?.type) {
        this.handleDisplayMessage(parsed);
      }
    } catch {
      // Ignore malformed storage snapshot
    }
  }

  private handleDisplayMessage(data: any): void {
    if (data.type === 'ORDER_COMPLETED') {
      if (this.thankyouTimeout) {
        clearTimeout(this.thankyouTimeout);
      }

      this.displayState = 'thankyou';
      this.completedCart = data.payload;
      this.orderQrDataUrl = data.qrDataUrl ?? this.orderQrDataUrl ?? null;
      this.orderQrUrl = data.qrUrl ?? this.orderQrUrl ?? null;
      this.orderQrMode = data.qrMode === 'order_tracker' ? 'order_tracker' : 'receipt';
      console.log('📢 CustomerDisplay received order completion:', this.completedCart);

      // Reset display state back to welcome screen after 25 seconds for order tracker QR (15s for receipt)
      const resetMs = this.orderQrMode === 'order_tracker' ? 25000 : 15000;
      this.thankyouTimeout = setTimeout(() => {
        this.ngZone.run(() => {
          this.displayState = 'welcome';
          this.cart = null;
          this.completedCart = null;
          this.orderQrDataUrl = null;
          this.orderQrUrl = null;
          this.orderQrMode = 'receipt';
          this.isInitialLoad = true;
        });
      }, resetMs);
    } else if (data.type === 'ORDER_SENT_TO_KITCHEN') {
      if (this.thankyouTimeout) {
        clearTimeout(this.thankyouTimeout);
      }
      const newCart = data.payload;
      this.cart = newCart;
      this.orderQrDataUrl = data.qrDataUrl ?? this.orderQrDataUrl ?? null;
      this.orderQrUrl = data.qrUrl ?? this.orderQrUrl ?? null;
      this.orderQrMode = data.qrMode === 'order_tracker' ? 'order_tracker' : 'receipt';
      if (this.cart && (this.cart.items.length > 0 || !!this.cart.customer?.name)) {
        this.displayState = 'cart';
      }
      setTimeout(() => this.scrollToBottom(), 50);
    } else if (data.type === 'CART_UPDATE') {
      // Ignore incoming cart updates while we are showing the completed order thank-you screen
      if (this.displayState === 'thankyou') return;

      const newCart = data.payload;
      if (this.isInitialLoad) {
        this.isInitialLoad = false;
      } else {
        this.checkCartDifferences(this.cart, newCart);
      }
      this.cart = newCart;

      if (this.cart && (this.cart.items.length > 0 || !!this.cart.customer?.name)) {
        this.displayState = 'cart';
      } else {
        this.displayState = 'welcome';
        this.orderQrDataUrl = null;
        this.orderQrUrl = null;
        this.isInitialLoad = true;
      }

      console.log('📢 CustomerDisplay received cart update:', this.cart);
      setTimeout(() => this.scrollToBottom(), 50);
    }
  }

  private scrollToBottom(): void {
    if (this.scrollContainer) {
      const element = this.scrollContainer.nativeElement;
      
      // Attempt 1: Scroll immediately
      element.scrollTop = element.scrollHeight;

      // Attempt 2: Scroll after 100ms (handles most DOM update delays)
      setTimeout(() => {
        element.scrollTop = element.scrollHeight;
      }, 100);

      // Attempt 3: Scroll after 300ms (fallback for any rendering lag)
      setTimeout(() => {
        element.scrollTop = element.scrollHeight;
      }, 300);
    }
  }

  @HostListener('window:storage', ['$event'])
  onStorageChange(event: StorageEvent): void {
    const lang = event.newValue;
    if (event.key === 'app_language' && lang) {
      this.ngZone.run(() => {
        this.applyLanguage(lang);
      });
    }
  }

  @HostListener('click')
  toggleFullscreen(): void {
    const doc = document as any;
    const docEl = document.documentElement as any;

    const requestFullscreen =
      docEl.requestFullscreen ||
      docEl.mozRequestFullScreen ||
      docEl.webkitRequestFullscreen ||
      docEl.msRequestFullscreen;

    const exitFullscreen =
      doc.exitFullscreen ||
      doc.mozCancelFullScreen ||
      doc.webkitExitFullscreen ||
      doc.msExitFullscreen;

    if (!doc.fullscreenElement && !doc.mozFullScreenElement && !doc.webkitFullscreenElement && !doc.msFullscreenElement) {
      requestFullscreen.call(docEl).catch((err: any) => {
        console.warn(`Error attempting to enable fullscreen: ${err.message}`);
      });
    } else {
      exitFullscreen.call(doc);
    }
  }

  private applyLanguage(lang: string): void {
    this.translate.use(lang);
    const htmlTag = document.documentElement;
    htmlTag.setAttribute('lang', lang);
    htmlTag.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
  }

  ngOnDestroy(): void {
    if (this.thankyouTimeout) {
      clearTimeout(this.thankyouTimeout);
    }
    if (this.channel) {
      this.channel.close();
    }
    if (this.pollTimer) clearInterval(this.pollTimer);
  }

  /**
   * Evaluates if a cart has active contents or active customer.
   */
  get isCartActive(): boolean {
    return !!this.cart && (this.cart.items.length > 0 || !!this.cart.customer?.name);
  }

  /**
   * Helper to fetch the customer name.
   */
  get customerName(): string {
    return this.cart?.customer?.name || '';
  }

  /**
   * Safely calculates discount amount to display in UI.
   */
  get discountAmount(): number {
    return this.cart?.discountAmount ?? 0;
  }

  get completedDiscountAmount(): number {
    return this.completedCart?.discountAmount ?? 0;
  }

  getOrderBadgeLabel(snapshot: CartStateModel | null): string {
    if (!snapshot) return '';
    if (snapshot.orderType === 'dine-in') {
      return snapshot.tableName ? `Dine-In · ${snapshot.tableName}` : 'Dine-In';
    }
    if (snapshot.orderType === 'takeaway') {
      return 'Takeaway';
    }
    return '';
  }

  getOrderReferenceLabel(snapshot: CartStateModel | null): string {
    if (!snapshot) return 'NasPOS-REF';
    if (snapshot.orderNumber) return snapshot.orderNumber;
    if (snapshot.orderId) return String(snapshot.orderId).slice(0, 8);
    return 'NasPOS-REF';
  }

  getItemModifierSummary(item: any): string[] {
    const labels: string[] = [];
    if (Array.isArray(item?.selectedModifiers)) {
      for (const m of item.selectedModifiers) {
        if (m?.name) labels.push(m.name);
      }
    }
    if (Array.isArray(item?.selectedComboComponents)) {
      for (const c of item.selectedComboComponents) {
        if (c?.name) labels.push(c.name);
      }
    }
    return labels;
  }

  /**
   * Optimizes rendering by tracking items in ngFor by ID.
   */
  trackByItemId(index: number, item: any): any {
    return item ? item.id : index;
  }

  private checkCartDifferences(oldCart: CartStateModel | null, newCart: CartStateModel | null): void {
    if (!newCart || !newCart.items) return;

    for (const newItem of newCart.items) {
      const oldItem = oldCart?.items?.find(i => i.id === newItem.id);
      
      let qtyAdded = 0;
      if (!oldItem) {
        qtyAdded = newItem.quantity;
      } else if (newItem.quantity > oldItem.quantity) {
        qtyAdded = newItem.quantity - oldItem.quantity;
      }

      if (qtyAdded > 0) {
        this.triggerItemAddedAnimation(newItem, qtyAdded);
      }
    }
  }

  private triggerItemAddedAnimation(item: any, qty: number): void {
    const animId = Math.random().toString(36).substring(2, 9);
    const now = Date.now();

    // Calculate dynamic duration based on item price (items <= 1 SAR run at 7.5s, items >= 50 SAR run at 2.8s)
    const price = item.price * qty;
    let durationMs = 2800;
    if (price < 50) {
      const minPrice = 1;
      const maxPrice = 50;
      const minDuration = 7500;
      const maxDuration = 2800;
      
      const clampedPrice = Math.max(minPrice, price);
      const ratio = (clampedPrice - minPrice) / (maxPrice - minPrice);
      durationMs = minDuration - (ratio * (minDuration - maxDuration));
    }
    durationMs = Math.round(durationMs);
    const popDurationMs = Math.round(durationMs * 0.9);
    this.beltDurationMs = Math.round(durationMs * 0.428);

    // Calculate if we need to stagger this animation to prevent overlaps
    let delayMs = 0;
    const minStaggerGap = 900; // minimum 900ms visual gap between items

    if (this.lastTriggerTime > 0) {
      const timeSinceLast = now - this.lastTriggerTime;
      if (timeSinceLast < minStaggerGap) {
        delayMs = minStaggerGap - timeSinceLast;
      }
    }

    // Update lastTriggerTime to be the logical start time of this package
    this.lastTriggerTime = now + delayMs;

    // 1. Roll the conveyor belt (keeps rolling until the delayed animation finishes)
    this.isBeltMoving = true;
    if (this.beltTimeout) {
      clearTimeout(this.beltTimeout);
    }
    this.beltTimeout = setTimeout(() => {
      this.isBeltMoving = false;
    }, durationMs + delayMs);

    // 2. Add package animation
    this.activePackageAnimations.push({
      id: animId,
      name: item.name,
      price: item.price,
      quantity: qty,
      delayMs: delayMs,
      durationMs: durationMs
    });

    // 3. Add price floating popup
    const addedTotal = item.price * qty;
    const formattedPrice = `SAR ${addedTotal.toFixed(2)}`;
    this.activePricePops.push({
      id: animId,
      formattedPrice: formattedPrice,
      delayMs: delayMs,
      durationMs: popDurationMs
    });

    // 4. Automatically garbage collect elements after their timeline ends (durationMs + delayMs)
    setTimeout(() => {
      this.activePackageAnimations = this.activePackageAnimations.filter(p => p.id !== animId);
      this.activePricePops = this.activePricePops.filter(p => p.id !== animId);
    }, durationMs + delayMs);
  }
}
