import {
  ApplicationConfig,
  ErrorHandler,
  importProvidersFrom,
  inject,
  provideAppInitializer,
} from '@angular/core';
import {
  provideHttpClient,
  withInterceptors,
  withInterceptorsFromDi,
} from '@angular/common/http';
import { NgxsStoragePluginModule, StorageOption } from '@ngxs/storage-plugin';
import { NgxsModule } from '@ngxs/store';
import { environment } from '../environments/environment';
import { createAppConfig } from './app.config.shared';
import { MOBILE_ROUTES } from './app.routes.mobile';
import { mobileApiInterceptor } from './core/interceptors/mobile-api.interceptor';
import { MobileEngineService } from './core/services/mobile-engine.service';
import { MobileErrorHandler } from './core/services/mobile-error-handler';
import { MOBILE_ENGINE_RUNTIME } from './core/services/device-config.service';
import { CartState } from './core/store/cart/cart.state';
import { RestaurantOrderState } from './core/store/restaurant/restaurant-order.state';

export const mobileAppConfig: ApplicationConfig = createAppConfig(
  MOBILE_ROUTES,
  'mobile',
  [
    provideHttpClient(
      withInterceptors([mobileApiInterceptor]),
      withInterceptorsFromDi()
    ),
    provideAppInitializer(() => inject(MobileEngineService).initialize()),
    { provide: MOBILE_ENGINE_RUNTIME, useExisting: MobileEngineService },
    { provide: ErrorHandler, useClass: MobileErrorHandler },
    importProvidersFrom(
      NgxsModule.forRoot([CartState, RestaurantOrderState], {
        developmentMode: !environment.production,
      }),
      NgxsStoragePluginModule.forRoot({
        keys: ['cart', 'restaurantOrder'],
        storage: StorageOption.SessionStorage,
        migrations: [
          {
            version: 3,
            versionKey: '__cartSchemaVersion',
            migrate: (state: any) => ({
              taxAmount: 0,
              discountAmount: 0,
              ...state,
              __cartSchemaVersion: 3,
            }),
          },
        ],
      })
    ),
  ]
);
