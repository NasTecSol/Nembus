import { Component, Input, Output, EventEmitter, OnChanges, SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { MenuItem, MenuItemModifier, MenuModifierGroup, ComboComponent, MenuItemDetails } from '../../../../../core/services/restaurant-api.service';
import { SelectedModifier, SelectedComboComponent } from '../../../../../core/store/restaurant/restaurant-order.model';
import { CurrencyService } from '../../../../../core/services/currency.service';

/** One combo group (`group_name`) with its selection rules, built once per sheet open. */
interface ComboGroupVM {
  name: string;
  min: number;
  max: number;
  isSingle: boolean;
  required: boolean;
  ruleLabel: string;
  selectedCount: number;
  choices: ComboComponent[];
}

@Component({
  selector: 'app-modifier-sheet',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './modifier-sheet.component.html'
})
export class ModifierSheetComponent implements OnChanges {
  public readonly currencyService = inject(CurrencyService);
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

  // Selected combo component row IDs (multi-select per group, honouring min/max).
  public selectedComboIds: Set<number> = new Set<number>();

  // Combo groups built from the API payload (group_name + min_selection/max_selection).
  public comboGroups: ComboGroupVM[] = [];
  private comboGroupMap: Map<string, ComboGroupVM> = new Map();

  public quantity: number = 1;
  public notes: string = '';

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['item'] || changes['isVisible'] || changes['comboComponents']) {
      if (this.isVisible) {
        this.buildComboGroups();
        this.resetState();
        this.autoSelectDefaults();
      }
    }
  }

  private resetState(): void {
    this.selectedModifiersMap.clear();
    this.selectedComboIds.clear();
    this.quantity = 1;
    this.notes = '';
    this.syncComboSelectionCounts();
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

    // Pre-select the minimum number of combo choices required per group.
    this.comboGroups.forEach(group => {
      if (group.min <= 0) return;
      group.choices
        .slice(0, Math.min(group.min, group.choices.length))
        .forEach(comp => this.selectedComboIds.add(comp.id));
    });
    this.syncComboSelectionCounts();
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

  /** Combo Grouping — one group per `group_name`, with its selection rules. */
  private buildComboGroups(): void {
    const grouped = new Map<string, ComboComponent[]>();
    (this.comboComponents || []).forEach(comp => {
      const name = comp.group_name || 'Combo Items';
      if (!grouped.has(name)) grouped.set(name, []);
      grouped.get(name)!.push(comp);
    });

    this.comboGroups = Array.from(grouped.entries())
      .map(([name, choices]) => {
        const sortedChoices = [...choices].sort(
          (a, b) => (Number(a.display_order) || 0) - (Number(b.display_order) || 0)
        );
        const min = Math.max(0, ...sortedChoices.map(c => Number(c.min_selection) || 0));
        const configuredMax = Math.max(0, ...sortedChoices.map(c => Number(c.max_selection) || 0));
        const max = configuredMax > 0 ? configuredMax : sortedChoices.length;
        return {
          name,
          min,
          max,
          isSingle: max === 1,
          required: min > 0,
          ruleLabel: this.buildComboRuleLabel(min, max),
          selectedCount: 0,
          choices: sortedChoices
        } as ComboGroupVM;
      })
      .sort((a, b) => {
        const aOrder = Number(a.choices[0]?.display_order) || 0;
        const bOrder = Number(b.choices[0]?.display_order) || 0;
        return aOrder - bOrder;
      });

    this.comboGroupMap = new Map(this.comboGroups.map(group => [group.name, group]));
  }

  private buildComboRuleLabel(min: number, max: number): string {
    if (min > 0 && min === max) return `Choose ${min}`;
    if (min > 0) return `Choose ${min}–${max}`;
    return `Choose up to ${max}`;
  }

  private syncComboSelectionCounts(): void {
    this.comboGroups.forEach(group => {
      group.selectedCount = group.choices.reduce(
        (count, comp) => count + (this.selectedComboIds.has(comp.id) ? 1 : 0),
        0
      );
    });
  }

  isComboChoiceSelected(compId: number): boolean {
    return this.selectedComboIds.has(compId);
  }

  toggleComboChoice(comp: ComboComponent): void {
    const group = this.comboGroupMap.get(comp.group_name || 'Combo Items');
    if (!group) return;

    if (group.isSingle) {
      if (this.selectedComboIds.has(comp.id)) return;
      group.choices.forEach(choice => this.selectedComboIds.delete(choice.id));
      this.selectedComboIds.add(comp.id);
      this.syncComboSelectionCounts();
      return;
    }

    if (this.selectedComboIds.has(comp.id)) {
      this.selectedComboIds.delete(comp.id);
    } else if (group.selectedCount < group.max) {
      this.selectedComboIds.add(comp.id);
    }
    this.syncComboSelectionCounts();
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

    this.comboGroups.forEach(group => {
      if (group.selectedCount < group.min) {
        unfulfilled.push(group.name);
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
    (this.comboComponents || []).forEach(comp => {
      if (this.selectedComboIds.has(comp.id)) {
        sum += parseFloat(comp.price_adjustment?.toString() || '0') || 0;
      }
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

    const selectedCombos: SelectedComboComponent[] = (this.comboComponents || [])
      .filter(comp => this.selectedComboIds.has(comp.id))
      .map(comp => ({
        componentId: comp.id,
        menuItemId: comp.component_menu_item_id,
        name: comp.component_name || comp.component_item?.name || 'Combo Choice',
        groupName: comp.group_name || 'Combo Items',
        priceAdjustment: parseFloat(comp.price_adjustment?.toString() || '0') || 0
      }));

    this.confirmed.emit({
      item: this.item,
      selectedModifiers: selectedMods,
      selectedComboComponents: selectedCombos.length > 0 ? selectedCombos : undefined,
      quantity: this.quantity,
      notes: this.notes,
      unitPrice: Number(this.unitPrice.toFixed(6)),
      subtotal: Number(this.grandTotal.toFixed(2))
    });
  }

  onCancel(): void {
    this.cancelled.emit();
  }
}
