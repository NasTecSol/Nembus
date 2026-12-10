import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Organization, OrganizationService } from '../../../../core/services/organization.service';

@Component({
  selector: 'app-org-detail',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './org-detail.component.html',
})
export class OrgDetailComponent implements OnInit {
  organization: Organization | null = null;
  loading = true;
  errorMessage = '';

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private organizationService: OrganizationService,
  ) {}

  ngOnInit(): void {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    if (!Number.isInteger(id) || id <= 0) {
      this.errorMessage = 'The organization ID is invalid.';
      this.loading = false;
      return;
    }

    this.organizationService.getOrganization(id).subscribe({
      next: organization => {
        this.organization = organization;
        this.loading = false;
      },
      error: error => {
        console.error('Failed to load organization details:', error);
        this.errorMessage = error?.error?.message || 'Could not load this organization.';
        this.loading = false;
      },
    });
  }

  get metadataJson(): string {
    return JSON.stringify(this.organization?.metadata ?? {}, null, 2);
  }

  get zatcaSellerEntries(): Array<{ label: string; value: unknown }> {
    const seller = this.organization?.metadata?.zatca?.seller;
    if (!seller || typeof seller !== 'object') return [];
    return Object.entries(seller).map(([key, value]) => ({
      label: key.replace(/_/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase()),
      value,
    }));
  }

  goBack(): void {
    this.router.navigate(['/admin/organizations/list']);
  }

  editOrganization(): void {
    if (this.organization?.id) {
      this.router.navigate(['/admin/organizations', this.organization.id, 'edit']);
    }
  }
}
