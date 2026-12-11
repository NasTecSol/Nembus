import { ErrorHandler, Injectable, Injector, inject } from '@angular/core';
import { MobileAnalyticsService } from './mobile-analytics.service';

@Injectable()
export class MobileErrorHandler implements ErrorHandler {
  // Inject Injector lazily to avoid NG0200 circular DI:
  // NgZone -> ErrorHandler -> MobileAnalyticsService -> MobileEngineService -> NgZone
  private readonly injector = inject(Injector);

  handleError(error: unknown): void {
    try {
      const analytics = this.injector.get(MobileAnalyticsService, null);
      analytics?.trackError(error, { errorType: 'angular_error' });
    } catch {
      // Never throw from global error handler
    }
    console.error('[MobileErrorHandler]', error);
  }
}
