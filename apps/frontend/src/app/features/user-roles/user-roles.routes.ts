import { Routes } from "@angular/router";
import { UserListComponent } from "./components/user-list/user-list.component";
import { PermissionMatrixComponent } from "./components/permission-matrix/permission-matrix.component";

export const USER_ROLES_ROUTES: Routes = [
  {
    path: "",
    redirectTo: "list",
    pathMatch: "full",
  },
  {
    path: "list",
    component: UserListComponent,
  },
  {
    path: "permissions",
    component: PermissionMatrixComponent,
  },
  {
    path: "activity",
    loadComponent: () =>
      import("./components/user-activity/user-activity.component").then(
        (m) => m.UserActivityComponent
      ),
  },
  {
    path: "roles/list",
    redirectTo: "../admin/roles/list",
    pathMatch: "full",
  },
  {
    path: "roles/new",
    redirectTo: "../admin/roles/new",
    pathMatch: "full",
  },
  {
    path: "roles/permissions",
    redirectTo: "permissions",
    pathMatch: "full",
  },
  {
    path: "roles",
    redirectTo: "../admin/roles/list",
    pathMatch: "full",
  },
  {
    path: "users/list",
    redirectTo: "list",
    pathMatch: "full",
  },
  {
    path: "users/new",
    redirectTo: "../admin/users/new",
    pathMatch: "full",
  },
  {
    path: "users",
    redirectTo: "list",
    pathMatch: "full",
  },
];
