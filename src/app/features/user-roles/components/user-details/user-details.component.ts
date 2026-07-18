import { Component, OnChanges, SimpleChanges } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../../environments/environment';
import { Input } from '@angular/core';

interface UserDetails {
  id: number;
  organization_id: number;
  username: string;
  email: string;
  password_hash: string;
  first_name: string;
  last_name: string;
  employee_code: string | null;
  is_active: boolean;
  metadata: string;
  created_at: string;
  updated_at: string;
  roles: string;
  stores: string;
}

interface UserRole {
  id: number;
  code: string;
  name: string;
}

@Component({
  selector: 'user-details',
  imports: [TranslateModule],
  templateUrl: './user-details.component.html',
})
export class UserDetailsComponent implements OnChanges {
  @Input() userId: number | null = null;

  public user: UserDetails | null = null;
  public roleName: string = '';

  private baseUrl = environment.baseUrl;

  constructor(private http: HttpClient) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['userId'] && this.userId != null) {
      this.fetchUserDetails(this.userId);
    }
  }

  fetchUserDetails(id: number): void {
    this.http.get<any>(`${this.baseUrl}/api/users/details/${id}`).subscribe({
      next: (response) => {
        this.user = response.data;

        const roles: UserRole[] = JSON.parse(atob(this.user!.roles));
        this.roleName = roles[0]?.name ?? '';
      },
      error: (error) => {
        console.error(error);
      },
    });
  }
}
