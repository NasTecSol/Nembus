import { CommonModule } from '@angular/common';
import { Component,Input,Output,EventEmitter } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
@Component({
  selector: 'app-verification-modal',
  standalone: true,
  imports: [CommonModule,FormsModule,TranslateModule],
  templateUrl: './verification-modal.component.html',
})
export class VerificationModalComponent {
 @Input() isOpen = false;
  @Input() data: any[] = [];
  @Output() close = new EventEmitter<void>();

  closeModal() {
    this.close.emit();
  }
}
