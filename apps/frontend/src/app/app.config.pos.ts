import { ApplicationConfig, importProvidersFrom } from "@angular/core";
import { NgxsStoragePluginModule, StorageOption } from "@ngxs/storage-plugin";
import { NgxsModule } from "@ngxs/store";
import { environment } from "../environments/environment";
import { createAppConfig } from "./app.config.shared";
import { POS_ROUTES } from "./app.routes.pos";
import { CartState } from "./core/store/cart/cart.state";
import { RestaurantOrderState } from "./core/store/restaurant/restaurant-order.state";

export const posAppConfig: ApplicationConfig = createAppConfig(
  POS_ROUTES,
  "pos",
  [
    importProvidersFrom(
      NgxsModule.forRoot([CartState, RestaurantOrderState], {
        developmentMode: !environment.production,
      }),
      NgxsStoragePluginModule.forRoot({
        keys: ["cart", "restaurantOrder"],
        storage: StorageOption.SessionStorage,
        migrations: [
          {
            version: 3,
            versionKey: "__cartSchemaVersion",
            migrate: (state: any) => ({
              taxAmount: 0,
              discountAmount: 0,
              ...state,
              __cartSchemaVersion: 3,
            }),
          },
        ],
      })
    ),
  ]
);
