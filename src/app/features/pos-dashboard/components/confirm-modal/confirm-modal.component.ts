import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { Store } from '@ngxs/store';
import { Inject } from '@angular/core';

import { ClearCart } from '../../../../core/store/cart/cart.actions';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-confirm-modal',
  imports: [CommonModule, TranslateModule],
  templateUrl: './confirm-modal.component.html',
})
export class ConfirmModalComponent {
  @Input() showModal = false;
  @Input() title = '';
  @Input() message = '';
  @Output() close = new EventEmitter<void>();

  constructor(private store: Store) {}
 
  
  makeDraftOrder() {
    this.store.dispatch(new ClearCart());
    this.close.emit();
  }

  emptyCart() {
    this.store.dispatch(new ClearCart());
    this.close.emit(); 
  }
}
