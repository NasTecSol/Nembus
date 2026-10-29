import {
  Component,
  OnChanges,
  SimpleChanges,
  Input,
  Output,
  EventEmitter,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../../environments/environment';
import { ToastyService } from '../../../../core/services/toasty.service';
import { FormsModule } from '@angular/forms';
import {
  BiometricScannerService,
  BiometricTemplateMeta,
  BiometricReaderStatus,
  NIST_FINGERS,
  FingerOption,
} from '../../../../core/services/biometric-scanner.service';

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
  roles: {
    id: number;
    code: string;
    name: string;
  }[];

  stores: {
    id: number;
    code: string;
    name: string;
    is_primary: boolean;
  }[];
}

@Component({
  selector: 'user-details',
  imports: [CommonModule, TranslateModule, FormsModule],
  templateUrl: './user-details.component.html',
})
export class UserDetailsComponent implements OnChanges {
  @Input() userId: number | null = null;
  @Output() userDeleted = new EventEmitter<void>();
  @Output() userUpdated = new EventEmitter<void>();

  public user: UserDetails | null = null;
  public roleName: string = '';

  private baseUrl = environment.baseUrl;

  showDeleteModal = false;
  isDeleting = false;

  isEditing = false;
  isSaving = false;

  // Biometric Enrollment Modal State
  showBiometricModal = false;
  readerStatus: BiometricReaderStatus | null = null;
  enrolledTemplates: BiometricTemplateMeta[] = [];
  fingersList: FingerOption[] = NIST_FINGERS;
  selectedFingerIndex: number = 2; // Default: Right Index
  collectedScans: string[] = [];
  collectedQualities: number[] = [];
  lastPreviewImageBase64: string = '';
  isCapturingScan = false;
  isSubmittingEnrollment = false;
  biometricStatusText = '';
  biometricErrorText = '';
  readonly requiredScans = 4;

  constructor(
    private http: HttpClient,
    private toasty: ToastyService,
    private biometricService: BiometricScannerService
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['userId'] && this.userId != null) {
      this.fetchUserDetails(this.userId);
    }
  }

  openDeleteModal(): void {
    this.showDeleteModal = true;
  }

  closeDeleteModal(): void {
    this.showDeleteModal = false;
  }

  async openBiometricModal(): Promise<void> {
    if (!this.user) return;
    this.showBiometricModal = true;
    this.resetEnrollmentScans();
    await Promise.all([
      this.refreshReaderStatus(),
      this.loadEnrolledBiometrics(),
    ]);
  }

  closeBiometricModal(): void {
    this.showBiometricModal = false;
    this.isCapturingScan = false;
    this.resetEnrollmentScans();
  }

  async refreshReaderStatus(): Promise<void> {
    this.readerStatus = await this.biometricService.getReaderStatus();
  }

  async loadEnrolledBiometrics(): Promise<void> {
    if (!this.user) return;
    try {
      this.enrolledTemplates = await this.biometricService.listUserBiometrics(this.user.id);
    } catch (err) {
      console.error('Failed to load enrolled biometrics:', err);
      this.enrolledTemplates = [];
    }
  }

  isFingerEnrolled(fingerIndex: number): boolean {
    return this.enrolledTemplates.some(
      (t) => t.finger_index === fingerIndex && t.is_active
    );
  }

  getFingerTemplate(fingerIndex: number): BiometricTemplateMeta | undefined {
    return this.enrolledTemplates.find(
      (t) => t.finger_index === fingerIndex && t.is_active
    );
  }

  getFingerName(fingerIndex: number): string {
    return this.biometricService.getFingerName(fingerIndex);
  }

  selectFingerForEnrollment(fingerIndex: number): void {
    if (this.isCapturingScan || this.isSubmittingEnrollment) return;
    this.selectedFingerIndex = fingerIndex;
    this.resetEnrollmentScans();
  }

  resetEnrollmentScans(): void {
    this.collectedScans = [];
    this.collectedQualities = [];
    this.lastPreviewImageBase64 = '';
    this.biometricErrorText = '';
    this.biometricStatusText = `Ready to capture ${this.getFingerName(this.selectedFingerIndex)} (4 scans required for consolidated ISO template).`;
  }

  async startFourScanEnrollment(): Promise<void> {
    if (!this.user || this.isCapturingScan || this.isSubmittingEnrollment) return;

    this.biometricErrorText = '';
    await this.refreshReaderStatus();
    if (!this.readerStatus?.connected) {
      this.biometricErrorText =
        this.readerStatus?.error ||
        'DigitalPersona fingerprint scanner is not connected.';
      return;
    }

    this.resetEnrollmentScans();
    this.isCapturingScan = true;

    try {
      for (let step = 1; step <= this.requiredScans; step++) {
        if (!this.showBiometricModal) return;
        this.biometricStatusText = `Scan ${step} of ${this.requiredScans}: Place ${this.getFingerName(this.selectedFingerIndex)} firmly on the DigitalPersona sensor...`;

        const scan = await this.biometricService.captureScan(15000);
        if (!scan.success || !scan.fmd_base64) {
          throw new Error(scan.message || `Scan ${step} failed. Please try again.`);
        }

        this.collectedScans.push(scan.fmd_base64);
        const nfiq = scan.nfiq_score ?? scan.quality_score ?? 1;
        this.collectedQualities.push(nfiq);
        if (scan.image_base64) {
          this.lastPreviewImageBase64 = `data:image/bmp;base64,${scan.image_base64}`;
        }

        if (step < this.requiredScans) {
          this.biometricStatusText = `Scan ${step} captured (NFIQ ${nfiq}: ${this.biometricService.nfiqLabel(nfiq)}). Lift and place the same finger again...`;
          await new Promise((r) => setTimeout(r, 700));
        }
      }

      this.isCapturingScan = false;
      this.isSubmittingEnrollment = true;
      this.biometricStatusText = 'Consolidating 4 scans and checking organization-wide 1:N duplicates...';

      const avgQuality = Math.round(
        this.collectedQualities.reduce((a, b) => a + b, 0) /
          (this.collectedQualities.length || 1)
      );
      const storeIdStr = localStorage.getItem('store_id');
      const storeId = storeIdStr ? parseInt(storeIdStr, 10) : undefined;

      await this.biometricService.enrollFinger(
        this.user.id,
        this.selectedFingerIndex,
        this.collectedScans,
        avgQuality,
        storeId
      );

      this.toasty.success(
        `${this.getFingerName(this.selectedFingerIndex)} enrolled successfully!`
      );
      this.biometricStatusText = `${this.getFingerName(this.selectedFingerIndex)} enrolled and synced!`;
      await this.loadEnrolledBiometrics();
    } catch (err: any) {
      const serverMsg =
        err?.error?.message ||
        err?.message ||
        'Fingerprint enrollment failed.';
      this.biometricErrorText = serverMsg;
      this.toasty.error(serverMsg);
    } finally {
      this.isCapturingScan = false;
      this.isSubmittingEnrollment = false;
    }
  }

  async deleteEnrolledFinger(fingerIndex: number): Promise<void> {
    if (!this.user) return;
    try {
      await this.biometricService.deleteUserBiometric(this.user.id, fingerIndex);
      this.toasty.success(`${this.getFingerName(fingerIndex)} removed.`);
      await this.loadEnrolledBiometrics();
    } catch (err: any) {
      this.toasty.error(err?.error?.message || 'Failed to delete fingerprint template.');
    }
  }

  fetchUserDetails(id: number): void {
    this.http.get<any>(`${this.baseUrl}/api/users/details/${id}`).subscribe({
      next: (response) => {
        const user = response.data;
        this.user = user;

        this.roleName = user.roles[0]?.name ?? '';
      },
      error: (error) => {
        console.error(error);
      },
    });
  }

  confirmDelete(): void {
    if (!this.user) {
      this.toasty.error('No user selected.');
      return;
    }

    this.isDeleting = true;
    this.http.delete(`${this.baseUrl}/api/users/${this.user.id}`).subscribe({
      next: () => {
        this.toasty.success('User deleted successfully.');
        this.isDeleting = false;
        this.showDeleteModal = false;
        this.userDeleted.emit();
      },
      error: (err) => {
        this.isDeleting = false;
        this.showDeleteModal = false;

        this.toasty.error(err?.error?.message || 'Failed to delete user.');
      },
    });
  }

  editUserDetails(): void {
    this.isEditing = true;
  }

  saveUser(): void {
    if (!this.user) {
      return;
    }

    this.isSaving = true;

    const payload = {
      email: this.user.email,
      employee_code: this.user.employee_code,
      first_name: this.user.first_name,
      last_name: this.user.last_name,
      is_active: this.user.is_active,
    };

    this.http
      .patch(`${this.baseUrl}/api/users/${this.user.id}`, payload)
      .subscribe({
        next: () => {
          this.isSaving = false;
          this.finishEditing();
        },
        error: (err) => {
          this.isSaving = false;
          this.toasty.error(err?.error?.message || 'Failed to update user.');
        },
      });
  }

  cancelEdit(): void {
    if (!this.user) return;

    this.isEditing = false;
    this.fetchUserDetails(this.user.id);
  }

  finishEditing(): void {
    if (!this.user) return;

    this.toasty.success('User updated successfully.');
    this.isEditing = false;
    this.fetchUserDetails(this.user.id);
    this.userUpdated.emit();
  }
}
