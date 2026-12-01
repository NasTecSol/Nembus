import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-draft-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './draft-modal.component.html',
})
export class DraftModalComponent {
  @Input() isOpen = false;
  @Input() data: any[] = [];
  @Output() close = new EventEmitter<void>();

  closeModal() {
    this.close.emit();
  }
   onOverlayClick(event: MouseEvent) {
        this.isOpen = false;
        this.close.emit();
    }
}
