import { CommonModule } from "@angular/common";
import { Component, OnInit } from "@angular/core";
import { Router } from "@angular/router";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";

interface Tenant {
  id: string;
  tenant_name: string;
  slug: string;
  db_conn_str: string;
  is_active: boolean;
  settings: any;
  created_at: Date;
  updated_at: Date;
}

@Component({
  selector: 'app-tenant-list',
  imports: [CommonModule, TranslateModule],
  templateUrl: './tenant-list.component.html',
  styleUrl: './tenant-list.component.scss'
})
export class TenantListComponent {
tenants: Tenant[] = [];
  filteredTenants: Tenant[] = [];
  searchQuery: string = "";
  statusFilter: string = "all";
  showConfirmModal: boolean = false;
  selectedTenant: Tenant | null = null;
  selectedIds: number[] = [];
  dropdownOpenId: number | null = null;
  submenuId = 5;
  submenuName = 'Tenant List';
  submenuCode = 'tenant_list';

  constructor(private router: Router) {}

    ngOnInit(): void {
    this.loadTenants();
  }

  loadTenants(): void {
    // Mock data - Replace with actual API call
    this.tenants = [
      {
        id: "550e8400-e29b-41d4-a716-446655440001",
        tenant_name: "Northstar Retail Group",
        slug: "northstar",
        db_conn_str: "postgresql://user:pass@localhost:5432/northstar_db",
        is_active: true,
        settings: {
          theme: "default",
          features: ["pos", "inventory", "reports"],
        },
        created_at: new Date("2024-01-15"),
        updated_at: new Date("2024-12-20"),
      },
      {
        id: "550e8400-e29b-41d4-a716-446655440002",
        tenant_name: "Urban Outfitters Local",
        slug: "urban-outfitters",
        db_conn_str: "postgresql://user:pass@localhost:5432/urban_db",
        is_active: true,
        settings: {
          theme: "modern",
          features: ["pos", "inventory"],
        },
        created_at: new Date("2024-02-10"),
        updated_at: new Date("2025-01-10"),
      },
      {
        id: "550e8400-e29b-41d4-a716-446655440003",
        tenant_name: "Mom & Pop Corner Store",
        slug: "mompop",
        db_conn_str: "postgresql://user:pass@localhost:5432/mompop_db",
        is_active: false,
        settings: {
          theme: "classic",
          features: ["pos"],
        },
        created_at: new Date("2023-11-05"),
        updated_at: new Date("2024-06-15"),
      },
      {
        id: "550e8400-e29b-41d4-a716-446655440004",
        tenant_name: "Global Tech Supplies",
        slug: "globaltech",
        db_conn_str: "postgresql://user:pass@localhost:5432/globaltech_db",
        is_active: true,
        settings: {
          theme: "enterprise",
          features: ["pos", "inventory", "reports", "analytics"],
        },
        created_at: new Date("2024-03-20"),
        updated_at: new Date("2025-01-15"),
      },
      {
        id: "550e8400-e29b-41d4-a716-446655440005",
        tenant_name: "Fashion Forward Boutique",
        slug: "fashionforward",
        db_conn_str: "postgresql://user:pass@localhost:5432/fashion_db",
        is_active: true,
        settings: {
          theme: "elegant",
          features: ["pos", "inventory", "crm"],
        },
        created_at: new Date("2024-12-01"),
        updated_at: new Date("2025-01-20"),
      },
      {
        id: "550e8400-e29b-41d4-a716-446655440006",
        tenant_name: "Quick Mart Express",
        slug: "quickmart",
        db_conn_str: "postgresql://user:pass@localhost:5432/quickmart_db",
        is_active: false,
        settings: {
          theme: "default",
          features: ["pos"],
        },
        created_at: new Date("2023-08-12"),
        updated_at: new Date("2024-10-05"),
      },
    ];

    this.filteredTenants = [...this.tenants];
  }

  filterTenants(): void {
    let filtered = [...this.tenants];

    // Filter by search query
    if (this.searchQuery.trim()) {
      const query = this.searchQuery.toLowerCase();
      filtered = filtered.filter(
        (tenant) =>
          tenant.tenant_name.toLowerCase().includes(query) ||
          tenant.slug.toLowerCase().includes(query)
      );
    }

    // Filter by status
    if (this.statusFilter !== "all") {
      const isActive = this.statusFilter === "active";
      filtered = filtered.filter((tenant) => tenant.is_active === isActive);
    }

    this.filteredTenants = filtered;
  }

  getTenantInitial(name: string): string {
    return name.charAt(0).toUpperCase();
  }

  formatDate(date: Date): string {
    const now = new Date();
    const diff = now.getTime() - new Date(date).getTime();
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));

    if (days === 0) return "Today";
    if (days === 1) return "Yesterday";
    if (days < 7) return `${days} days ago`;
    if (days < 30) return `${Math.floor(days / 7)} weeks ago`;
    if (days < 365) return `${Math.floor(days / 30)} months ago`;
    return `${Math.floor(days / 365)} years ago`;
  }

  getTotalTenants(): number {
    return this.tenants.length;
  }

  getActiveTenants(): number {
    return this.tenants.filter((t) => t.is_active).length;
  }

  getInactiveTenants(): number {
    return this.tenants.filter((t) => !t.is_active).length;
  }

  getTenantsThisMonth(): number {
    const now = new Date();
    const thisMonth = now.getMonth();
    const thisYear = now.getFullYear();

    return this.tenants.filter((t) => {
      const created = new Date(t.created_at);
      return (
        created.getMonth() === thisMonth && created.getFullYear() === thisYear
      );
    }).length;
  }

  addTenant(): void {
    // Navigate to add tenant page
    this.router.navigate(["/admin/tenants/new"]);
  }

  editConfiguration(tenantId: string): void {
    // Navigate to tenant configuration page
    this.router.navigate(["/admin/tenants/config", tenantId]);
  }

  toggleTenantStatus(tenant: Tenant): void {
    this.selectedTenant = tenant;
    this.showConfirmModal = true;
  }

  confirmStatusChange(): void {
    if (this.selectedTenant) {
      // Update tenant status
      this.selectedTenant.is_active = !this.selectedTenant.is_active;
      this.selectedTenant.updated_at = new Date();

      // TODO: Call API to update tenant status
      // this.tenantService.updateTenantStatus(this.selectedTenant.id, this.selectedTenant.is_active)
      //   .subscribe(() => {
      //     this.loadTenants();
      //   });

      this.showConfirmModal = false;
      this.selectedTenant = null;
      this.filterTenants();
    }
  }

  cancelStatusChange(): void {
    this.showConfirmModal = false;
    this.selectedTenant = null;
  }
}

