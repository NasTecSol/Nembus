import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import * as QRCode from 'qrcode';
import { ZatcaDocument, ZatcaDocumentsService } from '../../../../core/services/zatca-documents.service';

type ZatcaView = 'all' | 'reported' | 'attention';

@Component({
  selector: 'app-zatca-documents',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './zatca-documents.component.html',
})
export class ZatcaDocumentsComponent implements OnInit {
  readonly pageSize = 50;
  documents: ZatcaDocument[] = [];
  selectedDocument: ZatcaDocument | null = null;
  view: ZatcaView = 'all';
  search = '';
  isLoading = false;
  errorMessage = '';
  page = 1;
  total = 0;
  totalPages = 1;
  hasNextPage = false;
  copiedField = '';
  qrCodeDataUrl = '';
  qrCodeError = '';
  isGeneratingQr = false;

  constructor(private documentsService: ZatcaDocumentsService) {}

  ngOnInit(): void { void this.loadPage(); }

  async loadPage(page = this.page): Promise<void> {
    this.page = Math.max(1, page);
    this.isLoading = true;
    this.errorMessage = '';
    try {
      const response = await this.documentsService.getDocuments(this.page, this.pageSize);
      this.documents = response.documents;
      this.total = response.total;
      this.totalPages = Math.max(1, response.total_pages);
      this.hasNextPage = response.has_next_page || this.page < this.totalPages;
      if (this.selectedDocument) {
        this.selectedDocument = this.documents.find(doc => doc.id === this.selectedDocument?.id) || null;
      }
    } catch (error: any) {
      this.errorMessage = error?.error?.message || error?.message || 'Could not load ZATCA invoices.';
    } finally {
      this.isLoading = false;
    }
  }

  status(doc: ZatcaDocument): string {
    return (doc.zatca_status?.zatca_doc_status || 'unknown').toLowerCase();
  }

  get visibleDocuments(): ZatcaDocument[] {
    const query = this.search.trim().toLowerCase();
    return this.documents.filter(doc => {
      const status = this.status(doc);
      const matchesView = this.view === 'all' ||
        (this.view === 'reported' ? status === 'reported' : status !== 'reported');
      if (!matchesView) return false;
      if (!query) return true;
      const responseText = typeof doc.zatca_response === 'string'
        ? doc.zatca_response
        : JSON.stringify(doc.zatca_response ?? '');
      const haystack = [doc.id, doc.icv, doc.zatca_uuid, doc.entity_id, doc.entity_type, status, ...(this.view === 'attention' ? [responseText] : [])]
        .filter(value => value !== undefined && value !== null).join(' ').toLowerCase();
      return haystack.includes(query);
    });
  }

  get attentionCount(): number {
    return this.documents.filter(doc => this.status(doc) !== 'reported').length;
  }

  date(value?: string): string {
    if (!value) return '—';
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
  }

  async select(doc: ZatcaDocument): Promise<void> {
    this.selectedDocument = doc;
    this.qrCodeDataUrl = '';
    this.qrCodeError = '';
    this.isGeneratingQr = false;
    if (!doc.qr_code_base64) return;

    this.isGeneratingQr = true;
    try {
      // qr_code_base64 contains the Base64-encoded TLV text that ZATCA expects
      // scanners to read from the QR symbol; the value itself is not a PNG.
      const dataUrl = await QRCode.toDataURL(doc.qr_code_base64, {
        errorCorrectionLevel: 'M',
        margin: 2,
        width: 256,
      });
      if (this.selectedDocument?.id === doc.id) this.qrCodeDataUrl = dataUrl;
    } catch (error) {
      console.error('Failed to generate ZATCA invoice QR code:', error);
      if (this.selectedDocument?.id === doc.id) {
        this.qrCodeError = 'The QR code could not be generated from this invoice payload.';
      }
    } finally {
      if (this.selectedDocument?.id === doc.id) this.isGeneratingQr = false;
    }
  }

  downloadJson(doc: ZatcaDocument): void {
    this.download(`${this.fileStem(doc)}.json`, JSON.stringify(doc, null, 2), 'application/json');
  }

  downloadXml(doc: ZatcaDocument): void {
    if (!doc.signed_xml) return;
    this.download(`${this.fileStem(doc)}.xml`, doc.signed_xml, 'application/xml');
  }

  downloadCsv(): void {
    const columns = ['id', 'icv', 'zatca_uuid', 'entity_type', 'entity_id', 'status', 'valid', 'submitted_at', 'cleared_at'];
    const rows = this.visibleDocuments.map(doc => [
      doc.id, doc.icv ?? '', doc.zatca_uuid ?? '', doc.entity_type ?? '', doc.entity_id ?? '',
      this.status(doc), doc.zatca_status?.valid ?? '', doc.submitted_at ?? '', doc.cleared_at ?? '',
    ]);
    const escape = (value: unknown) => `"${String(value).replace(/"/g, '""')}"`;
    this.download('zatca-invoices.csv', [columns, ...rows].map(row => row.map(escape).join(',')).join('\r\n'), 'text/csv');
  }

  async copy(value: string | undefined, field: string): Promise<void> {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      this.copiedField = field;
      setTimeout(() => this.copiedField = '', 1600);
    } catch {
      this.errorMessage = 'Clipboard access is unavailable in this app.';
    }
  }

  private fileStem(doc: ZatcaDocument): string { return `zatca-invoice-${doc.id}`; }

  private download(filename: string, contents: string, mime: string): void {
    const url = URL.createObjectURL(new Blob([contents], { type: `${mime};charset=utf-8` }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }
}
