import { Component, OnInit } from "@angular/core";
import { countries } from "../../../../utils/country-codes";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
@Component({
  selector: "app-createuser",
  imports: [CommonModule, FormsModule],
  templateUrl: "./createuser.component.html",
})
export class CreateuserComponent implements OnInit {
  public countries: any[] = countries;
  public selectedDialCode: string = '+92';
  public phoneNumber: string = '';

  ngOnInit() {
    console.log(this.countries);
  }
}
