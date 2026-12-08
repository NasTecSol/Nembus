import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  LocalZatcaQrComponent,
  decodeZatcaTlvBase64,
  encodeZatcaTlvBase64,
} from './local-zatca-qr.component';

describe('LocalZatcaQrComponent & ZATCA TLV Encoder', () => {
  let fixture: ComponentFixture<LocalZatcaQrComponent>;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LocalZatcaQrComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(LocalZatcaQrComponent);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('encodes ZATCA TLV tags 1..5 using exact UTF-8 byte lengths (including Arabic seller names)', () => {
    const sellerName = 'مؤسسة نيمبوس للتجارة';
    const vatNumber = '310122393500003';
    const timestampIso = '2026-12-05T10:30:00Z';
    const invoiceTotal = '115.00';
    const vatTotal = '15.00';

    const tlvBase64 = encodeZatcaTlvBase64(
      sellerName,
      vatNumber,
      timestampIso,
      invoiceTotal,
      vatTotal
    );

    // Verify raw TLV byte header for Tag 1 uses UTF-8 byte length, not UTF-16 code unit length
    const rawBinary = atob(tlvBase64);
    const bytes = Uint8Array.from(rawBinary, (c) => c.charCodeAt(0));
    const expectedSellerByteLength = new TextEncoder().encode(sellerName).length;
    expect(expectedSellerByteLength).toBeGreaterThan(sellerName.length);
    expect(bytes[0]).toBe(1);
    expect(bytes[1]).toBe(expectedSellerByteLength);

    // Verify full round-trip decode for Tags 1..5
    const decoded = decodeZatcaTlvBase64(tlvBase64);
    expect(decoded.get(1)).toBe(sellerName);
    expect(decoded.get(2)).toBe(vatNumber);
    expect(decoded.get(3)).toBe(timestampIso);
    expect(decoded.get(4)).toBe(invoiceTotal);
    expect(decoded.get(5)).toBe(vatTotal);
  });

  it('renders a local SVG QR code from offline invoice fields with zero external HTTP calls', async () => {
    fixture.componentRef.setInput('sellerName', 'Nembus Coffee Roasters');
    fixture.componentRef.setInput('vatNumber', '310122393500003');
    fixture.componentRef.setInput('timestampIso', '2026-12-05T11:00:00Z');
    fixture.componentRef.setInput('invoiceTotal', 230);
    fixture.componentRef.setInput('vatTotal', 30);
    fixture.componentRef.setInput('size', 160);

    fixture.detectChanges();
    await fixture.whenStable();
    // Allow QRCode.toString promise to resolve and trigger re-render
    await new Promise((resolve) => setTimeout(resolve, 30));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const svg = el.querySelector('svg');
    expect(svg).toBeTruthy();
    expect(el.querySelector('img')).toBeNull();
    expect(el.innerHTML).not.toContain('qrserver.com');
    expect(el.innerHTML).not.toContain('https://');

    // Verify zero HTTP requests were attempted
    httpMock.verify();
  });

  it('renders a local SVG QR code directly from a Phase 2 tlvBase64 string', async () => {
    const sampleTlv = encodeZatcaTlvBase64(
      'Nembus Direct',
      '300000000000003',
      '2026-12-05T12:00:00Z',
      '57.50',
      '7.50'
    );
    fixture.componentRef.setInput('tlvBase64', sampleTlv);

    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 30));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.effectiveTlvBase64()).toBe(sampleTlv);
    expect(el.querySelector('svg')).toBeTruthy();
    httpMock.verify();
  });

  it('sets renderError cleanly without throwing when a TLV field exceeds 255 bytes', async () => {
    const oversizedSeller = 'A'.repeat(260);
    fixture.componentRef.setInput('sellerName', oversizedSeller);
    fixture.componentRef.setInput('vatNumber', '310122393500003');
    fixture.componentRef.setInput('timestampIso', '2026-12-05T12:00:00Z');
    fixture.componentRef.setInput('invoiceTotal', '100.00');
    fixture.componentRef.setInput('vatTotal', '15.00');

    expect(() => fixture.detectChanges()).not.toThrow();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.componentInstance.effectiveTlvBase64()).toBe('');
    expect(fixture.componentInstance.svgHtml()).toBeNull();
    expect(fixture.componentInstance.renderError()).toContain('exceeds maximum 255-byte length');
    httpMock.verify();
  });
});
