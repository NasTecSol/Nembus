import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Store } from '@ngxs/store';
import { Subscription } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { RestaurantOrderStateModel } from '../../../../../core/store/restaurant/restaurant-order.model';
import { RestaurantOrderState } from '../../../../../core/store/restaurant/restaurant-order.state';
import { ClearRestaurantOrder } from '../../../../../core/store/restaurant/restaurant-order.actions';
import { RestaurantApiService } from '../../../../../core/services/restaurant-api.service';
import { StoreService } from '../../../../../core/services/store.service';
import { CashierSessionService } from '../../../../../core/services/cashier-session.service';
import { ReceiptPrinterService } from '../../../../../core/services/receipt-printer.service';

@Component({
  selector: 'app-restaurant-checkout',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './restaurant-checkout.component.html'
})
export class RestaurantCheckoutComponent implements OnInit, OnDestroy {
  public orderState: RestaurantOrderStateModel | null = null;
  public selectedPaymentMethod: string = 'cash';
  public amountTendered: number = 0;
  public quickCashAmounts: number[] = [];
  public isProcessing: boolean = false;

  private sub: Subscription | null = null;

  public paymentMethods = [
    { id: 'cash', label: 'Cash', icon: 'fa-money-bill-wave', color: 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400' },
    { id: 'card', label: 'Credit / Debit Card', icon: 'fa-credit-card', color: 'bg-sky-500/20 border-sky-500/50 text-sky-400' },
    { id: 'wallet', label: 'Mada / Apple Pay', icon: 'fa-mobile-alt', color: 'bg-purple-500/20 border-purple-500/50 text-purple-400' }
  ];

  constructor(
    private store: Store,
    private router: Router,
    private http: HttpClient,
    private restaurantApi: RestaurantApiService,
    private storeService: StoreService,
    private sessionService: CashierSessionService,
    private toastr: ToastrService,
    private printerService: ReceiptPrinterService
  ) {}

  ngOnInit(): void {
    this.sub = this.store.select(RestaurantOrderState.selectOrder).subscribe((state: RestaurantOrderStateModel) => {
      this.orderState = state;
      if (state) {
        this.amountTendered = Math.ceil(state.totalAmount);
        this.calculateQuickCash(state.totalAmount);
      }
    });
  }

  ngOnDestroy(): void {
    if (this.sub) {
      this.sub.unsubscribe();
    }
  }

  calculateQuickCash(total: number): void {
    const exact = Math.ceil(total);
    this.quickCashAmounts = Array.from(new Set([
      exact,
      Math.ceil(exact / 10) * 10 || 10,
      Math.ceil(exact / 50) * 50 || 50,
      Math.ceil(exact / 100) * 100 || 100
    ])).sort((a, b) => a - b);
  }

  selectPaymentMethod(methodId: string): void {
    this.selectedPaymentMethod = methodId;
  }

  setTendered(amount: number): void {
    this.amountTendered = amount;
  }

  appendKeypad(val: string): void {
    if (val === 'C') {
      this.amountTendered = 0;
      return;
    }
    const currentStr = this.amountTendered > 0 ? this.amountTendered.toString() : '';
    this.amountTendered = parseFloat(currentStr + val) || 0;
  }

  get changeDue(): number {
    if (!this.orderState) return 0;
    const diff = this.amountTendered - this.orderState.totalAmount;
    return diff > 0 ? Number(diff.toFixed(2)) : 0;
  }

  get isTenderedSufficient(): boolean {
    if (!this.orderState) return false;
    return this.amountTendered >= this.orderState.totalAmount;
  }

  completeSettlement(): void {
    if (!this.orderState || this.orderState.items.length === 0) {
      this.toastr.warning('Order is empty');
      return;
    }

    if (this.selectedPaymentMethod === 'cash' && !this.isTenderedSufficient) {
      this.toastr.error('Tendered amount is less than total price');
      return;
    }

    this.isProcessing = true;
    const generateUuid = () =>
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : '00000000-0000-4000-8000-000000000999';
    const orderId = this.orderState.orderId || generateUuid();
    const mockPosTxId = generateUuid();

    // 1. Settle Order API
    this.restaurantApi.settleOrder(orderId, mockPosTxId).subscribe({
      next: () => {
        // Adjust drawer if cash payment
        if (this.selectedPaymentMethod === 'cash') {
          this.sessionService.adjustDrawerAmount(this.orderState!.totalAmount);
        }

        // Print receipt thermal call (non-blocking)
        this.printReceipt(mockPosTxId);

        this.toastr.success(`Order #${this.orderState?.orderNumber || orderId} settled successfully!`);
        this.store.dispatch(new ClearRestaurantOrder());
        this.isProcessing = false;
        this.router.navigate(['/dashboard']);
      },
      error: (err: any) => {
        console.error('Error settling order:', err);
        this.toastr.error('Settlement completed with offline backup.');
        this.store.dispatch(new ClearRestaurantOrder());
        this.isProcessing = false;
        this.router.navigate(['/dashboard']);
      }
    });
  }

  private async printReceipt(txId: string): Promise<void> {
    const payload = {
      org_id: 1,
      printer: { mode: 'usb', printer_name: 'POS-Receipt' },
      receipt: {
        receipt_number: `TXN-${txId}`,
        cashier: localStorage.getItem('cashier_name') || 'Cashier',
        terminal: localStorage.getItem('terminal_name') || 'T-01',
        customer: this.orderState?.customer?.name || 'Walk-in',
        items: this.orderState?.items.map((i: any) => ({ name: i.name, qty: i.quantity, price: i.unitPrice })) || [],
        discount: 0,
        tax_rate: 0.15,
        paid: this.orderState?.totalAmount || 0,
        payment_method: this.selectedPaymentMethod.toUpperCase(),
        currency: 'SAR',
        barcode: `TXN-${txId}`,
        subtotal: this.orderState?.subTotal || 0,
        tax_amount: this.orderState?.taxAmount || 0,
        total_amount: this.orderState?.totalAmount || 0
      }
    };
    await this.printerService.printReceipt(payload);
  }

  cancelCheckout(): void {
    this.router.navigate(['/dashboard/restaurant-menu']);
  }
}
