import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { RouterLink } from '@angular/router';

interface MetricCard {
  title: string;
  value: string;
  badgeText: string;
  badgeType: 'success' | 'warning' | 'info';
  icon: string;
  iconBgColor: string;
  iconTextColor: string;
}

interface StockArrival {
  itemName: string;
  sku: string;
  supplier: string;
  qty: string;
  status: 'Received' | 'In Transit' | 'Processing';
  arrivalDate: string;
}

interface SupplierPerformance {
  name: string;
  percentage: number;
}

@Component({
  selector: 'app-procuremnt-dashboard',
  standalone: true,
  imports: [CommonModule, TranslateModule, RouterLink],
  templateUrl: './procuremnt-dashboard.component.html',
  styleUrl: './procuremnt-dashboard.component.scss'
})
export class ProcuremntDashboardComponent {
  submenuId = 0;
  submenuName = 'Procurement Dashboard';
  submenuCode = 'procurement_dashboard';

  metrics: MetricCard[] = [
    {
      title: 'Total Purchase Value',
      value: '$4.28M',
      badgeText: '+12.5%',
      badgeType: 'success',
      icon: 'payments',
      iconBgColor: 'bg-[var(--color-selectedobj)]/10',
      iconTextColor: 'text-[var(--color-selectedobj)]'
    },
    {
      title: 'Pending POs',
      value: '124',
      badgeText: 'Urgent: 12',
      badgeType: 'warning',
      icon: 'pending_actions',
      iconBgColor: 'bg-[var(--color-orange)]/10',
      iconTextColor: 'text-[var(--color-orange)]'
    },
    {
      title: 'Supplier Performance',
      value: '4.8',
      badgeText: 'Avg Rating',
      badgeType: 'info',
      icon: 'grade',
      iconBgColor: 'bg-[var(--color-blue)]/10',
      iconTextColor: 'text-[var(--color-blue)]'
    },
    {
      title: 'Weekly Arrivals',
      value: '42',
      badgeText: '8 Today',
      badgeType: 'success',
      icon: 'local_shipping',
      iconBgColor: 'bg-[var(--color-purple)]/10',
      iconTextColor: 'text-[var(--color-purple)]'
    }
  ];

  stockArrivals: StockArrival[] = [
    {
      itemName: 'Industrial Valve X-2',
      sku: 'IND-9042',
      supplier: 'MechSystems Inc.',
      qty: '450 Units',
      status: 'Received',
      arrivalDate: 'Oct 24, 2023'
    },
    {
      itemName: 'Copper Coil 5mm',
      sku: 'RAW-5501',
      supplier: 'Global Metals Corp',
      qty: '1,200kg',
      status: 'In Transit',
      arrivalDate: 'Oct 26, 2023'
    },
    {
      itemName: 'Control Unit v3',
      sku: 'ELE-1102',
      supplier: 'Apex Electronics',
      qty: '25 Units',
      status: 'Processing',
      arrivalDate: 'Oct 25, 2023'
    },
    {
      itemName: 'Hydraulic Pump L2',
      sku: 'IND-2239',
      supplier: 'FlowForce Tech',
      qty: '10 Units',
      status: 'Received',
      arrivalDate: 'Oct 23, 2023'
    }
  ];

  supplierPerformances = [
    { name: 'MechSystems Inc.', percentage: 98, barColor: 'bg-[var(--color-selectedobj)]', textColor: 'text-[var(--color-selectedobj)]' },
    { name: 'Apex Electronics', percentage: 92, barColor: 'bg-[var(--color-selectedobj)]', textColor: 'text-[var(--color-selectedobj)]' },
    { name: 'Global Metals Corp', percentage: 85, barColor: 'bg-[var(--color-yellow)]', textColor: 'text-[var(--color-yellow)]' },
    { name: 'FlowForce Tech', percentage: 79, barColor: 'bg-[var(--color-orange)]', textColor: 'text-[var(--color-orange)]' }
  ];

  recommendation = {
    message: 'Re-evaluate contract with FlowForce Tech due to 15% late delivery increase.'
  };
}
