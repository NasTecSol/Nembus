import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { environment } from '../../../../../environments/environment';

interface RoleRow {
  id: number;
  name: string;
  code: string;
  description: string;
  isSystemRole: boolean;
  isActive: boolean;
  userCount: number | null; // null while loading or when the count endpoint fails
}

@Component({
  selector: 'app-role-list',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslateModule],
  templateUrl: './role-list.component.html',
  styleUrl: './role-list.component.scss',
})
export class RoleListComponent implements OnInit {
  roles: RoleRow[] = [];
  filteredRoles: RoleRow[] = [];
  searchTerm = '';
  isLoading = false;
  loadError = '';
  private apiBaseUrl = environment.baseUrl;

  constructor(private http: HttpClient) {}

  ngOnInit(): void {
    this.fetchRoles();
  }

  fetchRoles(): void {
    this.isLoading = true;
    this.loadError = '';
    this.http.get<any>(`${this.apiBaseUrl}/api/roles`).subscribe({
      next: (res) => {
        const rows = Array.isArray(res?.data) ? res.data : [];
        this.roles = rows.map((role: any) => ({
          id: Number(role.id),
          name: role.name ?? '',
          code: role.code ?? '',
          description: role.description ?? '',
          isSystemRole: role.is_system_role === true,
          isActive: role.is_active === true,
          userCount: null,
        }));
        this.applyFilter();
        this.fetchUserCounts();
        this.isLoading = false;
      },
      error: (err) => {
        console.error('Failed to load roles', err);
        this.roles = [];
        this.filteredRoles = [];
        this.loadError = 'Failed to load roles. Check the connection and retry.';
        this.isLoading = false;
      },
    });
  }

  fetchUserCounts(): void {
    this.roles.forEach((role) => {
      this.http
        .get<any>(`${this.apiBaseUrl}/api/navigation/rolesWithUserCounts/${encodeURIComponent(role.code)}`)
        .pipe(
          catchError((err) => {
            console.error(`Failed to load user count for role ${role.code}`, err);
            return of(null);
          }),
        )
        .subscribe((res) => {
          role.userCount = res?.data?.user_count ?? 0;
        });
    });
  }

  applyFilter(): void {
    const term = this.searchTerm.trim().toLowerCase();
    if (!term) {
      this.filteredRoles = [...this.roles];
      return;
    }
    this.filteredRoles = this.roles.filter(
      (role) =>
        role.name.toLowerCase().includes(term) ||
        role.code.toLowerCase().includes(term) ||
        role.description.toLowerCase().includes(term),
    );
  }

  get activeCount(): number {
    return this.roles.filter((role) => role.isActive).length;
  }

  get systemCount(): number {
    return this.roles.filter((role) => role.isSystemRole).length;
  }

  get totalUsers(): number {
    return this.roles.reduce((sum, role) => sum + (role.userCount ?? 0), 0);
  }

  // Full literal class strings so Tailwind keeps them in the build.
  roleAccent(index: number): string {
    const accents = [
      'bg-purple-100 text-purple-700',
      'bg-blue-100 text-blue-700',
      'bg-green-100 text-green-700',
      'bg-yellow-100 text-yellow-700',
      'bg-orange-100 text-orange-700',
      'bg-pink-100 text-pink-700',
    ];
    return accents[index % accents.length];
  }
}
