import { Injectable } from '@angular/core';
import * as QRCode from 'qrcode';
import { CartStateModel } from '../store/cart/cart.model';
import { RestaurantOrderStateModel } from '../store/restaurant/restaurant-order.model';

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
    extra: { paymentMethod?: string; currency?: string; storeName?: string; preparationTimeMinutes?: number | null } = {}
  ): Promise<string | null> {
    try {
      const receiptUrl = this.buildReceiptUrl(cart, extra);
      return await this.createQrDataUrl(receiptUrl);
    } catch (err) {
      console.error('OrderQrService: Failed to generate QR code', err);
      return null;
    }
  }

  async generateRestaurantOrderQr(
    order: RestaurantOrderStateModel,
    extra: { paymentMethod?: string; currency?: string; storeName?: string } = {}
  ): Promise<string | null> {
    const cart: CartStateModel = {
      items: (order.items || []).map(item => ({
        id: item.id,
        name: item.name,
        price: Number(item.unitPrice) || 0,
        quantity: Number(item.quantity) || 0,
        subtotal: Number(item.subtotal) || 0,
        selectedModifiers: item.selectedModifiers || [],
        selectedComboComponents: item.selectedComboComponents || [],
        preparationTimeMin: item.preparationTimeMin
      })),
      subTotal: Number(order.subTotal) || 0,
      taxAmount: Number(order.taxAmount) || 0,
      totalAmount: Number(order.totalAmount) || 0,
      totalQuantity: Number(order.totalQuantity) || 0,
      discount: Number(order.discountPercentage) || 0,
      discountAmount: Number((order.subTotal * (order.discountPercentage || 0) / 100).toFixed(2)),
      customer: order.customer,
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      orderType: order.orderType,
      tableId: order.tableId,
      tableName: order.tableName,
      kitchenSentAt: order.kitchenSentAt,
      orderedAt: order.orderedAt
    };
    const preparationTimeMinutes = Math.max(
      0,
      ...(order.items || []).map(item => Number(item.preparationTimeMin) || 0)
    ) || null;
    try {
      const receiptUrl = this.buildReceiptUrl(cart, { ...extra, preparationTimeMinutes });
      return await this.createQrDataUrl(receiptUrl);
    } catch (err) {
      console.error('OrderQrService: Failed to generate restaurant order QR code', err);
      return null;
    }
  }

  private buildReceiptUrl(
    cart: CartStateModel,
    extra: { paymentMethod?: string; currency?: string; storeName?: string; preparationTimeMinutes?: number | null }
  ): string {
    const preparationTimeMinutes = extra.preparationTimeMinutes ?? (Math.max(
      0,
      ...(cart.items ?? []).map(item => Number(item.preparationTimeMin) || 0)
    ) || null);
    const payload = {
      orderId: cart.orderId ?? null,
      orderNumber: cart.orderNumber ?? null,
      storeName: extra.storeName ?? '',
      customerName: cart.customer?.name ?? null,
      orderType: cart.orderType ?? null,
      tableName: cart.tableName ?? null,
      items: (cart.items ?? []).map(i => ({
        name: i.name,
        quantity: i.quantity,
        price: i.price,
        selectedModifiers: i.selectedModifiers || [],
        selectedComboComponents: i.selectedComboComponents || [],
        preparationTimeMin: i.preparationTimeMin
      })),
      subTotal: cart.subTotal,
      taxAmount: cart.taxAmount,
      discountAmount: cart.discountAmount ?? null,
      serviceCharge: cart.serviceCharge ?? null,
      totalAmount: cart.totalAmount,
      paymentMethod: extra.paymentMethod ?? null,
      preparationTimeMinutes,
      kitchenSentAt: cart.kitchenSentAt ?? cart.orderedAt ?? null,
      currency: extra.currency ?? 'SAR',
      completedAt: new Date().toISOString()
    };

    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    let binary = '';
    bytes.forEach(byte => binary += String.fromCharCode(byte));
    const encoded = btoa(binary);
    // Public receipt URL so QR codes can be scanned from any device.
    return `https://nembus.nashrms.com/order-receipt.html?d=${encodeURIComponent(encoded)}`;
  }

  private createQrDataUrl(receiptUrl: string): Promise<string> {
    return QRCode.toDataURL(receiptUrl, {
      width: 300,
      margin: 2,
      color: { dark: '#0f172a', light: '#f8fafc' },
      errorCorrectionLevel: 'M'
    });
  }
}
