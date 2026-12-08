import { Component } from '@angular/core';
import { BiometricFingerprintPanelComponent } from './biometric-fingerprint-panel.component';

@Component({
  selector: 'fingerprint-settings',
  standalone: true,
  imports: [BiometricFingerprintPanelComponent],
  templateUrl: './fingerprint-settings.component.html',
})
export class FingerprintSettingsComponent {}
