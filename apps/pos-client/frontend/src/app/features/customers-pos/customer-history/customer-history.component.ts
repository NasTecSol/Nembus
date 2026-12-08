import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-customer-history',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="flex flex-col items-center justify-center min-h-screen bg-gray-50">
      <i class="fas fa-history text-6xl text-primary mb-6"></i>
      <h1 class="text-3xl font-bold text-gray-800">Customer History</h1>
      <p class="text-gray-500 mt-2">This screen is under construction.</p>
    </div>
  `,
})
export class CustomerHistoryComponent {}
