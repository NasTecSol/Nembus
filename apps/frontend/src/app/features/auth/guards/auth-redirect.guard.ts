import { Injectable, inject } from "@angular/core";
import { CanActivate, Router } from "@angular/router";
import { AuthService } from "../../../core/services/auth.service";
import { AppCapabilitiesService } from "../../../core/config/app-capabilities";
import { UiProfileService } from "../../../core/services/ui-profile.service";

/**
 * This guard redirects already logged-in users from login/register pages
 */
@Injectable({ providedIn: "root" })
export class AuthRedirectGuard implements CanActivate {
  private readonly capabilities = inject(AppCapabilitiesService);
  private readonly uiProfile = inject(UiProfileService);

  constructor(private authService: AuthService, private router: Router) {}

  canActivate(): boolean {
    if (this.capabilities.isPos) {
      // In POS desktop client, always land on Sign In screen upon boot or navigating to auth/login
      return true;
    }

    const isLoggedIn = this.authService.isLoggedIn();

    if (isLoggedIn) {
      this.router.navigateByUrl(this.uiProfile.landingFor("back_office"));
      return false;
    }

    return true;
  }
}
