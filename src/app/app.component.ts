import { DOCUMENT } from "@angular/common";
import { Component, Inject } from "@angular/core";
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  Router,
  RouterOutlet,
} from "@angular/router";
import { LoaderService } from "./core/services/loader.service";
import { environment } from "../environments/environment";

@Component({
  selector: "app-root",
  standalone: true,
  imports: [RouterOutlet],
  templateUrl: "./app.component.html",
})
export class AppComponent {
  public title = "backoffice-frontend";

  constructor(
    private router: Router,
    private loaderService: LoaderService,
    @Inject(DOCUMENT) private document: Document
  ) {
    const themeClass = environment.pos ? "pos-theme" : "bofc-theme";
    this.document.documentElement.classList.remove("pos-theme", "bofc-theme");
    this.document.body.classList.remove("pos-theme", "bofc-theme");
    this.document.documentElement.classList.add(themeClass);
    this.document.body.classList.add(themeClass);

    this.router.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        this.loaderService.show(); // Show loader
      } else if (
        event instanceof NavigationEnd ||
        event instanceof NavigationCancel ||
        event instanceof NavigationError
      ) {
        setTimeout(() => {
          this.loaderService.hide();
        }, 1000);
      }
    });
  }
}
