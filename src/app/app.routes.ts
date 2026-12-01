import { Routes } from "@angular/router";
import { environment } from "../environments/environment";
import { isPosMode } from "../environments/environment.model";
import { POS_ROUTES } from "./app.routes.pos";
import { CLOUD_ROUTES } from "./app.routes.cloud";

export const routes: Routes = isPosMode(environment) ? POS_ROUTES : CLOUD_ROUTES;
