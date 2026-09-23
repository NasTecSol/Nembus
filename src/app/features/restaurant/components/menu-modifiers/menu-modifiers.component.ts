import { Component, OnInit, OnDestroy } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { forkJoin, of, Subscription } from "rxjs";
import { catchError } from "rxjs/operators";
import { RestaurantApiService, MenuItemModifier, MenuItem } from "../../../../core/services/restaurant-api.service";
import { StoreService } from "../../../../core/services/store.service";
import { ToastyService } from "../../../../core/services/toasty.service";

interface GroupOption {
  name: string;
  price: string;
}

@Component({
  selector: "app-menu-modifiers",
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./menu-modifiers.component.html",
})
export class MenuModifiersComponent implements OnInit, OnDestroy {
  public parseFloat = parseFloat;
  public searchTerm: string = "";
  public modifiers: any[] = [];
  public filteredModifiers: any[] = [];
  public menuItems: MenuItem[] = [];

  // Page State & Navigation
  public showForm: boolean = false;
  public formType: "item" | "group" = "item";

  // Local Storage / StoreService Store ID
  public storeId: number = 8;
  private storeSub?: Subscription;

  // Modifier Groups List
  public modifierGroups: any[] = [];

  // Single Modifier Form fields
  public formName: string = "";
  public formModifierType: string = "Add-on";
  public formModifierGroupId: number = 0;
  public formMenuItemId: number = 0;
  public formPriceAdjustment: string = "0.00";
  public formDisplayOrder: number = 1;
  public formIsActive: boolean = true;

  // Modifier Group Form fields
  public groupName: string = "";
  public groupCode: string = "";
  public groupDisplayOrder: number = 1;
  public groupIsActive: boolean = true;
  public groupMinSelections: number = 0;
  public groupMaxSelections: number = 3;
  public groupSelectionType: string = "optional";
  public groupMenuItemId: number = 0;
  public groupOptions: GroupOption[] = [
    { name: "", price: "0.00" }
  ];

  constructor(
    private restaurantService: RestaurantApiService,
    private storeService: StoreService,
    private toasty: ToastyService
  ) {}

  ngOnInit(): void {
    this.storeSub = this.storeService.storeData$.subscribe((store) => {
      if (store && store.id) {
        this.storeId = Number(store.id);
      } else {
        const storedStoreId = localStorage.getItem("store_id");
        this.storeId = storedStoreId ? parseInt(storedStoreId, 10) : 8;
      }
      this.loadData();
    });
  }

  ngOnDestroy(): void {
    this.storeSub?.unsubscribe();
  }

  loadData(): void {
    // 1. Load Menu Items (for dropdown selection)
    this.restaurantService.getStoreMenu(this.storeId).subscribe({
      next: (items) => {
        this.menuItems = items;
        if (items.length > 0) {
          this.formMenuItemId = items[0].id;
          this.groupMenuItemId = items[0].id;
        }
      },
      error: (err) => {
        console.error("Error loading menu items", err);
      }
    });

    // 2. Load Store Modifiers
    this.restaurantService.getStoreModifiers(this.storeId).subscribe({
      next: (data) => {
        this.modifiers = data;
        this.filterModifiers();
      },
      error: (err) => {
        console.error("Error loading modifiers", err);
        this.modifiers = this.getMockModifiers();
        this.filterModifiers();
      }
    });

    // 3. Load Store Modifier Groups
    this.loadModifierGroups();
  }

  getMockModifiers(): MenuItemModifier[] {
    return [
      { id: 1, menu_item_id: 101, modifier_name: "Extra Cheddar Cheese", modifier_type: "Add-on", price_adjustment: "3.00", is_active: true, display_order: 1 },
      { id: 2, menu_item_id: 101, modifier_name: "Double Patty", modifier_type: "Add-on", price_adjustment: "10.00", is_active: true, display_order: 2 },
      { id: 3, menu_item_id: 101, modifier_name: "Gluten-Free Bun", modifier_type: "Bun", price_adjustment: "4.00", is_active: true, display_order: 3 },
      { id: 4, menu_item_id: 102, modifier_name: "Extra Truffle Sauce", modifier_type: "Add-on", price_adjustment: "4.00", is_active: true, display_order: 1 },
      { id: 5, menu_item_id: 102, modifier_name: "Extra Mushrooms", modifier_type: "Add-on", price_adjustment: "3.50", is_active: true, display_order: 2 }
    ];
  }

  filterModifiers(): void {
    let result = [...this.modifiers];

    if (this.searchTerm.trim()) {
      const term = this.searchTerm.toLowerCase();
      result = result.filter(mod =>
        mod.modifier_name.toLowerCase().includes(term) ||
        (mod.modifier_type && mod.modifier_type.toLowerCase().includes(term)) ||
        (mod.menu_item_name && mod.menu_item_name.toLowerCase().includes(term))
      );
    }

    this.filteredModifiers = result;
  }

  getMenuItemName(id: any): string {
    if (id === undefined || id === null || id === 0 || id === "0") return "None";
    const numId = Number(id);
    const item = this.menuItems.find(i => Number(i.id) === numId || (i.menu_item_id !== undefined && Number(i.menu_item_id) === numId));
    return item ? (item.name || item.item_name || "Unknown Item") : "Unknown Item";
  }

  toggleActive(mod: MenuItemModifier): void {
    const updatedStatus = !mod.is_active;
    mod.is_active = updatedStatus;
    this.restaurantService.updateModifier(mod.id, {
      ...mod,
      is_active: updatedStatus
    }).subscribe({
      next: () => {
        this.filterModifiers();
      },
      error: (err) => {
        console.warn("Could not update modifier status on server, kept locally:", err);
      }
    });
  }

  deleteModifier(mod: MenuItemModifier): void {
    if (!mod || !mod.id) return;
    if (confirm(`Are you sure you want to delete modifier "${mod.modifier_name}"?`)) {
      this.restaurantService.deleteModifier(mod.id).subscribe({
        next: () => {
          this.modifiers = this.modifiers.filter(m => m.id !== mod.id);
          this.filterModifiers();
        },
        error: (err) => {
          console.error("Error deleting modifier:", err);
          this.modifiers = this.modifiers.filter(m => m.id !== mod.id);
          this.filterModifiers();
        }
      });
    }
  }

  // Form actions
  openAddModifier(): void {
    this.formType = "item";
    this.resetForm();
    this.showForm = true;
    this.loadModifierGroups();
  }

  openAddModifierGroup(): void {
    this.formType = "group";
    this.resetGroupForm();
    this.showForm = true;
    this.loadModifierGroups();
  }

  loadModifierGroups(): void {
    this.restaurantService.getModifierGroupsByStore(this.storeId).subscribe({
      next: (groups) => {
        console.log("Loaded modifier groups:", groups);
        this.modifierGroups = groups;
      },
      error: (err) => {
        console.error("Error loading modifier groups", err);
      }
    });
  }

  closeForm(): void {
    this.showForm = false;
  }

  // Group options management
  addGroupOption(): void {
    this.groupOptions.push({ name: "", price: "0.00" });
  }

  removeGroupOption(idx: number): void {
    if (this.groupOptions.length > 1) {
      this.groupOptions.splice(idx, 1);
    } else {
      this.groupOptions[0] = { name: "", price: "0.00" };
    }
  }

  onGroupNameChange(): void {
    if (this.groupName) {
      this.groupCode = this.groupName
        .toUpperCase()
        .trim()
        .replace(/[^A-Z0-9]/g, '_')
        .replace(/_+/g, '_');
    } else {
      this.groupCode = "";
    }
  }

  onModifierGroupChange(): void {
    if (this.formModifierGroupId !== 0) {
      const selectedGroup = this.modifierGroups.find(g => g.id === Number(this.formModifierGroupId));
      if (selectedGroup) {
        this.formModifierType = selectedGroup.name;
      }
    }
  }

  saveModifier(): void {
    if (!this.formName || !this.formMenuItemId) return;

    const payload: any = {
      display_order: Number(this.formDisplayOrder),
      is_active: this.formIsActive,
      menu_item_id: Number(this.formMenuItemId),
      metadata: "{}",
      modifier_name: this.formName,
      modifier_type: this.formModifierType,
      price_adjustment: Number(this.formPriceAdjustment).toFixed(2)
    };

    if (this.formModifierGroupId !== 0) {
      payload.menu_modifier_group_id = Number(this.formModifierGroupId);
      payload.modifier_group_id = Number(this.formModifierGroupId);
    }

    this.restaurantService.createModifier(payload).subscribe({
      next: (res) => {
        this.loadData();
        this.closeForm();
      },
      error: (err) => {
        console.error("Error creating modifier, applying locally", err);
        const newId = this.modifiers.length ? Math.max(...this.modifiers.map(m => m.id)) + 1 : 1;
        this.modifiers.unshift({
          id: newId,
          menu_item_id: Number(this.formMenuItemId),
          modifier_name: this.formName,
          modifier_type: this.formModifierType,
          price_adjustment: Number(this.formPriceAdjustment).toFixed(2),
          is_active: this.formIsActive,
          display_order: Number(this.formDisplayOrder),
          menu_item_name: this.getMenuItemName(Number(this.formMenuItemId)),
          ...(this.formModifierGroupId !== 0 ? {
            menu_modifier_group_id: Number(this.formModifierGroupId),
            modifier_group_id: Number(this.formModifierGroupId)
          } : {})
        });
        this.filterModifiers();
        this.closeForm();
      }
    });
  }

  saveModifierGroup(): void {
    if (!this.groupName) return;

    const groupPayload = {
      name: this.groupName,
      code: this.groupCode,
      display_order: Number(this.groupDisplayOrder),
      is_active: this.groupIsActive,
      min_selections: Number(this.groupMinSelections),
      max_selections: Number(this.groupMaxSelections),
      selection_type: this.groupSelectionType,
      store_id: this.storeId,
      metadata: {}
    };

    this.restaurantService.createModifierGroup(groupPayload).subscribe({
      next: (groupRes) => {
        const createdGroupId = groupRes?.id || groupRes?.data?.id || Math.floor(Math.random() * 1000) + 200;
        this.saveModifierGroupOptions(createdGroupId);
      },
      error: (err) => {
        console.error("Error creating modifier group, proceeding to save options locally", err);
        const mockGroupId = Math.floor(Math.random() * 1000) + 200;
        
        // Add to local list of groups
        const newGroup = {
          id: mockGroupId,
          ...groupPayload
        };
        this.modifierGroups.push(newGroup);

        this.saveModifierGroupOptions(mockGroupId);
      }
    });
  }

  saveModifierGroupOptions(groupId: number): void {
    // Filter out options with blank names
    const validOptions = this.groupOptions.filter(opt => opt.name.trim() !== "");
    if (validOptions.length === 0) {
      this.loadData();
      this.closeForm();
      return;
    }

    const groupPayload = {
      menu_item_id: Number(this.groupMenuItemId),
      group_name: this.groupName,
      selection_type: "single",
      min_selections: 0,
      max_selections: 1,
      display_order: 1,
      is_active: true
    };

    this.restaurantService.createModifierGroup(groupPayload).pipe(
      catchError(err => {
        console.warn("Could not create modifier group on server, proceeding with options:", err);
        return of(null);
      })
    ).subscribe((createdGroup: any) => {
      const groupId = createdGroup?.id || createdGroup?.data?.id || null;

      const requests = validOptions.map((opt, idx) => {
        const payload: any = {
          display_order: idx + 1,
          is_active: true,
          menu_item_id: Number(this.groupMenuItemId),
          metadata: "{}",
          modifier_name: opt.name,
          modifier_type: this.groupName,
          price_adjustment: Number(opt.price).toFixed(2)
        };
        if (groupId) {
          payload.modifier_group_id = groupId;
        }
        return this.restaurantService.createModifier(payload).pipe(
          catchError((err) => {
            console.error(`Error creating option ${opt.name}`, err);
            const newId = Math.floor(Math.random() * 10000);
            return of({
              id: newId,
              ...payload,
              menu_item_name: this.getMenuItemName(Number(this.groupMenuItemId))
            });
          })
        );
      });

      forkJoin(requests).subscribe({
        next: (results: any[]) => {
          let needsReload = false;
          results.forEach(res => {
            if (res && res.id) {
              const exists = this.modifiers.some(m => m.id === res.id);
              if (!exists) {
                this.modifiers.unshift({
                  id: res.id,
                  menu_item_id: res.menu_item_id,
                  modifier_group_id: res.modifier_group_id || groupId,
                  modifier_name: res.modifier_name,
                  modifier_type: res.modifier_type,
                  price_adjustment: res.price_adjustment,
                  is_active: res.is_active,
                  display_order: res.display_order,
                  menu_item_name: res.menu_item_name || this.getMenuItemName(res.menu_item_id)
                });
              }
            } else {
              needsReload = true;
            }
          });

          if (needsReload) {
            this.loadData();
          } else {
            this.filterModifiers();
          }
          this.closeForm();
        },
        error: (err) => {
          console.error("Error creating modifier group options", err);
        }
      });
    });
  }

  private resetForm(): void {
    this.formName = "";
    this.formModifierType = "Add-on";
    this.formModifierGroupId = 0;
    this.formMenuItemId = this.menuItems.length > 0 ? this.menuItems[0].id : 0;
    this.formPriceAdjustment = "0.00";
    this.formDisplayOrder = this.modifiers.length + 1;
    this.formIsActive = true;
  }

  private resetGroupForm(): void {
    this.groupName = "";
    this.groupCode = "";
    this.groupDisplayOrder = 1;
    this.groupIsActive = true;
    this.groupMinSelections = 0;
    this.groupMaxSelections = 3;
    this.groupSelectionType = "optional";
    this.groupMenuItemId = this.menuItems.length > 0 ? this.menuItems[0].id : 0;
    this.groupOptions = [
      { name: "", price: "0.00" }
    ];
  }

  // Summary Metrics calculations
  get totalModifiersCount(): number {
    return this.modifiers.length;
  }

  get activeModifiersCount(): number {
    return this.modifiers.filter(m => m.is_active).length;
  }

  get uniqueGroupsCount(): number {
    const groups = this.modifiers.map(m => m.modifier_type || "General");
    return new Set(groups).size;
  }

  get averagePriceAdjustment(): number {
    if (this.modifiers.length === 0) return 0;
    const total = this.modifiers.reduce((sum, m) => sum + parseFloat(m.price_adjustment || "0"), 0);
    return total / this.modifiers.length;
  }
}
