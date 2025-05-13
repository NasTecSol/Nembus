import { Routes } from "@angular/router";
import { SignInComponent } from "./component/sign-in/sign-in";
import { SignUpComponent } from "./component/sign-up/sign-up";


export const AUTH_ROUTES: Routes = [
  {
    path: "",
    component: SignInComponent,
  },
  {
    path:"sign-up",
    component:SignUpComponent
  }
];
