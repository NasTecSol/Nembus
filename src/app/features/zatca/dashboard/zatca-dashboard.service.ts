import { inject, Injectable } from '@angular/core';
import { firstValueFrom, from, timeout } from 'rxjs';
import { ZatcaService } from '../../../core/services/zatca.service';
import { ComplianceSnapshot, DashboardFilters } from './zatca-dashboard.models';
import { dateBoundaries } from './zatca-dashboard.aggregate';
import {
  documentsSnapshot,
  DocumentsLoadProgress,
  fetchAllDocuments,
} from './zatca-dashboard.documents';

@Injectable({ providedIn: 'root' })
export class ZatcaDashboardService {
  private readonly zatca = inject(ZatcaService);

  /** Reuses the existing document API and its authentication; filters are applied after all pages load. */
  async load(
    filters: DashboardFilters,
    progress?: (value: DocumentsLoadProgress) => void,
    isCurrent?: () => boolean,
  ): Promise<ComplianceSnapshot> {
    dateBoundaries(filters);
    const documents = await fetchAllDocuments(
      (query) =>
        firstValueFrom(
          from(this.zatca.getDocuments(query)).pipe(timeout(30_000)),
        ),
      progress,
      isCurrent,
    );
    return documentsSnapshot(documents, Date.now());
  }
}
