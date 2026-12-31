import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

interface ApiResponse<T> { code: number; message: string; data: T; }

export interface WorkOrderStage {
  id: string; organization_id?: number; name: string; code?: string;
  description?: string; sort_order?: number; is_active?: boolean;
}
export interface WorkOrder {
  id: string; organization_id?: number; work_order_number?: string;
  product_id?: number; product_name?: string; bom_template_id?: string;
  quantity?: number; status?: string; priority?: string;
  current_stage_id?: string; current_stage_name?: string;
  due_date?: string; planned_start?: string; planned_end?: string;
  notes?: string; sales_order_id?: number; created_at?: string; updated_at?: string;
}
export interface WorkOrderMaterial {
  id?: string; work_order_id?: string; product_id: number; product_name?: string;
  required_qty?: number; reserved_qty?: number; issued_qty?: number;
  uom?: string; status?: string; warehouse_id?: number;
}
export interface MaterialReadiness {
  work_order_id: string;
  ready: boolean;
  lines: WorkOrderMaterial[];
}

export interface SpecTemplate {
  id: string; organization_id?: number; name: string; code?: string;
  description?: string; applies_to?: string; schema_json?: any; is_active?: boolean;
}
export interface BomTemplate {
  id: string; organization_id?: number; product_id: number; product_name?: string;
  name: string; version?: string; is_default?: boolean; is_active?: boolean;
  notes?: string; lines?: BomLine[];
}
export interface BomLine {
  id?: string; bom_template_id?: string; component_product_id: number;
  component_product_name?: string; quantity: number; uom?: string;
  wastage_percent?: number; sort_order?: number; notes?: string;
}
export interface BomCostEstimate {
  bom_template_id: string;
  total_cost?: number;
  currency?: string;
  lines?: Array<{ component_product_id: number; component_product_name?: string; quantity: number; unit_cost?: number; line_cost?: number; wastage_percent?: number }>;
}

@Injectable({ providedIn: 'root' })
export class ManufacturingApiService {
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? ''
      : (environment as any).baseUrl || (environment as any).apiUrl || '';
  private readonly base = `${this.baseUrl}/api/v1`;

  constructor(private http: HttpClient) {}

  // Stages
  listStages(activeOnly = false): Observable<ApiResponse<WorkOrderStage[]>> {
    const params = activeOnly ? new HttpParams().set('active_only', 'true') : undefined;
    return this.http.get<ApiResponse<WorkOrderStage[]>>(`${this.base}/work-order-stages`, { params });
  }
  createStage(body: Partial<WorkOrderStage>): Observable<ApiResponse<WorkOrderStage>> {
    return this.http.post<ApiResponse<WorkOrderStage>>(`${this.base}/work-order-stages`, body);
  }
  updateStage(id: string, body: Partial<WorkOrderStage>): Observable<ApiResponse<WorkOrderStage>> {
    return this.http.put<ApiResponse<WorkOrderStage>>(`${this.base}/work-order-stages/${id}`, body);
  }
  deleteStage(id: string): Observable<ApiResponse<any>> {
    return this.http.delete<ApiResponse<any>>(`${this.base}/work-order-stages/${id}`);
  }

  // Work orders
  listWorkOrders(filters?: { status?: string; product_id?: number; limit?: number; offset?: number }): Observable<ApiResponse<WorkOrder[]>> {
    let params = new HttpParams();
    if (filters?.status) params = params.set('status', filters.status);
    if (filters?.product_id) params = params.set('product_id', String(filters.product_id));
    if (filters?.limit) params = params.set('limit', String(filters.limit));
    if (filters?.offset) params = params.set('offset', String(filters.offset));
    return this.http.get<ApiResponse<WorkOrder[]>>(`${this.base}/work-orders`, { params });
  }
  getWorkOrder(id: string): Observable<ApiResponse<WorkOrder>> {
    return this.http.get<ApiResponse<WorkOrder>>(`${this.base}/work-orders/${id}`);
  }
  createWorkOrder(body: Partial<WorkOrder>): Observable<ApiResponse<WorkOrder>> {
    return this.http.post<ApiResponse<WorkOrder>>(`${this.base}/work-orders`, body);
  }
  updateWorkOrder(id: string, body: Partial<WorkOrder>): Observable<ApiResponse<WorkOrder>> {
    return this.http.put<ApiResponse<WorkOrder>>(`${this.base}/work-orders/${id}`, body);
  }
  deleteWorkOrder(id: string): Observable<ApiResponse<any>> {
    return this.http.delete<ApiResponse<any>>(`${this.base}/work-orders/${id}`);
  }
  transitionWorkOrder(id: string, body: { to_stage_id?: string; status?: string; notes?: string }): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.base}/work-orders/${id}/transition`, body);
  }
  getWorkOrderMaterials(id: string): Observable<ApiResponse<MaterialReadiness | WorkOrderMaterial[]>> {
    return this.http.get<ApiResponse<MaterialReadiness | WorkOrderMaterial[]>>(`${this.base}/work-orders/${id}/materials`);
  }
  explodeWorkOrderMaterials(id: string, body?: any): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.base}/work-orders/${id}/materials/explode`, body || {});
  }
  issueWorkOrderMaterials(id: string, body: { lines: Array<{ product_id: number; quantity: number; warehouse_id?: number; uom?: string }> }): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.base}/work-orders/${id}/materials/issue`, body);
  }

  // Spec templates
  listSpecTemplates(): Observable<ApiResponse<SpecTemplate[]>> {
    return this.http.get<ApiResponse<SpecTemplate[]>>(`${this.base}/spec-templates`);
  }
  createSpecTemplate(body: Partial<SpecTemplate>): Observable<ApiResponse<SpecTemplate>> {
    return this.http.post<ApiResponse<SpecTemplate>>(`${this.base}/spec-templates`, body);
  }
  updateSpecTemplate(id: string, body: Partial<SpecTemplate>): Observable<ApiResponse<SpecTemplate>> {
    return this.http.put<ApiResponse<SpecTemplate>>(`${this.base}/spec-templates/${id}`, body);
  }
  deleteSpecTemplate(id: string): Observable<ApiResponse<any>> {
    return this.http.delete<ApiResponse<any>>(`${this.base}/spec-templates/${id}`);
  }

  // BOMs
  listBoms(productId: number): Observable<ApiResponse<BomTemplate[]>> {
    return this.http.get<ApiResponse<BomTemplate[]>>(`${this.base}/boms`, { params: new HttpParams().set('product_id', String(productId)) });
  }
  getBom(id: string): Observable<ApiResponse<BomTemplate>> {
    return this.http.get<ApiResponse<BomTemplate>>(`${this.base}/boms/${id}`);
  }
  createBom(body: Partial<BomTemplate>): Observable<ApiResponse<BomTemplate>> {
    return this.http.post<ApiResponse<BomTemplate>>(`${this.base}/boms`, body);
  }
  updateBom(id: string, body: Partial<BomTemplate>): Observable<ApiResponse<BomTemplate>> {
    return this.http.put<ApiResponse<BomTemplate>>(`${this.base}/boms/${id}`, body);
  }
  deleteBom(id: string): Observable<ApiResponse<any>> {
    return this.http.delete<ApiResponse<any>>(`${this.base}/boms/${id}`);
  }
  getBomCostEstimate(id: string): Observable<ApiResponse<BomCostEstimate>> {
    return this.http.get<ApiResponse<BomCostEstimate>>(`${this.base}/boms/${id}/cost-estimate`);
  }
  listBomLines(bomId: string): Observable<ApiResponse<BomLine[]>> {
    return this.http.get<ApiResponse<BomLine[]>>(`${this.base}/boms/${bomId}/lines`);
  }
  createBomLine(bomId: string, body: Partial<BomLine>): Observable<ApiResponse<BomLine>> {
    return this.http.post<ApiResponse<BomLine>>(`${this.base}/boms/${bomId}/lines`, body);
  }
  updateBomLine(lineId: string, body: Partial<BomLine>): Observable<ApiResponse<BomLine>> {
    return this.http.put<ApiResponse<BomLine>>(`${this.base}/bom-lines/${lineId}`, body);
  }
  deleteBomLine(lineId: string): Observable<ApiResponse<any>> {
    return this.http.delete<ApiResponse<any>>(`${this.base}/bom-lines/${lineId}`);
  }
}
