import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { AppCapabilitiesService } from '../../core/config/app-capabilities';
import { NativePrinterService } from '../../core/services/native-printer.service';
import { PosPrinterSetupPanelComponent } from './pos-printer-setup-panel.component';

@Component({
  selector: 'app-pos-printer-config-modal',
  standalone: true,
  imports: [CommonModule, PosPrinterSetupPanelComponent],
  templateUrl: './pos-printer-config-modal.component.html',
})
export class PosPrinterConfigModalComponent {
  readonly capabilities = inject(AppCapabilitiesService);
  readonly nativePrinter = inject(NativePrinterService);

  readonly isMobile = this.capabilities.isMobile;
  readonly isOpen = this.nativePrinter.configModalOpen;

  close(): void {
    this.nativePrinter.closeConfigModal();
  }
}
