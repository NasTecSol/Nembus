import { Pipe, PipeTransform, inject } from '@angular/core';
import { UiProfileService } from '../services/ui-profile.service';

/**
 * Resolves a domain label through `ui_config.label_overrides` (server-driven),
 * falling back to the supplied catalog name or a humanized code.
 *
 * Usage: `{{ 'inventory_products' | domainLabel }}` or
 * `{{ code | domainLabel: catalogName }}`.
 */
@Pipe({ name: 'domainLabel', standalone: true, pure: true })
export class DomainLabelPipe implements PipeTransform {
  private readonly profile = inject(UiProfileService);

  transform(code: string | null | undefined, fallback?: string | null): string {
    return this.profile.labelFor(code, fallback);
  }
}
