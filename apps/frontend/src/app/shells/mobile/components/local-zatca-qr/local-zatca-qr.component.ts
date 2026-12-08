import { CommonModule } from '@angular/common';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import QRCode from 'qrcode';

function encodeTlvField(tag: number, value: string): Uint8Array {
  const encoder = new TextEncoder();
  const valueBytes = encoder.encode(value);
  if (valueBytes.length > 255) {
    throw new Error(`ZATCA TLV tag ${tag} exceeds maximum 255-byte length (${valueBytes.length} bytes).`);
  }
  const out = new Uint8Array(2 + valueBytes.length);
  out[0] = tag & 0xff;
  out[1] = valueBytes.length & 0xff;
  out.set(valueBytes, 2);
  return out;
}

function formatZatcaAmount(amount: string | number): string {
  if (typeof amount === 'number') {
    return Number.isFinite(amount) ? amount.toFixed(2) : '0.00';
  }
  return (amount ?? '').trim();
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Pure-TS ZATCA Phase 1/2 TLV Base64 encoder for offline receipts (Tags 1-5).
 * Uses UTF-8 byte lengths (required for Arabic seller names).
 */
export function encodeZatcaTlvBase64(
  sellerName: string,
  vatNumber: string,
  timestampIso: string,
  invoiceTotal: string | number,
  vatTotal: string | number
): string {
  const fields: Uint8Array[] = [
    encodeTlvField(1, (sellerName ?? '').trim()),
    encodeTlvField(2, (vatNumber ?? '').trim()),
    encodeTlvField(3, (timestampIso ?? '').trim()),
    encodeTlvField(4, formatZatcaAmount(invoiceTotal)),
    encodeTlvField(5, formatZatcaAmount(vatTotal)),
  ];

  const totalLength = fields.reduce((sum, part) => sum + part.length, 0);
  const combined = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of fields) {
    combined.set(part, offset);
    offset += part.length;
  }

  return uint8ArrayToBase64(combined);
}

/**
 * Decodes a ZATCA TLV Base64 string into tag -> UTF-8 string entries.
 */
export function decodeZatcaTlvBase64(base64: string): Map<number, string> {
  const binary = atob((base64 || '').trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  const decoder = new TextDecoder('utf-8');
  const result = new Map<number, string>();
  let offset = 0;
  while (offset + 2 <= bytes.length) {
    const tag = bytes[offset];
    const length = bytes[offset + 1];
    offset += 2;
    if (offset + length > bytes.length) {
      throw new Error(`Malformed ZATCA TLV payload at tag ${tag}.`);
    }
    const valueBytes = bytes.slice(offset, offset + length);
    result.set(tag, decoder.decode(valueBytes));
    offset += length;
  }

  return result;
}

@Component({
  selector: 'app-local-zatca-qr',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './local-zatca-qr.component.html',
  styleUrls: ['./local-zatca-qr.component.scss'],
})
export class LocalZatcaQrComponent {
  private readonly sanitizer = inject(DomSanitizer);

  /** Direct Base64 ZATCA TLV string (e.g. Phase 2 signed QR or pre-encoded TLV). */
  readonly tlvBase64 = input<string | null>(null);

  /** Offline fallback fields when direct Cloud /api/zatca/receipt-qr TLV is unavailable. */
  readonly sellerName = input<string>('');
  readonly vatNumber = input<string>('');
  readonly timestampIso = input<string>('');
  readonly invoiceTotal = input<string | number>('');
  readonly vatTotal = input<string | number>('');

  readonly size = input<number>(180);
  readonly caption = input<string>('ZATCA E-Invoice QR');

  readonly svgHtml = signal<SafeHtml | null>(null);
  readonly renderError = signal<string | null>(null);

  private readonly resolvedTlv = computed<{ value: string; error: string | null }>(() => {
    const direct = (this.tlvBase64() ?? '').trim();
    if (direct) {
      return { value: direct, error: null };
    }

    const seller = (this.sellerName() ?? '').trim();
    const vat = (this.vatNumber() ?? '').trim();
    const ts = (this.timestampIso() ?? '').trim();
    const total = formatZatcaAmount(this.invoiceTotal());
    const vatAmt = formatZatcaAmount(this.vatTotal());

    if (!seller && !vat && !ts && !total && !vatAmt) {
      return { value: '', error: null };
    }

    try {
      return { value: encodeZatcaTlvBase64(seller, vat, ts, total, vatAmt), error: null };
    } catch (err: unknown) {
      return {
        value: '',
        error: err instanceof Error ? err.message : 'Failed to encode ZATCA TLV payload.',
      };
    }
  });

  readonly effectiveTlvBase64 = computed<string>(() => this.resolvedTlv().value);

  private renderSeq = 0;

  constructor() {
    effect(() => {
      const { value: payload, error: encodeError } = this.resolvedTlv();
      const targetSize = Math.max(80, Math.min(512, Math.trunc(this.size() || 180)));
      const seq = ++this.renderSeq;

      if (encodeError) {
        this.svgHtml.set(null);
        this.renderError.set(encodeError);
        return;
      }

      if (!payload) {
        this.svgHtml.set(null);
        this.renderError.set(null);
        return;
      }

      void QRCode.toString(payload, {
        type: 'svg',
        errorCorrectionLevel: 'M',
        margin: 2,
        width: targetSize,
        color: {
          dark: '#0f172a',
          light: '#ffffff',
        },
      })
        .then((svg) => {
          if (seq !== this.renderSeq) {
            return;
          }
          this.renderError.set(null);
          this.svgHtml.set(this.sanitizer.bypassSecurityTrustHtml(svg));
        })
        .catch((err: unknown) => {
          if (seq !== this.renderSeq) {
            return;
          }
          this.svgHtml.set(null);
          this.renderError.set(
            err instanceof Error ? err.message : 'Failed to render ZATCA QR code.'
          );
        });
    });
  }
}
