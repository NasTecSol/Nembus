import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';
import { FormsModule } from '@angular/forms';

@Component({
    selector: 'app-bill-sidebar',
    imports: [CommonModule, FormsModule],
    templateUrl: './bill-sidebar.component.html',
})
export class BillSidebarComponent {
    @Input() showBillItem: boolean = false;
    @Input() data: any;

    public showCustomers: boolean = false;
    public isEditBill: boolean = false;
    public isLogBill: boolean = false;

    public tabs: string[] = ['log', 'edit'];
    public activeTab: any;

    public logItems = [
        {
            time: '09:22:01',
            description:
                'Bill no 02938748 has been opened.',
        },
        {
            time: '10:45:13',
            description:
                'Payment received for bill 02938748.',
        },
        {
            time: '11:01:59',
            description:
                'Bill no 02938749 has been opened.',
        },
    ];

    public customers = [
        {
            id: 1,
            name: 'Badshah',
            avatar: 'https://i.pravatar.cc/300',
            mobileNo: '+93265893679',
            role: 'customer',
        },
        {
            id: 2,
            name: 'Akram',
            avatar: 'https://i.pravatar.cc/300',
            mobileNo: '+93265893679',
            role: 'customer',
        },
    ];
    public selectedCustomer: any = this.customers[0];

    setActiveTab(tab: any) {
        this.activeTab = tab;
    }
    changeCustomer() {
        this.showCustomers = !this.showCustomers;
    }

    selectCustomer(activeId: number) {
        const foundCustomer = this.customers.find(
            (customer) => customer.id === activeId
        );
        if (foundCustomer) {
            this.selectedCustomer = foundCustomer;
            this.showCustomers = false;
        }
    }
    toggleEditBill() {
        this.setActiveTab('edit');
        this.isLogBill = false
        this.isEditBill = true;
    }
    toggleLogBill() {
        this.setActiveTab('log');
        this.isLogBill = true;
    }
    returnToCart() {
        this.isEditBill = false;
    }
    saveBill() {
        this.isEditBill = false;
    }
}
