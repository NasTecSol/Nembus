import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { M2mTokenService } from './m2m-token.service';
import { environment } from '../../../environments/environment';

export interface ReceiptTemplateConfig {
  version: number; paper_width_mm: 58 | 80; header_lines: string[]; footer_lines: string[];
  show_organization_name: boolean; show_legal_name: boolean; show_tax_id: boolean;
  show_receipt_number: boolean; show_date: boolean; show_cashier: boolean; show_terminal: boolean;
  show_customer: boolean; show_items: boolean; show_subtotal: boolean; show_discount: boolean;
  show_tax: boolean; show_total: boolean; show_payment_method: boolean; show_paid_change: boolean; show_barcode: boolean;
}
export interface ReceiptTemplate { id: number; organization_id: number; name: string; type: string; language: string; config: ReceiptTemplateConfig; is_active: boolean; is_default: boolean; }

@Injectable({ providedIn: 'root' })
export class ReceiptTemplateService {
  private readonly base = (environment.cloudBaseUrl || environment.baseUrl || '').replace(/\/$/, '');
  constructor(private http: HttpClient, private m2m: M2mTokenService) {}
  private async headers(): Promise<Record<string,string>> {
    const tenantId=this.m2m.getSelectedTenantId();
    if (!tenantId) throw new Error('Select the cloned tenant before managing cloud receipt templates.');
    const token=await this.m2m.ensureToken(tenantId);
    return { Authorization:`Bearer ${token}`, 'x-tenant-id':tenantId };
  }
  private unwrap<T>(r: any): T { return r?.data?.data ?? r?.data ?? r; }
  async list(orgId: number): Promise<ReceiptTemplate[]> { return this.unwrap(await firstValueFrom(this.http.get<any>(`${this.base}/api/organizations/${orgId}/receipt-templates`,{headers:await this.headers()}))) as ReceiptTemplate[]; }
  async save(orgId: number, template: Partial<ReceiptTemplate>): Promise<ReceiptTemplate> {
    const body={name:template.name,type:template.type,language:template.language,config:template.config,is_active:template.is_active};
    const request=template.id
      ? this.http.put<any>(`${this.base}/api/organizations/${orgId}/receipt-templates/${template.id}`,body,{headers:await this.headers()})
      : this.http.post<any>(`${this.base}/api/organizations/${orgId}/receipt-templates`,body,{headers:await this.headers()});
    return this.unwrap(await firstValueFrom(request)) as ReceiptTemplate;
  }
  async setOrganizationDefault(orgId: number, templateId: number): Promise<void> { await firstValueFrom(this.http.put(`${this.base}/api/organizations/${orgId}/receipt-template-default`, { template_id: templateId },{headers:await this.headers()})); }
  async setStoreDefault(storeId: number, templateId: number|null, type='receipt', language='en'): Promise<void> { await firstValueFrom(this.http.put(`${this.base}/api/stores/${storeId}/receipt-template-default`, { template_id: templateId, type, language },{headers:await this.headers()})); }
  async getStoreDefault(storeId: number, type='receipt', language='en'): Promise<any> { return this.unwrap(await firstValueFrom(this.http.get<any>(`${this.base}/api/stores/${storeId}/receipt-template-default`,{params:{type,language},headers:await this.headers()}))); }
  static defaultConfig(): ReceiptTemplateConfig { return { version:1,paper_width_mm:80,header_lines:[],footer_lines:['Thank you for your visit!','Please keep this receipt for any exchange or return.'],show_organization_name:true,show_legal_name:true,show_tax_id:true,show_receipt_number:true,show_date:true,show_cashier:true,show_terminal:true,show_customer:true,show_items:true,show_subtotal:true,show_discount:true,show_tax:true,show_total:true,show_payment_method:true,show_paid_change:true,show_barcode:true }; }
}
