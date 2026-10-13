import { Component, Input, Output, EventEmitter, OnChanges, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { MenuItem, MenuItemModifier, MenuModifierGroup, ComboComponent, MenuItemDetails } from '../../../../../core/services/restaurant-api.service';
import { SelectedModifier, SelectedComboComponent } from '../../../../../core/store/restaurant/restaurant-order.model';

@Component({
  selector: 'app-modifier-sheet',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './modifier-sheet.component.html'
})
export class ModifierSheetComponent implements OnChanges {
  @Input() item: MenuItemDetails | MenuItem | null = null;
  @Input() modifierGroups: MenuModifierGroup[] = [];
  @Input() comboComponents: ComboComponent[] = [];
  @Input() flatModifiers: MenuItemModifier[] = [];
  @Input() isVisible: boolean = false;

  @Output() confirmed = new EventEmitter<{
    item: MenuItem;
    selectedModifiers: SelectedModifier[];
    selectedComboComponents?: SelectedComboComponent[];
    quantity: number;
    notes: string;
    unitPrice: number;
    subtotal: number;
  }>();

  @Output() cancelled = new EventEmitter<void>();

  // Map of modifierId -> { mod, groupName, groupId }
  public selectedModifiersMap: Map<number, { mod: MenuItemModifier; groupName: string; groupId?: number }> = new Map();

  // Map of comboGroupName -> ComboComponent
  public selectedComboChoices: Map<string, ComboComponent> = new Map();

  public quantity: number = 1;
  public notes: string = '';

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['item'] || changes['isVisible']) {
      if (this.isVisible) {
        this.resetState();
        this.autoSelectDefaults();
      }
    }
  }

  private resetState(): void {
    this.selectedModifiersMap.clear();
    this.selectedComboChoices.clear();
    this.quantity = 1;
    this.notes = '';
  }

  private autoSelectDefaults(): void {
    // Auto-select first choice for required modifier groups
    this.allModifierGroups.forEach(group => {
      const isRequired = group.selection_type === 'required' || (group.min_selections && group.min_selections > 0);
      if (isRequired && group.modifiers && group.modifiers.length > 0) {
        const first = group.modifiers[0];
        this.selectedModifiersMap.set(first.id, {
          mod: first,
          groupName: group.name,
          groupId: group.id
        });
      }
    });

    // Auto-select first choice for each combo slot
    this.comboGroupNames.forEach(groupName => {
      const choices = this.getComboChoicesForGroup(groupName);
      if (choices.length > 0) {
        this.selectedComboChoices.set(groupName, choices[0]);
      }
    });
  }

  /**
   * Returns all modifier groups. If modifierGroups input is empty but flatModifiers exist,
   * wraps flatModifiers into a default group.
   */
  get allModifierGroups(): MenuModifierGroup[] {
    if (this.modifierGroups && this.modifierGroups.length > 0) {
      return this.modifierGroups;
    }

    if (this.flatModifiers && this.flatModifiers.length > 0) {
      // Group flat modifiers by modifier_type
      const groupsMap = new Map<string, MenuItemModifier[]>();
      this.flatModifiers.forEach(m => {
        const type = m.modifier_type || 'Customizations';
        if (!groupsMap.has(type)) groupsMap.set(type, []);
        groupsMap.get(type)!.push(m);
      });

      return Array.from(groupsMap.entries()).map(([name, mods], idx) => ({
        id: idx + 1,
        store_id: this.item?.store_id || 1,
        name: name,
        code: name.toUpperCase().replace(/\s+/g, '_'),
        selection_type: 'optional',
        min_selections: 0,
        max_selections: mods.length,
        is_active: true,
        display_order: idx + 1,
        modifiers: mods
      }));
    }

    return [];
  }

  /** Combo Grouping */
  get comboGroupNames(): string[] {
    const names = new Set<string>();
    (this.comboComponents || []).forEach(c => {
      names.add(c.group_name || 'Combo Items');
    });
    return Array.from(names);
  }

  getComboChoicesForGroup(groupName: string): ComboComponent[] {
    return (this.comboComponents || []).filter(c => (c.group_name || 'Combo Items') === groupName);
  }

  isComboChoiceSelected(groupName: string, compId: number): boolean {
    const selected = this.selectedComboChoices.get(groupName);
    return selected ? selected.id === compId : false;
  }

  selectComboChoice(comp: ComboComponent): void {
    const groupName = comp.group_name || 'Combo Items';
    this.selectedComboChoices.set(groupName, comp);
  }

  /** Modifier Selection Logic */
  isModifierSelected(modId: number): boolean {
    return this.selectedModifiersMap.has(modId);
  }

  toggleModifier(group: MenuModifierGroup, mod: MenuItemModifier): void {
    const isSingleChoice = group.selection_type === 'required' || group.max_selections === 1;

    if (isSingleChoice) {
      // Unselect all other modifiers in this group
      (group.modifiers || []).forEach(m => {
        this.selectedModifiersMap.delete(m.id);
      });
      // Select the chosen modifier
      this.selectedModifiersMap.set(mod.id, {
        mod,
        groupName: group.name,
        groupId: group.id
      });
      return;
    }

    // Multi-choice group
    if (this.selectedModifiersMap.has(mod.id)) {
      this.selectedModifiersMap.delete(mod.id);
    } else {
      // Check max_selections constraint if present
      if (group.max_selections && group.max_selections > 1) {
        const countInGroup = Array.from(this.selectedModifiersMap.values()).filter(
          entry => entry.groupId === group.id || entry.groupName === group.name
        ).length;
        if (countInGroup >= group.max_selections) {
          return; // reached limit
        }
      }

      this.selectedModifiersMap.set(mod.id, {
        mod,
        groupName: group.name,
        groupId: group.id
      });
    }
  }

  /** Validation */
  get unfulfilledRequiredGroups(): string[] {
    const unfulfilled: string[] = [];

    this.allModifierGroups.forEach(g => {
      const isRequired = g.selection_type === 'required' || (g.min_selections && g.min_selections > 0);
      if (isRequired) {
        const hasSelection = Array.from(this.selectedModifiersMap.values()).some(
          entry => entry.groupId === g.id || entry.groupName === g.name
        );
        if (!hasSelection) {
          unfulfilled.push(g.name);
        }
      }
    });

    this.comboGroupNames.forEach(groupName => {
      if (!this.selectedComboChoices.has(groupName)) {
        unfulfilled.push(groupName);
      }
    });

    return unfulfilled;
  }

  get isValid(): boolean {
    return this.unfulfilledRequiredGroups.length === 0;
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
    if (!this.item) return 0;
    const basePrice = Number(this.item.base_price) || 0;
    const effectivePrice = Number(this.item.effective_price);
    if (Number.isFinite(effectivePrice) && effectivePrice > 0 &&
        (this.item.has_promotion || effectivePrice < basePrice)) return effectivePrice;
    const promoPrice = Number(this.item.promo_price);
    if (Number.isFinite(promoPrice) && promoPrice > 0 &&
        (this.item.has_promotion || promoPrice < basePrice)) return promoPrice;
    return basePrice;
  }

  get modifiersTotal(): number {
    let sum = 0;
    this.selectedModifiersMap.forEach(entry => {
      sum += parseFloat(entry.mod.price_adjustment?.toString() || '0') || 0;
    });
    return sum;
  }

  get comboComponentsTotal(): number {
    let sum = 0;
    this.selectedComboChoices.forEach(comp => {
      sum += parseFloat(comp.price_adjustment?.toString() || '0') || 0;
    });
    return sum;
  }

  get unitPrice(): number {
    return this.basePriceNumber + this.modifiersTotal + this.comboComponentsTotal;
  }

  get grandTotal(): number {
    return this.unitPrice * this.quantity;
  }

  onConfirm(): void {
    if (!this.item || !this.isValid) return;

    const selectedMods: SelectedModifier[] = Array.from(this.selectedModifiersMap.values()).map(entry => ({
      id: entry.mod.id,
      name: entry.mod.modifier_name,
      priceAdjustment: parseFloat(entry.mod.price_adjustment?.toString() || '0') || 0,
      groupName: entry.groupName,
      groupId: entry.groupId
    }));

    const selectedCombos: SelectedComboComponent[] = Array.from(this.selectedComboChoices.entries()).map(([gName, comp]) => ({
      componentId: comp.id,
      menuItemId: comp.component_menu_item_id,
      name: comp.component_name || comp.component_item?.name || 'Combo Choice',
      groupName: gName,
      priceAdjustment: parseFloat(comp.price_adjustment?.toString() || '0') || 0
    }));

    this.confirmed.emit({
      item: this.item,
      selectedModifiers: selectedMods,
      selectedComboComponents: selectedCombos.length > 0 ? selectedCombos : undefined,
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
