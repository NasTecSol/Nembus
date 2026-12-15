import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { SupervisorAuthModalComponent } from '../../../../shared/supervisor-auth-modal/supervisor-auth-modal.component';
import { CurrencyService } from '../../../../core/services/currency.service';

@Component({
  selector: 'app-expired-order-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule, SupervisorAuthModalComponent],
  templateUrl: './expired-order-modal.component.html',
})
export class ExpiredOrderModalComponent {
  public readonly currencyService = inject(CurrencyService);
  @Input() isOpen = false;
  @Input() cartNumber: string = '';
  @Input() expiryHours: number = 2;
  @Input() cartId: string | number | null = null;
  @Input() customerName: string = '';
  @Input() amount: number = 0;
  @Input() createdAt: string = '';

  @Output() close = new EventEmitter<void>();
  @Output() confirmClearOrder = new EventEmitter<any>();
  @Output() confirmCompleteOrder = new EventEmitter<any>();

  showSupervisorModal = false;

  onClearOrderClick(): void {
    this.showSupervisorModal = true;
  }

  onCompleteOrderClick(): void {
    this.confirmCompleteOrder.emit({
      cartId: this.cartId,
      cartNumber: this.cartNumber
    });
    this.closeModal();
  }

  onSupervisorAuthorized(): void {
    this.showSupervisorModal = false;
    this.confirmClearOrder.emit({
      cartId: this.cartId,
      cartNumber: this.cartNumber
    });
    this.closeModal();
  }

  onSupervisorClose(): void {
    this.showSupervisorModal = false;
  }

  closeModal(): void {
    this.showSupervisorModal = false;
    this.close.emit();
  }
}
