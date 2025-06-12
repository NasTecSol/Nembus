import { Component } from "@angular/core";
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  Router,
  RouterOutlet,
} from "@angular/router";
import { LoaderComponent } from "./shared/loader/loader.component";
import { LoaderService } from "./core/services/loader.service";

@Component({
  selector: "app-root",
  standalone: true,
  imports: [RouterOutlet, LoaderComponent],
  templateUrl: "./app.component.html",
})
export class AppComponent {
  public title = "backoffice-frontend";

  constructor(private router: Router, private loaderService: LoaderService) {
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
