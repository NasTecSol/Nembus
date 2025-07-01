import { Component, OnInit } from "@angular/core";
import { Router } from "@angular/router";
import { AuthService } from "../../../../core/services/auth.service";
import { FormsModule } from "@angular/forms";
import { CommonModule } from "@angular/common";
import { TranslateModule } from "@ngx-translate/core";
import { ToastyService } from "../../../../core/services/toasty.service";
@Component({
  selector: "app-auth",
  templateUrl: "./sign-in.html",
  standalone: true,
  imports: [FormsModule, CommonModule, TranslateModule],
})
export class SignInComponent implements OnInit {
  public email = "";
  public password = "";
  public errorMsg = "";

  constructor(
    private authService: AuthService,
    private router: Router,
    private toasty: ToastyService,
  ) {}

  ngOnInit(): void {
    const isLoggedIn = this.authService.isLoggedIn();
    if (isLoggedIn) {
      this.router.navigate(["/dashboard"]);
    }
  }

  onLogin() {
    if (this.authService.login(this.email, this.password)) {
      this.router.navigate(["/dashboard"]);
      this.toasty.success('Login is successful')
    } else {
      this.errorMsg = "Invalid email or password";
      this.toasty.error('Invalid Credentials')
    }
  }
}
