import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { environment } from '../../../../../environments/environment';

import { FormsModule } from '@angular/forms';
import { ToastyService } from '../../../../core/services/toasty.service';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';

@Component({
  selector: 'app-payment-term-list',
  standalone: true,
  imports: [CommonModule, TranslateModule, FormsModule, ...ERP_UI_KIT],
  templateUrl: './payment-term-list.component.html',
})
export class PaymentTermListComponent implements OnInit {
  private baseUrl = environment.baseUrl;
  private orgId: string = '';

  // --- State Variables ---
  public paymentTerms: any[] = [];
  public selectedTerm: any = null;
  public showModal: boolean = false;

  // --- Delete Modal Management ---
  public showDeleteModal: boolean = false;
  public termToDelete: any = null;
  public isDeleting: boolean = false;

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
          this.loadPaymentTerms();
        }
      } catch (error) {
        console.error('Error parsing store_data', error);
      }
    }
  }

  loadPaymentTerms(): void {
    this.http.get<any>(`${this.baseUrl}/api/payment-terms?organization_id=${this.orgId}`).subscribe({
      next: (res) => {
        if (res?.data?.items && Array.isArray(res.data.items)) {
          this.paymentTerms = res.data.items;
        } else {
          this.paymentTerms = res || [];
        }
      },
      error: (err) => {
        console.error('Failed to load payment terms:', err);
      }
    });
  }

  newPaymentTerm(): void {
    this.router.navigate(['/suppliers/newPaymentTerm']);
  }

  openDeleteModal(term: any): void {
    this.termToDelete = term;
    this.showDeleteModal = true;
  }

  closeDeleteModal(): void {
    this.showDeleteModal = false;
    this.termToDelete = null;
  }

  confirmDeletePaymentTerm(): void {
    if (!this.termToDelete) return;
    this.isDeleting = true;

    this.http.delete(`${this.baseUrl}/api/payment-terms/${this.termToDelete.id}`).subscribe({
      next: () => {
        this.toasty.success('Payment term deleted successfully!');
        this.isDeleting = false;
        this.closeDeleteModal();
        this.loadPaymentTerms();
      },
      error: (err) => {
        console.error('Error deleting payment term:', err);
        this.toasty.error('Failed to delete payment term.');
        this.isDeleting = false;
        this.closeDeleteModal();
      }
    });
  }


  editPaymentTerm(term: any): void {
    this.selectedTerm = { ...term }; // Clone to avoid mutating table row directly
    this.showModal = true;
  }

  closeModal(): void {
    this.showModal = false;
    this.selectedTerm = null;
  }

  updatePaymentTerm(): void {
    if (!this.selectedTerm) return;

    const payload = { ...this.selectedTerm };
    
    // Explicitly parse numeric fields to float64 to prevent backend JSON unmarshal errors
    if (payload.discount_percentage != null) payload.discount_percentage = Number(payload.discount_percentage);
    if (payload.late_fee_percentage != null) payload.late_fee_percentage = Number(payload.late_fee_percentage);
    if (payload.due_days != null) payload.due_days = Number(payload.due_days);
    if (payload.discount_days != null) payload.discount_days = Number(payload.discount_days);
    
    this.http.put(`${this.baseUrl}/api/payment-terms/${this.selectedTerm.id}`, payload).subscribe({
      next: () => {
        this.toasty.success('Payment term updated successfully!');
        this.loadPaymentTerms();
        this.closeModal();
      },
      error: (err) => {
        console.error('Error updating payment term:', err);
        this.toasty.error('Failed to update payment term.');
      }
    });
  }
}
