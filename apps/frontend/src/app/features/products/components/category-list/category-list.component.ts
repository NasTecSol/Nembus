import { CommonModule } from "@angular/common";
import { Component, OnDestroy, OnInit } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { TranslateModule } from "@ngx-translate/core";
import { ProductService } from "../../../../core/services/product.service";
import { ERP_UI_KIT } from "../../../../shared/ui-kit";

type CategoryLevelFilter = "All Levels" | "Parents Only";

interface CategoryApiItem {
  category_id?: number;
  category_code?: string;
  category_name?: string;
  parent_category_id?: number | null;
  parent_category_name?: string | null;
  product_count?: number;
  in_stock_count?: number;
  category_metadata?: string;
  [key: string]: unknown;
}

interface CategoryChild {
  id: number;
  name: string;
  code: string;
  parentId: number;
  parentName: string;
  productCount: number;
  inStockCount: number;
  isActive: boolean;
  metadataRaw?: string;
}

interface CategoryParent {
  id: number;
  name: string;
  code: string;
  productCount: number;
  inStockCount: number;
  isActive: boolean;
  children: CategoryChild[];
}

interface CategoryParentView extends CategoryParent {
  visibleChildren: CategoryChild[];
}

@Component({
  selector: "app-category-list",
  imports: [CommonModule, FormsModule, TranslateModule, ...ERP_UI_KIT],
  templateUrl: "./category-list.component.html",
  styleUrl: "./category-list.component.scss",
})
export class CategoryListComponent implements OnInit, OnDestroy {
  private searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  public readonly levelOptions: CategoryLevelFilter[] = [
    "All Levels",
    "Parents Only",
  ];

  public searchTerm = "";
  public levelFilter: CategoryLevelFilter = "All Levels";
  public activeOnly = false;
  public isLoading = false;
  public errorMessage = "";

  public parentGroups: CategoryParent[] = [];
  public visibleParents: CategoryParentView[] = [];
  public expandedParentIds = new Set<number>();

  submenuId = 43;
  submenuName = "Category List";
  submenuCode = "category_list";

  constructor(
    private readonly productService: ProductService,
    private readonly router: Router
  ) {}

  public ngOnInit(): void {
    this.fetchCategories();
  }

  public ngOnDestroy(): void {
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
    }
  }

  public get totalCategories(): number {
    return this.parentGroups.reduce(
      (sum, parent) => sum + 1 + parent.children.length,
      0
    );
  }

  public get visibleCategoryCount(): number {
    return this.visibleParents.reduce(
      (sum, parent) => sum + 1 + parent.visibleChildren.length,
      0
    );
  }

  public get areAllExpanded(): boolean {
    const expandableParents = this.visibleParents.filter(
      (parent) => parent.visibleChildren.length > 0
    );
    if (expandableParents.length === 0) {
      return false;
    }
    return expandableParents.every((parent) =>
      this.expandedParentIds.has(parent.id)
    );
  }

  public onSearchChange(): void {
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
    }

    this.searchDebounceTimer = setTimeout(() => {
      this.applyFilters();
    }, 200);
  }

  public onLevelChange(): void {
    this.applyFilters();
  }

  public toggleActiveOnly(): void {
    this.activeOnly = !this.activeOnly;
    this.applyFilters();
  }

  public toggleExpandAll(): void {
    const expandableParents = this.visibleParents.filter(
      (parent) => parent.visibleChildren.length > 0
    );

    if (expandableParents.length === 0) {
      return;
    }

    if (this.areAllExpanded) {
      this.expandedParentIds.clear();
      return;
    }

    this.expandedParentIds = new Set(
      expandableParents.map((parent) => parent.id)
    );
  }

  public toggleParent(parentId: number): void {
    if (this.expandedParentIds.has(parentId)) {
      this.expandedParentIds.delete(parentId);
      return;
    }

    this.expandedParentIds.add(parentId);
  }

  public isParentExpanded(parentId: number): boolean {
    return this.expandedParentIds.has(parentId);
  }

  public goToAddCategory(): void {
    void this.router.navigate(["/products/categories/new"]);
  }

  public goToEditCategory(id: number): void {
    void this.router.navigate(["/products/categories/edit", id]);
  }

  public refresh(): void {
    this.fetchCategories();
  }

  public trackByParentId(_index: number, parent: CategoryParentView): number {
    return parent.id;
  }

  public trackByChildId(_index: number, child: CategoryChild): number {
    return child.id;
  }

  public getCategoryAvatar(name: string, code: string): string {
    const normalized = (name || "").replace(/[^a-zA-Z0-9]/g, "").trim();
    if (normalized.length > 0) {
      return normalized.charAt(0).toUpperCase();
    }

    const codeTrimmed = (code || "").trim();
    return codeTrimmed.length > 0 ? codeTrimmed.charAt(0).toUpperCase() : "C";
  }

  private async fetchCategories(): Promise<void> {
    this.isLoading = true;
    this.errorMessage = "";

    try {
      const apiCategories = (await this.productService.getCategories()) as CategoryApiItem[];
      this.parentGroups = this.buildHierarchy(apiCategories);
      this.applyFilters(true);
    } catch (error: unknown) {
      console.error("Failed to load categories:", error);
      this.parentGroups = [];
      this.visibleParents = [];
      this.errorMessage = "Unable to load categories. Please try again.";
    } finally {
      this.isLoading = false;
    }
  }

  private buildHierarchy(items: CategoryApiItem[]): CategoryParent[] {
    const parentMap = new Map<number, CategoryParent>();

    items.forEach((item) => {
      const id = this.parseNumber(item.category_id);
      if (id === null) {
        return;
      }

      const name = this.getString(item.category_name, `Category ${id}`);
      const code = this.getString(
        item.category_code,
        this.slugToCode(name, id)
      );

      const productCount = this.parseNumber(item.product_count) ?? 0;
      const inStockCount = this.parseNumber(item.in_stock_count) ?? 0;

      const parentId = this.parseNumber(item.parent_category_id);
      const parentNameRaw = this.getString(
        item.parent_category_name,
        "Uncategorized"
      );

      if (parentId === null) {
        const existing = parentMap.get(id);
        if (existing) {
          existing.name = name;
          existing.code = code;
          existing.productCount = Math.max(existing.productCount, productCount);
          existing.inStockCount = Math.max(existing.inStockCount, inStockCount);
          existing.children = existing.children.map((child) => ({
            ...child,
            parentName: name,
          }));
        } else {
          parentMap.set(id, {
            id,
            name,
            code,
            productCount,
            inStockCount,
            isActive: false,
            children: [],
          });
        }

        return;
      }

      const parent = parentMap.get(parentId) ?? {
        id: parentId,
        name: parentNameRaw,
        code: this.slugToCode(parentNameRaw, parentId),
        productCount: 0,
        inStockCount: 0,
        isActive: false,
        children: [],
      };

      const child: CategoryChild = {
        id,
        name,
        code,
        parentId,
        parentName: parent.name,
        productCount,
        inStockCount,
        isActive: this.isRowActive(productCount, inStockCount),
        metadataRaw: typeof item.category_metadata === "string" ? item.category_metadata : undefined,
      };

      parent.children.push(child);
      parentMap.set(parentId, parent);
    });

    const parents = Array.from(parentMap.values()).map((parent) => {
      const childProductCount = parent.children.reduce(
        (sum, child) => sum + child.productCount,
        0
      );
      const childInStockCount = parent.children.reduce(
        (sum, child) => sum + child.inStockCount,
        0
      );

      if (parent.productCount === 0 && childProductCount > 0) {
        parent.productCount = childProductCount;
      }

      if (parent.inStockCount === 0 && childInStockCount > 0) {
        parent.inStockCount = childInStockCount;
      }

      parent.isActive = this.isRowActive(
        parent.productCount,
        parent.inStockCount
      ) || parent.children.some((child) => child.isActive);

      parent.children.sort((a, b) => a.name.localeCompare(b.name));
      return parent;
    });

    parents.sort((a, b) => a.name.localeCompare(b.name));
    return parents;
  }

  private applyFilters(resetExpansion = false): void {
    const query = this.searchTerm.trim().toLowerCase();
    const activeOnly = this.activeOnly;
    const showChildren = this.levelFilter === "All Levels";

    const results: CategoryParentView[] = [];

    for (const parent of this.parentGroups) {
      const parentMatches = this.matchesQuery(query, [
        parent.name,
        parent.code,
      ]);

      let visibleChildren = parent.children.filter((child) =>
        this.matchesQuery(query, [child.name, child.code, child.parentName])
      );

      if (activeOnly) {
        visibleChildren = visibleChildren.filter((child) => child.isActive);
      }

      const hasVisibleChildren = visibleChildren.length > 0;
      const parentActive = parent.isActive;
      const passesActiveFilter = !activeOnly || parentActive || hasVisibleChildren;
      const shouldIncludeParent = passesActiveFilter && (parentMatches || hasVisibleChildren);

      if (!shouldIncludeParent) {
        continue;
      }

      results.push({
        ...parent,
        visibleChildren: showChildren ? visibleChildren : [],
      });
    }

    this.visibleParents = results;
    this.syncExpandedWithVisible(resetExpansion);
  }

  private syncExpandedWithVisible(resetExpansion: boolean): void {
    if (resetExpansion) {
      this.expandedParentIds.clear();
    }

    const visibleIds = new Set(this.visibleParents.map((parent) => parent.id));
    for (const id of Array.from(this.expandedParentIds)) {
      if (!visibleIds.has(id)) {
        this.expandedParentIds.delete(id);
      }
    }
  }

  private matchesQuery(query: string, values: Array<string | null | undefined>): boolean {
    if (query.length === 0) {
      return true;
    }

    return values.some((value) =>
      (value ?? "").toLowerCase().includes(query)
    );
  }

  private isRowActive(productCount: number, inStockCount: number): boolean {
    if (inStockCount > 0) {
      return true;
    }
    return productCount > 0;
  }

  private slugToCode(name: string, id: number): string {
    const base = (name || "").trim().toUpperCase().replace(/\s+/g, "_");
    if (base.length > 0) {
      return base;
    }
    return `CAT_${id}`;
  }

  private getString(value: unknown, fallback: string): string {
    if (typeof value !== "string") {
      return fallback;
    }

    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }

  private parseNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === "") {
      return null;
    }

    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
}
