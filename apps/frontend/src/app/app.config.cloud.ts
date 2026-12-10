import { ApplicationConfig } from "@angular/core";
import { createAppConfig } from "./app.config.shared";
import { CLOUD_ROUTES } from "./app.routes.cloud";

export const cloudAppConfig: ApplicationConfig = createAppConfig(CLOUD_ROUTES, "cloud");
