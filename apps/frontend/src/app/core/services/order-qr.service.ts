import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import * as QRCode from 'qrcode';
import { CartStateModel } from '../store/cart/cart.model';
import { environment } from '../../../environments/environment';

export interface OrderQrResult {
  dataUrl: string | null;
  mode: 'order_tracker' | 'receipt';
  url?: string;
}

export interface StorePriceCheckQrResponse {
  token: string;
  store_id: number;
  store_name: string;
  currency: string;
  url: string;
  created_at?: string;
}

@Injectable({
  providedIn: 'root'
})
export class OrderQrService {
  constructor(private http: HttpClient) {}

  /**
   * Renders any URL as a high-contrast QR code data URL.
   */
  async renderQrDataUrl(url: string, width = 300): Promise<string | null> {
    try {
      return await QRCode.toDataURL(url, {
        width,
        margin: 2,
        color: {
          dark: '#0f172a',
          light: '#f8fafc'
        },
        errorCorrectionLevel: 'M'
      });
    } catch (err) {
      console.error('OrderQrService: Failed to render QR data URL', err);
      return null;
    }
  }

  /**
   * Issues an opaque App Clip order-tracking token from cloud-server (/clip/o/<token>)
   * so customers can scan the CFD QR with their iPhone camera (App Clip + Live Activity)
   * or any phone browser (live web tracker fallback).
   *
   * Falls back seamlessly to the offline static receipt QR if the network/cloud is unavailable.
   */
  async generateOrderTrackingQr(
    cart: CartStateModel,
    extra: {
      paymentMethod?: string;
      currency?: string;
      storeName?: string;
      storeId?: number;
      orderNumber?: string;
      etaMinutes?: number;
    } = {}
  ): Promise<OrderQrResult> {
    const orderId = cart.orderId ? String(cart.orderId) : '';
    const orderNumber = extra.orderNumber || (orderId ? orderId.slice(0, 8).toUpperCase() : '');
    // Order tracking tokens are created by cloud-server, not by the local POS API.
    // POS builds use baseUrl for their local engine, so send this one request to
    // cloudBaseUrl instead. Cloud builds continue using their normal baseUrl.
    const runtimeOrigin = (typeof window !== 'undefined' && window.location?.origin) ? window.location.origin : '';
    const configuredCloudBase = (environment.cloudBaseUrl || environment.baseUrl || '').replace(/\/$/, '');
    const isLocalDevHost = typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(window.location.host);
    const trackingApiBaseUrl = environment.appMode === 'cloud'
      ? (environment.baseUrl || runtimeOrigin)
      : (configuredCloudBase || (!isLocalDevHost ? runtimeOrigin : ''));

    if (orderId || orderNumber) {
      try {
        const res = await firstValueFrom(
          this.http
            .post<{ token: string; url: string }>(
              `${trackingApiBaseUrl}/api/clip/order-token`,
              {
                order_id: orderId,
                order_number: orderNumber,
                store_id: extra.storeId ?? 0,
                shop_name: extra.storeName ?? '',
                currency: extra.currency ?? 'SAR',
                eta_minutes: extra.etaMinutes ?? 10,
                total_amount: cart.totalAmount ?? 0,
                items: (cart.items ?? []).map((i) => ({
                  name: i.name,
                  quantity: i.quantity,
                  price: i.price
                }))
              }
            )
            .pipe(timeout(2500))
        );

        if (res?.url) {
          const dataUrl = await this.renderQrDataUrl(res.url);
          if (dataUrl) {
            return { dataUrl, mode: 'order_tracker', url: res.url };
          }
        }
      } catch (err) {
        console.warn('OrderQrService: Order tracking token unavailable, falling back to static receipt QR:', err);
      }
    }

    const fallbackDataUrl = await this.generateOrderQr(cart, extra);
    return { dataUrl: fallbackDataUrl, mode: 'receipt' };
  }

  /**
   * Fetches or creates a store's persistent aisle Price Check QR (/clip/p/<storeToken>).
   */
  getStorePriceCheckQr(storeId: number) {
    return this.http.get<StorePriceCheckQrResponse>(
      `${environment.baseUrl}/api/stores/${storeId}/price-check-qr`
    );
  }

  /**
   * Revokes the store's previous Price Check QR token and generates a fresh one.
   */
  regenerateStorePriceCheckQr(storeId: number) {
    return this.http.post<StorePriceCheckQrResponse>(
      `${environment.baseUrl}/api/stores/${storeId}/price-check-qr/regenerate`,
      {}
    );
  }

  /**
   * Builds the static offline receipt URL and generates a QR code data-URL for it.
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
      const runtimeOrigin = (typeof window !== 'undefined' && window.location?.origin) ? window.location.origin : '';
      const configuredCloudBase = (environment.cloudBaseUrl || environment.baseUrl || '').replace(/\/$/, '');
      const isLocalDevHost = typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(window.location.host);
      const receiptBase = configuredCloudBase || (!isLocalDevHost ? runtimeOrigin : '');
      const receiptUrl = `${receiptBase}/order-receipt.html?d=${encoded}`;

      return await this.renderQrDataUrl(receiptUrl);
    } catch (err) {
      console.error('OrderQrService: Failed to generate QR code', err);
      return null;
    }
  }
}
