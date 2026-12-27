import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterModule } from '@angular/router';
import {
  BOMLine,
  BOMTemplate,
  ManufacturingApiService,
  ProductSpecLink,
  SpecTemplate,
  WorkOrder,
  WorkOrderStage,
  WorkOrderStageHistory,
} from '../../services/manufacturing-api.service';

type SectionKey = 'work-orders' | 'spec-templates' | 'boms' | 'stages';

@Component({
  selector: 'app-manufacturing-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
    <div class="mfg-shell">
      <header class="mfg-header">
        <div>
          <h1 class="mfg-title">Manufacturing &amp; Production</h1>
          <p class="mfg-subtitle">Manage spec templates, bills of material, work order stages, and production jobs.</p>
        </div>
        <button type="button" class="btn btn-secondary" (click)="reloadActive()" [disabled]="loading">
          {{ loading ? 'Loading...' : 'Refresh' }}
        </button>
      </header>

      <nav class="mfg-tabs">
        <a routerLink="/manufacturing/work-orders" class="mfg-tab" [class.active]="section === 'work-orders'">
          Work Orders ({{ workOrders.length }})
        </a>
        <a routerLink="/manufacturing/spec-templates" class="mfg-tab" [class.active]="section === 'spec-templates'">
          Spec Templates ({{ specTemplates.length }})
        </a>
        <a routerLink="/manufacturing/boms" class="mfg-tab" [class.active]="section === 'boms'">
          BOM Templates ({{ boms.length }})
        </a>
        <a routerLink="/manufacturing/work-order-stages" class="mfg-tab" [class.active]="section === 'stages'">
          Stages ({{ stages.length }})
        </a>
      </nav>

      <div *ngIf="errorMessage" class="alert alert-error">
        <span>{{ errorMessage }}</span>
        <button type="button" class="link-btn" (click)="errorMessage = ''">Dismiss</button>
      </div>
      <div *ngIf="successMessage" class="alert alert-success">
        <span>{{ successMessage }}</span>
        <button type="button" class="link-btn" (click)="successMessage = ''">Dismiss</button>
      </div>

      <!-- ==================== WORK ORDERS ==================== -->
      <section *ngIf="section === 'work-orders'" class="mfg-panel">
        <div class="toolbar">
          <div class="toolbar-group">
            <select [(ngModel)]="woStatusFilter" (change)="loadWorkOrders()" class="input">
              <option value="">All Statuses</option>
              <option value="draft">Draft</option>
              <option value="open">Open</option>
              <option value="in_progress">In Progress</option>
              <option value="on_hold">On Hold</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <select [(ngModel)]="woStageFilter" (change)="loadWorkOrders()" class="input">
              <option value="">All Stages</option>
              <option *ngFor="let st of stages" [value]="st.code">{{ st.name }} ({{ st.code }})</option>
            </select>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-secondary" *ngIf="selectedWoIds.size > 0" (click)="showBatchPoForm = !showBatchPoForm">
              Batch Service PO ({{ selectedWoIds.size }})
            </button>
            <button type="button" class="btn btn-primary" (click)="showCreateWoForm = !showCreateWoForm">
              + New Work Order
            </button>
          </div>
        </div>

        <div *ngIf="showBatchPoForm" class="card form-card">
          <h3>Create Batch Subcontract Service PO ({{ selectedWoIds.size }} work orders)</h3>
          <div class="form-grid">
            <label>Store ID
              <select [(ngModel)]="batchPo.store_id" class="input">
                <option [ngValue]="0">Select store...</option>
                <option *ngFor="let s of stores" [ngValue]="s.id">{{ s.name }} (#{{ s.id }})</option>
              </select>
            </label>
            <label>Subcontract Partner
              <select [(ngModel)]="batchPo.partner_id" class="input">
                <option [ngValue]="0">Select partner...</option>
                <option *ngFor="let p of partners" [ngValue]="p.id">{{ p.name }} (#{{ p.id }})</option>
              </select>
            </label>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-primary" (click)="submitBatchServicePO()" [disabled]="saving">Create Service PO</button>
            <button type="button" class="btn btn-secondary" (click)="showBatchPoForm = false">Cancel</button>
          </div>
        </div>

        <div *ngIf="showCreateWoForm" class="card form-card">
          <h3>Create Work Order</h3>
          <div class="form-grid">
            <label>Product ID *
              <input type="number" [(ngModel)]="newWo.product_id" class="input" placeholder="e.g. 101" />
            </label>
            <label>Quantity *
              <input type="number" [(ngModel)]="newWo.quantity" class="input" min="1" step="0.01" />
            </label>
            <label>Store
              <select [(ngModel)]="newWo.store_id" class="input">
                <option [ngValue]="null">None</option>
                <option *ngFor="let s of stores" [ngValue]="s.id">{{ s.name }}</option>
              </select>
            </label>
            <label>Due Date
              <input type="date" [(ngModel)]="newWo.due_date" class="input" />
            </label>
            <label>Price Adjustment
              <input type="number" [(ngModel)]="newWo.price_adjustment" class="input" step="0.01" />
            </label>
            <label>Notes
              <input type="text" [(ngModel)]="newWo.notes" class="input" placeholder="Optional notes" />
            </label>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-primary" (click)="createWorkOrder()" [disabled]="saving">Save Work Order</button>
            <button type="button" class="btn btn-secondary" (click)="showCreateWoForm = false">Cancel</button>
          </div>
        </div>

        <div class="card table-card">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:36px"></th>
                <th>WO Number</th>
                <th>Product</th>
                <th>Qty</th>
                <th>Stage</th>
                <th>Status</th>
                <th>Origin</th>
                <th>Due Date</th>
                <th>Service PO</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngIf="workOrders.length === 0">
                <td colspan="10" class="empty-cell">No work orders found.</td>
              </tr>
              <tr *ngFor="let wo of workOrders" [class.selected-row]="activeWo?.id === wo.id">
                <td>
                  <input type="checkbox" [checked]="selectedWoIds.has(wo.id)" (change)="toggleWoSelection(wo.id)" />
                </td>
                <td class="mono">{{ wo.work_order_number }}</td>
                <td>#{{ wo.product_id }}</td>
                <td>{{ wo.quantity }}</td>
                <td><span class="badge badge-stage">{{ stageName(wo.stage_code) }}</span></td>
                <td><span class="badge">{{ wo.status }}</span></td>
                <td>
                  <span class="badge" [style.background]="(wo.metadata?.['origin_channel'] === 'storefront' || wo.metadata?.['origin'] === 'storefront') ? '#DBEAFE' : '#F1F5F9'"
                    [style.color]="(wo.metadata?.['origin_channel'] === 'storefront' || wo.metadata?.['origin'] === 'storefront') ? '#1D4ED8' : '#475569'">
                    {{ (wo.metadata?.['origin_channel'] || wo.metadata?.['origin'] || (wo.sales_order_id ? 'Sales Order' : 'POS Walk-In')) }}
                  </span>
                </td>
                <td>{{ wo.due_date ? (wo.due_date | slice:0:10) : '-' }}</td>
                <td>{{ wo.service_po_id ? ('PO #' + wo.service_po_id) : '-' }}</td>
                <td>
                  <button type="button" class="link-btn" (click)="inspectWorkOrder(wo)">Inspect &amp; Transition</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div *ngIf="activeWo" class="card detail-card">
          <div class="detail-header">
            <div>
              <h3>{{ activeWo.work_order_number }}</h3>
              <p class="muted">Product #{{ activeWo.product_id }} &bull; Qty {{ activeWo.quantity }} &bull; Stage: {{ stageName(activeWo.stage_code) }} &bull; Status: {{ activeWo.status }}</p>
              <p class="muted" style="margin-top:4px;">
                Origin: <strong>{{ (activeWo.metadata?.['origin_channel'] || activeWo.metadata?.['origin'] || (activeWo.sales_order_id ? 'Storefront/Sales Order' : 'POS Walk-In')) }}</strong>
                &bull; Sales Order: {{ activeWo.sales_order_id || '-' }}
                &bull; Customer: {{ activeWo.customer_id || '-' }}
                &bull; Partner: {{ activeWo.partner_id ? ('#' + activeWo.partner_id) : '-' }}
                &bull; Spec Profile: {{ activeWo.metadata?.['customer_spec_profile_id'] || '-' }}
              </p>
            </div>
            <button type="button" class="link-btn" (click)="activeWo = null">Close</button>
          </div>

          <div class="detail-grid">
            <div>
              <h4>Transition Stage</h4>
              <div class="form-stack">
                <label>Target Stage
                  <select [(ngModel)]="transitionTarget" class="input">
                    <option value="">Select stage...</option>
                    <option *ngFor="let st of allowedTransitionStages(activeWo)" [value]="st.code">
                      {{ st.name }} ({{ st.code }})
                    </option>
                  </select>
                </label>
                <label>Notes
                  <input type="text" [(ngModel)]="transitionNotes" class="input" placeholder="Stage transition note" />
                </label>
                <label class="checkbox-label">
                  <input type="checkbox" [(ngModel)]="transitionNotify" /> Notify customer
                </label>
                <button type="button" class="btn btn-primary" (click)="submitTransition()" [disabled]="saving || !transitionTarget">
                  Apply Stage Transition
                </button>
              </div>
            </div>

            <div>
              <h4>Specification Snapshot</h4>
              <pre class="json-box">{{ activeWo.spec_snapshot | json }}</pre>
            </div>
          </div>

          <div *ngIf="activeWoHistory.length > 0" style="margin-top: 16px;">
            <h4>Stage History</h4>
            <table class="data-table compact">
              <thead>
                <tr>
                  <th>From</th>
                  <th>To</th>
                  <th>Status</th>
                  <th>Notes</th>
                  <th>Changed At</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let h of activeWoHistory">
                  <td>{{ h.from_stage_code || '-' }}</td>
                  <td>{{ h.to_stage_code }}</td>
                  <td>{{ h.to_status }}</td>
                  <td>{{ h.notes || '-' }}</td>
                  <td>{{ h.changed_at | slice:0:19 }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div style="margin-top: 16px;">
            <div class="detail-header" style="margin-bottom:8px;">
              <div>
                <h4 style="margin:0;">Materials / BOM</h4>
                <p class="muted">Readiness: <strong [style.color]="materialReadiness().tone">{{ materialReadiness().label }}</strong> &bull; {{ activeWoMaterials.length }} line(s)</p>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn btn-secondary" (click)="explodeMaterials(false)" [disabled]="materialsBusy || !activeWo">Explode BOM</button>
                <button type="button" class="btn btn-secondary" (click)="explodeMaterials(true)" [disabled]="materialsBusy || !activeWo">Explode + Reserve</button>
                <button type="button" class="btn btn-primary" (click)="issueMaterials()" [disabled]="materialsBusy || !activeWo || activeWoMaterials.length === 0">Issue / Backflush</button>
              </div>
            </div>
            <table class="data-table compact">
              <thead>
                <tr>
                  <th>Component</th>
                  <th>Planned</th>
                  <th>Reserved</th>
                  <th>Issued</th>
                  <th>Unit Cost</th>
                  <th>Total</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngIf="activeWoMaterials.length === 0">
                  <td colspan="7" class="empty-cell">No material plan yet. Use “Explode BOM” to generate component requirements.</td>
                </tr>
                <tr *ngFor="let m of activeWoMaterials">
                  <td>#{{ m.component_product_id }} <span class="muted" *ngIf="m.component_variant_id">(v{{ m.component_variant_id }})</span></td>
                  <td>{{ m.quantity_planned }}</td>
                  <td>{{ m.quantity_reserved }}</td>
                  <td>{{ m.quantity_issued }}</td>
                  <td>{{ m.unit_cost }}</td>
                  <td>{{ m.total_cost }}</td>
                  <td><span class="badge" [style.background]="m.status === 'issued' || m.status === 'backflushed' ? '#DCFCE7' : (m.status === 'reserved' ? '#DBEAFE' : '#FEF3C7')"
                    [style.color]="m.status === 'issued' || m.status === 'backflushed' ? '#166534' : (m.status === 'reserved' ? '#1D4ED8' : '#92400E')">{{ m.status }}</span></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- ==================== SPEC TEMPLATES ==================== -->
      <section *ngIf="section === 'spec-templates'" class="mfg-panel">
        <div class="toolbar">
          <h2>Specification Templates</h2>
          <button type="button" class="btn btn-primary" (click)="showCreateSpecForm = !showCreateSpecForm">
            + New Spec Template
          </button>
        </div>

        <div *ngIf="showCreateSpecForm" class="card form-card">
          <h3>Create Spec Template</h3>
          <div class="form-grid">
            <label>Code *
              <input type="text" [(ngModel)]="newSpec.code" class="input" placeholder="e.g. BESPOKE_SUIT" />
            </label>
            <label>Name *
              <input type="text" [(ngModel)]="newSpec.name" class="input" placeholder="e.g. Bespoke Suit Measurements" />
            </label>
            <label class="span-2">Description
              <input type="text" [(ngModel)]="newSpec.description" class="input" />
            </label>
            <label class="span-2">JSON Schema
              <textarea [(ngModel)]="newSpec.schemaText" rows="4" class="input mono"></textarea>
            </label>
            <label class="span-2">Pricing Rules (JSON)
              <textarea [(ngModel)]="newSpec.pricingRulesText" rows="3" class="input mono"></textarea>
            </label>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-primary" (click)="createSpecTemplate()" [disabled]="saving">Save Template</button>
            <button type="button" class="btn btn-secondary" (click)="showCreateSpecForm = false">Cancel</button>
          </div>
        </div>

        <div class="card table-card">
          <table class="data-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Version</th>
                <th>Active</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngIf="specTemplates.length === 0">
                <td colspan="5" class="empty-cell">No spec templates configured yet.</td>
              </tr>
              <tr *ngFor="let st of specTemplates">
                <td class="mono">{{ st.code }}</td>
                <td>{{ st.name }}</td>
                <td>v{{ st.version }}</td>
                <td><span class="badge">{{ st.is_active ? 'Active' : 'Inactive' }}</span></td>
                <td>
                  <button type="button" class="link-btn danger" (click)="deleteSpecTemplate(st.id)">Delete</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="card form-card">
          <h3>Product Spec Links</h3>
          <div class="form-grid">
            <label>Lookup Product ID
              <input type="number" [(ngModel)]="linkProductId" class="input" placeholder="Product ID" />
            </label>
            <div style="display:flex;align-items:flex-end;">
              <button type="button" class="btn btn-secondary" (click)="loadProductSpecLinks()" [disabled]="!linkProductId">Load Links</button>
            </div>
          </div>
          <div *ngIf="linkProductId" style="margin-top: 12px;">
            <div class="form-grid">
              <label>Spec Template
                <select [(ngModel)]="newLink.spec_template_id" class="input">
                  <option value="">Select template...</option>
                  <option *ngFor="let st of specTemplates" [value]="st.id">{{ st.name }} ({{ st.code }})</option>
                </select>
              </label>
              <label>Addon Service Product ID (optional)
                <input type="number" [(ngModel)]="newLink.addon_service_product_id" class="input" />
              </label>
              <label class="checkbox-label">
                <input type="checkbox" [(ngModel)]="newLink.is_required" /> Required on cart/order
              </label>
              <div style="display:flex;align-items:flex-end;">
                <button type="button" class="btn btn-primary" (click)="createProductSpecLink()" [disabled]="saving || !newLink.spec_template_id">
                  Attach Template
                </button>
              </div>
            </div>

            <table class="data-table compact" style="margin-top: 12px;">
              <thead>
                <tr>
                  <th>Template</th>
                  <th>Required</th>
                  <th>Addon Product</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngIf="productSpecLinks.length === 0">
                  <td colspan="4" class="empty-cell">No spec links on product #{{ linkProductId }}.</td>
                </tr>
                <tr *ngFor="let l of productSpecLinks">
                  <td>{{ l.template_name || l.spec_template_id }}</td>
                  <td>{{ l.is_required ? 'Yes' : 'No' }}</td>
                  <td>{{ l.addon_service_product_id ? ('#' + l.addon_service_product_id) : '-' }}</td>
                  <td>
                    <button type="button" class="link-btn danger" (click)="deleteProductSpecLink(l.id)">Remove</button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- ==================== BOM TEMPLATES ==================== -->
      <section *ngIf="section === 'boms'" class="mfg-panel">
        <div class="toolbar">
          <h2>Bills of Material (BOM)</h2>
          <button type="button" class="btn btn-primary" (click)="showCreateBomForm = !showCreateBomForm">
            + New BOM Template
          </button>
        </div>

        <div *ngIf="showCreateBomForm" class="card form-card">
          <h3>Create BOM Template</h3>
          <div class="form-grid">
            <label>Code *
              <input type="text" [(ngModel)]="newBom.code" class="input" placeholder="e.g. BOM-SUIT-01" />
            </label>
            <label>Name *
              <input type="text" [(ngModel)]="newBom.name" class="input" placeholder="e.g. Standard 2-Piece Suit BOM" />
            </label>
            <label>Finished Product ID *
              <input type="number" [(ngModel)]="newBom.product_id" class="input" />
            </label>
            <label>Output Quantity *
              <input type="number" [(ngModel)]="newBom.output_quantity" class="input" min="0.001" step="0.001" />
            </label>
            <label class="checkbox-label">
              <input type="checkbox" [(ngModel)]="newBom.is_default" /> Default BOM for product
            </label>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-primary" (click)="createBOM()" [disabled]="saving">Save BOM</button>
            <button type="button" class="btn btn-secondary" (click)="showCreateBomForm = false">Cancel</button>
          </div>
        </div>

        <div class="card table-card">
          <table class="data-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Product ID</th>
                <th>Output Qty</th>
                <th>Default</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngIf="boms.length === 0">
                <td colspan="6" class="empty-cell">No BOM templates found.</td>
              </tr>
              <tr *ngFor="let b of boms" [class.selected-row]="activeBom?.id === b.id">
                <td class="mono">{{ b.code }}</td>
                <td>{{ b.name }}</td>
                <td>#{{ b.product_id }}</td>
                <td>{{ b.output_quantity }}</td>
                <td>{{ b.is_default ? 'Yes' : 'No' }}</td>
                <td>
                  <button type="button" class="link-btn" (click)="selectBOM(b)">Manage Lines</button>
                  &nbsp;
                  <button type="button" class="link-btn danger" (click)="deleteBOM(b.id)">Delete</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div *ngIf="activeBom" class="card detail-card">
          <div class="detail-header">
            <h3>BOM Lines — {{ activeBom.code }} ({{ activeBom.name }})</h3>
            <button type="button" class="link-btn" (click)="activeBom = null">Close</button>
          </div>
          <div class="form-grid">
            <label>Component Product ID *
              <input type="number" [(ngModel)]="newBomLine.component_product_id" class="input" />
            </label>
            <label>Quantity *
              <input type="number" [(ngModel)]="newBomLine.quantity" class="input" min="0.001" step="0.001" />
            </label>
            <label>Scrap %
              <input type="number" [(ngModel)]="newBomLine.scrap_percentage" class="input" min="0" max="100" step="0.1" />
            </label>
            <div style="display:flex;align-items:flex-end;">
              <button type="button" class="btn btn-primary" (click)="addBOMLine()" [disabled]="saving">Add Component</button>
            </div>
          </div>

          <div *ngIf="activeBomCost" style="margin-top:10px; padding:10px 12px; background:#F8FAFC; border:1px solid #E2E8F0; border-radius:8px; display:flex; justify-content:space-between; gap:12px; flex-wrap:wrap;">
            <div><span class="muted">BOM Cost Rollup (qty {{ activeBomCost.requested_quantity || 1 }})</span></div>
            <div style="font-weight:700; color:#0F172A;">Estimated Total: {{ activeBomCost.total_cost | number:'1.2-2' }}</div>
          </div>
          <table class="data-table compact" style="margin-top: 12px;">
            <thead>
              <tr>
                <th>Component Product</th>
                <th>Quantity</th>
                <th>Scrap %</th>
                <th>Est. Unit Cost</th>
                <th>Est. Line Cost</th>
                <th>Stock/Cost Badge</th>
                <th>Optional</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngIf="bomLines.length === 0">
                <td colspan="8" class="empty-cell">No component lines yet.</td>
              </tr>
              <tr *ngFor="let line of bomLines">
                <td>#{{ line.component_product_id }}</td>
                <td>{{ line.quantity }}</td>
                <td>{{ line.scrap_percentage }}%</td>
                <td>
                  <ng-container *ngFor="let c of (activeBomCost?.lines || [])">
                    <span *ngIf="c.component_product_id === line.component_product_id">{{ c.unit_cost | number:'1.2-2' }}</span>
                  </ng-container>
                </td>
                <td>
                  <ng-container *ngFor="let c of (activeBomCost?.lines || [])">
                    <span *ngIf="c.component_product_id === line.component_product_id">{{ c.line_cost | number:'1.2-2' }}</span>
                  </ng-container>
                </td>
                <td>
                  <ng-container *ngFor="let c of (activeBomCost?.lines || [])">
                    <span *ngIf="c.component_product_id === line.component_product_id" class="badge" [style.background]="(c.unit_cost || 0) > 0 ? '#DCFCE7' : '#FEF3C7'" [style.color]="(c.unit_cost || 0) > 0 ? '#166534' : '#92400E'">
                      {{ (c.unit_cost || 0) > 0 ? 'Costed' : 'No Cost' }}
                    </span>
                  </ng-container>
                </td>
                <td>{{ line.is_optional ? 'Yes' : 'No' }}</td>
                <td>
                  <button type="button" class="link-btn danger" (click)="deleteBOMLine(line.id)">Delete</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- ==================== WORK ORDER STAGES ==================== -->
      <section *ngIf="section === 'stages'" class="mfg-panel">
        <div class="toolbar">
          <h2>Work Order Stages</h2>
          <button type="button" class="btn btn-primary" (click)="showCreateStageForm = !showCreateStageForm">
            + New Stage
          </button>
        </div>

        <div *ngIf="showCreateStageForm" class="card form-card">
          <h3>Create Work Order Stage</h3>
          <div class="form-grid">
            <label>Code *
              <input type="text" [(ngModel)]="newStage.code" class="input" placeholder="e.g. cutting" />
            </label>
            <label>Name *
              <input type="text" [(ngModel)]="newStage.name" class="input" placeholder="e.g. Cutting" />
            </label>
            <label>Sort Order
              <input type="number" [(ngModel)]="newStage.sort_order" class="input" />
            </label>
            <label>Allowed Next (comma-separated codes)
              <input type="text" [(ngModel)]="newStage.allowedNextCsv" class="input" placeholder="e.g. stitching,on_hold" />
            </label>
            <label class="checkbox-label">
              <input type="checkbox" [(ngModel)]="newStage.is_initial" /> Initial stage
            </label>
            <label class="checkbox-label">
              <input type="checkbox" [(ngModel)]="newStage.is_terminal" /> Terminal stage (completes WO)
            </label>
            <label class="checkbox-label">
              <input type="checkbox" [(ngModel)]="newStage.default_notify_customer" /> Notify customer by default
            </label>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-primary" (click)="createStage()" [disabled]="saving">Save Stage</button>
            <button type="button" class="btn btn-secondary" (click)="showCreateStageForm = false">Cancel</button>
          </div>
        </div>

        <div class="card table-card">
          <table class="data-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Code</th>
                <th>Name</th>
                <th>Flags</th>
                <th>Allowed Next</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngIf="stages.length === 0">
                <td colspan="6" class="empty-cell">No work order stages configured.</td>
              </tr>
              <tr *ngFor="let st of stages">
                <td>{{ st.sort_order }}</td>
                <td class="mono">{{ st.code }}</td>
                <td>{{ st.name }}</td>
                <td>
                  <span *ngIf="st.is_initial" class="badge badge-stage">Initial</span>
                  <span *ngIf="st.is_terminal" class="badge">Terminal</span>
                  <span *ngIf="st.default_notify_customer" class="badge">Notify</span>
                </td>
                <td class="mono">{{ st.allowed_next.length ? st.allowed_next.join(', ') : '*' }}</td>
                <td>
                  <button type="button" class="link-btn danger" (click)="deleteStage(st.id)">Delete</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `,
  styles: [`
    .mfg-shell { padding: 24px; max-width: 1280px; margin: 0 auto; font-family: inherit; color: #0f172a; }
    .mfg-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 16px; }
    .mfg-title { margin: 0; font-size: 24px; font-weight: 700; }
    .mfg-subtitle { margin: 4px 0 0; color: #64748b; font-size: 14px; }
    .mfg-tabs { display: flex; gap: 8px; border-bottom: 1px solid #e2e8f0; margin-bottom: 20px; flex-wrap: wrap; }
    .mfg-tab { padding: 10px 16px; text-decoration: none; color: #475569; font-weight: 600; font-size: 14px; border-bottom: 2px solid transparent; }
    .mfg-tab.active { color: #2563eb; border-bottom-color: #2563eb; }
    .mfg-panel { display: flex; flex-direction: column; gap: 16px; }
    .toolbar { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
    .toolbar-group { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .card { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; }
    .table-card { padding: 0; overflow-x: auto; }
    .data-table { width: 100%; border-collapse: collapse; font-size: 14px; }
    .data-table th, .data-table td { text-align: left; padding: 12px 14px; border-bottom: 1px solid #f1f5f9; }
    .data-table th { background: #f8fafc; font-weight: 600; color: #475569; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; }
    .data-table.compact th, .data-table.compact td { padding: 8px 10px; font-size: 13px; }
    .selected-row { background: #eff6ff; }
    .empty-cell { text-align: center; color: #94a3b8; padding: 24px; }
    .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
    .form-grid label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; font-weight: 600; color: #334155; }
    .form-grid .span-2 { grid-column: span 2; }
    .form-stack { display: flex; flex-direction: column; gap: 10px; }
    .form-stack label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; font-weight: 600; color: #334155; }
    .checkbox-label { flex-direction: row !important; align-items: center; gap: 8px !important; }
    .form-actions { display: flex; gap: 8px; margin-top: 14px; }
    .input { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; font-size: 14px; background: #fff; }
    .btn { border: 1px solid transparent; border-radius: 8px; padding: 8px 14px; font-size: 13px; font-weight: 600; cursor: pointer; }
    .btn-primary { background: #2563eb; color: #fff; }
    .btn-primary:disabled { opacity: 0.55; cursor: not-allowed; }
    .btn-secondary { background: #f8fafc; color: #334155; border-color: #cbd5e1; }
    .link-btn { background: none; border: none; color: #2563eb; cursor: pointer; font-weight: 600; font-size: 13px; padding: 0; }
    .link-btn.danger { color: #dc2626; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; background: #f1f5f9; color: #334155; margin-right: 4px; }
    .badge-stage { background: #dbeafe; color: #1d4ed8; }
    .alert { display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; border-radius: 8px; margin-bottom: 12px; font-size: 13px; }
    .alert-error { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
    .alert-success { background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; }
    .detail-header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px; }
    .detail-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; }
    .json-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; font-size: 12px; max-height: 220px; overflow: auto; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .muted { color: #64748b; font-size: 13px; margin: 2px 0 0; }
  `],
})
export class ManufacturingWorkspaceComponent implements OnInit {
  section: SectionKey = 'work-orders';
  loading = false;
  saving = false;
  errorMessage = '';
  successMessage = '';

  workOrders: WorkOrder[] = [];
  stages: WorkOrderStage[] = [];
  specTemplates: SpecTemplate[] = [];
  boms: BOMTemplate[] = [];
  stores: Array<{ id: number; name: string }> = [];
  partners: Array<{ id: number; name: string }> = [];

  // Work orders UI state
  woStatusFilter = '';
  woStageFilter = '';
  showCreateWoForm = false;
  showBatchPoForm = false;
  selectedWoIds = new Set<string>();
  activeWo: WorkOrder | null = null;
  activeWoHistory: WorkOrderStageHistory[] = [];
  transitionTarget = '';
  transitionNotes = '';
  transitionNotify = false;
  activeWoMaterials: any[] = [];
  materialsBusy = false;
  newWo: any = { product_id: null, quantity: 1, store_id: null, due_date: '', price_adjustment: 0, notes: '' };
  batchPo = { store_id: 0, partner_id: 0 };

  // Spec templates UI state
  showCreateSpecForm = false;
  newSpec = {
    code: '',
    name: '',
    description: '',
    schemaText: '{\n  "type": "object",\n  "properties": {}\n}',
    pricingRulesText: '{}',
  };
  linkProductId: number | null = null;
  productSpecLinks: ProductSpecLink[] = [];
  newLink: any = { spec_template_id: '', addon_service_product_id: null, is_required: false };

  // BOM UI state
  showCreateBomForm = false;
  newBom: any = { code: '', name: '', product_id: null, output_quantity: 1, is_default: true };
  activeBom: BOMTemplate | null = null;
  bomLines: BOMLine[] = [];
  newBomLine: any = { component_product_id: null, quantity: 1, scrap_percentage: 0 };
  activeBomCost: any = null;

  // Stages UI state
  showCreateStageForm = false;
  newStage = {
    code: '',
    name: '',
    sort_order: 10,
    allowedNextCsv: '',
    is_initial: false,
    is_terminal: false,
    default_notify_customer: false,
  };

  constructor(private api: ManufacturingApiService, private route: ActivatedRoute) {}

  ngOnInit(): void {
    this.route.data.subscribe((data) => {
      const s = data['section'] as SectionKey | undefined;
      this.section = s || 'work-orders';
      this.reloadActive();
    });
    this.loadLookups();
  }

  private loadLookups(): void {
    this.api.listWorkOrderStages().subscribe({ next: (s) => (this.stages = s), error: () => {} });
    this.api.listStores().subscribe({ next: (s) => (this.stores = s), error: () => {} });
    this.api.listBusinessPartners().subscribe({ next: (p) => (this.partners = p), error: () => {} });
  }

  reloadActive(): void {
    this.errorMessage = '';
    if (this.section === 'work-orders') {
      this.loadWorkOrders();
      this.loadStages();
    } else if (this.section === 'spec-templates') {
      this.loadSpecTemplates();
    } else if (this.section === 'boms') {
      this.loadBOMs();
    } else if (this.section === 'stages') {
      this.loadStages();
    }
  }

  private handleError(err: any, fallback: string): void {
    this.errorMessage = err?.error?.message || err?.error?.error || err?.message || fallback;
    this.loading = false;
    this.saving = false;
  }

  // ---- Work Orders ----

  loadWorkOrders(): void {
    this.loading = true;
    this.api
      .listWorkOrders({
        status: this.woStatusFilter || undefined,
        stage_code: this.woStageFilter || undefined,
        limit: 50,
      })
      .subscribe({
        next: (res) => {
          this.workOrders = res.work_orders;
          this.loading = false;
        },
        error: (err) => this.handleError(err, 'Failed to load work orders'),
      });
  }

  toggleWoSelection(id: string): void {
    if (this.selectedWoIds.has(id)) this.selectedWoIds.delete(id);
    else this.selectedWoIds.add(id);
  }

  createWorkOrder(): void {
    if (!this.newWo.product_id || Number(this.newWo.quantity) <= 0) {
      this.errorMessage = 'Product ID and positive quantity are required.';
      return;
    }
    this.saving = true;
    const payload: Record<string, any> = {
      product_id: Number(this.newWo.product_id),
      quantity: Number(this.newWo.quantity),
      price_adjustment: Number(this.newWo.price_adjustment || 0),
    };
    if (this.newWo.store_id) payload['store_id'] = Number(this.newWo.store_id);
    if (this.newWo.due_date) payload['due_date'] = this.newWo.due_date;
    if (this.newWo.notes) payload['notes'] = this.newWo.notes;

    this.api.createWorkOrder(payload).subscribe({
      next: () => {
        this.saving = false;
        this.showCreateWoForm = false;
        this.successMessage = 'Work order created.';
        this.loadWorkOrders();
      },
      error: (err) => this.handleError(err, 'Failed to create work order'),
    });
  }

  inspectWorkOrder(wo: WorkOrder): void {
    this.activeWo = wo;
    this.activeWoHistory = [];
    this.activeWoMaterials = [];
    this.transitionTarget = '';
    this.transitionNotes = '';
    this.api.getWorkOrder(wo.id).subscribe({
      next: (res) => {
        this.activeWo = res.work_order;
        this.activeWoHistory = res.history;
      },
      error: (err) => this.handleError(err, 'Failed to load work order details'),
    });
    this.loadWorkOrderMaterials(wo.id);
  }

  loadWorkOrderMaterials(woId: string): void {
    this.api.getWorkOrderMaterials(woId).subscribe({
      next: (rows) => (this.activeWoMaterials = rows || []),
      error: () => (this.activeWoMaterials = []),
    });
  }

  explodeMaterials(reserve: boolean): void {
    if (!this.activeWo) return;
    this.materialsBusy = true;
    this.api.explodeWorkOrderMaterials(this.activeWo.id, {
      store_id: this.activeWo.store_id || undefined,
      reserve,
      replace: false,
    }).subscribe({
      next: () => {
        this.materialsBusy = false;
        this.successMessage = reserve ? 'BOM exploded and materials reserved.' : 'BOM exploded into material plan.';
        this.loadWorkOrderMaterials(this.activeWo!.id);
      },
      error: (err) => { this.materialsBusy = false; this.handleError(err, 'Failed to explode BOM'); },
    });
  }

  issueMaterials(): void {
    if (!this.activeWo) return;
    this.materialsBusy = true;
    this.api.issueWorkOrderMaterials(this.activeWo.id, {
      store_id: this.activeWo.store_id || undefined,
      backflush: true,
    }).subscribe({
      next: () => {
        this.materialsBusy = false;
        this.successMessage = 'Materials issued/backflushed for work order.';
        this.loadWorkOrderMaterials(this.activeWo!.id);
      },
      error: (err) => { this.materialsBusy = false; this.handleError(err, 'Failed to issue materials'); },
    });
  }

  materialReadiness(): { label: string; tone: string } {
    if (!this.activeWoMaterials || this.activeWoMaterials.length === 0) return { label: 'No Plan', tone: '#64748b' };
    const anyShort = this.activeWoMaterials.some((m: any) => (m.status || '') === 'planned');
    const allIssued = this.activeWoMaterials.length > 0 && this.activeWoMaterials.every((m: any) => ['issued','backflushed'].includes(m.status));
    if (allIssued) return { label: 'Issued', tone: '#166534' };
    if (anyShort) return { label: 'Planned', tone: '#b45309' };
    return { label: 'Reserved/Ready', tone: '#1d4ed8' };
  }

  stageName(code: string): string {
    const found = this.stages.find((s) => s.code === code);
    return found ? found.name : code || '-';
  }

  allowedTransitionStages(wo: WorkOrder): WorkOrderStage[] {
    const current = this.stages.find((s) => s.code === wo.stage_code);
    if (current?.allowed_next && current.allowed_next.length > 0) {
      return this.stages.filter((s) => current.allowed_next.includes(s.code));
    }
    return this.stages.filter((s) => s.code !== wo.stage_code);
  }

  submitTransition(): void {
    if (!this.activeWo || !this.transitionTarget) return;
    this.saving = true;
    this.api
      .transitionWorkOrderStage(this.activeWo.id, {
        to_stage_code: this.transitionTarget,
        notes: this.transitionNotes || undefined,
        notify_customer: this.transitionNotify,
      })
      .subscribe({
        next: () => {
          this.saving = false;
          this.successMessage = `Work order transitioned to ${this.transitionTarget}.`;
          const id = this.activeWo!.id;
          this.loadWorkOrders();
          this.api.getWorkOrder(id).subscribe((res) => {
            this.activeWo = res.work_order;
            this.activeWoHistory = res.history;
          });
        },
        error: (err) => this.handleError(err, 'Failed to transition work order'),
      });
  }

  submitBatchServicePO(): void {
    if (!this.batchPo.store_id || !this.batchPo.partner_id || this.selectedWoIds.size === 0) {
      this.errorMessage = 'Select a store, partner, and at least one work order.';
      return;
    }
    this.saving = true;
    this.api
      .batchCreateServicePO({
        store_id: Number(this.batchPo.store_id),
        partner_id: Number(this.batchPo.partner_id),
        work_order_ids: Array.from(this.selectedWoIds),
      })
      .subscribe({
        next: () => {
          this.saving = false;
          this.showBatchPoForm = false;
          this.selectedWoIds.clear();
          this.successMessage = 'Subcontract Service PO created.';
          this.loadWorkOrders();
        },
        error: (err) => this.handleError(err, 'Failed to create batch Service PO'),
      });
  }

  // ---- Spec Templates ----

  loadSpecTemplates(): void {
    this.loading = true;
    this.api.listSpecTemplates().subscribe({
      next: (list) => {
        this.specTemplates = list;
        this.loading = false;
      },
      error: (err) => this.handleError(err, 'Failed to load spec templates'),
    });
  }

  createSpecTemplate(): void {
    if (!this.newSpec.code.trim() || !this.newSpec.name.trim()) {
      this.errorMessage = 'Code and name are required.';
      return;
    }
    let schema: any;
    let pricingRules: any;
    try {
      schema = JSON.parse(this.newSpec.schemaText || '{}');
      pricingRules = JSON.parse(this.newSpec.pricingRulesText || '{}');
    } catch {
      this.errorMessage = 'Schema and pricing rules must be valid JSON.';
      return;
    }
    this.saving = true;
    this.api
      .createSpecTemplate({
        code: this.newSpec.code.trim(),
        name: this.newSpec.name.trim(),
        description: this.newSpec.description.trim() || undefined,
        schema,
        pricing_rules: pricingRules,
      })
      .subscribe({
        next: () => {
          this.saving = false;
          this.showCreateSpecForm = false;
          this.newSpec.code = '';
          this.newSpec.name = '';
          this.successMessage = 'Spec template created.';
          this.loadSpecTemplates();
        },
        error: (err) => this.handleError(err, 'Failed to create spec template'),
      });
  }

  deleteSpecTemplate(id: string): void {
    this.api.deleteSpecTemplate(id).subscribe({
      next: () => {
        this.successMessage = 'Spec template deleted.';
        this.loadSpecTemplates();
      },
      error: (err) => this.handleError(err, 'Failed to delete spec template'),
    });
  }

  loadProductSpecLinks(): void {
    if (!this.linkProductId) return;
    this.api.listProductSpecLinks(this.linkProductId).subscribe({
      next: (links) => (this.productSpecLinks = links),
      error: (err) => this.handleError(err, 'Failed to load product spec links'),
    });
  }

  createProductSpecLink(): void {
    if (!this.linkProductId || !this.newLink.spec_template_id) return;
    this.saving = true;
    const payload: Record<string, any> = {
      spec_template_id: this.newLink.spec_template_id,
      is_required: !!this.newLink.is_required,
    };
    if (this.newLink.addon_service_product_id) {
      payload['addon_service_product_id'] = Number(this.newLink.addon_service_product_id);
    }
    this.api.createProductSpecLink(this.linkProductId, payload).subscribe({
      next: () => {
        this.saving = false;
        this.successMessage = 'Spec template linked to product.';
        this.loadProductSpecLinks();
      },
      error: (err) => this.handleError(err, 'Failed to link spec template'),
    });
  }

  deleteProductSpecLink(linkId: string): void {
    if (!this.linkProductId) return;
    this.api.deleteProductSpecLink(this.linkProductId, linkId).subscribe({
      next: () => {
        this.successMessage = 'Spec link removed.';
        this.loadProductSpecLinks();
      },
      error: (err) => this.handleError(err, 'Failed to remove spec link'),
    });
  }

  // ---- BOMs ----

  loadBOMs(): void {
    this.loading = true;
    this.api.listBOMTemplates().subscribe({
      next: (list) => {
        this.boms = list;
        this.loading = false;
      },
      error: (err) => this.handleError(err, 'Failed to load BOM templates'),
    });
  }

  createBOM(): void {
    if (!this.newBom.code?.trim() || !this.newBom.name?.trim() || !this.newBom.product_id) {
      this.errorMessage = 'Code, name, and finished product ID are required.';
      return;
    }
    this.saving = true;
    this.api
      .createBOMTemplate({
        code: this.newBom.code.trim(),
        name: this.newBom.name.trim(),
        product_id: Number(this.newBom.product_id),
        output_quantity: Number(this.newBom.output_quantity || 1),
        is_default: !!this.newBom.is_default,
      })
      .subscribe({
        next: () => {
          this.saving = false;
          this.showCreateBomForm = false;
          this.successMessage = 'BOM template created.';
          this.loadBOMs();
        },
        error: (err) => this.handleError(err, 'Failed to create BOM template'),
      });
  }

  deleteBOM(id: string): void {
    this.api.deleteBOMTemplate(id).subscribe({
      next: () => {
        if (this.activeBom?.id === id) this.activeBom = null;
        this.successMessage = 'BOM template deleted.';
        this.loadBOMs();
      },
      error: (err) => this.handleError(err, 'Failed to delete BOM template'),
    });
  }

  selectBOM(bom: BOMTemplate): void {
    this.activeBom = bom;
    this.activeBomCost = null;
    this.api.listBOMLines(bom.id).subscribe({
      next: (lines) => (this.bomLines = lines),
      error: (err) => this.handleError(err, 'Failed to load BOM lines'),
    });
    this.loadBOMCostEstimate(bom.id);
  }

  loadBOMCostEstimate(bomId: string): void {
    this.api.getBOMCostEstimate(bomId, 1).subscribe({
      next: (res) => (this.activeBomCost = res),
      error: () => (this.activeBomCost = null),
    });
  }

  addBOMLine(): void {
    if (!this.activeBom || !this.newBomLine.component_product_id || Number(this.newBomLine.quantity) <= 0) {
      this.errorMessage = 'Component product ID and positive quantity are required.';
      return;
    }
    this.saving = true;
    this.api
      .createBOMLine(this.activeBom.id, {
        component_product_id: Number(this.newBomLine.component_product_id),
        quantity: Number(this.newBomLine.quantity),
        scrap_percentage: Number(this.newBomLine.scrap_percentage || 0),
      })
      .subscribe({
        next: () => {
          this.saving = false;
          this.newBomLine = { component_product_id: null, quantity: 1, scrap_percentage: 0 };
          this.successMessage = 'BOM line added.';
          this.selectBOM(this.activeBom!);
        },
        error: (err) => this.handleError(err, 'Failed to add BOM line'),
      });
  }

  deleteBOMLine(lineId: string): void {
    if (!this.activeBom) return;
    this.api.deleteBOMLine(lineId).subscribe({
      next: () => {
        this.successMessage = 'BOM line removed.';
        this.selectBOM(this.activeBom!);
      },
      error: (err) => this.handleError(err, 'Failed to remove BOM line'),
    });
  }

  // ---- Stages ----

  loadStages(): void {
    this.loading = true;
    this.api.listWorkOrderStages().subscribe({
      next: (list) => {
        this.stages = list;
        this.loading = false;
      },
      error: (err) => this.handleError(err, 'Failed to load work order stages'),
    });
  }

  createStage(): void {
    if (!this.newStage.code.trim() || !this.newStage.name.trim()) {
      this.errorMessage = 'Stage code and name are required.';
      return;
    }
    const allowedNext = this.newStage.allowedNextCsv
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    this.saving = true;
    this.api
      .createWorkOrderStage({
        code: this.newStage.code.trim(),
        name: this.newStage.name.trim(),
        sort_order: Number(this.newStage.sort_order || 0),
        allowed_next: allowedNext,
        is_initial: this.newStage.is_initial,
        is_terminal: this.newStage.is_terminal,
        default_notify_customer: this.newStage.default_notify_customer,
      })
      .subscribe({
        next: () => {
          this.saving = false;
          this.showCreateStageForm = false;
          this.newStage = {
            code: '',
            name: '',
            sort_order: (this.stages.length + 1) * 10,
            allowedNextCsv: '',
            is_initial: false,
            is_terminal: false,
            default_notify_customer: false,
          };
          this.successMessage = 'Work order stage created.';
          this.loadStages();
        },
        error: (err) => this.handleError(err, 'Failed to create stage'),
      });
  }

  deleteStage(id: string): void {
    this.api.deleteWorkOrderStage(id).subscribe({
      next: () => {
        this.successMessage = 'Stage deleted.';
        this.loadStages();
      },
      error: (err) => this.handleError(err, 'Failed to delete stage'),
    });
  }
}
