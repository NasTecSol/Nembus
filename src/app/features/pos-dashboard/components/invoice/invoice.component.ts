import { Component, Input, Output, EventEmitter, OnInit, OnDestroy, ViewEncapsulation } from '@angular/core';
import { CartStateModel } from '../../../../core/store/cart/cart.model';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-invoice',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './invoice.component.html',
  styleUrl: './invoice.component.css',
  encapsulation: ViewEncapsulation.None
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
