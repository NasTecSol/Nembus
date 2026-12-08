import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { HeaderService } from '../../../../core/services/header.service';
import { ItemslistComponent } from "../itemslist/itemslist.component";
import { ItemsgridComponent } from "../itemsgrid/itemsgrid.component";

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [CommonModule, ItemslistComponent, ItemsgridComponent],
  templateUrl: './home.component.html',
})
export class HomeComponent {
 public  viewMode: 'list' | 'grid' = 'list';

  constructor(private headerService: HeaderService) {}

  ngOnInit() {
    this.headerService.itemViewMode$.subscribe(mode => {
      this.viewMode = mode;
    });
  }
}
 
