import { CommonModule } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { MobileEngineService } from '../../../../core/services/mobile-engine.service';
import { MobileSyncService } from '../../../../core/services/mobile-sync.service';

interface ReauthResponsePayload {
  token?: string;
  access_token?: string;
  jwt?: string;
  data?: {
    token?: string;
    access_token?: string;
    jwt?: string;
  };
}

@Component({
  selector: 'app-mobile-reauth-modal',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './mobile-reauth-modal.component.html',
  styleUrls: ['./mobile-reauth-modal.component.scss'],
})
export class MobileReauthModalComponent {
  private readonly fb = inject(FormBuilder);
  private readonly http = inject(HttpClient);
  private readonly mobileSync = inject(MobileSyncService, { optional: true });
  readonly mobileEngine = inject(MobileEngineService);

  readonly isSubmitting = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly showPassword = signal<boolean>(false);
  readonly minimized = signal<boolean>(false);

  readonly isOpen = computed<boolean>(
    () => this.mobileEngine.requiresOnlineReauth() && !this.minimized()
  );

  readonly form = this.fb.nonNullable.group({
    username: ['', [Validators.required]],
    password: ['', [Validators.required]],
  });

  constructor() {
    effect(() => {
      if (!this.mobileEngine.requiresOnlineReauth()) {
        this.minimized.set(false);
        this.errorMessage.set(null);
      }
    });
  }

  open(): void {
    this.minimized.set(false);
  }

  minimize(): void {
    if (this.isSubmitting()) {
      return;
    }
    this.minimized.set(true);
  }

  togglePasswordVisibility(): void {
    this.showPassword.update((visible) => !visible);
  }

  async submit(): Promise<void> {
    if (this.isSubmitting()) {
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const { username, password } = this.form.getRawValue();
    this.isSubmitting.set(true);
    this.errorMessage.set(null);

    try {
      const response = await firstValueFrom(
        this.http.post<ReauthResponsePayload>('/api/auth/login', {
          user_login: username.trim(),
          password,
        })
      );

      const token = this.extractToken(response);
      if (!token) {
        this.errorMessage.set('Authentication succeeded without a valid session token. Please try again.');
        return;
      }

      await this.mobileEngine.setJwt(token);
      void this.mobileSync?.syncNow();

      this.form.controls.password.reset('');
      this.minimized.set(false);
    } catch (err: unknown) {
      this.errorMessage.set(this.extractErrorMessage(err));
    } finally {
      this.isSubmitting.set(false);
    }
  }

  private extractToken(response: ReauthResponsePayload | null | undefined): string | null {
    const candidate =
      response?.data?.token ??
      response?.data?.access_token ??
      response?.data?.jwt ??
      response?.token ??
      response?.access_token ??
      response?.jwt;

    return typeof candidate === 'string' && candidate.trim().length > 0 ? candidate.trim() : null;
  }

  private extractErrorMessage(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      const body = err.error;
      if (typeof body === 'string' && body.trim()) {
        return body.trim();
      }
      if (body && typeof body === 'object') {
        const record = body as Record<string, unknown>;
        if (typeof record['message'] === 'string' && record['message'].trim()) {
          return record['message'].trim();
        }
        if (typeof record['error'] === 'string' && record['error'].trim()) {
          return record['error'].trim();
        }
      }
      if (err.status === 401) {
        return 'Invalid username or password. Please try again.';
      }
      if (err.status === 0) {
        return 'Unable to reach Cloud server. Check your internet connection and retry.';
      }
    }
    return 'Online re-authentication failed. Please verify your credentials and try again.';
  }
}
