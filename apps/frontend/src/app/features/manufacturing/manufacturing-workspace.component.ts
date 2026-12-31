import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import {
  ManufacturingApiService,
  WorkOrder,
  WorkOrderStage,
  WorkOrderMaterial,
  SpecTemplate,
  BomTemplate,
  BomLine,
  BomCostEstimate,
} from './manufacturing-api.service';

type TabKey = 'work-orders' | 'spec-templates' | 'boms' | 'stages';

@Component({
  selector: 'app-manufacturing-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
  <section class="p-6 animate-fade-in" data-testid="manufacturing-workspace">
    <div class="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div>
        <p class="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-700">Manufacturing</p>
        <h2 class="mt-1 text-2xl font-bold tracking-tight text-slate-900" data-testid="manufacturing-title">Manufacturing Workspace</h2>
        <p class="mt-2 max-w-3xl text-sm text-slate-500">Specs, BOMs, work orders, stage flow, and material readiness.</p>
      </div>
      <div class="flex gap-2">
        <button type="button" (click)="refreshActive()" class="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50" data-testid="manufacturing-refresh">Refresh</button>
      </div>
    </div>

    <div class="mb-5 flex flex-wrap gap-2" data-testid="manufacturing-tabs">
      <button type="button" (click)="setTab('work-orders')" class="rounded-lg px-3 py-2 text-sm font-medium border" [ngClass]="tab==='work-orders' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'" data-testid="tab-work-orders">Work Orders</button>
      <button type="button" (click)="setTab('spec-templates')" class="rounded-lg px-3 py-2 text-sm font-medium border" [ngClass]="tab==='spec-templates' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'" data-testid="tab-spec-templates">Spec Templates</button>
      <button type="button" (click)="setTab('boms')" class="rounded-lg px-3 py-2 text-sm font-medium border" [ngClass]="tab==='boms' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'" data-testid="tab-boms">BOMs</button>
      <button type="button" (click)="setTab('stages')" class="rounded-lg px-3 py-2 text-sm font-medium border" [ngClass]="tab==='stages' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'" data-testid="tab-stages">Work Order Stages</button>
    </div>

    <div *ngIf="message" class="mb-4 rounded-lg border px-4 py-3 text-sm" [ngClass]="messageType==='error' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'" data-testid="manufacturing-message">{{ message }}</div>

    <!-- WORK ORDERS -->
    <div *ngIf="tab==='work-orders'" class="space-y-4" data-testid="panel-work-orders">
      <div class="rounded-xl border border-slate-200 bg-white p-4">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-sm font-semibold text-slate-900">Create Work Order</h3>
          <span class="text-xs text-slate-500">Plan and release production work</span>
        </div>
        <div class="grid gap-3 md:grid-cols-4">
          <label class="text-xs text-slate-600">Product ID
            <input type="number" [(ngModel)]="newWo.product_id" class="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="Product ID" />
          </label>
          <label class="text-xs text-slate-600">Quantity
            <input type="number" [(ngModel)]="newWo.quantity" class="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="Qty" />
          </label>
          <label class="text-xs text-slate-600">BOM Template ID (optional)
            <input type="text" [(ngModel)]="newWo.bom_template_id" class="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="UUID" />
          </label>
          <label class="text-xs text-slate-600">Priority
            <select [(ngModel)]="newWo.priority" class="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <option value="normal">normal</option>
              <option value="high">high</option>
              <option value="urgent">urgent</option>
              <option value="low">low</option>
            </select>
          </label>
        </div>
        <div class="mt-3 flex items-center gap-2">
          <button type="button" (click)="createWorkOrder()" class="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700" data-testid="create-work-order">Create Work Order</button>
          <span class="text-xs text-slate-500">Uses authenticated tenant context; product/BOM must exist.</span>
        </div>
      </div>

      <div class="grid gap-4 xl:grid-cols-5">
        <div class="xl:col-span-3 rounded-xl border border-slate-200 bg-white">
          <div class="border-b border-slate-100 px-4 py-3 flex items-center justify-between">
            <h3 class="text-sm font-semibold text-slate-900">Work Orders (Stage Board)</h3>
            <span class="text-xs text-slate-500">{{ workOrders.length }} record(s)</span>
          </div>
          <div class="overflow-x-auto">
            <table class="min-w-full text-sm" data-testid="work-orders-table">
              <thead class="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th class="px-4 py-2">WO #</th>
                  <th class="px-4 py-2">Product</th>
                  <th class="px-4 py-2">Qty</th>
                  <th class="px-4 py-2">Status</th>
                  <th class="px-4 py-2">Stage</th>
                  <th class="px-4 py-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let wo of workOrders" class="border-t border-slate-100 hover:bg-slate-50">
                  <td class="px-4 py-2 font-medium text-slate-900">{{ wo.work_order_number || wo.id }}</td>
                  <td class="px-4 py-2 text-slate-700">{{ wo.product_name || wo.product_id }}</td>
                  <td class="px-4 py-2 text-slate-700">{{ wo.quantity }}</td>
                  <td class="px-4 py-2"><span class="inline-flex rounded-full px-2 py-0.5 text-xs font-medium" [ngClass]="statusClass(wo.status)">{{ wo.status || 'draft' }}</span></td>
                  <td class="px-4 py-2 text-slate-700">{{ wo.current_stage_name || wo.current_stage_id || '—' }}</td>
                  <td class="px-4 py-2">
                    <div class="flex flex-wrap gap-2">
                      <button type="button" (click)="selectWorkOrder(wo)" class="text-indigo-700 hover:underline">Open</button>
                      <button type="button" (click)="deleteWorkOrder(wo)" class="text-rose-700 hover:underline">Delete</button>
                    </div>
                  </td>
                </tr>
                <tr *ngIf="workOrders.length === 0">
                  <td colspan="6" class="px-4 py-6 text-center text-sm text-slate-500">No work orders yet.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="xl:col-span-2 rounded-xl border border-slate-200 bg-white p-4" data-testid="work-order-detail">
          <h3 class="text-sm font-semibold text-slate-900">Work Order Detail / Materials</h3>
          <p class="mt-1 text-xs text-slate-500">Select a work order to transition stage and manage material readiness.</p>
          <div *ngIf="!selectedWo" class="mt-4 rounded-lg border border-dashed border-slate-200 p-4 text-sm text-slate-500">No work order selected.</div>
          <div *ngIf="selectedWo" class="mt-3 space-y-3">
            <div class="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
              <div><span class="font-semibold">WO:</span> {{ selectedWo.work_order_number || selectedWo.id }}</div>
              <div><span class="font-semibold">Product:</span> {{ selectedWo.product_name || selectedWo.product_id }}</div>
              <div><span class="font-semibold">Qty:</span> {{ selectedWo.quantity }} · <span class="font-semibold">Status:</span> {{ selectedWo.status || 'draft' }}</div>
            </div>

            <label class="block text-xs text-slate-600">Move to Stage
              <select [(ngModel)]="transitionStageId" class="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <option value="">Select stage…</option>
                <option *ngFor="let s of stages" [value]="s.id">{{ s.name }}</option>
              </select>
            </label>
            <div class="flex flex-wrap gap-2">
              <button type="button" (click)="transitionSelected()" class="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50" data-testid="transition-wo">Transition Stage</button>
              <button type="button" (click)="markSelectedStatus('released')" class="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Release</button>
              <button type="button" (click)="markSelectedStatus('completed')" class="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Complete</button>
            </div>

            <div class="border-t border-slate-100 pt-3">
              <div class="flex items-center justify-between gap-2">
                <h4 class="text-xs font-semibold uppercase tracking-wide text-slate-600">Material Readiness</h4>
                <div class="flex gap-2">
                  <button type="button" (click)="loadMaterials()" class="text-xs text-indigo-700 hover:underline">Reload</button>
                  <button type="button" (click)="explodeMaterials()" class="text-xs text-indigo-700 hover:underline" data-testid="explode-materials">Explode BOM</button>
                </div>
              </div>
              <div class="mt-2 overflow-x-auto">
                <table class="min-w-full text-xs" data-testid="materials-table">
                  <thead class="bg-slate-50 text-left text-slate-500">
                    <tr><th class="px-2 py-1">Component</th><th class="px-2 py-1">Req</th><th class="px-2 py-1">Reserved</th><th class="px-2 py-1">Issued</th></tr>
                  </thead>
                  <tbody>
                    <tr *ngFor="let m of materials" class="border-t border-slate-100">
                      <td class="px-2 py-1 text-slate-700">{{ m.product_name || m.product_id }}</td>
                      <td class="px-2 py-1">{{ m.required_qty }}</td>
                      <td class="px-2 py-1">{{ m.reserved_qty || 0 }}</td>
                      <td class="px-2 py-1">{{ m.issued_qty || 0 }}</td>
                    </tr>
                    <tr *ngIf="materials.length===0"><td colspan="4" class="px-2 py-3 text-center text-slate-500">No material lines (explode BOM to populate).</td></tr>
                  </tbody>
                </table>
              </div>
              <div class="mt-3 grid gap-2 md:grid-cols-3">
                <label class="text-xs text-slate-600">Issue Product ID
                  <input type="number" [(ngModel)]="issueLine.product_id" class="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm" />
                </label>
                <label class="text-xs text-slate-600">Issue Qty
                  <input type="number" [(ngModel)]="issueLine.quantity" class="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm" />
                </label>
                <div class="flex items-end">
                  <button type="button" (click)="issueMaterial()" class="w-full rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800" data-testid="issue-material">Issue Material</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
    <!-- SPEC TEMPLATES -->
    <div *ngIf="tab==='spec-templates'" class="space-y-4" data-testid="panel-spec-templates">
      <div class="rounded-xl border border-slate-200 bg-white p-4">
        <h3 class="text-sm font-semibold text-slate-900">Create Spec Template</h3>
        <div class="mt-3 grid gap-3 md:grid-cols-4">
          <label class="text-xs text-slate-600">Name
            <input type="text" [(ngModel)]="newSpec.name" class="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="Template name" />
          </label>
          <label class="text-xs text-slate-600">Code
            <input type="text" [(ngModel)]="newSpec.code" class="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="SPEC_CODE" />
          </label>
          <label class="text-xs text-slate-600">Applies To
            <input type="text" [(ngModel)]="newSpec.applies_to" class="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="product / order / both" />
          </label>
          <div class="flex items-end">
            <button type="button" (click)="createSpecTemplate()" class="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700" data-testid="create-spec-template">Create Template</button>
          </div>
        </div>
        <label class="mt-3 block text-xs text-slate-600">Description
          <input type="text" [(ngModel)]="newSpec.description" class="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="Optional description" />
        </label>
      </div>
      <div class="rounded-xl border border-slate-200 bg-white">
        <div class="border-b border-slate-100 px-4 py-3 flex items-center justify-between">
          <h3 class="text-sm font-semibold text-slate-900">Spec Templates</h3>
          <span class="text-xs text-slate-500">{{ specTemplates.length }} record(s)</span>
        </div>
        <div class="overflow-x-auto">
          <table class="min-w-full text-sm" data-testid="spec-templates-table">
            <thead class="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th class="px-4 py-2">Name</th><th class="px-4 py-2">Code</th><th class="px-4 py-2">Applies To</th><th class="px-4 py-2">Active</th><th class="px-4 py-2">Actions</th></tr>
            </thead>
            <tbody>
              <tr *ngFor="let s of specTemplates" class="border-t border-slate-100">
                <td class="px-4 py-2 font-medium text-slate-900">{{ s.name }}</td>
                <td class="px-4 py-2 text-slate-600">{{ s.code || '—' }}</td>
                <td class="px-4 py-2 text-slate-600">{{ s.applies_to || '—' }}</td>
                <td class="px-4 py-2 text-slate-600">{{ s.is_active !== false ? 'Yes' : 'No' }}</td>
                <td class="px-4 py-2"><button type="button" (click)="deleteSpecTemplate(s)" class="text-rose-700 hover:underline">Delete</button></td>
              </tr>
              <tr *ngIf="specTemplates.length===0"><td colspan="5" class="px-4 py-6 text-center text-sm text-slate-500">No spec templates yet.</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- BOMS -->
    <div *ngIf="tab==='boms'" class="space-y-4" data-testid="panel-boms">
      <div class="rounded-xl border border-slate-200 bg-white p-4">
        <div class="flex flex-wrap items-end gap-3">
          <label class="text-xs text-slate-600">Product ID
            <input type="number" [(ngModel)]="bomProductId" class="mt-1 w-40 rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="Product ID" />
          </label>
          <button type="button" (click)="loadBoms()" class="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50" data-testid="load-boms">Load BOMs</button>
          <label class="text-xs text-slate-600">New BOM Name
            <input type="text" [(ngModel)]="newBom.name" class="mt-1 w-56 rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="BOM name" />
          </label>
          <button type="button" (click)="createBom()" class="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700" data-testid="create-bom">Create BOM</button>
        </div>
        <p class="mt-2 text-xs text-slate-500">BOMs are scoped by product. Select a product ID to list/create BOMs and manage component lines.</p>
      </div>

      <div class="grid gap-4 xl:grid-cols-5">
        <div class="xl:col-span-2 rounded-xl border border-slate-200 bg-white">
          <div class="border-b border-slate-100 px-4 py-3 flex items-center justify-between">
            <h3 class="text-sm font-semibold text-slate-900">BOM Templates</h3>
            <span class="text-xs text-slate-500">{{ boms.length }} record(s)</span>
          </div>
          <div class="overflow-x-auto">
            <table class="min-w-full text-sm" data-testid="boms-table">
              <thead class="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr><th class="px-4 py-2">Name</th><th class="px-4 py-2">Default</th><th class="px-4 py-2">Actions</th></tr>
              </thead>
              <tbody>
                <tr *ngFor="let b of boms" class="border-t border-slate-100 hover:bg-slate-50">
                  <td class="px-4 py-2 font-medium text-slate-900">{{ b.name }} <span class="text-xs text-slate-400">{{ b.version || '' }}</span></td>
                  <td class="px-4 py-2 text-slate-600">{{ b.is_default ? 'Yes' : 'No' }}</td>
                  <td class="px-4 py-2">
                    <div class="flex gap-2">
                      <button type="button" (click)="selectBom(b)" class="text-indigo-700 hover:underline">Open</button>
                      <button type="button" (click)="deleteBom(b)" class="text-rose-700 hover:underline">Delete</button>
                    </div>
                  </td>
                </tr>
                <tr *ngIf="boms.length===0"><td colspan="3" class="px-4 py-6 text-center text-sm text-slate-500">No BOMs loaded.</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="xl:col-span-3 rounded-xl border border-slate-200 bg-white p-4" data-testid="bom-detail">
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-sm font-semibold text-slate-900">BOM Lines & Cost Rollup</h3>
            <button *ngIf="selectedBom" type="button" (click)="loadBomCost()" class="text-xs text-indigo-700 hover:underline" data-testid="bom-cost-rollup">Cost Rollup</button>
          </div>
          <p class="mt-1 text-xs text-slate-500">Select a BOM to manage component lines and estimate rolled-up cost.</p>
          <div *ngIf="!selectedBom" class="mt-4 rounded-lg border border-dashed border-slate-200 p-4 text-sm text-slate-500">No BOM selected.</div>
          <div *ngIf="selectedBom" class="mt-3 space-y-3">
            <div class="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
              <span class="font-semibold">BOM:</span> {{ selectedBom.name }} · <span class="font-semibold">Product:</span> {{ selectedBom.product_id }}
            </div>
            <div class="grid gap-2 md:grid-cols-4">
              <label class="text-xs text-slate-600">Component Product ID
                <input type="number" [(ngModel)]="newBomLine.component_product_id" class="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm" />
              </label>
              <label class="text-xs text-slate-600">Qty
                <input type="number" [(ngModel)]="newBomLine.quantity" class="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm" />
              </label>
              <label class="text-xs text-slate-600">UOM
                <input type="text" [(ngModel)]="newBomLine.uom" class="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm" placeholder="pcs/kg/m" />
              </label>
              <div class="flex items-end">
                <button type="button" (click)="addBomLine()" class="w-full rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700" data-testid="add-bom-line">Add Line</button>
              </div>
            </div>
            <div class="overflow-x-auto">
              <table class="min-w-full text-xs" data-testid="bom-lines-table">
                <thead class="bg-slate-50 text-left text-slate-500">
                  <tr><th class="px-2 py-1">Component</th><th class="px-2 py-1">Qty</th><th class="px-2 py-1">UOM</th><th class="px-2 py-1">Wastage %</th><th class="px-2 py-1">Action</th></tr>
                </thead>
                <tbody>
                  <tr *ngFor="let l of bomLines" class="border-t border-slate-100">
                    <td class="px-2 py-1 text-slate-700">{{ l.component_product_name || l.component_product_id }}</td>
                    <td class="px-2 py-1">{{ l.quantity }}</td>
                    <td class="px-2 py-1">{{ l.uom || '—' }}</td>
                    <td class="px-2 py-1">{{ l.wastage_percent || 0 }}</td>
                    <td class="px-2 py-1"><button type="button" (click)="deleteBomLine(l)" class="text-rose-700 hover:underline">Remove</button></td>
                  </tr>
                  <tr *ngIf="bomLines.length===0"><td colspan="5" class="px-2 py-3 text-center text-slate-500">No BOM lines.</td></tr>
                </tbody>
              </table>
            </div>
            <div *ngIf="bomCost" class="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900" data-testid="bom-cost-result">
              <div class="font-semibold">Cost Rollup</div>
              <div class="mt-1">Total: {{ bomCost.total_cost ?? '—' }} {{ bomCost.currency || '' }}</div>
              <div class="mt-1 text-emerald-800">Lines: {{ (bomCost.lines || []).length }}</div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- STAGES -->
    <div *ngIf="tab==='stages'" class="space-y-4" data-testid="panel-stages">
      <div class="rounded-xl border border-slate-200 bg-white p-4">
        <h3 class="text-sm font-semibold text-slate-900">Create Work Order Stage</h3>
        <div class="mt-3 grid gap-3 md:grid-cols-4">
          <label class="text-xs text-slate-600">Name
            <input type="text" [(ngModel)]="newStage.name" class="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="e.g. Cutting" />
          </label>
          <label class="text-xs text-slate-600">Code
            <input type="text" [(ngModel)]="newStage.code" class="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="CUTTING" />
          </label>
          <label class="text-xs text-slate-600">Sort Order
            <input type="number" [(ngModel)]="newStage.sort_order" class="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
          </label>
          <div class="flex items-end">
            <button type="button" (click)="createStage()" class="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700" data-testid="create-stage">Create Stage</button>
          </div>
        </div>
      </div>
      <div class="rounded-xl border border-slate-200 bg-white">
        <div class="border-b border-slate-100 px-4 py-3 flex items-center justify-between">
          <h3 class="text-sm font-semibold text-slate-900">Work Order Stages</h3>
          <span class="text-xs text-slate-500">{{ stages.length }} record(s)</span>
        </div>
        <div class="overflow-x-auto">
          <table class="min-w-full text-sm" data-testid="stages-table">
            <thead class="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th class="px-4 py-2">Order</th><th class="px-4 py-2">Name</th><th class="px-4 py-2">Code</th><th class="px-4 py-2">Active</th><th class="px-4 py-2">Actions</th></tr>
            </thead>
            <tbody>
              <tr *ngFor="let s of stages" class="border-t border-slate-100">
                <td class="px-4 py-2 text-slate-600">{{ s.sort_order ?? '—' }}</td>
                <td class="px-4 py-2 font-medium text-slate-900">{{ s.name }}</td>
                <td class="px-4 py-2 text-slate-600">{{ s.code || '—' }}</td>
                <td class="px-4 py-2 text-slate-600">{{ s.is_active !== false ? 'Yes' : 'No' }}</td>
                <td class="px-4 py-2"><button type="button" (click)="deleteStage(s)" class="text-rose-700 hover:underline">Delete</button></td>
              </tr>
              <tr *ngIf="stages.length===0"><td colspan="5" class="px-4 py-6 text-center text-sm text-slate-500">No stages yet.</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </section>
  `,
})
export class ManufacturingWorkspaceComponent implements OnInit {
  tab: TabKey = 'work-orders';
  message = '';
  messageType: 'ok' | 'error' = 'ok';

  workOrders: WorkOrder[] = [];
  stages: WorkOrderStage[] = [];
  selectedWo: WorkOrder | null = null;
  materials: WorkOrderMaterial[] = [];
  transitionStageId = '';
  newWo: Partial<WorkOrder> = { quantity: 1, priority: 'normal' };
  issueLine: { product_id: number | null; quantity: number | null } = { product_id: null, quantity: null };

  specTemplates: SpecTemplate[] = [];
  newSpec: Partial<SpecTemplate> = { applies_to: 'product' };

  boms: BomTemplate[] = [];
  bomProductId: number | null = null;
  selectedBom: BomTemplate | null = null;
  bomLines: BomLine[] = [];
  bomCost: BomCostEstimate | null = null;
  newBom: Partial<BomTemplate> = { name: '' };
  newBomLine: Partial<BomLine> = { quantity: 1, uom: 'pcs' };

  newStage: Partial<WorkOrderStage> = { sort_order: 10, is_active: true };

  constructor(private api: ManufacturingApiService, private route: ActivatedRoute, private router: Router) {}

  ngOnInit(): void {
    const dataSection = (this.route.snapshot.data?.['section'] || '') as string;
    const seg = dataSection || this.route.snapshot.url?.[0]?.path || this.route.snapshot.routeConfig?.path || '';
    if (seg === 'spec-templates' || seg === 'boms' || seg === 'work-order-stages' || seg === 'work-orders') {
      this.tab = (seg === 'work-order-stages' ? 'stages' : seg) as TabKey;
    }
    this.refreshActive();
    this.loadStages();
  }

  setTab(t: TabKey) {
    this.tab = t;
    const path = t === 'stages' ? 'work-order-stages' : t;
    this.router.navigate(['/manufacturing', path]);
    this.refreshActive();
  }

  refreshActive() {
    if (this.tab === 'work-orders') this.loadWorkOrders();
    else if (this.tab === 'spec-templates') this.loadSpecTemplates();
    else if (this.tab === 'boms' && this.bomProductId) this.loadBoms();
    else if (this.tab === 'stages') this.loadStages();
  }

  private ok(msg: string) { this.message = msg; this.messageType = 'ok'; }
  private err(e: any, fallback: string) {
    this.message = (e?.error?.message || e?.message || fallback) as string;
    this.messageType = 'error';
  }
  private unwrap<T>(res: any): T {
    return (res && typeof res === 'object' && 'data' in res) ? res.data as T : res as T;
  }
  private asArray<T>(res: any): T[] {
    const v = this.unwrap<any>(res);
    if (Array.isArray(v)) return v as T[];
    if (v && Array.isArray(v.items)) return v.items as T[];
    if (v && Array.isArray(v.data)) return v.data as T[];
    return [];
  }

  statusClass(status?: string): string {
    switch ((status || '').toLowerCase()) {
      case 'completed': return 'bg-emerald-100 text-emerald-700';
      case 'released':
      case 'in_progress': return 'bg-indigo-100 text-indigo-700';
      case 'cancelled': return 'bg-rose-100 text-rose-700';
      default: return 'bg-slate-100 text-slate-700';
    }
  }

  loadWorkOrders() {
    this.api.listWorkOrders({ limit: 100 }).subscribe({
      next: (res) => { this.workOrders = this.asArray<WorkOrder>(res); },
      error: (e) => this.err(e, 'Failed to load work orders'),
    });
  }
  createWorkOrder() {
    if (!this.newWo.product_id || !this.newWo.quantity) { this.err(null, 'Product ID and quantity are required.'); return; }
    const body: any = { ...this.newWo, product_id: Number(this.newWo.product_id), quantity: Number(this.newWo.quantity) };
    if (!body.bom_template_id) delete body.bom_template_id;
    this.api.createWorkOrder(body).subscribe({
      next: () => { this.ok('Work order created.'); this.newWo = { quantity: 1, priority: 'normal' }; this.loadWorkOrders(); },
      error: (e) => this.err(e, 'Failed to create work order'),
    });
  }
  selectWorkOrder(wo: WorkOrder) { this.selectedWo = wo; this.materials = []; this.loadMaterials(); }
  deleteWorkOrder(wo: WorkOrder) {
    if (!confirm(`Delete work order ${wo.work_order_number || wo.id}?`)) return;
    this.api.deleteWorkOrder(wo.id).subscribe({
      next: () => { this.ok('Work order deleted.'); if (this.selectedWo?.id === wo.id) this.selectedWo = null; this.loadWorkOrders(); },
      error: (e) => this.err(e, 'Failed to delete work order'),
    });
  }
  transitionSelected() {
    if (!this.selectedWo) return;
    if (!this.transitionStageId) { this.err(null, 'Select a target stage.'); return; }
    this.api.transitionWorkOrder(this.selectedWo.id, { to_stage_id: this.transitionStageId }).subscribe({
      next: () => { this.ok('Work order transitioned.'); this.loadWorkOrders(); this.loadMaterials(); },
      error: (e) => this.err(e, 'Failed to transition work order'),
    });
  }
  markSelectedStatus(status: string) {
    if (!this.selectedWo) return;
    this.api.transitionWorkOrder(this.selectedWo.id, { status }).subscribe({
      next: () => { this.ok(`Work order marked ${status}.`); this.loadWorkOrders(); },
      error: (e) => this.err(e, 'Failed to update work order status'),
    });
  }
  loadMaterials() {
    if (!this.selectedWo) return;
    this.api.getWorkOrderMaterials(this.selectedWo.id).subscribe({
      next: (res) => {
        const v: any = this.unwrap<any>(res);
        this.materials = Array.isArray(v) ? v : (Array.isArray(v?.lines) ? v.lines : (Array.isArray(v?.materials) ? v.materials : []));
      },
      error: (e) => this.err(e, 'Failed to load materials'),
    });
  }
  explodeMaterials() {
    if (!this.selectedWo) return;
    this.api.explodeWorkOrderMaterials(this.selectedWo.id, {}).subscribe({
      next: () => { this.ok('BOM exploded into material requirements.'); this.loadMaterials(); },
      error: (e) => this.err(e, 'Failed to explode materials'),
    });
  }
  issueMaterial() {
    if (!this.selectedWo) return;
    const pid = Number(this.issueLine.product_id);
    const qty = Number(this.issueLine.quantity);
    if (!pid || !qty) { this.err(null, 'Issue product ID and quantity are required.'); return; }
    this.api.issueWorkOrderMaterials(this.selectedWo.id, { lines: [{ product_id: pid, quantity: qty }] }).subscribe({
      next: () => { this.ok('Material issued.'); this.issueLine = { product_id: null, quantity: null }; this.loadMaterials(); },
      error: (e) => this.err(e, 'Failed to issue material'),
    });
  }

  // Spec templates
  loadSpecTemplates() {
    this.api.listSpecTemplates().subscribe({
      next: (res) => { this.specTemplates = this.asArray<SpecTemplate>(res); },
      error: (e) => this.err(e, 'Failed to load spec templates'),
    });
  }
  createSpecTemplate() {
    if (!this.newSpec.name) { this.err(null, 'Spec template name is required.'); return; }
    this.api.createSpecTemplate(this.newSpec).subscribe({
      next: () => { this.ok('Spec template created.'); this.newSpec = { applies_to: 'product' }; this.loadSpecTemplates(); },
      error: (e) => this.err(e, 'Failed to create spec template'),
    });
  }
  deleteSpecTemplate(s: SpecTemplate) {
    if (!confirm(`Delete spec template ${s.name}?`)) return;
    this.api.deleteSpecTemplate(s.id).subscribe({
      next: () => { this.ok('Spec template deleted.'); this.loadSpecTemplates(); },
      error: (e) => this.err(e, 'Failed to delete spec template'),
    });
  }

  // BOMs
  loadBoms() {
    if (!this.bomProductId) { this.err(null, 'Enter a product ID to load BOMs.'); return; }
    this.api.listBoms(Number(this.bomProductId)).subscribe({
      next: (res) => { this.boms = this.asArray<BomTemplate>(res); },
      error: (e) => this.err(e, 'Failed to load BOMs'),
    });
  }
  createBom() {
    if (!this.bomProductId || !this.newBom.name) { this.err(null, 'Product ID and BOM name are required.'); return; }
    this.api.createBom({ name: this.newBom.name, product_id: Number(this.bomProductId), is_active: true }).subscribe({
      next: (res) => { this.ok('BOM created.'); this.newBom = { name: '' }; this.loadBoms(); const created = this.unwrap<BomTemplate>(res); if (created?.id) { this.selectBom(created); } },
      error: (e) => this.err(e, 'Failed to create BOM'),
    });
  }
  selectBom(b: BomTemplate) {
    this.selectedBom = b; this.bomCost = null; this.bomLines = [];
    this.api.getBom(b.id).subscribe({
      next: (res) => {
        const full = this.unwrap<BomTemplate>(res);
        if (full) this.selectedBom = full;
        this.bomLines = Array.isArray((full as any)?.lines) ? (full as any).lines : [];
        this.loadBomLines();
      },
      error: () => this.loadBomLines(),
    });
  }
  loadBomLines() {
    if (!this.selectedBom) return;
    this.api.listBomLines(this.selectedBom.id).subscribe({
      next: (res) => { this.bomLines = this.asArray<BomLine>(res); },
      error: (e) => this.err(e, 'Failed to load BOM lines'),
    });
  }
  addBomLine() {
    if (!this.selectedBom) return;
    const pid = Number(this.newBomLine.component_product_id);
    const qty = Number(this.newBomLine.quantity);
    if (!pid || !qty) { this.err(null, 'Component product ID and quantity are required.'); return; }
    this.api.createBomLine(this.selectedBom.id, { component_product_id: pid, quantity: qty, uom: this.newBomLine.uom || 'pcs' }).subscribe({
      next: () => { this.ok('BOM line added.'); this.newBomLine = { quantity: 1, uom: 'pcs' }; this.loadBomLines(); },
      error: (e) => this.err(e, 'Failed to add BOM line'),
    });
  }
  deleteBomLine(l: BomLine) {
    if (!l.id) return;
    this.api.deleteBomLine(l.id).subscribe({
      next: () => { this.ok('BOM line removed.'); this.loadBomLines(); },
      error: (e) => this.err(e, 'Failed to remove BOM line'),
    });
  }
  deleteBom(b: BomTemplate) {
    if (!confirm(`Delete BOM ${b.name}?`)) return;
    this.api.deleteBom(b.id).subscribe({
      next: () => { this.ok('BOM deleted.'); if (this.selectedBom?.id === b.id) { this.selectedBom = null; this.bomLines = []; this.bomCost = null; } this.loadBoms(); },
      error: (e) => this.err(e, 'Failed to delete BOM'),
    });
  }
  loadBomCost() {
    if (!this.selectedBom) return;
    this.api.getBomCostEstimate(this.selectedBom.id).subscribe({
      next: (res) => { this.bomCost = this.unwrap<BomCostEstimate>(res); this.ok('Cost rollup loaded.'); },
      error: (e) => this.err(e, 'Failed to load BOM cost rollup'),
    });
  }

  // Stages
  loadStages() {
    this.api.listStages(false).subscribe({
      next: (res) => { this.stages = this.asArray<WorkOrderStage>(res); },
      error: (e) => this.err(e, 'Failed to load stages'),
    });
  }
  createStage() {
    if (!this.newStage.name) { this.err(null, 'Stage name is required.'); return; }
    this.api.createStage(this.newStage).subscribe({
      next: () => { this.ok('Stage created.'); this.newStage = { sort_order: (this.stages.length + 1) * 10, is_active: true }; this.loadStages(); },
      error: (e) => this.err(e, 'Failed to create stage'),
    });
  }
  deleteStage(s: WorkOrderStage) {
    if (!confirm(`Delete stage ${s.name}?`)) return;
    this.api.deleteStage(s.id).subscribe({
      next: () => { this.ok('Stage deleted.'); this.loadStages(); },
      error: (e) => this.err(e, 'Failed to delete stage'),
    });
  }
}
