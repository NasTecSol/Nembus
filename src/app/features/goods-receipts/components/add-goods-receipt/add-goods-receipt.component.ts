import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-add-goods-receipt',
  imports: [FormsModule, CommonModule],
  templateUrl: './add-goods-receipt.component.html',
})
export class AddGoodsReceiptComponent implements OnInit {
  storeId: number | null = null;
  organizationId: number | null = null;
  grnNumber: string = '';
  purchaseOrderId: number | null = null;
  purchaseOrders = [
    {
    id: 1,
    po_number: 'PO-2026-00001',
    supplier_name: 'ABC Supplies'
    },
    {
    id: 2,
    po_number: 'PO-2026-00002',
    supplier_name: 'XYZ Trading'
    },
    {
    id: 3,
    po_number: 'PO-2026-00003',
    supplier_name: 'Global Industrial'
    }
  ];

  ngOnInit(): void {
    try {
      const storeDataStr = localStorage.getItem('store_data');
      if (storeDataStr) {
        const storeData = JSON.parse(storeDataStr);
        this.storeId = Number(storeData.id);
        this.organizationId = Number(storeData.organization_id);
      }
    } catch (e) {
      console.error('Error parsing store_data from localStorage:', e);
    }
  }

  onPurchaseOrderChange(poId: Number){
    
  }

  createGoodsReceipt(): void{
    const payload = {
      grn_number: this.grnNumber,
      organization_id: this.organizationId,
      store_id: this.storeId,
      purchase_order_id: this.purchaseOrderId,

    }
  }
}
