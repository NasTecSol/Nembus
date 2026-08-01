import { Component, OnInit } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";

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
export class MenuCategoriesComponent implements OnInit {
  public searchTerm: string = "";
  public categories: MenuCategory[] = [
    { id: 1, name: "Mains", icon: "restaurant", itemsCount: 15, order: 1, isActive: true },
    { id: 2, name: "Appetizers", icon: "flatware", itemsCount: 8, order: 2, isActive: true },
    { id: 3, name: "Drinks", icon: "local_bar", itemsCount: 12, order: 3, isActive: true },
    { id: 4, name: "Desserts", icon: "cake", itemsCount: 6, order: 4, isActive: true },
    { id: 5, name: "Specials", icon: "stars", itemsCount: 4, order: 5, isActive: false },
  ];

  public filteredCategories: MenuCategory[] = [];
  public showAddModal: boolean = false;

  // Form properties
  public newCategoryName: string = "";
  public newCategoryIcon: string = "restaurant";
  public newCategoryOrder: number = 1;

  ngOnInit(): void {
    this.filterCategories();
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
    this.showAddModal = true;
    this.newCategoryOrder = this.categories.length + 1;
  }

  closeAddCategory(): void {
    this.showAddModal = false;
    this.newCategoryName = "";
    this.newCategoryIcon = "restaurant";
  }

  saveCategory(): void {
    if (!this.newCategoryName) return;

    const newId = this.categories.length ? Math.max(...this.categories.map(c => c.id)) + 1 : 1;
    const newCat: MenuCategory = {
      id: newId,
      name: this.newCategoryName,
      icon: this.newCategoryIcon,
      itemsCount: 0,
      order: this.newCategoryOrder,
      isActive: true
    };

    this.categories.push(newCat);
    this.filterCategories();
    this.closeAddCategory();
  }
}
