import {
  ApplicationConfig,
  InjectionToken,
  provideZoneChangeDetection,
  importProvidersFrom,
} from "@angular/core";
import { provideAnimations } from "@angular/platform-browser/animations";
import { provideToastr } from "ngx-toastr";
import { provideRouter, Routes } from "@angular/router";
import {
  provideHttpClient,
  HTTP_INTERCEPTORS,
  withInterceptorsFromDi,
  HttpClient,
} from "@angular/common/http";
import { TranslateModule, TranslateLoader } from "@ngx-translate/core";
import { NgxsStoragePluginModule, StorageOption } from "@ngxs/storage-plugin";
import { NgxsModule } from "@ngxs/store";
import { environment } from "../environments/environment";
import { AppMode } from "../environments/environment.model";
import { routes as defaultRoutes } from "./app.routes";
import { HttpLoaderFactory } from "./utils/translate-loader";
import { AuthInterceptor } from "./core/interceptors/auth.interceptor";
import { LoaderInterceptor } from "./core/interceptors/loader.interceptor";
import { TenantInterceptor } from "./core/interceptors/tenant.interceptor";
import { CartState } from "./core/store/cart/cart.state";
import { RestaurantOrderState } from "./core/store/restaurant/restaurant-order.state";

export const APP_MODE = new InjectionToken<AppMode>("APP_MODE");

export function createAppConfig(
  routes: Routes,
  appMode: AppMode = environment.appMode
): ApplicationConfig {
  return {
    providers: [
      { provide: APP_MODE, useValue: appMode },
      provideZoneChangeDetection({ eventCoalescing: true }),
      provideAnimations(),
      provideToastr({
        timeOut: 2500,
        positionClass: "toast-top-right",
        preventDuplicates: true,
        closeButton: true,
        newestOnTop: true,
        maxOpened: 3,
        autoDismiss: true,
      }),
      importProvidersFrom(
        NgxsModule.forRoot([CartState, RestaurantOrderState], {
          developmentMode: !environment.production,
        }),
        // Persist cart state so it survives page refreshes within the same session
        NgxsStoragePluginModule.forRoot({
          keys: ["cart", "restaurantOrder"],
          storage: StorageOption.SessionStorage, // clears when browser tab closes
          migrations: [
            {
              // Bump this version number whenever CartStateModel gains new required fields.
              // Any persisted state without a matching version gets migrated (defaults merged in).
              version: 3,
              versionKey: "__cartSchemaVersion",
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
      provideHttpClient(withInterceptorsFromDi()),
      provideRouter(routes),
      {
        provide: HTTP_INTERCEPTORS,
        useClass: LoaderInterceptor,
        multi: true,
      },
      {
        provide: HTTP_INTERCEPTORS,
        useClass: AuthInterceptor,
        multi: true,
      },
      {
        provide: HTTP_INTERCEPTORS,
        useClass: TenantInterceptor,
        multi: true,
      },
      importProvidersFrom(
        TranslateModule.forRoot({
          defaultLanguage: "en",
          loader: {
            provide: TranslateLoader,
            useFactory: HttpLoaderFactory,
            deps: [HttpClient],
          },
        })
      ),
    ],
  };
}

export const appConfig: ApplicationConfig = createAppConfig(
  defaultRoutes,
  environment.appMode
);
