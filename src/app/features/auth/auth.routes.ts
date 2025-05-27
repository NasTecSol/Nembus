import { Routes } from "@angular/router";
import { SignInComponent } from "./component/sign-in/sign-in";
import { AuthRedirectGuard } from "./guards/auth-redirect.guard";

export const AUTH_ROUTES: Routes = [
  {
    path: "",
    pathMatch: "full",
    redirectTo: "login",
  },
  {
    path: "login",
    component: SignInComponent,
     canActivate: [AuthRedirectGuard], 
  },
];
