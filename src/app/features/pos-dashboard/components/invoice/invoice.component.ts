import { Component, Input, Output, EventEmitter, OnInit, OnDestroy } from '@angular/core';
import { CartStateModel } from '../../../../core/store/cart/cart.model';
import { CommonModule } from '@angular/common';
import { NgxPrintModule } from 'ngx-print';

@Component({
  selector: 'app-invoice',
  standalone: true,
  imports: [CommonModule ],
  templateUrl: './invoice.component.html'
})

export class InvoiceComponent implements OnInit, OnDestroy {
  @Input() cart!: CartStateModel;
  @Output() close = new EventEmitter<void>();

  public today = new Date();

  ngOnInit() {
    window.addEventListener('afterprint', this.handleAfterPrint);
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
}
