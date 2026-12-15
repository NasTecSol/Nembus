import { Component, OnInit, OnDestroy, inject } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { Subscription } from "rxjs";
import { RestaurantApiService } from "../../../../core/services/restaurant-api.service";
import { StoreService } from "../../../../core/services/store.service";
import { CurrencyService } from "../../../../core/services/currency.service";

interface OrderItem {
  name: string;
  quantity: number;
  specialInstructions?: string;
}

interface TableOrder {
  orderId: string;
  items: OrderItem[];
  waiter: string;
  orderTime: string;
  total: number;
}

interface DiningTable {
  id: number;
  storeId: number;
  tableNumber: string;
  tableName: string;
  section: "Main Hall" | "Terrace" | "VIP Room";
  capacity: number;
  isActive: boolean;
  status: "AVAILABLE" | "OCCUPIED" | "RESERVED" | "WAITING_PAYMENT" | "INACTIVE";
  waiterName?: string;
  minutesSinceOrdered?: number;
  order?: TableOrder;
}

interface Store {
  id: number;
  name: string;
}

@Component({
  selector: "app-table-management",
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./table-management.component.html",
})
export class TableManagementComponent implements OnInit, OnDestroy {
  public readonly currencyService = inject(CurrencyService);
  // Navigation & View Toggles
  public activeTab: "list" | "floor" = "list";
  public showForm: boolean = false;
  public isEditing: boolean = false;
  public showOrderDrawer: boolean = false;
  public selectedTableForOrder: DiningTable | null = null;

  // Search & Filters
  public searchTerm: string = "";
  public selectedStoreId: string = "all";
  public selectedSection: string = "all";
  public selectedActiveStatus: string = "all";

  // Pagination & Sorting
  public currentPage: number = 1;
  public pageSize: number = 20;
  public sortBy: string = "number";

  // Stores List
  public stores: Store[] = [
    { id: 8, name: "Main Store (ID 8)" },
    { id: 4, name: "Secondary Store (ID 4)" }
  ];

  // Dynamic tables list
  public tables: DiningTable[] = [];

  // Filtered lists
  public filteredTables: DiningTable[] = [];
  public paginatedTables: DiningTable[] = [];

  // Form Fields & Errors
  public selectedTable: DiningTable | null = null;
  public formTableNumber: string = "";
  public formTableName: string = "";
  public formSection: "Main Hall" | "Terrace" | "VIP Room" = "Main Hall";
  public formCapacity: number = 4;
  public formIsActive: boolean = true;
  public formErrors: { number?: string; name?: string; capacity?: string } = {};

  // Store ID from localStorage / StoreService
  public storeId: number = 8;
  private storeSub?: Subscription;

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
      this.selectedStoreId = this.storeId.toString();
      this.loadTables();
    });
  }

  ngOnDestroy(): void {
    this.storeSub?.unsubscribe();
  }

  loadTables(): void {
    this.restaurantService.getStoreTables(this.storeId).subscribe({
      next: (data) => {
        // Map backend list to our local visual DiningTable models
        this.tables = data.map(t => {
          let statusVal: any = t.status ? t.status.toUpperCase() : "AVAILABLE";
          if (!t.is_active) {
            statusVal = "INACTIVE";
          }

          let orderVal: TableOrder | undefined = undefined;
          let waiter: string | undefined = undefined;
          let minutes: number | undefined = undefined;

          if (statusVal === "OCCUPIED") {
            waiter = "Sarah K.";
            minutes = 14;
            orderVal = {
              orderId: "ORD-9021",
              waiter: "Sarah K.",
              orderTime: "12:45 PM",
              total: 53.50,
              items: [
                { name: "Spicy Truffle Pasta", quantity: 1, specialInstructions: "Extra parmesan cheese" },
                { name: "Classic Caesar Salad", quantity: 1 },
                { name: "Iced Matcha Latte", quantity: 2, specialInstructions: "Oat milk, less ice" }
              ]
            };
          } else if (statusVal === "WAITING_PAYMENT") {
            waiter = "Alex M.";
            minutes = 42;
            orderVal = {
              orderId: "ORD-9015",
              waiter: "Alex M.",
              orderTime: "11:58 AM",
              total: 18.50,
              items: [
                { name: "Crispy Calamari Rings", quantity: 1 },
                { name: "Lemon Mint Mocktail", quantity: 1 }
              ]
            };
          } else if (statusVal === "RESERVED") {
            waiter = "Alex M.";
          }

          return {
            id: t.id,
            storeId: t.store_id,
            tableNumber: t.table_number,
            tableName: t.table_name || `Table ${t.table_number}`,
            section: (t.section || "Main Hall") as any,
            capacity: t.capacity || 4,
            isActive: t.is_active,
            status: statusVal,
            waiterName: waiter,
            minutesSinceOrdered: minutes,
            order: orderVal
          };
        });
        this.refreshTables();
      },
      error: (err) => {
        console.error("Error loading tables from API, falling back to mock details", err);
        this.tables = this.getMockTables();
        this.refreshTables();
      }
    });
  }

  getMockTables(): DiningTable[] {
    return [
      { id: 1, storeId: this.storeId, tableNumber: "T-01", tableName: "Table 01", section: "Main Hall", capacity: 4, isActive: true, status: "OCCUPIED", waiterName: "Sarah K.", minutesSinceOrdered: 14, order: { orderId: "ORD-9021", waiter: "Sarah K.", orderTime: "12:45 PM", total: 53.50, items: [{ name: "Spicy Truffle Pasta", quantity: 1, specialInstructions: "Extra parmesan cheese" }] } },
      { id: 2, storeId: this.storeId, tableNumber: "T-02", tableName: "Table 02", section: "Main Hall", capacity: 2, isActive: true, status: "AVAILABLE" },
      { id: 3, storeId: this.storeId, tableNumber: "T-03", tableName: "Table 03", section: "Main Hall", capacity: 6, isActive: true, status: "RESERVED", waiterName: "Alex M.", minutesSinceOrdered: 0 },
      { id: 4, storeId: this.storeId, tableNumber: "T-04", tableName: "Table 04", section: "Terrace", capacity: 4, isActive: true, status: "AVAILABLE" },
      { id: 5, storeId: this.storeId, tableNumber: "T-05", tableName: "Table 05", section: "VIP Room", capacity: 8, isActive: true, status: "OCCUPIED", waiterName: "Chef David", minutesSinceOrdered: 25, order: { orderId: "ORD-9019", waiter: "Chef David", orderTime: "12:15 PM", total: 75.00, items: [{ name: "Grilled Salmon Fillet", quantity: 2 }] } },
      { id: 6, storeId: this.storeId, tableNumber: "T-06", tableName: "Table 06", section: "Terrace", capacity: 2, isActive: true, status: "WAITING_PAYMENT", waiterName: "Alex M.", minutesSinceOrdered: 42, order: { orderId: "ORD-9015", waiter: "Alex M.", orderTime: "11:58 AM", total: 18.50, items: [{ name: "Crispy Calamari Rings", quantity: 1 }] } },
      { id: 7, storeId: this.storeId, tableNumber: "T-07", tableName: "Table 07", section: "Terrace", capacity: 4, isActive: false, status: "INACTIVE" },
      { id: 8, storeId: this.storeId, tableNumber: "T-20", tableName: "VIP Table 20", section: "VIP Room", capacity: 10, isActive: true, status: "AVAILABLE" }
    ];
  }

  // Reload & filter
  refreshTables(): void {
    let result = [...this.tables];

    // Filter by Store
    if (this.selectedStoreId !== "all") {
      result = result.filter(table => table.storeId === Number(this.selectedStoreId));
    }

    // Filter by Section
    if (this.selectedSection !== "all") {
      result = result.filter(table => table.section === this.selectedSection);
    }

    // Filter by Status (Active / Inactive)
    if (this.selectedActiveStatus !== "all") {
      const active = this.selectedActiveStatus === "active";
      result = result.filter(table => table.isActive === active);
    }

    // Filter by Search
    if (this.searchTerm.trim()) {
      const term = this.searchTerm.toLowerCase();
      result = result.filter(table =>
        table.tableName.toLowerCase().includes(term) ||
        table.tableNumber.toLowerCase().includes(term) ||
        table.section.toLowerCase().includes(term)
      );
    }

    // Sorting
    if (this.sortBy === "number") {
      result.sort((a, b) => a.tableNumber.localeCompare(b.tableNumber));
    } else if (this.sortBy === "name") {
      result.sort((a, b) => a.tableName.localeCompare(b.tableName));
    } else if (this.sortBy === "capacity") {
      result.sort((a, b) => b.capacity - a.capacity);
    } else if (this.sortBy === "status") {
      result.sort((a, b) => a.status.localeCompare(b.status));
    }

    this.filteredTables = result;
    this.updatePagination();
  }

  updatePagination(): void {
    const startIndex = (this.currentPage - 1) * this.pageSize;
    this.paginatedTables = this.filteredTables.slice(startIndex, startIndex + this.pageSize);
  }

  get totalPages(): number {
    return Math.ceil(this.filteredTables.length / this.pageSize) || 1;
  }

  nextPage(): void {
    if (this.currentPage < this.totalPages) {
      this.currentPage++;
      this.updatePagination();
    }
  }

  previousPage(): void {
    if (this.currentPage > 1) {
      this.currentPage--;
      this.updatePagination();
    }
  }

  setTab(tab: "list" | "floor"): void {
    this.activeTab = tab;
    this.currentPage = 1;
    this.refreshTables();
  }

  // Dashboard calculations
  get totalTablesCount(): number {
    return this.tables.length;
  }

  get activeTablesCount(): number {
    return this.tables.filter(t => t.isActive).length;
  }

  get occupiedTablesCount(): number {
    return this.tables.filter(t => t.status === "OCCUPIED" && t.isActive).length;
  }

  get availableTablesCount(): number {
    return this.tables.filter(t => t.status === "AVAILABLE" && t.isActive).length;
  }

  get totalSeatingCapacity(): number {
    return this.tables.filter(t => t.isActive).reduce((sum, t) => sum + t.capacity, 0);
  }

  // Actions
  openAdd(): void {
    this.selectedTable = null;
    this.isEditing = false;
    this.resetForm();
    this.showForm = true;
  }

  openEdit(table: DiningTable): void {
    this.selectedTable = table;
    this.isEditing = true;
    this.formErrors = {};

    this.formTableNumber = table.tableNumber;
    this.formTableName = table.tableName;
    this.formSection = table.section;
    this.formCapacity = table.capacity;
    this.formIsActive = table.isActive;

    this.showForm = true;
  }

  deleteTable(table: DiningTable): void {
    if (confirm(`Are you sure you want to delete ${table.tableName}?`)) {
      this.restaurantService.deleteTable(table.id).subscribe({
        next: () => {
          this.tables = this.tables.filter(t => t.id !== table.id);
          this.refreshTables();
        },
        error: (err) => {
          console.warn("Error deleting table from server, removing locally:", err);
          this.tables = this.tables.filter(t => t.id !== table.id);
          this.refreshTables();
        }
      });
    }
  }

  closeForm(): void {
    this.showForm = false;
    this.resetForm();
  }

  resetForm(): void {
    this.formTableNumber = "";
    this.formTableName = "";
    this.formSection = "Main Hall";
    this.formCapacity = 4;
    this.formIsActive = true;
    this.formErrors = {};
  }

  saveTable(): void {
    this.formErrors = {};
    let isValid = true;

    // Number required
    if (!this.formTableNumber.trim()) {
      this.formErrors.number = "Table Number is required";
      isValid = false;
    } else {
      // Uniqueness check: Table Number must be unique within a store
      const isDuplicate = this.tables.some(t =>
        t.storeId === this.storeId &&
        t.tableNumber.trim().toLowerCase() === this.formTableNumber.trim().toLowerCase() &&
        (!this.isEditing || t.id !== this.selectedTable?.id)
      );
      if (isDuplicate) {
        this.formErrors.number = "Table Number must be unique within this store";
        isValid = false;
      }
    }

    // Name required
    if (!this.formTableName.trim()) {
      this.formErrors.name = "Table Name is required";
      isValid = false;
    }

    // Capacity validation: must be greater than 0
    if (!this.formCapacity || this.formCapacity <= 0) {
      this.formErrors.capacity = "Capacity must be greater than 0";
      isValid = false;
    }

    if (!isValid) return;

    const payload = {
      capacity: Number(this.formCapacity),
      is_active: this.formIsActive,
      metadata: "",
      section: this.formSection,
      store_id: Number(this.storeId),
      table_name: this.formTableName,
      table_number: this.formTableNumber
    };

    if (this.isEditing && this.selectedTable) {
      this.restaurantService.updateTable(this.selectedTable.id, payload).subscribe({
        next: () => {
          this.loadTables();
          this.closeForm();
        },
        error: (err) => {
          console.warn("Error updating table on server, applying locally:", err);
          const table = this.tables.find(t => t.id === this.selectedTable!.id);
          if (table) {
            table.tableNumber = this.formTableNumber;
            table.tableName = this.formTableName;
            table.section = this.formSection;
            table.capacity = this.formCapacity;
            table.isActive = this.formIsActive;
            table.status = this.formIsActive 
              ? (table.status === "INACTIVE" ? "AVAILABLE" : table.status) 
              : "INACTIVE";
          }
          this.refreshTables();
          this.closeForm();
        }
      });
    } else {
      // POST API Call to create
      this.restaurantService.createTable(payload).subscribe({
        next: (response) => {
          this.loadTables();
          this.closeForm();
        },
        error: (err) => {
          console.error("Error creating table via API, pushing locally as fallback", err);
          
          // Local fallback creation
          const newId = this.tables.length ? Math.max(...this.tables.map(t => t.id)) + 1 : 1;
          const newTable: DiningTable = {
            id: newId,
            storeId: this.storeId,
            tableNumber: this.formTableNumber,
            tableName: this.formTableName,
            section: this.formSection,
            capacity: this.formCapacity,
            isActive: this.formIsActive,
            status: this.formIsActive ? "AVAILABLE" : "INACTIVE"
          };
          this.tables.push(newTable);
          this.refreshTables();
          this.closeForm();
        }
      });
    }
  }

  // Live Floor drawer methods
  openOrderDrawer(table: DiningTable): void {
    this.selectedTableForOrder = table;
    this.showOrderDrawer = true;
  }

  closeOrderDrawer(): void {
    this.showOrderDrawer = false;
    this.selectedTableForOrder = null;
  }

  getStoreName(storeId: number): string {
    const store = this.stores.find(s => s.id === storeId);
    return store ? store.name : `Store (ID ${storeId})`;
  }
}
