import { Routes } from "@angular/router";
import { SignInComponent } from "./components/sign-in/sign-in";
import { PosSignInComponent } from "./components/sign-in/pos-sign-in";
import { PosSignInNembusComponent } from "./components/sign-in/pos-sign-in-nembus";
import { AuthRedirectGuard } from "./guards/auth-redirect.guard";
import { environment } from "../../../environments/environment";

export const AUTH_ROUTES: Routes = [
  {
    path: "",
    pathMatch: "full",
    redirectTo: "login",
  },
  {
    path: "login",
    component: environment.pos
      ? (environment.localdev ? PosSignInNembusComponent : PosSignInComponent)
      : SignInComponent,
     canActivate: [AuthRedirectGuard], 
  },
];
