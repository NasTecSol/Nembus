import { Routes } from "@angular/router";
import { environment } from "../../../environments/environment";
import { isPosMode } from "../../../environments/environment.model";
import { SignInComponent } from "./components/sign-in/sign-in";
import { PosSignInComponent } from "./components/sign-in/pos-sign-in";
import { PosSignInNembusComponent } from "./components/sign-in/pos-sign-in-nembus";
import { AuthRedirectGuard } from "./guards/auth-redirect.guard";

export const Auth_ROUTES: Routes = [
  {
    path: "setup",
    loadComponent: () =>
      import("./components/setup/setup.component").then((m) => m.SetupComponent),
  },
  {
    path: "login",
    component: isPosMode(environment)
      ? (environment.localdev ? PosSignInNembusComponent : PosSignInComponent)
      : SignInComponent,
    canActivate: [AuthRedirectGuard],
  },
  {
    path: "",
    redirectTo: "login",
    pathMatch: "full",
  },
];
