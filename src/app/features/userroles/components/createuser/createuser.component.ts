import { Component, OnInit } from "@angular/core";
import { countries } from "../../../../utils/country-codes";
import { CommonModule,Location } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
@Component({
  selector: "app-createuser",
  imports: [CommonModule, FormsModule,TranslateModule],
  templateUrl: "./createuser.component.html",
})
export class CreateuserComponent implements OnInit {
  public countries: any[] = countries;
  public selectedDialCode: string = '+92';
  public phoneNumber: string = '';
constructor(private location:Location){}
  ngOnInit() {
    //console.log(this.countries);
  }
goBack(){
  this.location.back()
}
}
