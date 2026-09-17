import { Component, OnInit, OnDestroy } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { Subscription } from "rxjs";
import { RestaurantApiService } from "../../../../core/services/restaurant-api.service";
import { StoreService } from "../../../../core/services/store.service";

interface MenuCategory {
  id: number;
  name: string;
  icon: string;
  itemsCount: number;
  order: number;
  isActive: boolean;
}

@Component({
  selector: "app-menu-categories",
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./menu-categories.component.html",
})
export class MenuCategoriesComponent implements OnInit, OnDestroy {
  public searchTerm: string = "";
  public categories: MenuCategory[] = [];
  public filteredCategories: MenuCategory[] = [];
  
  // Navigation & Page State
  public showForm: boolean = false;
  public isEditing: boolean = false;

  // Store ID from localStorage / StoreService
  public storeId: number = 8;
  private storeSub?: Subscription;

  // Form properties
  public selectedCategory: MenuCategory | null = null;
  public formName: string = "";
  public formCode: string = "";
  public formDescription: string = "";
  public formIcon: string = "restaurant";
  public formDisplayOrder: number = 1;
  public formIsActive: boolean = true;

  constructor(
    private restaurantService: RestaurantApiService,
    private storeService: StoreService
  ) {}

  ngOnInit(): void {
    this.storeSub = this.storeService.storeData$.subscribe((store) => {
      if (store && store.id) {
        this.storeId = Number(store.id);
      } else {
        const storedStoreId = localStorage.getItem("store_id");
        this.storeId = storedStoreId ? parseInt(storedStoreId, 10) : 8;
      }
      this.loadCategories();
    });
  }

  ngOnDestroy(): void {
    this.storeSub?.unsubscribe();
  }

  loadCategories(): void {
    this.restaurantService.getMenuCategories(this.storeId).subscribe({
      next: (data) => {
        this.categories = data.map(c => ({
          id: c.id,
          name: c.name,
          icon: c.icon || "restaurant",
          itemsCount: 0, // Dynamic item count can be fetched or calculated if needed
          order: c.display_order || 0,
          isActive: c.is_active
        }));
        this.filterCategories();
      },
      error: (err) => {
        console.error("Error loading categories", err);
        // Fallback mock items
        this.categories = [
          { id: 1, name: "Mains", icon: "restaurant", itemsCount: 15, order: 1, isActive: true },
          { id: 2, name: "Appetizers", icon: "flatware", itemsCount: 8, order: 2, isActive: true },
          { id: 3, name: "Drinks", icon: "local_bar", itemsCount: 12, order: 3, isActive: true },
          { id: 4, name: "Desserts", icon: "cake", itemsCount: 6, order: 4, isActive: true },
          { id: 5, name: "Specials", icon: "stars", itemsCount: 4, order: 5, isActive: false },
        ];
        this.filterCategories();
      }
    });
  }

  filterCategories(): void {
    if (!this.searchTerm.trim()) {
      this.filteredCategories = [...this.categories];
    } else {
      this.filteredCategories = this.categories.filter(cat =>
        cat.name.toLowerCase().includes(this.searchTerm.toLowerCase())
      );
    }
    this.sortCategories();
  }

  sortCategories(): void {
    this.filteredCategories.sort((a, b) => a.order - b.order);
  }

  toggleActive(cat: MenuCategory): void {
    cat.isActive = !cat.isActive;
  }

  moveUp(cat: MenuCategory): void {
    if (cat.order > 1) {
      const prev = this.categories.find(c => c.order === cat.order - 1);
      if (prev) {
        prev.order++;
      }
      cat.order--;
      this.filterCategories();
    }
  }

  moveDown(cat: MenuCategory): void {
    const maxOrder = Math.max(...this.categories.map(c => c.order));
    if (cat.order < maxOrder) {
      const next = this.categories.find(c => c.order === cat.order + 1);
      if (next) {
        next.order--;
      }
      cat.order++;
      this.filterCategories();
    }
  }

  openAddCategory(): void {
    this.selectedCategory = null;
    this.isEditing = false;
    this.resetForm();
    this.showForm = true;
  }

  closeAddCategory(): void {
    this.showForm = false;
    this.resetForm();
  }

  saveCategory(): void {
    if (!this.formName) return;

    const payload = {
      category_level: 0,
      code: this.formCode || "CAT-" + this.formName.toUpperCase().replace(/\s+/g, "_"),
      description: this.formDescription,
      display_order: Number(this.formDisplayOrder),
      icon: this.formIcon,
      image_url: "",
      is_active: this.formIsActive,
      metadata: "{}",
      name: this.formName,
      parent_category_id: null,
      store_id: Number(this.storeId)
    };

    this.restaurantService.createMenuCategory(payload).subscribe({
      next: () => {
        this.loadCategories();
        this.closeAddCategory();
      },
      error: (err) => {
        console.error("Error creating category via API, pushing locally as fallback", err);
        const newId = this.categories.length ? Math.max(...this.categories.map(c => c.id)) + 1 : 1;
        const newCat: MenuCategory = {
          id: newId,
          name: this.formName,
          icon: this.formIcon,
          itemsCount: 0,
          order: Number(this.formDisplayOrder),
          isActive: this.formIsActive
        };
        this.categories.push(newCat);
        this.filterCategories();
        this.closeAddCategory();
      }
    });
  }

  private resetForm(): void {
    this.formName = "";
    this.formCode = "";
    this.formDescription = "";
    this.formIcon = "restaurant";
    this.formDisplayOrder = this.categories.length + 1;
    this.formIsActive = true;
  }
}
