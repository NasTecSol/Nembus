import { Component, OnInit } from "@angular/core";
import { Router } from "@angular/router";
import { AuthService } from "../../../../core/services/auth.service";
import { FormsModule } from "@angular/forms";
import { CommonModule } from "@angular/common";
import { TranslateModule } from "@ngx-translate/core";
import { ToastyService } from "../../../../core/services/toasty.service";
import { HttpClient } from '@angular/common/http';
import { jwtDecode } from 'jwt-decode';
import { environment } from "../../../../../environments/environment";

@Component({
  selector: "app-auth",
  templateUrl: "./sign-in.html",
  standalone: true,
  imports: [FormsModule, CommonModule, TranslateModule],
})
export class SignInComponent implements OnInit{
  public email = "";
  public password = "";
  public errorMsg = "";
  apiUrl = environment.baseUrl;
  showDropdown: boolean = false;
  showLoginForm: boolean = false;
  selectedLoginType: string = '';
   tenants: any[] = [];
  selectedTenant: any = null;
  loadingTenants: boolean = false;
  private loginUrl = `${this.apiUrl}/api/auth/login`;
  constructor(
    private authService: AuthService,
    private router: Router,
    private toasty: ToastyService,
    private http: HttpClient
  ) { }
  ngOnInit(): void {
this.fetchTenants();
  } 

fetchTenants() {
  this.loadingTenants = true;
  
  // Set masterdb tenant in localStorage before making the call
  localStorage.setItem('x-tenant-id', 'masterdb');
  localStorage.setItem('token', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJleHAiOjE3NzA0NDY5ODcsImlhdCI6MTc3MDM2MDU4NywidXNlcl9pZCI6IjgiLCJ1c2VyX2xvZ2luIjoiSGFzaGlyIn0.djgS0sZuo1fNTwCX5mPcwnZn6aAUvmy_xIKBzvwDXbg');
  
  // Define the interface for the response
  interface TenantResponse {
    statusCode: number;
    message: string;
    data: any[];
  }
  
  this.http.get<TenantResponse>(`${this.apiUrl}/api/tenants`).subscribe({
    next: (response) => {
      // Extract the data array from the response
      this.tenants = response.data;
      this.loadingTenants = false;
      console.log('Tenants loaded:', this.tenants); // For debugging
    },
    error: (error) => {
      console.error('Error fetching tenants:', error);
      this.errorMsg = 'Failed to load tenants. Please try again.';
      this.loadingTenants = false;
    }
  });
}

   toggleDropdown() {
    this.showDropdown = !this.showDropdown;
  }
    selectTenant(tenant: any) {
    this.selectedTenant = tenant;
    
    // Store the selected tenant ID in localStorage
    localStorage.setItem('x-tenant-id', tenant.slug);
    
    this.showDropdown = false;
    this.showLoginForm = true;
  }

  selectLoginOption(option: string) {
    this.selectedLoginType = option;
    this.showDropdown = false;
    this.showLoginForm = true;
  }
   goBack() {
    this.showLoginForm = false;
    this.showDropdown = false;
    this.selectedLoginType = '';
    this.email = '';
    this.password = '';
    this.errorMsg = '';
  }

onLogin() {
  if (!this.email || !this.password) {
    this.errorMsg = 'Email and password are required';
    return;
  }
  const payload = {
    user_login: this.email,
    password: this.password
  };
  this.http.post<any>(this.loginUrl, payload).subscribe({
    next: (res) => {
      console.log('Login response:', res);
      const token = res?.data;
      if (!token) {
        console.error('Token not found in response', res);
        return;
      }
      const decoded: any = jwtDecode(token);
      console.log('Decoded token:', decoded);
      const userId = decoded?.user_id;
      if (!userId) {
        console.error('user_id not found in token');
        return;
      }
      localStorage.setItem('token', token);
      localStorage.setItem('decoded', JSON.stringify(decoded));
      const navUrl = `${this.apiUrl}/api/navigation/user/${userId}`;
      this.http.get<any>(navUrl).subscribe({
        next: (navRes) => {
          console.log('Navigation response:', navRes);
          sessionStorage.setItem('UI-navigations', JSON.stringify(navRes));
          this.toasty.success('Login is successful');
          this.router.navigateByUrl('/dashboard');
        },
        error: (navErr) => {
          console.error('Navigation API failed:', navErr);
          this.toasty.error('Failed to load user navigation');
        }
      });
    },
    error: (err) => {
      console.error('Login failed:', err);
      this.errorMsg = 'Invalid email or password';
      this.toasty.error('Invalid Credentials');
    }
  });
}
}
