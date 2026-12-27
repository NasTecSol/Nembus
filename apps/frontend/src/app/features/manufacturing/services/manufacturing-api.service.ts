import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';

export interface SpecTemplate {
  id: string;
  organization_id: number;
  code: string;
  name: string;
  description?: string | null;
  schema: Record<string, any>;
  pricing_rules: Record<string, any>;
  ui_schema: Record<string, any>;
  version: number;
  is_active: boolean;
  metadata?: Record<string, any>;
  created_at?: string;
  updated_at?: string;
}

export interface ProductSpecLink {
  id: string;
  organization_id: number;
  product_id: number;
  product_variant_id?: number | null;
  spec_template_id: string;
  addon_service_product_id?: number | null;
  is_required: boolean;
  is_active: boolean;
  sort_order: number;
  template_code?: string;
  template_name?: string;
}

export interface BOMTemplate {
  id: string;
  organization_id: number;
  product_id: number;
  product_variant_id?: number | null;
  code: string;
  name: string;
  version: number;
  is_default: boolean;
  output_quantity: number | string;
  output_uom_id?: number | null;
  is_active: boolean;
  metadata?: Record<string, any>;
  created_at?: string;
  updated_at?: string;
}

export interface BOMLine {
  id: string;
  bom_template_id: string;
  organization_id: number;
  component_product_id: number;
  component_variant_id?: number | null;
  quantity: number | string;
  uom_id?: number | null;
  scrap_percentage: number | string;
  is_optional: boolean;
  sort_order: number;
}

export interface WorkOrderStage {
  id: string;
  organization_id: number;
  code: string;
  name: string;
  description?: string | null;
  sort_order: number;
  is_initial: boolean;
  is_terminal: boolean;
  allowed_next: string[];
  default_notify_customer: boolean;
  is_active: boolean;
}

export interface WorkOrder {
  id: string;
  organization_id: number;
  store_id?: number | null;
  work_order_number: string;
  sales_order_id?: string | null;
  sales_order_line_id?: string | null;
  customer_id?: string | null;
  product_id: number;
  product_variant_id?: number | null;
  bom_template_id?: string | null;
  spec_template_id?: string | null;
  stage_id?: string | null;
  stage_code: string;
  status: string;
  quantity: number | string;
  partner_id?: number | null;
  service_po_id?: number | null;
  spec_snapshot?: Record<string, any> | null;
  price_adjustment?: number | string;
  lead_time_days?: number | null;
  due_date?: string | null;
  notes?: string | null;
  metadata?: Record<string, any>;
  created_at?: string;
  updated_at?: string;
}

export interface WorkOrderStageHistory {
  id: number;
  work_order_id: string;
  from_stage_code?: string | null;
  to_stage_code: string;
  from_status?: string | null;
  to_status: string;
  notes?: string | null;
  notify_customer: boolean;
  changed_at: string;
}

interface ApiEnvelope<T> {
  status_code?: number;
  message?: string;
  data?: T;
}

@Injectable({ providedIn: 'root' })
export class ManufacturingApiService {
  private readonly base = `${environment.baseUrl}/api/v1`;

  constructor(private http: HttpClient) {}

  private unwrap<T>(res: ApiEnvelope<T> | T): T {
    if (res && typeof res === 'object' && 'data' in res) {
      return (res as ApiEnvelope<T>).data as T;
    }
    return res as T;
  }

  // ---- Spec Templates ----

  listSpecTemplates(activeOnly = false): Observable<SpecTemplate[]> {
    const params = activeOnly ? new HttpParams().set('active_only', 'true') : undefined;
    return this.http.get<any>(`${this.base}/spec-templates`, { params }).pipe(
      map((res) => {
        const d = this.unwrap<any>(res);
        if (Array.isArray(d)) return d;
        if (Array.isArray(d?.spec_templates)) return d.spec_templates;
        return [];
      })
    );
  }

  createSpecTemplate(payload: Partial<SpecTemplate>): Observable<SpecTemplate> {
    return this.http.post<any>(`${this.base}/spec-templates`, payload).pipe(map((r) => this.unwrap<SpecTemplate>(r)));
  }

  updateSpecTemplate(id: string, payload: Partial<SpecTemplate>): Observable<SpecTemplate> {
    return this.http.put<any>(`${this.base}/spec-templates/${id}`, payload).pipe(map((r) => this.unwrap<SpecTemplate>(r)));
  }

  deleteSpecTemplate(id: string): Observable<any> {
    return this.http.delete<any>(`${this.base}/spec-templates/${id}`);
  }

  listProductSpecLinks(productId: number): Observable<ProductSpecLink[]> {
    return this.http.get<any>(`${this.base}/products/${productId}/spec-links`).pipe(
      map((res) => {
        const d = this.unwrap<any>(res);
        if (Array.isArray(d)) return d;
        if (Array.isArray(d?.links)) return d.links;
        return [];
      })
    );
  }

  createProductSpecLink(productId: number, payload: Record<string, any>): Observable<ProductSpecLink> {
    return this.http.post<any>(`${this.base}/products/${productId}/spec-links`, payload).pipe(
      map((r) => this.unwrap<ProductSpecLink>(r))
    );
  }

  deleteProductSpecLink(productId: number, linkId: string): Observable<any> {
    return this.http.delete<any>(`${this.base}/products/${productId}/spec-links/${linkId}`);
  }

  // ---- BOM Templates & Lines ----

  listBOMTemplates(productId?: number): Observable<BOMTemplate[]> {
    let params = new HttpParams();
    if (productId && productId > 0) params = params.set('product_id', String(productId));
    return this.http.get<any>(`${this.base}/boms`, { params }).pipe(
      map((res) => {
        const d = this.unwrap<any>(res);
        if (Array.isArray(d)) return d;
        if (Array.isArray(d?.boms)) return d.boms;
        if (Array.isArray(d?.bom_templates)) return d.bom_templates;
        return [];
      })
    );
  }

  createBOMTemplate(payload: Record<string, any>): Observable<BOMTemplate> {
    return this.http.post<any>(`${this.base}/boms`, payload).pipe(map((r) => this.unwrap<BOMTemplate>(r)));
  }

  updateBOMTemplate(id: string, payload: Record<string, any>): Observable<BOMTemplate> {
    return this.http.put<any>(`${this.base}/boms/${id}`, payload).pipe(map((r) => this.unwrap<BOMTemplate>(r)));
  }

  deleteBOMTemplate(id: string): Observable<any> {
    return this.http.delete<any>(`${this.base}/boms/${id}`);
  }

  listBOMLines(bomId: string): Observable<BOMLine[]> {
    return this.http.get<any>(`${this.base}/boms/${bomId}/lines`).pipe(
      map((res) => {
        const d = this.unwrap<any>(res);
        if (Array.isArray(d)) return d;
        if (Array.isArray(d?.lines)) return d.lines;
        return [];
      })
    );
  }

  createBOMLine(bomId: string, payload: Record<string, any>): Observable<BOMLine> {
    return this.http.post<any>(`${this.base}/boms/${bomId}/lines`, payload).pipe(map((r) => this.unwrap<BOMLine>(r)));
  }

  deleteBOMLine(lineId: string): Observable<any> {
    return this.http.delete<any>(`${this.base}/bom-lines/${lineId}`);
  }

  getBOMCostEstimate(bomId: string, quantity = 1): Observable<any> {
    return this.http.get<any>(`${this.base}/boms/${bomId}/cost-estimate`, { params: new HttpParams().set('quantity', String(quantity)) }).pipe(
      map((res) => this.unwrap<any>(res))
    );
  }

  // ---- Work Order Stages ----

  listWorkOrderStages(activeOnly = false): Observable<WorkOrderStage[]> {
    const params = activeOnly ? new HttpParams().set('active_only', 'true') : undefined;
    return this.http.get<any>(`${this.base}/work-order-stages`, { params }).pipe(
      map((res) => {
        const d = this.unwrap<any>(res);
        const raw = Array.isArray(d) ? d : Array.isArray(d?.stages) ? d.stages : [];
        return raw.map((s: any) => ({
          ...s,
          allowed_next: Array.isArray(s.allowed_next) ? s.allowed_next : [],
        }));
      })
    );
  }

  createWorkOrderStage(payload: Record<string, any>): Observable<WorkOrderStage> {
    return this.http.post<any>(`${this.base}/work-order-stages`, payload).pipe(map((r) => this.unwrap<WorkOrderStage>(r)));
  }

  updateWorkOrderStage(id: string, payload: Record<string, any>): Observable<WorkOrderStage> {
    return this.http.put<any>(`${this.base}/work-order-stages/${id}`, payload).pipe(map((r) => this.unwrap<WorkOrderStage>(r)));
  }

  deleteWorkOrderStage(id: string): Observable<any> {
    return this.http.delete<any>(`${this.base}/work-order-stages/${id}`);
  }

  // ---- Work Orders ----

  listWorkOrders(filters?: { status?: string; stage_code?: string; page?: number; limit?: number }): Observable<{ work_orders: WorkOrder[]; total: number }> {
    let params = new HttpParams();
    if (filters?.status) params = params.set('status', filters.status);
    if (filters?.stage_code) params = params.set('stage_code', filters.stage_code);
    if (filters?.page) params = params.set('page', String(filters.page));
    if (filters?.limit) params = params.set('limit', String(filters.limit));
    return this.http.get<any>(`${this.base}/work-orders`, { params }).pipe(
      map((res) => {
        const d = this.unwrap<any>(res);
        if (Array.isArray(d)) return { work_orders: d, total: d.length };
        const items = Array.isArray(d?.work_orders) ? d.work_orders : [];
        return { work_orders: items, total: Number(d?.total ?? items.length) };
      })
    );
  }

  getWorkOrder(id: string): Observable<{ work_order: WorkOrder; history: WorkOrderStageHistory[] }> {
    return this.http.get<any>(`${this.base}/work-orders/${id}`).pipe(
      map((res) => {
        const d = this.unwrap<any>(res);
        return {
          work_order: d?.work_order ?? d,
          history: Array.isArray(d?.history) ? d.history : [],
        };
      })
    );
  }

  createWorkOrder(payload: Record<string, any>): Observable<WorkOrder> {
    return this.http.post<any>(`${this.base}/work-orders`, payload).pipe(map((r) => this.unwrap<WorkOrder>(r)));
  }

  transitionWorkOrderStage(id: string, payload: { to_stage_code: string; notes?: string; notify_customer?: boolean }): Observable<any> {
    return this.http.post<any>(`${this.base}/work-orders/${id}/transition`, payload).pipe(map((r) => this.unwrap<any>(r)));
  }

  batchCreateServicePO(payload: { store_id: number; partner_id: number; work_order_ids: string[] }): Observable<any> {
    return this.http.post<any>(`${this.base}/work-orders/batch-service-po`, payload).pipe(map((r) => this.unwrap<any>(r)));
  }

  getWorkOrderMaterials(workOrderId: string): Observable<any[]> {
    return this.http.get<any>(`${this.base}/work-orders/${workOrderId}/materials`).pipe(
      map((res) => {
        const d = this.unwrap<any>(res);
        if (Array.isArray(d)) return d;
        if (Array.isArray(d?.materials)) return d.materials;
        return [];
      })
    );
  }

  explodeWorkOrderMaterials(workOrderId: string, payload: { store_id?: number; reserve?: boolean; replace?: boolean } = {}): Observable<any> {
    return this.http.post<any>(`${this.base}/work-orders/${workOrderId}/materials/explode`, payload).pipe(map((r) => this.unwrap<any>(r)));
  }

  issueWorkOrderMaterials(workOrderId: string, payload: { store_id?: number; backflush?: boolean; items?: any[] } = {}): Observable<any> {
    return this.http.post<any>(`${this.base}/work-orders/${workOrderId}/materials/issue`, payload).pipe(map((r) => this.unwrap<any>(r)));
  }

  // ---- Supporting Lookups ----

  listStores(): Observable<Array<{ id: number; name: string }>> {
    return this.http.get<any>(`${environment.baseUrl}/api/stores`).pipe(
      map((res) => {
        const d = this.unwrap<any>(res);
        return Array.isArray(d) ? d : Array.isArray(d?.stores) ? d.stores : [];
      })
    );
  }

  listBusinessPartners(): Observable<Array<{ id: number; name: string; partner_type?: string }>> {
    return this.http.get<any>(`${environment.baseUrl}/api/business-partners`).pipe(
      map((res) => {
        const d = this.unwrap<any>(res);
        return Array.isArray(d) ? d : Array.isArray(d?.partners) ? d.partners : [];
      })
    );
  }
}
