import { Component, EventEmitter, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'add-dimension',
  standalone: true,
  imports: [FormsModule, TranslateModule],
  templateUrl: './dimension.component.html',
})
export class DimensionComponent {
  @Output() stepComplete = new EventEmitter<void>();

  itemLength = '';
  itemHeight = '';
  itemWidth = '';
  itemWeight = '';
  itemVolume = '';
  volumeUnits = '';

  onSubmit(): void {
    this.stepComplete.emit();
  }
}
