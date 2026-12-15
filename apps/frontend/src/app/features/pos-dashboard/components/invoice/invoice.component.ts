import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  ViewChild,
  ViewEncapsulation,
  inject,
} from '@angular/core';
import { CartStateModel } from '../../../../core/store/cart/cart.model';
import { CommonModule } from '@angular/common';
import JsBarcode from 'jsbarcode';
import { CurrencyService } from '../../../../core/services/currency.service';

@Component({
  selector: 'app-invoice',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './invoice.component.html',
  styleUrl: './invoice.component.css',
  encapsulation: ViewEncapsulation.None
})

export class InvoiceComponent implements OnInit, AfterViewInit, OnChanges, OnDestroy {
  public readonly currencyService = inject(CurrencyService);
  @Input() cart!: CartStateModel;
  @Output() close = new EventEmitter<void>();
  @ViewChild('orderBarcodeSvg') private orderBarcodeSvg?: ElementRef<SVGSVGElement>;

  public today = new Date();

  ngOnInit() {
    window.addEventListener('afterprint', this.handleAfterPrint);
  }

  ngAfterViewInit(): void {
    this.renderOrderBarcode();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['cart']) {
      this.renderOrderBarcode();
    }
  }

  ngOnDestroy() {
    window.removeEventListener('afterprint', this.handleAfterPrint);
  }

  handleAfterPrint = () => {
    this.closeModal();
  };

  closeModal() {
    this.close.emit();
  }

  private renderOrderBarcode(): void {
    const svg = this.orderBarcodeSvg?.nativeElement;
    const orderId = String(this.cart?.orderId || '').trim();

    if (!svg) {
      return;
    }

    if (!orderId) {
      svg.innerHTML = '';
      return;
    }

    try {
      JsBarcode(svg, orderId, {
        format: 'CODE128',
        width: 1.4,
        height: 40,
        margin: 0,
        fontSize: 10,
        textMargin: 2,
        displayValue: true,
      });
    } catch (error) {
      console.error('Failed to generate receipt barcode:', error);
      svg.innerHTML = '';
    }
  }
}
