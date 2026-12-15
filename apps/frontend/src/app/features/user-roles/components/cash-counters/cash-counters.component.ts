import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, Input, OnChanges, SimpleChanges } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { PosTerminal, PosTerminalService } from '../../../../core/services/pos-terminal.service';

@Component({
  selector: 'cash-counters',
  imports: [CommonModule],
  templateUrl: './cash-counters.component.html',
})
export class CashCountersComponent implements OnChanges {
  @Input() userId: number | null = null;
  @Input() storeId: number | null = null;

  terminals: PosTerminal[] = [];
  isLoading = false;
  errorMessage = '';
  private requestVersion = 0;

  constructor(
    private http: HttpClient,
    private posTerminalService: PosTerminalService,
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['userId'] || changes['storeId']) {
      void this.loadCashCounters();
    }
  }

  private async loadCashCounters(): Promise<void> {
    const requestVersion = ++this.requestVersion;
    this.terminals = [];
    this.errorMessage = '';

    if (!this.userId || !this.storeId) {
      this.isLoading = false;
      return;
    }

    this.isLoading = true;
    try {
      const response = await firstValueFrom(
        this.http.get<any>(
          `${environment.baseUrl}/api/cashiers/user/${this.userId}?store_id=${this.storeId}`,
        )
      );
      const cashierId = Number(response?.data?.id ?? response?.id);
      if (!Number.isInteger(cashierId) || cashierId <= 0) {
        throw new Error('Cashier record was not found.');
      }

      const terminals = await this.posTerminalService.getTerminalsForCashier(
        this.storeId,
        cashierId,
      );
      if (requestVersion === this.requestVersion) {
        this.terminals = terminals;
      }
    } catch (error: any) {
      if (requestVersion === this.requestVersion && error?.status !== 404) {
        this.errorMessage = 'Unable to load assigned cash counters.';
      }
    } finally {
      if (requestVersion === this.requestVersion) {
        this.isLoading = false;
      }
    }
  }

}
