import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-invoice-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './invoice-modal.component.html'
})
export class  InvoiceModalComponent {
  @Input() isOpen = false;
  @Output() close = new EventEmitter<void>();
  @Output() submit = new EventEmitter<any>();
 invoiceItems = [
    { productName: 'Knorr Noodles', quantity: 40, price: 400, discount: '5%', total: 380 },
    { productName: 'Maggi Noodles', quantity: 30, price: 300, discount: '10%', total: 270 },
    { productName: 'Pepsi Bottle', quantity: 10, price: 120, discount: '0%', total: 120 },
    { productName: 'Lays Chips', quantity: 20, price: 80, discount: '5%', total: 76 },
    { productName: 'Dalda Oil', quantity: 15, price: 700, discount: '2%', total: 686 },
    { productName: 'Nestle Milk', quantity: 12, price: 150, discount: '3%', total: 145.5 },
    { productName: 'Tissue Box', quantity: 5, price: 50, discount: '0%', total: 50 },
    { productName: 'Shampoo', quantity: 8, price: 350, discount: '7%', total: 325.5 },
    { productName: 'Toothpaste', quantity: 6, price: 90, discount: '2%', total: 88.2 },
  ];
  handleSubmit() {
    
  }
  handleClose() {
    this.close.emit();
  }
}


