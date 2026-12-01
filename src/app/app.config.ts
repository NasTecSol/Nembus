import {
  ApplicationConfig,
  EnvironmentProviders,
  InjectionToken,
  Provider,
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
import { environment } from "../environments/environment";
import { AppMode } from "../environments/environment.model";
import { routes as defaultRoutes } from "./app.routes";
import { HttpLoaderFactory } from "./utils/translate-loader";
import { AuthInterceptor } from "./core/interceptors/auth.interceptor";
import { LoaderInterceptor } from "./core/interceptors/loader.interceptor";
import { TenantInterceptor } from "./core/interceptors/tenant.interceptor";
import {
  APP_CAPABILITIES,
  createAppCapabilities,
} from "./core/config/app-capabilities";

export const APP_MODE = new InjectionToken<AppMode>("APP_MODE");

export function createAppConfig(
  routes: Routes,
  appMode: AppMode = environment.appMode,
  extraProviders: Array<Provider | EnvironmentProviders> = []
): ApplicationConfig {
  return {
    providers: [
      { provide: APP_MODE, useValue: appMode },
      { provide: APP_CAPABILITIES, useValue: createAppCapabilities(appMode) },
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
      ...extraProviders,
    ],
  };
}

export const appConfig: ApplicationConfig = createAppConfig(
  defaultRoutes,
  environment.appMode
);
