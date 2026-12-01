import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';

@Component({
  selector: 'app-order-receipt',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './order-receipt.component.html',
})
export class OrderReceiptComponent implements OnInit {
  order: any = null;
  error: string | null = null;

  constructor(private route: ActivatedRoute) {}

  ngOnInit(): void {
    // Order data is passed as a base64-encoded JSON in the URL query param `d`
    const raw = this.route.snapshot.queryParamMap.get('d');
    if (!raw) {
      this.error = 'No order data found in this link.';
      return;
    }
    try {
      const decoded = atob(raw);
      this.order = JSON.parse(decoded);
    } catch {
      this.error = 'Invalid order data. The link may be corrupted.';
    }
  }

  get orderDate(): string {
    if (!this.order?.completedAt) return '';
    return new Date(this.order.completedAt).toLocaleString();
  }

  trackByIdx(index: number): number {
    return index;
  }
}
