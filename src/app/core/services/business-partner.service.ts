import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface PaginatedBusinessPartnersResponse {
  data: any[];
  total_count: number;
  page: number;
  limit: number;
  total_pages: number;
}

@Injectable({
  providedIn: 'root',
})
export class BusinessPartnerService {
  private readonly baseUrl = environment.baseUrl;

  constructor(private readonly http: HttpClient) {}

  getBusinessPartners(
    organizationId?: number,
    page: number = 1,
    limit: number = 50,
    otherParams?: any
  ): Observable<any> {
    let params: any = { ...otherParams, page, limit };
    if (organizationId) {
      params.organization_id = organizationId;
    }
    return this.http.get<any>(`${this.baseUrl}/api/business-partners`, { params });
  }

  searchBusinessPartners(
    organizationId: number,
    query: string,
    page: number = 1,
    limit: number = 50,
    otherParams?: any
  ): Observable<any> {
    let params: any = {
      ...otherParams,
      organization_id: organizationId,
      q: query,
      page,
      limit,
    };
    return this.http.get<any>(`${this.baseUrl}/api/business-partners/search`, { params });
  }

  getById(id: number): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/api/business-partners/${id}`);
  }

  update(id: number, payload: any): Observable<any> {
    return this.http.put<any>(
      `${this.baseUrl}/api/business-partners/${id}`,
      payload,
    );
  }

  getContacts(id: number): Observable<any> {
    return this.http.get<any>(
      `${this.baseUrl}/api/business-partners/${id}/contacts`,
    );
  }

  addContact(id: number, payload: any): Observable<any> {
    return this.http.post<any>(
      `${this.baseUrl}/api/business-partners/${id}/contacts`,
      payload,
    );
  }

  updateContact(id: number, contactId: number, payload: any): Observable<any> {
    return this.http.put<any>(
      `${this.baseUrl}/api/business-partners/${id}/contacts/${contactId}`,
      payload,
    );
  }

  deleteContact(id: number, contactId: number): Observable<any> {
    return this.http.delete(
      `${this.baseUrl}/api/business-partners/${id}/contacts/${contactId}`,
    );
  }

  setPrimaryContact(id: number, contactId: number): Observable<any> {
    return this.http.patch(
      `${this.baseUrl}/api/business-partners/${id}/contacts/${contactId}/primary`,
      {},
    );
  }

  getAddresses(id: number): Observable<any> {
    return this.http.get<any>(
      `${this.baseUrl}/api/business-partners/${id}/addresses`,
    );
  }

  addAddress(id: number, payload: any): Observable<any> {
    return this.http.post<any>(
      `${this.baseUrl}/api/business-partners/${id}/addresses`,
      payload,
    );
  }

  updateAddress(id: number, addressId: number, payload: any): Observable<any> {
    return this.http.put<any>(
      `${this.baseUrl}/api/business-partners/${id}/addresses/${addressId}`,
      payload,
    );
  }

  deleteAddress(id: number, addressId: number): Observable<any> {
    return this.http.delete(
      `${this.baseUrl}/api/business-partners/${id}/addresses/${addressId}`,
    );
  }

  setDefaultAddress(id: number, addressId: number): Observable<any> {
    return this.http.patch(
      `${this.baseUrl}/api/business-partners/${id}/addresses/${addressId}/default`,
      {},
    );
  }
}
