import { ApplicationConfig } from "@angular/core";
import { createAppConfig } from "./app.config";
import { POS_ROUTES } from "./app.routes.pos";

export const posAppConfig: ApplicationConfig = createAppConfig(POS_ROUTES, "pos");
