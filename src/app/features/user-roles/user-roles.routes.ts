import { Routes } from "@angular/router";
import { UserListComponent } from "./components/user-list/user-list.component";
import { AddUserComponent } from "./components/add-user/add-user.component";

export const USER_ROLES_ROUTES: Routes = [
  {
    path: "",
    component: UserListComponent,
  },
  {
    path: "create",
    component: AddUserComponent,
  },
];
