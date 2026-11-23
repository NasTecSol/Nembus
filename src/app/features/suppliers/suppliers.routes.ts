import { Routes } from "@angular/router";
import { SupplierListComponent } from "./components/supplier-list/supplier-list.component";
import { AddSupplierComponent } from "./components/add-supplier/add-supplier.component";
import { PriceContractComponent } from "./components/price-contract/price-contract.component";

export const SUPPLIERS_ROUTES: Routes = [
    {
      path: "",
      redirectTo: "list",
      pathMatch: "full",
    },
    {
      path: "list",
      component: SupplierListComponent,
    },
    {
      path: "new",
      component: AddSupplierComponent,
    },
    {
      path: "new",
      component: AddSupplierComponent,
    },
    {
      path: "update-supplier/:id",
      loadComponent: () =>
        import("./components/update-supplier/update-supplier.component").then(
          (m) => m.UpdateSupplierComponent
        ),
    },
    {
      path: "paymentTermList",
      loadComponent: () =>
        import("./components/payment-term-list/payment-term-list.component").then(
          (m) => m.PaymentTermListComponent
        ),
    },
    {
      path: "newPaymentTerm",
      loadComponent: () =>
        import("./components/add-payment-term/add-payment-term.component").then(
          (m) => m.AddPaymentTermComponent
        ),
    },
    {
      path: "priceContract",
      loadComponent: () =>
        import("./components/price-contract/price-contract.component").then(
          (m) => m.PriceContractComponent
        ),
    },
    {
      path: "priceContract/new",
      loadComponent: () =>
        import("./components/add-price-contract/add-price-contract.component").then(
          (m) => m.AddPriceContractComponent
        ),
    },
    {
      path: "priceContract/edit/:id",
      loadComponent: () =>
        import("./components/add-price-contract/add-price-contract.component").then(
          (m) => m.AddPriceContractComponent
        ),
    },
    {
      path: "suppliers",
      children: [
        {
          path: "",
          redirectTo: "list",
          pathMatch: "full",
        },
        {
          path: "list",
          loadComponent: () =>
            import("./components/supplier-list/supplier-list.component").then(
              (m) => m.SupplierListComponent
            ),
        },
        {
          path: "new",
          loadComponent: () =>
            import("./components/add-supplier/add-supplier.component").then(
              (m) => m.AddSupplierComponent
            ),
        },
      ],
    },
];
