import { CommonModule } from "@angular/common";
import { HttpClient } from "@angular/common/http";
import { Component, OnInit } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { TranslateModule } from "@ngx-translate/core";
import { ToastyService } from "../../../../core/services/toasty.service";
import { ERP_UI_KIT } from "../../../../shared/ui-kit";
import { environment } from "../../../../../environments/environment";

export type PriceListStatusFilter = "All Statuses" | "Active" | "Inactive";
export type PriceListTypeFilter = "All Types" | "retail" | "wholesale" | "promotional";

export interface PriceListApiItem {
  id: number;
  name: string;
  code: string;
  price_list_type: string;
  currency_code: string;
  valid_from: string;
  valid_to: string | null;
  is_default: boolean;
  is_active: boolean;
  metadata?: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
}

@Component({
  selector: "app-price-list-mgmt",
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ...ERP_UI_KIT],
  templateUrl: "./price-list-mgmt.component.html",
  styleUrl: "./price-list-mgmt.component.scss",
})
export class PriceListMgmtComponent implements OnInit {
  public submenuId = 47;
  public submenuName = "Price List Management";
  public submenuCode = "price_list_mgmt";

  private readonly apiUrl = environment.baseUrl;

  // Filter & Search bindings
  public searchTerm = "";
  public selectedStatus: PriceListStatusFilter = "All Statuses";
  public selectedType: PriceListTypeFilter = "All Types";

  // Pagination
  public currentPage = 1;
  public limit = 10;
  public readonly pageSizeOptions = [10, 20, 50, 100];

  // Component States
  public isLoading = false;
  public errorMessage = "";
  public rawPriceLists: PriceListApiItem[] = [];
  public filteredPriceLists: PriceListApiItem[] = [];
  public paginatedPriceLists: PriceListApiItem[] = [];

  constructor(
    private readonly http: HttpClient,
    private readonly router: Router,
    private readonly toasty: ToastyService
  ) {}

  public ngOnInit(): void {
    this.fetchPriceLists();
  }

  public get showingFrom(): number {
    return this.filteredPriceLists.length === 0 ? 0 : (this.currentPage - 1) * this.limit + 1;
  }

  public get showingTo(): number {
    return Math.min(this.currentPage * this.limit, this.filteredPriceLists.length);
  }

  public get totalPages(): number {
    return Math.max(1, Math.ceil(this.filteredPriceLists.length / this.limit));
  }

  public get canGoPrevious(): boolean {
    return this.currentPage > 1;
  }

  public get canGoNext(): boolean {
    return this.currentPage < this.totalPages;
  }

  public get pageTokens(): Array<number | "..."> {
    const total = this.totalPages;
    if (total <= 7) {
      return Array.from({ length: total }, (_, index) => index + 1);
    }

    const tokens: Array<number | "..."> = [1];
    const start = Math.max(2, this.currentPage - 1);
    const end = Math.min(total - 1, this.currentPage + 1);

    if (start > 2) {
      tokens.push("...");
    }

    for (let page = start; page <= end; page += 1) {
      tokens.push(page);
    }

    if (end < total - 1) {
      tokens.push("...");
    }

    tokens.push(total);
    return tokens;
  }

  // Summary Metrics
  public get activeRate(): number {
    if (this.rawPriceLists.length === 0) {
      return 0;
    }
    const activeCount = this.rawPriceLists.filter((item) => item.is_active).length;
    return Math.round((activeCount / this.rawPriceLists.length) * 100);
  }

  public get defaultListName(): string {
    const defaultList = this.rawPriceLists.find((item) => item.is_default);
    return defaultList ? defaultList.name : "None Configured";
  }

  public get validityAlertCount(): number {
    return this.rawPriceLists.filter((item) => item.valid_to !== null).length;
  }

  public fetchPriceLists(): void {
    this.isLoading = true;
    this.errorMessage = "";

    this.http.get<any>(`${this.apiUrl}/api/price-lists/active`).subscribe({
      next: (response) => {
        const data = response.data || response;
        if (Array.isArray(data)) {
          this.rawPriceLists = data;
        } else {
          this.rawPriceLists = [];
        }
        this.applyFilters();
        this.isLoading = false;
      },
      error: (error: unknown) => {
        console.error("Failed to fetch price lists:", error);
        this.errorMessage = "Unable to load price lists. Please try again.";
        this.rawPriceLists = [];
        this.applyFilters();
        this.isLoading = false;
      },
    });
  }

  public applyFilters(): void {
    const search = this.searchTerm.trim().toLowerCase();

    this.filteredPriceLists = this.rawPriceLists.filter((item) => {
      // 1. Search text filter
      const matchesSearch =
        search === "" ||
        item.name.toLowerCase().includes(search) ||
        item.code.toLowerCase().includes(search);

      // 2. Status filter
      let matchesStatus = true;
      if (this.selectedStatus === "Active") {
        matchesStatus = item.is_active;
      } else if (this.selectedStatus === "Inactive") {
        matchesStatus = !item.is_active;
      }

      // 3. Type filter
      const matchesType =
        this.selectedType === "All Types" ||
        item.price_list_type.toLowerCase() === this.selectedType.toLowerCase();

      return matchesSearch && matchesStatus && matchesType;
    });

    // Reset page if filtering leads to out-of-bounds page
    const totalPages = this.totalPages;
    if (this.currentPage > totalPages) {
      this.currentPage = totalPages;
    }

    this.paginate();
  }

  public paginate(): void {
    const startIndex = (this.currentPage - 1) * this.limit;
    const endIndex = startIndex + this.limit;
    this.paginatedPriceLists = this.filteredPriceLists.slice(startIndex, endIndex);
  }

  public onSearchChange(): void {
    this.currentPage = 1;
    this.applyFilters();
  }

  public onFilterChange(): void {
    this.currentPage = 1;
    this.applyFilters();
  }

  public onPageSizeChange(): void {
    this.currentPage = 1;
    this.applyFilters();
  }

  public clearFilters(): void {
    this.searchTerm = "";
    this.selectedStatus = "All Statuses";
    this.selectedType = "All Types";
    this.currentPage = 1;
    this.applyFilters();
  }

  public goToPreviousPage(): void {
    if (this.canGoPrevious) {
      this.currentPage -= 1;
      this.paginate();
    }
  }

  public goToNextPage(): void {
    if (this.canGoNext) {
      this.currentPage += 1;
      this.paginate();
    }
  }

  public setPage(page: number): void {
    if (page === this.currentPage || page < 1 || page > this.totalPages) {
      return;
    }
    this.currentPage = page;
    this.paginate();
  }

  public goToAddPriceList(): void {
    void this.router.navigate(["/products/price-lists/new"]);
  }

  public goToEditPriceList(id: number): void {
    void this.router.navigate(["/products/price-lists/edit", id]);
  }

  public deletePriceList(id: number, name: string): void {
    if (!confirm(`Are you sure you want to delete the price list "${name}"?`)) {
      return;
    }

    this.isLoading = true;
    this.http.delete(`${this.apiUrl}/api/price-lists/${id}`).subscribe({
      next: () => {
        this.toasty.success("Price list deleted successfully");
        this.fetchPriceLists();
      },
      error: (error: unknown) => {
        console.error("Failed to delete price list:", error);
        this.toasty.error("Failed to delete price list. Please try again.");
        this.isLoading = false;
      },
    });
  }

  public trackById(_index: number, item: PriceListApiItem): number {
    return item.id;
  }
}
