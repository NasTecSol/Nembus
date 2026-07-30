import { Component, Input, Output, EventEmitter, OnChanges, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MenuItem, MenuItemModifier } from '../../../../../core/services/restaurant-api.service';
import { SelectedModifier } from '../../../../../core/store/restaurant/restaurant-order.model';

@Component({
  selector: 'app-modifier-sheet',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './modifier-sheet.component.html'
})
export class ModifierSheetComponent implements OnChanges {
  @Input() item: MenuItem | null = null;
  @Input() modifiers: MenuItemModifier[] = [];
  @Input() isVisible: boolean = false;

  @Output() confirmed = new EventEmitter<{
    item: MenuItem;
    selectedModifiers: SelectedModifier[];
    quantity: number;
    notes: string;
    unitPrice: number;
    subtotal: number;
  }>();

  @Output() cancelled = new EventEmitter<void>();

  public selectedModifierIds: Set<number> = new Set();
  public quantity: number = 1;
  public notes: string = '';

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['item'] || changes['isVisible']) {
      if (this.isVisible) {
        this.selectedModifierIds.clear();
        this.quantity = 1;
        this.notes = '';
      }
    }
  }

  toggleModifier(mod: MenuItemModifier): void {
    if (this.selectedModifierIds.has(mod.id)) {
      this.selectedModifierIds.delete(mod.id);
    } else {
      this.selectedModifierIds.add(mod.id);
    }
  }

  isModifierSelected(modId: number): boolean {
    return this.selectedModifierIds.has(modId);
  }

  incrementQty(): void {
    this.quantity++;
  }

  decrementQty(): void {
    if (this.quantity > 1) {
      this.quantity--;
    }
  }

  get basePriceNumber(): number {
    return this.item ? parseFloat(this.item.base_price) || 0 : 0;
  }

  get modifiersTotal(): number {
    let sum = 0;
    this.modifiers.forEach(mod => {
      if (this.selectedModifierIds.has(mod.id)) {
        sum += parseFloat(mod.price_adjustment) || 0;
      }
    });
    return sum;
  }

  get unitPrice(): number {
    return this.basePriceNumber + this.modifiersTotal;
  }

  get grandTotal(): number {
    return this.unitPrice * this.quantity;
  }

  onConfirm(): void {
    if (!this.item) return;

    const selectedMods: SelectedModifier[] = this.modifiers
      .filter(m => this.selectedModifierIds.has(m.id))
      .map(m => ({
        id: m.id,
        name: m.modifier_name,
        priceAdjustment: parseFloat(m.price_adjustment) || 0
      }));

    this.confirmed.emit({
      item: this.item,
      selectedModifiers: selectedMods,
      quantity: this.quantity,
      notes: this.notes,
      unitPrice: Number(this.unitPrice.toFixed(2)),
      subtotal: Number(this.grandTotal.toFixed(2))
    });
  }

  onCancel(): void {
    this.cancelled.emit();
  }
}
