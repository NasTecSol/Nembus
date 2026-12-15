import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface PosTerminal {
  id: number;
  store_id: number;
  terminal_code: string;
  terminal_name: string;
  device_id: string;
  is_active: boolean;
  ip_address?: string;
  metadata?: any;
  created_at?: string;
  updated_at?: string;
  
  // Display helper properties
  store_name?: string;
  store_code?: string;
}

@Injectable({
  providedIn: 'root'
})
export class PosTerminalService {
  private apiUrl = environment.baseUrl;

  constructor(private http: HttpClient) {}

  /**
   * GET /api/pos/stores/{store_id}/terminals
   * List POS terminals for a specific store
   */
  async getTerminalsByStore(storeId: number): Promise<PosTerminal[]> {
    const url = `${this.apiUrl}/api/pos/stores/${storeId}/terminals`;
    console.log('🔵 Fetching POS terminals for store:', storeId, 'URL:', url);

    try {
      const response = await firstValueFrom(this.http.get<any>(url));
      let terminals: PosTerminal[] = [];

      if (Array.isArray(response)) {
        terminals = response;
      } else if (response && Array.isArray(response.data)) {
        terminals = response.data;
      }

      console.log('✅ Loaded', terminals.length, 'terminals for store', storeId);
      return terminals;
    } catch (error) {
      console.error('❌ Error fetching terminals for store:', error);
      return [];
    }
  }

  /**
   * GET /api/pos/stores/{store_id}/terminals/cashier/{cashier_id}
   * List terminals assigned to a cashier in a specific store.
   */
  async getTerminalsForCashier(storeId: number, cashierId: number): Promise<PosTerminal[]> {
    const url = `${this.apiUrl}/api/pos/stores/${storeId}/terminals/cashier/${cashierId}`;
    const response = await firstValueFrom(this.http.get<any>(url));
    if (Array.isArray(response)) return response;
    return Array.isArray(response?.data) ? response.data : [];
  }

  /**
   * GET /api/pos/terminals
   * Fetch all terminals across all stores
   */
  async getAllTerminals(): Promise<PosTerminal[]> {
    const url = `${this.apiUrl}/api/pos/terminals`;
    try {
      const response = await firstValueFrom(this.http.get<any>(url));
      if (Array.isArray(response)) return response;
      if (response && Array.isArray(response.data)) return response.data;
      return [];
    } catch (error) {
      console.error('❌ Error fetching all terminals:', error);
      return [];
    }
  }

  /**
   * GET /api/pos/terminals/{id}
   */
  async getTerminalById(id: number): Promise<PosTerminal | null> {
    const url = `${this.apiUrl}/api/pos/terminals/${id}`;
    try {
      const response = await firstValueFrom(this.http.get<any>(url));
      return response?.data || response || null;
    } catch (error) {
      console.error('❌ Error fetching terminal by id:', error);
      return null;
    }
  }

  /**
   * POST /api/pos/terminals
   * Create a new POS terminal
   */
  async createTerminal(payload: Partial<PosTerminal>): Promise<PosTerminal> {
    const url = `${this.apiUrl}/api/pos/terminals`;
    console.log('🔵 Creating POS terminal with payload:', payload);

    const response = await firstValueFrom(this.http.post<any>(url, payload));
    console.log('✅ Terminal created successfully:', response);
    return response?.data || response;
  }

  /**
   * PUT /api/pos/terminals/{id}
   */
  async updateTerminal(id: number, payload: Partial<PosTerminal>): Promise<PosTerminal> {
    const url = `${this.apiUrl}/api/pos/terminals/${id}`;
    const response = await firstValueFrom(this.http.put<any>(url, payload));
    return response?.data || response;
  }

  /**
   * DELETE /api/pos/terminals/{id}
   */
  async deleteTerminal(id: number): Promise<boolean> {
    const url = `${this.apiUrl}/api/pos/terminals/${id}`;
    await firstValueFrom(this.http.delete<any>(url));
    return true;
  }

  /**
   * POST /api/pos/terminals/{id}/assign-cashiers
   * Assign cashiers to POS terminal
   */
  async assignCashiers(id: number, cashierIds: number[]): Promise<any> {
    const url = `${this.apiUrl}/api/pos/terminals/${id}/assign-cashiers`;
    console.log(`🔵 Assigning cashiers to terminal ${id}:`, cashierIds);
    const payload = { cashier_ids: cashierIds };
    const response = await firstValueFrom(this.http.post<any>(url, payload));
    console.log('✅ Cashiers assigned successfully:', response);
    return response;
  }

  /**
   * DELETE /api/pos/terminals/{id}/cashiers/{cashier_id}
   * Unassign a cashier from POS terminal
   */
  async unassignCashier(id: number, cashierId: number): Promise<any> {
    const url = `${this.apiUrl}/api/pos/terminals/${id}/cashiers/${cashierId}`;
    console.log(`🔵 Unassigning cashier ${cashierId} from terminal ${id}`);
    const response = await firstValueFrom(this.http.delete<any>(url));
    console.log('✅ Cashier unassigned successfully:', response);
    return response;
  }
}
