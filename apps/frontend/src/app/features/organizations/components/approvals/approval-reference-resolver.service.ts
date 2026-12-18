import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, forkJoin, map, Observable, of, tap } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { AuthService } from '../../../../core/services/auth.service';
import type { ApprovalRequest } from './approval-preview.service';
import type {
  ApprovalStructuredDetail,
  CatalogPriceLine,
  SapShortageLine,
} from './approval-payload.parser';

@Injectable({ providedIn: 'root' })
export class ApprovalReferenceResolverService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
    window.location.port !== '9876'
      ? ''
      : environment.baseUrl;

  private readonly productCache = new Map<
    number,
    { name: string; sku?: string }
  >();
  private readonly uomCache = new Map<number, string>();

  enrichRequests(requests: ApprovalRequest[]): Observable<ApprovalRequest[]> {
    const productIds = new Set<number>();
    const uomIds = new Set<number>();
    for (const request of requests) {
      this.collectIds(request.structuredDetail, productIds, uomIds);
    }

    const jobs: Observable<unknown>[] = [];
    for (const id of productIds) {
      if (!this.productCache.has(id)) {
        jobs.push(this.fetchProduct(id));
      }
    }
    for (const id of uomIds) {
      if (!this.uomCache.has(id)) {
        jobs.push(this.fetchUom(id));
      }
    }

    const apply = (): ApprovalRequest[] => {
      for (const request of requests) {
        if (request.structuredDetail) {
          this.applyResolved(request.structuredDetail);
        }
      }
      return requests;
    };

    if (!jobs.length) return of(apply());

    return forkJoin(jobs).pipe(
      map(() => apply()),
      catchError(() => of(apply())),
    );
  }

  private collectIds(
    detail: ApprovalStructuredDetail | undefined,
    productIds: Set<number>,
    uomIds: Set<number>,
  ): void {
    if (!detail) return;
    for (const line of detail.catalogPrices) {
      this.collectLineIds(line, productIds, uomIds);
    }
    for (const item of detail.sapShortage?.items ?? []) {
      this.collectLineIds(item, productIds, uomIds);
    }
  }

  private collectLineIds(
    line: CatalogPriceLine | SapShortageLine,
    productIds: Set<number>,
    uomIds: Set<number>,
  ): void {
    if (line.productId) productIds.add(line.productId);
    if (line.uomId) uomIds.add(line.uomId);
  }

  private applyResolved(detail: ApprovalStructuredDetail): void {
    for (const line of detail.catalogPrices) {
      this.applyLine(line);
    }
    for (const item of detail.sapShortage?.items ?? []) {
      this.applyLine(item);
    }
  }

  private applyLine(line: CatalogPriceLine | SapShortageLine): void {
    if (line.productId) {
      const product = this.productCache.get(line.productId);
      if (product?.name) {
        line.productName = product.name;
      }
      if (product?.sku) {
        line.sku = product.sku;
      }
    }
    if (line.uomId) {
      const uomName = this.uomCache.get(line.uomId);
      if (uomName) {
        line.uom = uomName;
      }
    }
  }

  private fetchProduct(productId: number): Observable<void> {
    const orgId = this.auth.getOrganizationId();
    return this.http
      .get<unknown>(
        `${this.baseUrl}/api/products/master-catalog/product/${productId}`,
        { params: { organization_id: orgId } },
      )
      .pipe(
        tap((response) => {
          const product = this.unwrap(response);
          const name =
            product?.['name'] ??
            product?.['product_name'] ??
            product?.['title'];
          if (name == null) return;
          this.productCache.set(productId, {
            name: String(name),
            sku: optionalString(
              product?.['sku'] ?? product?.['product_sku'],
            ),
          });
        }),
        map(() => undefined),
        catchError(() => of(undefined)),
      );
  }

  private fetchUom(uomId: number): Observable<void> {
    return this.http.get<unknown>(`${this.baseUrl}/api/uoms/${uomId}`).pipe(
      tap((response) => {
        const data = this.unwrap(response);
        const name = data?.['name'] ?? data?.['uom_name'];
        if (name != null) {
          this.uomCache.set(uomId, String(name));
        }
      }),
      map(() => undefined),
      catchError(() => of(undefined)),
    );
  }

  private unwrap(response: unknown): Record<string, unknown> | null {
    if (!response || typeof response !== 'object') return null;
    const root = response as Record<string, unknown>;
    const data = root['data'];
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const nested = data as Record<string, unknown>;
      if (nested['data'] && typeof nested['data'] === 'object') {
        return nested['data'] as Record<string, unknown>;
      }
      return nested;
    }
    return root;
  }
}

function optionalString(value: unknown): string | undefined {
  if (value == null) return undefined;
  const s = String(value).trim();
  return s || undefined;
}