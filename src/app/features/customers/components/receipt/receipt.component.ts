import { Component, Input, ElementRef, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { PosTransactionItem } from '../customer-history/customer-history.component';
import { PrintPayload, PrintResult } from '../../../../core/services/receipt-printer.service';

@Component({
  selector: 'app-receipt',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './receipt.component.html',
})
export class ReceiptComponent {
  @Input() transaction: PosTransactionItem | null = null;
  @Input() customerName?: string | null = null;

  @ViewChild('receiptContainer', { static: false }) receiptContainer?: ElementRef<HTMLElement>;

  constructor(private readonly http: HttpClient) {}

  print(): void {
    if (!this.transaction) return;

    const receiptElem = this.receiptContainer?.nativeElement;
    const receiptContent = receiptElem ? receiptElem.innerHTML : '';

    const printWindow = window.open('', '_blank', 'width=900,height=1000');
    if (!printWindow) {
      alert('Please allow popups to print the receipt.');
      return;
    }

    const title = this.transaction.transaction_number
      ? `Receipt - ${this.transaction.transaction_number}`
      : 'POS Receipt';

    printWindow.document.open();
    printWindow.document.write(`
      <!DOCTYPE html>
      <html lang="en">
        <head>
          <meta charset="utf-8">
          <title>${title}</title>
          <style>
            @page {
              size: A4;
              margin: 15mm;
            }
            * {
              box-sizing: border-box;
              margin: 0;
              padding: 0;
            }
            body {
              width: 100%;
              margin: 0 auto;
              padding: 0;
              font-family: Arial, sans-serif;
              font-size: 13px;
              line-height: 1.45;
              color: #000;
              background: #fff;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            .a4-wrapper {
              width: 100%;
              max-width: 180mm;
              margin: 0 auto;
            }
            @media screen {
              body {
                background: #fff;
              }
              .a4-wrapper {
                background: #fff;
                padding: 10mm;
              }
            }
          </style>
        </head>
        <body>
          <div class="a4-wrapper">
            ${receiptContent}
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();

    printWindow.onload = () => {
      printWindow.focus();
      printWindow.onafterprint = () => {
        printWindow.close();
      };
      printWindow.print();
    };
  }

  async printThermal(): Promise<PrintResult> {
    if (!this.transaction) return 'cancel';

    const orgId = this.getOrganizationId();

    const items = (this.transaction.lines || []).map((line) => ({
      product_id: Number(line.product_id),
      product_name: String(line.product_name || `Product #${line.product_id}`),
      sku: String(line.product_sku || ''),
      quantity: Number(line.quantity ?? 1),
      unit_price: Number(line.unit_price ?? 0),
      discount_amount: Number(line.discount_amount ?? 0),
      line_total: Number(line.line_total ?? 0),
      returned_quantity: Number(line.returned_quantity ?? 0),
    }));

    const payload: PrintPayload = {
      org_id: orgId,
      printer: {
        mode: 'usb',
        printer_name: "POS-Receipt",
      },
      receipt: {
        transaction_number: this.transaction.transaction_number,
        transaction_date: this.transaction.transaction_date || this.transaction.created_at || '',
        customer_name: this.customerName || this.transaction.customer_name || 'Guest',
        store_name: this.transaction.store_name || `Store #${this.transaction.store_id}`,
        cashier_name: this.transaction.cashier_name || this.transaction.cashier_code || `Cashier #${this.transaction.cashier_id}`,
        cashier_code: this.transaction.cashier_code || '',
        terminal_name: this.transaction.pos_terminal_name || `Terminal #${this.transaction.pos_terminal_id}`,
        status: this.transaction.status,

        items,

        subtotal: Number(this.transaction.subtotal || 0),
        discount_amount: Number(this.transaction.discount_amount || 0),
        tax_amount: Number(this.transaction.tax_amount || 0),
        total_amount: Number(this.transaction.total_amount || 0),
        amount_paid: Number(this.transaction.amount_paid || 0),
        change_given: Number(this.transaction.change_given || 0),

        metadata: this.transaction.metadata || {},
      },
    };

    const url = 'http://localhost:8080/api/print/receipt';
    try {
      console.log('🖨️ Sending direct print payload to thermal printer:', payload);
      await firstValueFrom(this.http.post(url, payload));
      return 'success';
    } catch (err: any) {
      console.warn('⚠️ Direct thermal print request failed:', err);
      return 'cancel';
    }
  }

  private getOrganizationId(): number {
    try {
      const storeDataStr = localStorage.getItem('store_data');
      if (storeDataStr) {
        const storeData = JSON.parse(storeDataStr);
        if (storeData?.organization_id || storeData?.org_id) {
          return Number(storeData.organization_id || storeData.org_id);
        }
      }
      const decodedStr = localStorage.getItem('decoded');
      if (decodedStr) {
        const decoded = JSON.parse(decodedStr);
        if (decoded?.organization_id || decoded?.org_id) {
          return Number(decoded.organization_id || decoded.org_id);
        }
      }
    } catch (e) {
      console.warn('ReceiptComponent: Error extracting organization_id from localStorage', e);
    }
    return 1;
  }
}

