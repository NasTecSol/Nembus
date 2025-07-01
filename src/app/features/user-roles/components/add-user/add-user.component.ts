import { Component, OnInit } from "@angular/core";
import { countries } from "../../../../utils/country-codes";
import { CommonModule, Location } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { ToastyService } from "../../../../core/services/toasty.service";
import { Router } from "@angular/router";
@Component({
  selector: "app-add-user",
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./add-user.component.html",
})
export class AddUserComponent implements OnInit {
  public countries: any[] = countries;
  public selectedDialCode: string = "+92";
  public phoneNumber: string = "";
  constructor(
    private location: Location,
    private router: Router,
    private toasty: ToastyService,
  ) {}
  ngOnInit() {
    //console.log(this.countries);
  }
  submit() {
   // this.router.navigate(["/users"]);
    this.toasty.success("User is created successfully");
  }

  goBack() {
    this.location.back();
  }
}
