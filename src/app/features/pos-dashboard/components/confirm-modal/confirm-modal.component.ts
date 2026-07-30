import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-confirm-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './confirm-modal.component.html',
})
export class ConfirmModalComponent {
  @Input() showModal = false;
  @Input() title = '';
  @Input() message = '';
  @Output() close = new EventEmitter<void>();
  @Output() confirmEmpty = new EventEmitter<void>();
  @Output() confirmDraft = new EventEmitter<void>();

  makeDraftOrder() {
    this.confirmDraft.emit();
    this.close.emit();
  }

  emptyCart() {
    this.confirmEmpty.emit();
    this.close.emit(); 
  }
}
