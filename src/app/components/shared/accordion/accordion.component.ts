import { CommonModule} from '@angular/common';
import { Component,Input } from '@angular/core';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-accordion',
  imports: [CommonModule,FormsModule],
  templateUrl: './accordion.component.html',
})
export class AccordionComponent {
@Input() items: any[] = [];

  toggle(index: number) {
    this.items[index].open = !this.items[index].open;
  }
}
