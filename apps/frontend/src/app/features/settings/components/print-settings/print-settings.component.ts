import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import { ReceiptTemplate, ReceiptTemplateConfig, ReceiptTemplateService } from '../../../../core/services/receipt-template.service';

type ReceiptFlag = 'show_organization_name'|'show_legal_name'|'show_tax_id'|'show_receipt_number'|'show_date'|'show_cashier'|'show_terminal'|'show_customer'|'show_items'|'show_subtotal'|'show_discount'|'show_tax'|'show_total'|'show_payment_method'|'show_paid_change'|'show_barcode';

@Component({ selector: 'print-settings', standalone: true, imports: [CommonModule, FormsModule], templateUrl: './print-settings.component.html' })
export class PrintSettingsComponent implements OnInit {
  templates: ReceiptTemplate[] = [];
  selectedId = 0;
  organizationId = 0;
  storeId = 0;
  effectiveSource = '';
  saving = false;
  draft: Partial<ReceiptTemplate> = { name: 'Standard receipt', type:'receipt', language:'en', is_active: true, config: ReceiptTemplateService.defaultConfig() };
  readonly options: Array<{key:ReceiptFlag,label:string}> = [
    {key:'show_organization_name',label:'Organization name'}, {key:'show_legal_name',label:'Legal name'}, {key:'show_tax_id',label:'Tax ID'},
    {key:'show_receipt_number',label:'Receipt number'}, {key:'show_date',label:'Date'}, {key:'show_cashier',label:'Cashier'},
    {key:'show_terminal',label:'Terminal'}, {key:'show_customer',label:'Customer'}, {key:'show_items',label:'Items'},
    {key:'show_subtotal',label:'Subtotal'}, {key:'show_discount',label:'Discount'}, {key:'show_tax',label:'Tax'},
    {key:'show_total',label:'Total'}, {key:'show_payment_method',label:'Payment method'}, {key:'show_paid_change',label:'Paid and change'}, {key:'show_barcode',label:'Barcode'}
  ];
  constructor(private templatesApi: ReceiptTemplateService, private toastr: ToastrService) {}
  async ngOnInit(): Promise<void> {
    try {
      const store = JSON.parse(localStorage.getItem('store_data') || '{}');
      this.storeId = Number(localStorage.getItem('store_id') || store.id || 0);
      const decoded = JSON.parse(localStorage.getItem('decoded') || '{}') || {};
      this.organizationId = Number(store.organization_id || decoded.organization_id || 0);
      if (!this.organizationId || !this.storeId) throw new Error('Select a store before managing receipt templates.');
      this.templates = await this.templatesApi.list(this.organizationId);
      const effective = await this.templatesApi.getStoreDefault(this.storeId).catch(() => null);
      this.effectiveSource = effective?.source || 'built-in';
      const effectiveId = Number(effective?.template?.id || 0);
      const selected = this.templates.find(t => t.id === effectiveId) || this.templates[0];
      if (selected) this.select(selected);
    } catch (e: any) { this.toastr.error(e?.message || 'Could not load receipt templates.'); }
  }
  select(template: ReceiptTemplate): void { this.selectedId=template.id; this.draft={...template,config:{...ReceiptTemplateService.defaultConfig(),...template.config}}; }
  newTemplate(): void { this.selectedId=0; this.draft={name:'New receipt template',type:'receipt',language:'en',is_active:true,config:ReceiptTemplateService.defaultConfig()}; }
  async save(): Promise<void> {
    if (!this.draft.name?.trim()) { this.toastr.error('Enter a template name.'); return; }
    this.saving=true;
    try { const saved=await this.templatesApi.save(this.organizationId,{...this.draft,id:this.selectedId || undefined,name:this.draft.name.trim()}); this.templates=[...this.templates.filter(t=>t.id!==saved.id),saved].sort((a,b)=>a.name.localeCompare(b.name)); this.select(saved); this.toastr.success('Receipt template saved.'); }
    catch { this.toastr.error('Could not save receipt template.'); } finally { this.saving=false; }
  }
  async setOrganizationDefault(): Promise<void> { if (!this.selectedId) return; try { await this.templatesApi.setOrganizationDefault(this.organizationId,this.selectedId); this.templates=this.templates.map(t=>t.type===this.draft.type&&t.language===this.draft.language?{...t,is_default:t.id===this.selectedId}:t); this.toastr.success('Organization default updated.'); } catch { this.toastr.error('Could not set organization default.'); } }
  async setStoreDefault(): Promise<void> { if (!this.selectedId) return; try { await this.templatesApi.setStoreDefault(this.storeId,this.selectedId,this.draft.type,this.draft.language); this.effectiveSource='store'; this.toastr.success('This store default updated.'); } catch { this.toastr.error('Could not set store default.'); } }
  async inheritOrganizationDefault(): Promise<void> { try { await this.templatesApi.setStoreDefault(this.storeId,null,this.draft.type,this.draft.language); this.effectiveSource='organization'; this.toastr.success('This store now inherits the organization default.'); } catch { this.toastr.error('Could not inherit the organization default.'); } }
  config(): ReceiptTemplateConfig { return this.draft.config || ReceiptTemplateService.defaultConfig(); }
  setLineList(key: 'header_lines'|'footer_lines', value: string): void { this.config()[key]=value.split('\n').map(v=>v.trim()).filter(Boolean); }
  lineList(key: 'header_lines'|'footer_lines'): string { return (this.config()[key] || []).join('\n'); }
}
