import { Component,OnInit  } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { FormsModule } from '@angular/forms';

interface Submenu {
  id: string;
  label: string;
}

interface Menu {
  id: string;
  label: string;
  submenus?: Submenu[];
}

interface Module {
  id: string;
  name: string;
  menus: Menu[];
}

interface RoleTemplate {
  id: string;
  name: string;
  description: string;
  userCount: number;
  icon: string;
}




@Component({
  selector: 'app-add-role',
  standalone: true,
  imports: [CommonModule, TranslateModule,FormsModule],
  templateUrl: './add-role.component.html',
  styleUrl: './add-role.component.scss'
})
export class AddRoleComponent implements OnInit {
  roleName: string = '';
  roleDescription: string = '';
  selectedTemplate: string | null = null;
  permissionScope: 'all' | 'own_store' | 'specific' = 'all';
  expandedModules: Set<string> = new Set();
  expandedMenus: Set<string> = new Set();
  permissions: Set<string> = new Set();
  activeTab: 'visual' | 'list' = 'visual';

  roleTemplates: RoleTemplate[] = [
    {
      id: 'store_manager',
      name: 'Store Manager',
      description: 'Full access to store operations, inventory, and POS',
      userCount: 12,
      icon: 'fa-store',
    },
    {
      id: 'cashier',
      name: 'Cashier',
      description: 'POS access, customer management, basic reporting',
      userCount: 28,
      icon: 'fa-dollar-sign',
    },
    {
      id: 'inventory_manager',
      name: 'Inventory Manager',
      description: 'Inventory, products, suppliers, purchase orders',
      userCount: 8,
      icon: 'fa-box',
    },
    {
      id: 'accountant',
      name: 'Accountant',
      description: 'Financial reports, analytics, audit logs',
      userCount: 3,
      icon: 'fa-calculator',
    },
  ];

  modules: Module[] = [
    {
      id: 'sales',
      name: 'Sales Management',
      menus: [
        {
          id: 'pos',
          label: 'Point of Sale',
          submenus: [
            { id: 'pos_create', label: 'Create Sale' },
            { id: 'pos_view', label: 'View Sales' },
            { id: 'pos_void', label: 'Void Transaction' },
          ],
        },
        {
          id: 'invoices',
          label: 'Invoices',
          submenus: [
            { id: 'invoice_create', label: 'Create Invoice' },
            { id: 'invoice_view', label: 'View Invoices' },
            { id: 'invoice_edit', label: 'Edit Invoice' },
            { id: 'invoice_delete', label: 'Delete Invoice' },
            { id: 'invoice_print', label: 'Print Invoice' },
          ],
        },
        {
          id: 'quotes',
          label: 'Quotations',
          submenus: [
            { id: 'quote_create', label: 'Create Quote' },
            { id: 'quote_convert', label: 'Convert to Invoice' },
          ],
        },
        {
          id: 'returns',
          label: 'Returns & Refunds',
          submenus: [
            { id: 'return_create', label: 'Create Return' },
            { id: 'return_approve', label: 'Approve Return' },
            { id: 'refund_process', label: 'Process Refund' },
            { id: 'return_report', label: 'Return Reports' },
          ],
        },
      ],
    },
    {
      id: 'inventory',
      name: 'Inventory Management',
      menus: [
        {
          id: 'products',
          label: 'Products',
          submenus: [
            { id: 'product_add', label: 'Add Product' },
            { id: 'product_edit', label: 'Edit Product' },
            { id: 'product_delete', label: 'Delete Product' },
            { id: 'product_import', label: 'Import Products' },
            { id: 'product_export', label: 'Export Products' },
            { id: 'product_pricing', label: 'Manage Pricing' },
          ],
        },
        {
          id: 'stock',
          label: 'Stock Management',
          submenus: [
            { id: 'stock_view', label: 'View Stock Levels' },
            { id: 'stock_adjust', label: 'Stock Adjustment' },
            { id: 'stock_transfer', label: 'Stock Transfer' },
            { id: 'stock_count', label: 'Stock Count' },
          ],
        },
        {
          id: 'suppliers',
          label: 'Suppliers',
          submenus: [
            { id: 'supplier_add', label: 'Add Supplier' },
            { id: 'supplier_edit', label: 'Edit Supplier' },
            { id: 'supplier_view', label: 'View Suppliers' },
          ],
        },
        {
          id: 'purchase_orders',
          label: 'Purchase Orders',
          submenus: [
            { id: 'po_create', label: 'Create PO' },
            { id: 'po_approve', label: 'Approve PO' },
            { id: 'po_receive', label: 'Receive Items' },
            { id: 'po_cancel', label: 'Cancel PO' },
            { id: 'po_report', label: 'PO Reports' },
          ],
        },
      ],
    },
    {
      id: 'reports',
      name: 'Reports & Analytics',
      menus: [
        { id: 'sales_reports', label: 'Sales Reports' },
        { id: 'inventory_reports', label: 'Inventory Reports' },
        { id: 'financial_reports', label: 'Financial Reports' },
        { id: 'custom_reports', label: 'Custom Reports' },
      ],
    },
    {
      id: 'users',
      name: 'User Management',
      menus: [
        {
          id: 'user_list',
          label: 'User List',
          submenus: [
            { id: 'user_add', label: 'Add User' },
            { id: 'user_edit', label: 'Edit User' },
          ],
        },
        { id: 'roles', label: 'Roles & Permissions' },
        { id: 'activity_log', label: 'Activity Log' },
      ],
    },
    {
      id: 'settings',
      name: 'Settings',
      menus: [
        { id: 'general', label: 'General Settings' },
        { id: 'payment', label: 'Payment Methods' },
        { id: 'tax', label: 'Tax Configuration' },
        { id: 'notifications', label: 'Notifications' },
      ],
    },
  ];

  ngOnInit(): void {}

  toggleModule(moduleId: string): void {
    if (this.expandedModules.has(moduleId)) {
      this.expandedModules.delete(moduleId);
    } else {
      this.expandedModules.add(moduleId);
    }
  }

  toggleMenu(menuId: string): void {
    if (this.expandedMenus.has(menuId)) {
      this.expandedMenus.delete(menuId);
    } else {
      this.expandedMenus.add(menuId);
    }
  }

  isModuleExpanded(moduleId: string): boolean {
    return this.expandedModules.has(moduleId);
  }

  isMenuExpanded(menuId: string): boolean {
    return this.expandedMenus.has(menuId);
  }

  togglePermission(id: string, hasChildren: boolean, childIds?: string[]): void {
    if (this.permissions.has(id)) {
      this.permissions.delete(id);
      // Remove all children
      if (hasChildren && childIds) {
        childIds.forEach((childId) => this.permissions.delete(childId));
      }
    } else {
      this.permissions.add(id);
      // Add all children
      if (hasChildren && childIds) {
        childIds.forEach((childId) => this.permissions.add(childId));
      }
    }
  }

  getChildIds(module: Module, menuId?: string): string[] {
    const ids: string[] = [];
    if (menuId) {
      const menu = module.menus.find((m) => m.id === menuId);
      if (menu?.submenus) {
        menu.submenus.forEach((sub) => ids.push(`${module.id}-${menuId}-${sub.id}`));
      }
    } else {
      module.menus.forEach((menu) => {
        ids.push(`${module.id}-${menu.id}`);
        if (menu.submenus) {
          menu.submenus.forEach((sub) => ids.push(`${module.id}-${menu.id}-${sub.id}`));
        }
      });
    }
    return ids;
  }

  isChecked(id: string): boolean {
    return this.permissions.has(id);
  }

  isIndeterminate(module: Module, menuId?: string): boolean {
    const childIds = this.getChildIds(module, menuId);
    const checkedChildren = childIds.filter((id) => this.permissions.has(id));
    return checkedChildren.length > 0 && checkedChildren.length < childIds.length;
  }

  isAllChecked(childIds: string[]): boolean {
    return childIds.every((id) => this.permissions.has(id));
  }

  handleTemplateSelect(templateId: string): void {
    this.selectedTemplate = templateId;
    const template = this.roleTemplates.find((t) => t.id === templateId);
    if (template) {
      this.roleName = template.name;
      this.roleDescription = template.description;

      // Set default permissions based on template
      const defaultPermissions = new Set<string>();

      if (templateId === 'cashier') {
        // Cashier gets POS and basic access
        this.modules.forEach((module) => {
          if (module.id === 'sales') {
            const posMenu = module.menus.find((m) => m.id === 'pos');
            if (posMenu) {
              defaultPermissions.add(`${module.id}-${posMenu.id}`);
              posMenu.submenus?.forEach((sub) => {
                defaultPermissions.add(`${module.id}-${posMenu.id}-${sub.id}`);
              });
            }
          }
        });
      }

      this.permissions = defaultPermissions;
    }
  }

  handleSave(): void {
    const selectedPermissions = Array.from(this.permissions);
    console.log('Saving role:', {
      name: this.roleName,
      description: this.roleDescription,
      scope: this.permissionScope,
      permissions: selectedPermissions,
    });
    alert('Role created successfully!');
  }

  handleCloneExisting(): void {
    console.log('Clone existing role');
    // Implement clone logic
  }

  getSelectedCount(): number {
    return this.permissions.size;
  }

  getTotalCount(): number {
    return this.modules.reduce(
      (acc, m) => acc + m.menus.reduce((mAcc, menu) => mAcc + (menu.submenus?.length || 0), 0),
      0
    );
  }

  getProgressPercentage(): number {
    const total = this.getTotalCount();
    return total > 0 ? (this.getSelectedCount() / total) * 100 : 0;
  }

  setActiveTab(tab: 'visual' | 'list'): void {
    this.activeTab = tab;
  }
}
