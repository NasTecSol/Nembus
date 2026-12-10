import { ApplicationConfig } from "@angular/core";
import { environment } from "../environments/environment";
import { routes } from "./app.routes";
import { createAppConfig } from "./app.config.shared";

export { APP_MODE, createAppConfig } from "./app.config.shared";

export const appConfig: ApplicationConfig = createAppConfig(
  routes,
  environment.appMode
);
