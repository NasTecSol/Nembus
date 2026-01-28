import { Component, OnInit } from "@angular/core";
import { countries } from "../../../../utils/country-codes";
import { CommonModule, Location } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { ToastyService } from "../../../../core/services/toasty.service";
import { Router } from "@angular/router";
import { HttpClient, HttpHeaders } from "@angular/common/http";
import { environment } from "../../../../../environments/environment";
@Component({
  selector: "app-add-user",
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./add-user.component.html",
})
export class AddUserComponent implements OnInit {
  public countries: any[] = countries;
  public selectedDialCode: string = "+92";
  public phoneNumber: string = "";
  baseUrl=environment.baseUrl;

   public firstName: string = "";
  public lastName: string = "";
  public email: string = "";
  public password: string = "";
  public isActive: boolean = false;


  constructor(
    private location: Location,
    private router: Router,
    private toasty: ToastyService,
    private http: HttpClient
  ) {}
  ngOnInit() {
    //console.log(this.countries);
  }

  submit() {
  const payload = {
    email: this.email,
    employee_code: "",   
    first_name: this.firstName,
    is_active: this.isActive, 
    last_name: this.lastName,
    password: this.password,
    username: `${this.firstName}${this.lastName}`.toLowerCase()
           
  };
  const headers ={
    'x-tenant-id': 'qitaf',
    'ngrok-skip-browser-warning': 'true',
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${localStorage.getItem('token')}`
  }

this.http.post(`${this.baseUrl}/api/users`, payload,{headers}).subscribe({
  next: (res) => {
    this.toasty.success("User is created successfully");
    this.router.navigate(["/users"]);
  },
  error: (err) => {
    console.error("API ERROR:", err);
    this.toasty.error("Failed to create user");
  }
});

}


  goBack() {
    this.location.back();
  }
}
