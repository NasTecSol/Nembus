import { CommonModule } from "@angular/common";
import { Component } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { CartSettingsComponent } from "../cart-settings/cart-settings.component";
import { StoreSettingsComponent } from "../store-settings/store-settings.component";
import { EmployeeSettingsComponent } from "../employee-settings/employee-settings.component";
import { PrintSettingsComponent } from "../print-settings/print-settings.component";
import { PaymentTerminalSettingsComponent } from "../payment-terminal-settings/payment-terminal-settings.component";
import { FingerprintSettingsComponent } from "../fingerprint-settings/fingerprint-settings.component";
import { ZatcaSettingsComponent } from "../zatca-settings/zatca-settings.component";

import { NotificationSettingsComponent } from "../notification-settings/notification-settings.component";

import { AppearanceSettingsComponent } from "../appearance-settings/appearance-settings.component";
import { TaxSettingsComponent } from "../tax-settings/tax-settings.component";


@Component({
  selector: "app-general-settings",
  imports: [
    CommonModule,
    FormsModule,
    TranslateModule,
    StoreSettingsComponent,
    EmployeeSettingsComponent,
    CartSettingsComponent,
    PrintSettingsComponent,
    PaymentTerminalSettingsComponent,
    FingerprintSettingsComponent,
    ZatcaSettingsComponent,

    NotificationSettingsComponent,
    ZatcaSettingsComponent,
    AppearanceSettingsComponent,
    TaxSettingsComponent,
  ],
  templateUrl: "./general-settings.component.html",
})
export class GeneralSettingsComponent {

  public tabs: string[] = [
    "General",
    "Payment Terminal",
    "Fingerprint",
    "ZATCA Compliance",
    "Store Settings",
    "Employee Settings",
    "Cart Settings",
    "Print Settings",
    "Tax"
  ];
  public activeTab: string = "Payment Terminal";

  setActiveTab(tab: any) {
    this.activeTab = tab;
  }
}

