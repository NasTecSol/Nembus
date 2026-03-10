import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {BillSidebarComponent } from '../bill-sidebar/bill-sidebar.component';
import { TranslateModule } from '@ngx-translate/core';

@Component({
    selector: 'app-bills-list',
    imports: [CommonModule, FormsModule, BillSidebarComponent, TranslateModule],
    templateUrl: './list.component.html',
})
export class BillsListComponent {
    public showBillItem: boolean = false;
    public customerInfo = {
        name: 'Rehan',
        role: 'Customer',
        avatar: './assets/images/no-photo.svg',
        billItems: [
          {
            name: 'Cadbury Dairy Mil 1 Pcs',
            quantity: 2,
            totalPrice: 20,
            image:'./assets/images/products/image-1.png'
        },
          {
            name: 'Cadbury Dairy Mil 1 Pcs',
            quantity: 2,
            totalPrice: 20,
            image:'./assets/images/products/image-1.png'
        },
          {
            name: 'Cadbury Dairy Mil 1 Pcs',
            quantity: 2,
            totalPrice: 20,
            image:'./assets/images/products/image-1.png'
        },
         
        ]
    };

    public bills = [
        {
            billNo: '039689',
            amount: '300 SAR',
            user: 'Knorr Noodles',
            paymentMethod: 'Credit Card',
            dateTime: '2025-08-04 14:30',
            description: '1 Carton, Food Item',
        },
        {
            billNo: '039689',
            amount: '300 SAR',
            user: 'Knorr Noodles',
            paymentMethod: 'Credit Card',
            dateTime: '2025-08-04 14:30',
            description: '1 Carton, Food Item',
        },
        {
            billNo: '039689',
            amount: '300 SAR',
            user: 'Knorr Noodles',
            paymentMethod: 'Credit Card',
            dateTime: '2025-08-04 14:30',
            description: '1 Carton, Food Item',
        },
        {
            billNo: '039689',
            amount: '300 SAR',
            user: 'Knorr Noodles',
            paymentMethod: 'Credit Card',
            dateTime: '2025-08-04 14:30',
            description: '1 Carton, Food Item',
        },
    ];

    public selectedBill: any;

    selectBill(bill: any) {
        this.showBillItem = true;
        this.selectedBill = bill;
    }
}
