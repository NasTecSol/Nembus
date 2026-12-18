import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Store } from '@ngxs/store';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ToastrService } from 'ngx-toastr';
import { PosTransactionService, PosTransaction, PosTransactionLine } from '../../../../../core/services/pos-transaction.service';
import { CashierSessionService } from '../../../../../core/services/cashier-session.service';
import { ReceiptPrinterService } from '../../../../../core/services/receipt-printer.service';
import { parseUtcDate } from '../../../../../core/utils/date-time.utils';
import { CartState } from '../../../../../core/store/cart/cart.state';
import { SupervisorAuthModalComponent } from '../../../../../shared/supervisor-auth-modal/supervisor-auth-modal.component';
import { ApiEntityId, coerceEntityId, sameEntityId } from '../../../../../core/utils/api-ids';

export type ReturnCondition = 'good' | 'damaged' | 'defective' | 'opened';

export interface ConditionOption {
  value: ReturnCondition;
  labelKey: string;
  label: string;
  default_return_to_stock: boolean;
  effect: string;
}

export interface ReturnItemModel {
  line_id: ApiEntityId;
  product_id: number;
  product_variant_id?: number | null;
  product_name: string;
  product_sku: string;
  unit_price: number;
  original_quantity: number;
  remaining_quantity?: number;
  already_returned?: boolean;
  returned_quantity?: number;
  return_quantity: number;
  selected: boolean;
  condition: ReturnCondition;
  reason: string;
  restock: boolean;
}

export interface ReturnProcessedResult {
  returnReference: string;
  returnedAt: string;
  refundMethod: string;
  refundSubtotal: number;
  refundTax: number;
  totalRefund: number;
  items: ReturnItemModel[];
  notes: string;
  updatedStatus: 'refunded' | 'partially_refunded';
}

@Component({
  selector: 'app-return-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, SupervisorAuthModalComponent],
  templateUrl: './return-modal.component.html'
})
export class ReturnModalComponent implements OnChanges {
  @Input() isVisible: boolean = false;
  @Input() transaction: PosTransaction | null = null;

  @Output() closed = new EventEmitter<void>();
  @Output() returnProcessed = new EventEmitter<{ transaction: PosTransaction; returnResult: ReturnProcessedResult }>();
  @Output() exchangeInCart = new EventEmitter<{ transaction: PosTransaction; returnItems: ReturnItemModel[] }>();

  public items: ReturnItemModel[] = [];
  public selectedRefundMethod: 'cash' | 'card' | 'store_credit' | 'exchange' = 'cash';
  public returnNotes: string = '';
  public isProcessing: boolean = false;
  public isPrintingReceipt: boolean = false;
  public showSupervisorModal: boolean = false;

  // Step flow: 'select' -> 'receipt'
  public currentStep: 'select' | 'receipt' = 'select';
  public completedResult: ReturnProcessedResult | null = null;

  public readonly conditionOptions: ConditionOption[] = [
    {
      value: 'good',
      labelKey: 'POS.BILLS.CONDITION_GOOD',
      label: 'Good / Resellable',
      default_return_to_stock: true,
      effect: 'Restocks inventory_stock'
    },
    {
      value: 'damaged',
      labelKey: 'POS.BILLS.CONDITION_DAMAGED',
      label: 'Damaged',
      default_return_to_stock: false,
      effect: 'Logs unit cost write-off to waste_logs'
    },
    {
      value: 'defective',
      labelKey: 'POS.BILLS.CONDITION_DEFECTIVE',
      label: 'Defective',
      default_return_to_stock: false,
      effect: 'Logs unit cost write-off to waste_logs'
    },
    {
      value: 'opened',
      labelKey: 'POS.BILLS.CONDITION_OPENED',
      label: 'Opened Package',
      default_return_to_stock: false,
      effect: 'Logs unit cost write-off to waste_logs'
    }
  ];

  public readonly returnReasons = [
    { key: 'POS.BILLS.REASON_CUSTOMER_MIND', label: 'Customer Changed Mind' },
    { key: 'POS.BILLS.REASON_DEFECTIVE', label: 'Defective / Damaged' },
    { key: 'POS.BILLS.REASON_WRONG_ITEM', label: 'Wrong Item / Size' },
    { key: 'POS.BILLS.REASON_EXPIRED', label: 'Expired Product' },
    { key: 'POS.BILLS.REASON_QUALITY', label: 'Quality Unsatisfactory' },
    { key: 'POS.BILLS.REASON_OTHER', label: 'Other Reason' }
  ];

  constructor(
    private toasty: ToastrService,
    private translate: TranslateService,
    private printerService: ReceiptPrinterService,
    private posTransactionService: PosTransactionService,
    private cashierSessionService: CashierSessionService,
    private store: Store
  ) {}

  get hasActiveCart(): boolean {
    const activeCart = this.store.selectSnapshot(CartState.selectCart);
    return !!(activeCart?.items && activeCart.items.length > 0);
  }

  get activeExchangeBill(): string | null {
    const activeCart = this.store.selectSnapshot(CartState.selectCart);
    const item = activeCart?.items?.find((i: any) => i.isReturn && i.originalBillNumber);
    return item?.originalBillNumber || null;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['isVisible'] && this.isVisible && this.transaction) {
      this.initReturnItems();
      this.currentStep = 'select';
      this.completedResult = null;
      this.returnNotes = '';
      this.selectedRefundMethod = 'cash';
      this.isProcessing = false;
      this.showSupervisorModal = false;
      sessionStorage.removeItem('supervisor_authorization_token');
    }
  }

  getAlreadyReturnedQty(line: PosTransactionLine): number {
    const apiReturned = typeof line.returned_quantity === 'number'
      ? line.returned_quantity
      : parseFloat((line.returned_quantity as any) || 0);

    let localReturned = 0;
    if (this.transaction) {
      try {
        const raw = localStorage.getItem(`txn_returns_${this.transaction.id}`);
        if (raw) {
          const records: ReturnProcessedResult[] = JSON.parse(raw);
          records.forEach(r => {
            (r.items || []).forEach(it => {
              if (
                (line.line_id && sameEntityId(it.line_id, line.line_id)) ||
                (line.id && sameEntityId(it.line_id, line.id)) ||
                it.product_id === line.product_id
              ) {
                localReturned += (it.return_quantity || 0);
              }
            });
          });
        }
      } catch {
        localReturned = 0;
      }
    }
    return Math.max(apiReturned, localReturned);
  }

  private initReturnItems(): void {
    if (!this.transaction || !this.transaction.lines) {
      this.items = [];
      return;
    }

    const defaultReason = this.returnReasons[0].key;
    this.items = this.transaction.lines.map((line: PosTransactionLine) => {
      const originalQty = parseFloat((line.quantity as any) || 1);
      const alreadyReturned = this.getAlreadyReturnedQty(line);
      const remainingQty = Math.max(0, originalQty - alreadyReturned);
      const isFullyReturned = remainingQty <= 0;
      const unitPrice = parseFloat((line.unit_price ?? (line as any).price ?? ((line.line_total && originalQty) ? (line.line_total / originalQty) : 0)) as any) || 0;

      return {
        line_id: coerceEntityId(line.line_id ?? line.id, 0)!,
        product_id: line.product_id,
        product_variant_id: line.product_variant_id || null,
        product_name: line.product_name,
        product_sku: line.product_sku || '',
        unit_price: unitPrice,
        original_quantity: originalQty,
        remaining_quantity: remainingQty,
        already_returned: isFullyReturned,
        returned_quantity: alreadyReturned,
        return_quantity: remainingQty,
        selected: !isFullyReturned,
        condition: 'good' as ReturnCondition,
        reason: defaultReason,
        restock: true
      };
    });
  }

  onConditionChange(item: ReturnItemModel): void {
    const opt = this.conditionOptions.find(c => c.value === item.condition);
    if (opt) {
      item.restock = opt.default_return_to_stock;
    }
  }

  get allSelected(): boolean {
    const returnable = this.items.filter(item => !item.already_returned);
    return returnable.length > 0 && returnable.every(item => item.selected);
  }

  get selectedItems(): ReturnItemModel[] {
    return this.items.filter(item => !item.already_returned && item.selected && Number(item.return_quantity) > 0);
  }

  get selectedCount(): number {
    return this.selectedItems.length;
  }

  get refundSubtotal(): number {
    const sum = this.selectedItems.reduce(
      (acc, item) => acc + (Number(item.unit_price || 0) * Number(item.return_quantity || 0)),
      0
    );
    return Number(sum.toFixed(2));
  }

  get refundTax(): number {
    const txnSub = parseFloat((this.transaction?.subtotal as any) || 0);
    const txnTax = parseFloat((this.transaction?.tax_amount as any) || 0);
    const taxRate = txnSub > 0 ? (txnTax / txnSub) : 0.15;
    return Number((this.refundSubtotal * taxRate).toFixed(2));
  }

  get totalRefund(): number {
    return Number((this.refundSubtotal + this.refundTax).toFixed(2));
  }

  getLineRefundTotal(item: ReturnItemModel): number {
    if (!item.selected || Number(item.return_quantity) <= 0) return 0;
    const sub = Number(item.unit_price || 0) * Number(item.return_quantity || 0);
    const txnSub = parseFloat((this.transaction?.subtotal as any) || 0);
    const txnTax = parseFloat((this.transaction?.tax_amount as any) || 0);
    const taxRate = txnSub > 0 ? (txnTax / txnSub) : 0.15;
    return Number((sub + (sub * taxRate)).toFixed(2));
  }

  toggleSelectAll(): void {
    const targetState = !this.allSelected;
    this.items.forEach(item => {
      if (!item.already_returned) {
        item.selected = targetState;
      }
    });
  }

  onItemToggle(item: ReturnItemModel): void {
    if (item.already_returned) return;
    item.selected = !item.selected;
    if (item.selected && item.return_quantity <= 0) {
      item.return_quantity = item.remaining_quantity || 1;
    }
  }

  incrementQty(item: ReturnItemModel, event?: MouseEvent): void {
    if (event) event.stopPropagation();
    if (item.already_returned) return;
    const maxQty = item.remaining_quantity !== undefined ? item.remaining_quantity : item.original_quantity;
    if (item.return_quantity < maxQty) {
      item.return_quantity++;
      item.selected = true;
    }
  }

  decrementQty(item: ReturnItemModel, event?: MouseEvent): void {
    if (event) event.stopPropagation();
    if (item.already_returned) return;
    if (item.return_quantity > 1) {
      item.return_quantity--;
    } else {
      item.selected = false;
    }
  }

  onQtyInput(item: ReturnItemModel, val: any): void {
    if (item.already_returned) return;
    const maxQty = item.remaining_quantity !== undefined ? item.remaining_quantity : item.original_quantity;
    let parsed = parseInt(val, 10);
    if (isNaN(parsed) || parsed < 0) parsed = 0;
    if (parsed > maxQty) parsed = maxQty;

    item.return_quantity = parsed;
    item.selected = parsed > 0;
  }

  formatAmount(amount: any): string {
    const num = parseFloat(amount ?? 0) || 0;
    const isAr = this.translate.currentLang === 'ar';
    const currency = isAr ? 'ر.س' : 'SAR';
    return `${num.toFixed(2)} ${currency}`;
  }

  formatDate(dateStr?: string): string {
    if (!dateStr) return '';
    const d = parseUtcDate(dateStr);
    if (!d) return dateStr || 'N/A';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  closeModal(): void {
    this.closed.emit();
  }

  async processRefund(authToken?: string): Promise<void> {
    if (!this.transaction) return;
    if (this.selectedItems.length === 0) {
      this.toasty.warning(this.translate.instant('POS.BILLS.NO_ITEMS_SELECTED'));
      return;
    }

    // Require supervisor authorization: first open supervisor overlay, only if authorized proceed with refund call
    if (!authToken) {
      console.log('🔒 Requesting supervisor authorization for refund...');
      this.showSupervisorModal = true;
      return;
    }

    this.isProcessing = true;

    const storeId = parseInt(localStorage.getItem('store_id') || this.transaction.store_id?.toString() || '1', 10);
    const activeSession = this.cashierSessionService.getActiveSession();
    const sessionId = activeSession?.id || parseInt(localStorage.getItem('cashier_session_id') || this.transaction.cashier_session_id?.toString() || '1', 10);
    const cashierId = this.cashierSessionService.getCashierId() || this.transaction.cashier_id || 1;
    const customerId = this.transaction.customer_id || null;

    const returnReason = this.returnNotes.trim() ||
      (this.selectedItems.map(i => `${i.product_name}: ${i.condition}`).join(', ') || 'Customer Return');

    const payload = {
      store_id: storeId,
      cashier_id: cashierId,
      session_id: sessionId,
      original_transaction_id: this.transaction.id,
      customer_id: customerId,
      return_reason: returnReason,
      subtotal: this.refundSubtotal.toFixed(2),
      tax_amount: this.refundTax.toFixed(2),
      total_refund_amount: this.totalRefund.toFixed(2),
      refund_method: this.selectedRefundMethod,
      authorization_token: authToken,
      x_authorization_token: authToken,
      lines: this.selectedItems.map(item => {
        const lineSub = Number(item.unit_price || 0) * Number(item.return_quantity || 0);
        const txnSub = parseFloat((this.transaction?.subtotal as any) || 0);
        const txnTax = parseFloat((this.transaction?.tax_amount as any) || 0);
        const taxRate = txnSub > 0 ? (txnTax / txnSub) : 0.15;
        const lineTax = lineSub * taxRate;
        const lineTotal = lineSub + lineTax;
        return {
          product_id: item.product_id,
          product_variant_id: item.product_variant_id || null,
          original_line_id: item.line_id,
          quantity: Number(item.return_quantity || 0).toFixed(3),
          unit_price: Number(item.unit_price || 0).toFixed(6),
          refund_amount: Number(lineTotal.toFixed(2)).toFixed(2),
          // Keep the API flag aligned with the selected disposition: only
          // good items are eligible for sellable stock.
          return_to_stock: item.condition === 'good' && item.restock,
          condition: item.condition
        };
      })
    };

    try {
      // Execute real-time API request to POST /api/pos/returns
      const response = await this.posTransactionService.returnTransaction(payload, authToken);
      const resData = response?.data || response;

      const randomSuffix = Math.floor(1000 + Math.random() * 9000);
      const returnRef = resData?.return_number || `RET-${this.transaction.transaction_number || 'TXN'}-${randomSuffix}`;
      const nowIso = resData?.return_date || resData?.returned_at || resData?.created_at || new Date().toISOString();
      const backendRefundTotal = parseFloat(resData?.total_refund_amount || resData?.refund_amount);
      const finalRefundTotal = !isNaN(backendRefundTotal) && backendRefundTotal > 0 ? backendRefundTotal : this.totalRefund;

      const isFullReturn = this.transaction.lines.every(line => {
        const already = this.getAlreadyReturnedQty(line);
        const thisReturnItem = this.selectedItems.find(it => (line.id && sameEntityId(it.line_id, line.id)) || it.product_id === line.product_id);
        const nowReturned = thisReturnItem ? thisReturnItem.return_quantity : 0;
        return (already + nowReturned) >= (line.quantity || 1);
      });
      const updatedStatus: 'refunded' | 'partially_refunded' = isFullReturn ? 'refunded' : 'partially_refunded';

      const result: ReturnProcessedResult = {
        returnReference: returnRef,
        returnedAt: nowIso,
        refundMethod: this.selectedRefundMethod,
        refundSubtotal: this.refundSubtotal,
        refundTax: this.refundTax,
        totalRefund: finalRefundTotal,
        items: [...this.selectedItems],
        notes: this.returnNotes.trim(),
        updatedStatus
      };

      // Persist return record in localStorage for transaction sync
      const storageKey = `txn_returns_${this.transaction.id}`;
      try {
        const existing = JSON.parse(localStorage.getItem(storageKey) || '[]');
        existing.push(result);
        localStorage.setItem(storageKey, JSON.stringify(existing));
      } catch (e) {
        console.warn('Could not store return record in localStorage:', e);
      }

      this.completedResult = result;
      this.currentStep = 'receipt';
      this.toasty.success(this.translate.instant('POS.BILLS.RETURN_SUCCESS'));
    } catch (err: any) {
      console.error('❌ Failed to process return:', err);

      const isSupervisorAuthRequired = err?.status === 403 ||
        (err?.error?.error && String(err.error.error).toLowerCase().includes('supervisor authorization')) ||
        (err?.message && String(err.message).toLowerCase().includes('supervisor authorization'));

      if (isSupervisorAuthRequired) {
        console.warn('🔒 Supervisor authorization token rejected or expired. Opening supervisor auth modal.');
        sessionStorage.removeItem('supervisor_authorization_token');
        this.showSupervisorModal = true;
        return;
      }

      const serverMsg = err?.error?.message || err?.error?.error || err?.message;
      this.toasty.error(serverMsg || 'Failed to process return. Please check your network connection.');
    } finally {
      this.isProcessing = false;
    }
  }

  onSupervisorAuthorized(authData: any): void {
    this.showSupervisorModal = false;
    const token = authData?.authorization_token || authData?.data?.authorization_token || sessionStorage.getItem('supervisor_authorization_token');
    if (token) {
      sessionStorage.setItem('supervisor_authorization_token', token);
      this.processRefund(token);
    } else {
      this.toasty.error('Supervisor authorization failed: No authorization token received.');
    }
  }

  onSupervisorClose(): void {
    this.showSupervisorModal = false;
    this.isProcessing = false;
  }

  finishRefund(): void {
    if (this.completedResult && this.transaction) {
      this.returnProcessed.emit({
        transaction: this.transaction,
        returnResult: this.completedResult
      });
    }
    this.closeModal();
  }

  sendToCart(): void {
    if (!this.transaction) return;
    if (this.selectedItems.length === 0) {
      this.toasty.warning(this.translate.instant('POS.BILLS.NO_ITEMS_SELECTED'));
      return;
    }

    if (this.hasActiveCart) {
      const existingBill = this.activeExchangeBill;
      if (existingBill) {
        this.toasty.warning(this.translate.instant('POS.BILLS.CART_EXCHANGE_EXISTS_WARNING', { bill: existingBill }));
      } else {
        this.toasty.warning(this.translate.instant('POS.BILLS.CART_ACTIVE_WARNING'));
      }
      return;
    }

    this.exchangeInCart.emit({
      transaction: this.transaction,
      returnItems: [...this.selectedItems]
    });
    this.closeModal();
  }

  async printReturnReceipt(): Promise<void> {
    if (!this.completedResult || !this.transaction || this.isPrintingReceipt) return;

    this.isPrintingReceipt = true;
    try {
      const decoded = (() => {
        try { return JSON.parse(localStorage.getItem('decoded') ?? '{}'); } catch { return {}; }
      })();
      const printerSettings = (() => {
        try { return JSON.parse(localStorage.getItem('printer_settings') ?? '{}'); } catch { return {}; }
      })();

      const cashierName = localStorage.getItem('cashier_name') || decoded?.name || 'Cashier';
      const terminalName = localStorage.getItem('terminal_name') || `#${this.transaction.pos_terminal_id}` || 'T-01';
      const customerName = this.transaction.customer_name || 'Walk-in Customer';

      const items = this.completedResult.items.map(item => ({
        name: `[RETURN] ${item.product_name}`,
        qty: item.return_quantity,
        price: -item.unit_price
      }));

      const payload = {
        org_id: parseInt(decoded?.organization_id ?? '1', 10),
        printer: {
          mode: printerSettings?.mode ?? 'usb',
          printer_name: printerSettings?.printer_name ?? 'POS-Receipt'
        },
        receipt: {
          type: 'return',
          receipt_number: this.completedResult.returnReference,
          store_id: Number(localStorage.getItem('store_id') || 0),
          original_receipt: this.transaction.transaction_number,
          cashier: cashierName,
          terminal: terminalName,
          customer: customerName,
          items,
          discount: 0,
          tax_rate: 0.15,
          paid: -this.completedResult.totalRefund,
          payment_method: `REFUND (${this.completedResult.refundMethod.toUpperCase()})`,
          currency: localStorage.getItem('currency_code') || 'SAR',
          barcode: this.completedResult.returnReference,
          subtotal: -this.completedResult.refundSubtotal,
          tax_amount: -this.completedResult.refundTax,
          total_amount: -this.completedResult.totalRefund
        }
      };

      await this.printerService.printReceipt(payload);
    } catch (err) {
      console.warn('⚠️ Return receipt print failed:', err);
    } finally {
      this.isPrintingReceipt = false;
    }
  }
}
