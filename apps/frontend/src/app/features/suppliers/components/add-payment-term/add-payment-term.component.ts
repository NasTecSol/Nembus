import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { environment } from '../../../../../environments/environment';
import { ToastyService } from '../../../../core/services/toasty.service';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';

@Component({
  selector: 'app-add-payment-term',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ...ERP_UI_KIT],
  templateUrl: './add-payment-term.component.html',
})
export class AddPaymentTermComponent implements OnInit {
  private baseUrl = environment.baseUrl;
  private orgId: string = '';

  public termName: string = '';
  public code: string = '';
  public dueDays: number = 0;
  public discountDays: number | null = null;
  public discountPercentage: number | null = null;
  public lateFeePercentage: number | null = null;
  public isActive: boolean = true;
  
  public isSaving: boolean = false;
  public readonly logicPreviewExampleAmount = 10000;
  public readonly logicPreviewInvoiceDate = new Date(new Date().getFullYear(), 0, 1);

  constructor(
    private router: Router,
    private http: HttpClient,
    private toasty: ToastyService
  ) {}

  ngOnInit(): void {
    const storeDataStr = localStorage.getItem('store_data');
    if (storeDataStr) {
      try {
        const storeData = JSON.parse(storeDataStr);
        if (storeData && storeData.organization_id) {
          this.orgId = storeData.organization_id.toString();
        }
      } catch (error) {
        console.error('Error parsing store_data', error);
      }
    }
  }

  cancel(): void {
    this.router.navigate(['/suppliers/paymentTermList']);
  }

  savePaymentTerm(): void {
    if (!this.termName || !this.code || this.dueDays == null) {
      this.toasty.error('Please fill in all required fields (Name, Code, Due Days).');
      return;
    }

    this.isSaving = true;
    
    const payload = {
      organization_id: Number(this.orgId),
      name: this.termName,
      code: this.code,
      due_days: Number(this.dueDays),
      discount_days: this.discountDays != null ? Number(this.discountDays) : null,
      discount_percentage: this.discountPercentage != null ? Number(this.discountPercentage) : null,
      late_fee_percentage: this.lateFeePercentage != null ? Number(this.lateFeePercentage) : null,
      is_active: this.isActive
    };

    this.http.post(`${this.baseUrl}/api/payment-terms`, payload).subscribe({
      next: () => {
        this.toasty.success('Payment term created successfully!');
        this.isSaving = false;
        this.router.navigate(['/suppliers/paymentTermList']);
      },
      error: (err) => {
        console.error('Error creating payment term:', err);
        this.toasty.error('Failed to create payment term.');
        this.isSaving = false;
      }
    });
  }

  get logicPreviewExampleAmountDue() {
    // 10,000 * (1 - discountPercentage/100)
    const discount = this.discountPercentage || 0;
    return this.logicPreviewExampleAmount - (this.logicPreviewExampleAmount * (discount / 100));
  }
  
  get logicPreviewExamplePenalty() {
    // 10,000 * (1 + lateFeePercentage/100)
    const penalty = this.lateFeePercentage || 0;
    return this.logicPreviewExampleAmount + (this.logicPreviewExampleAmount * (penalty / 100));
  }

  get logicPreviewDiscountDate(): Date {
    return this.getPreviewDate(this.discountDays);
  }

  get logicPreviewDueDate(): Date {
    return this.getPreviewDate(this.dueDays);
  }

  private getPreviewDate(days: number | null): Date {
    const date = new Date(this.logicPreviewInvoiceDate);
    date.setDate(date.getDate() + Math.max(0, Number(days) || 0));
    return date;
  }
}
