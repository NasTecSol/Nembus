import { Injectable } from '@angular/core';
import * as QRCode from 'qrcode';
import { CartStateModel } from '../store/cart/cart.model';

@Injectable({
  providedIn: 'root'
})
export class OrderQrService {

  /**
   * Builds the receipt URL and generates a QR code data-URL for it.
   *
   * The URL encodes a compact order payload as base64 JSON in the `d` query param:
   *   /order-receipt?d=<base64>
   *
   * Returns null if QR generation fails.
   */
  async generateOrderQr(
    cart: CartStateModel,
    extra: { paymentMethod?: string; currency?: string; storeName?: string } = {}
  ): Promise<string | null> {
    try {
      const payload = {
        orderId: cart.orderId ?? null,
        storeName: extra.storeName ?? '',
        customerName: cart.customer?.name ?? null,
        orderType: cart.orderType ?? null,
        tableName: cart.tableName ?? null,
        items: (cart.items ?? []).map(i => ({
          name: i.name,
          quantity: i.quantity,
          price: i.price
        })),
        subTotal: cart.subTotal,
        taxAmount: cart.taxAmount,
        discountAmount: cart.discountAmount ?? null,
        serviceCharge: cart.serviceCharge ?? null,
        totalAmount: cart.totalAmount,
        paymentMethod: extra.paymentMethod ?? null,
        currency: extra.currency ?? 'SAR',
        completedAt: new Date().toISOString()
      };

      const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
      let binary = '';
      jsonBytes.forEach((b) => {
        binary += String.fromCharCode(b);
      });
      const encoded = encodeURIComponent(btoa(binary));
      // Always use the production public URL so the QR is scannable from any device (phone, tablet).
      // Points to the standalone order-receipt.html (a plain static file, no Angular routing needed).
      // This avoids the Angular router's catch-all redirect to auth/login for unauthenticated users.
      const receiptUrl = `https://nembus.nashrms.com/order-receipt.html?d=${encoded}`;

      const dataUrl = await QRCode.toDataURL(receiptUrl, {
        width: 300,
        margin: 2,
        color: {
          dark: '#0f172a',   // slate-900
          light: '#f8fafc'   // slate-50
        },
        errorCorrectionLevel: 'M'
      });

      return dataUrl;
    } catch (err) {
      console.error('OrderQrService: Failed to generate QR code', err);
      return null;
    }
  }
}
