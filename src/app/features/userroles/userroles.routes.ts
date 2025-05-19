import { Routes } from "@angular/router";
import { UserlistComponent } from "./components/userlist/userlist.component";
import { CreateuserComponent } from "./components/createuser/createuser.component";

export const USERROLES_ROUTES: Routes = [
  {
    path: "",
    component: UserlistComponent,
  },
  {
    path: "create",
    component: CreateuserComponent,
  },
];
