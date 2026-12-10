import { Routes } from "@angular/router";
import { OrgListComponent } from "./components/org-list/org-list.component";
import { AddOrgComponent } from "./components/add-org/add-org.component";

export const ORGANIZATIONS_ROUTES: Routes = [
  {
    path: "approvals",
    loadComponent: () =>
      import("./components/pending-approvals/pending-approvals.component").then(
        (m) => m.PendingApprovalsComponent,
      ),
  },
  {
    path: "requests",
    loadComponent: () =>
      import("./components/my-requests/my-requests.component").then(
        (m) => m.MyRequestsComponent,
      ),
  },
  {
    path: "history",
    loadComponent: () =>
      import("./components/approval-history/approval-history.component").then(
        (m) => m.ApprovalHistoryComponent,
      ),
  },
  {
    path: "approval",
    loadComponent: () =>
      import("./components/approval-policies/approval-policies.component").then(
        (m) => m.ApprovalPoliciesComponent,
      ),
  },
  {
    path: "template-settings",
    loadComponent: () =>
      import("./components/template-settings/template-settings.component").then(
        (m) => m.TemplateSettingsComponent,
      ),
  },
  {
    path: "templates",
    children: [
      {
        path: "settings/:id",
        loadComponent: () =>
          import("./components/template-settings/template-detail.component").then(
            (m) => m.TemplateDetailComponent,
          ),
      },
      {
        path: "settings",
        loadComponent: () =>
          import("./components/template-settings/template-settings.component").then(
            (m) => m.TemplateSettingsComponent,
          ),
      },
    ],
  },
  {
    // Accept the route segment commonly used by the template_settings submenu.
    path: "template",
    redirectTo: "template-settings",
    pathMatch: "full",
  },
  {
    path: "setting",
    redirectTo: "template-settings",
    pathMatch: "full",
  },
  {
    path: "settings",
    redirectTo: "template-settings",
    pathMatch: "full",
  },
  {
    path: "template_settings",
    redirectTo: "template-settings",
    pathMatch: "full",
  },
  {
    path: "",
    redirectTo: "list",
    pathMatch: "full",
  },
  {
    path: "list",
    component: OrgListComponent,
  },
  {
    path: "new",
    component: AddOrgComponent,
  },
  {
    path: ":id",
    loadComponent: () =>
      import("./components/org-detail/org-detail.component").then(
        (m) => m.OrgDetailComponent,
      ),
  },
];
