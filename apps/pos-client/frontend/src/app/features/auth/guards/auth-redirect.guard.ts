import { Injectable } from "@angular/core";
import { CanActivate, Router } from "@angular/router";
import { AuthService } from "../../../core/services/auth.service";
import { environment } from "../../../../environments/environment";

/**
 * This guard redirects already logged-in users from login/register pages
 */
@Injectable({ providedIn: "root" })
export class AuthRedirectGuard implements CanActivate {
  constructor(private authService: AuthService, private router: Router) {}

  canActivate(): boolean {
    if (environment.pos) {
      // In POS desktop client, always land on Sign In screen upon boot or navigating to auth/login
      return true;
    }

    const isLoggedIn = this.authService.isLoggedIn();

    if (isLoggedIn) {
      this.router.navigate(["/dashboard"]);
      return false;
    }

    return true;
  }
}
