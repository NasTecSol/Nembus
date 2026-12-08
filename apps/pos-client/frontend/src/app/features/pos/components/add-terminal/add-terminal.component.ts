import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { StoreService, StoreData } from '../../../../core/services/store.service';
import { PosTerminalService, PosTerminal } from '../../../../core/services/pos-terminal.service';
import { ToastyService } from '../../../../core/services/toasty.service';
import { GeideaPaymentService } from '../../../../core/services/geidea-payment.service';
import { environment } from '../../../../../environments/environment';

export interface DynamicPaymentOption {
  id: string | number;
  name: string;
  icon?: string;
  enabled: boolean;
  selected?: boolean;
}

@Component({
  selector: 'app-add-terminal',
  standalone: true,
  imports: [CommonModule, TranslateModule, FormsModule],
  templateUrl: './add-terminal.component.html',
  styleUrl: './add-terminal.component.scss'
})
export class AddTerminalComponent implements OnInit, OnDestroy {
  submenuId = 25;
  submenuName = 'Add Terminal';
  submenuCode = 'add_terminal';

  public stores: StoreData[] = [];
  public isSubmitting: boolean = false;

  // Form Model
  public storeId: number = 1;
  public terminalCode: string = '';
  public terminalName: string = '';
  public deviceId: string = '';
  public isActive: boolean = true;

  // Geidea EFT Terminal Configuration
  public eftEnabled: boolean = false;
  public eftProvider: string = 'geidea';
  public eftMode: 'network' | 'serial' = 'network';
  public eftIp: string = '192.168.1.50';
  public eftPort: string = '80';
  public eftSerialPort: string = 'COM3';
  public eftBaudRate: number = 38400;
  public eftTid: string = '';
  public eftMid: string = '';
  public isTestingConnection: boolean = false;
  public connectionStatus: 'unknown' | 'connected' | 'disconnected' = 'unknown';

  // Dynamic Store Payment Options
  public availablePaymentOptions: DynamicPaymentOption[] = [];

  private storeSub: Subscription | null = null;

  constructor(
    private storeService: StoreService,
    private posTerminalService: PosTerminalService,
    private geideaService: GeideaPaymentService,
    private toastyService: ToastyService,
    private http: HttpClient,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    this.fetchStores();
  }

  ngOnDestroy(): void {
    if (this.storeSub) {
      this.storeSub.unsubscribe();
    }
  }

  private fetchStores(): void {
    const baseUrl = environment.baseUrl;
    this.http.get<any>(`${baseUrl}/api/stores`).subscribe({
      next: (res) => {
        let storesList: StoreData[] = [];
        if (res && res.statusCode === 200 && Array.isArray(res.data)) {
          storesList = res.data;
        } else if (Array.isArray(res)) {
          storesList = res;
        } else if (res && Array.isArray(res.data)) {
          storesList = res.data;
        }

        this.stores = storesList;

        if (storesList.length > 0) {
          const currentStore = this.storeService.getCurrentStore();
          this.storeId = currentStore?.id || storesList[0].id;
          this.onStoreChange();
        }
      },
      error: (err) => {
        console.warn('⚠️ Error loading stores in add-terminal:', err);
      }
    });
  }

  /**
   * Handle store selection change and extract store's dynamic payment_options directly from store.metadata
   */
  onStoreChange(): void {
    if (!this.storeId) return;

    const selectedStoreObj = this.stores.find(s => Number(s.id) === Number(this.storeId));
    this.processStorePaymentOptions(selectedStoreObj);
  }

  private processStorePaymentOptions(storeObj: any): void {
    let rawOptions: any[] = [];

    if (storeObj && storeObj.metadata) {
      let meta: any = storeObj.metadata;
      if (typeof meta === 'string') {
        try {
          meta = JSON.parse(meta);
        } catch (e) {
          meta = {};
        }
      }
      if (meta && Array.isArray(meta.payment_options)) {
        rawOptions = meta.payment_options;
      }
    }

    // Filter payment options enabled at store level
    const enabledStoreOptions = rawOptions.filter(o => o.enabled !== false);

    if (enabledStoreOptions.length > 0) {
      this.availablePaymentOptions = enabledStoreOptions.map(opt => ({
        id: opt.id,
        name: opt.name || opt.id,
        icon: opt.icon || 'fa-credit-card',
        enabled: true,
        selected: true
      }));
      console.log('✅ Loaded dynamic payment options for store', storeObj?.name, ':', this.availablePaymentOptions);
    } else {
      // Store has NO payment_options configured in metadata -> empty array!
      this.availablePaymentOptions = [];
      console.log('ℹ️ Store', storeObj?.name, 'has no payment options configured in metadata.');
    }
  }

  /**
   * Test physical connection to Geidea terminal
   */
  async testTerminalConnection(): Promise<void> {
    this.isTestingConnection = true;
    this.connectionStatus = 'unknown';

    try {
      await this.geideaService.configure({
        mode: this.eftMode,
        ip: this.eftIp,
        port: this.eftPort,
        serial_port: this.eftSerialPort,
        baud_rate: Number(this.eftBaudRate),
        terminal_id: this.eftTid,
        merchant_id: this.eftMid,
        timeout_seconds: 5,
        enabled: true
      });

      const probe = await this.geideaService.testConnection();
      if (probe.terminal_id) {
        this.eftTid = probe.terminal_id;
      }
      if (probe.merchant_id) {
        this.eftMid = probe.merchant_id;
      }
      this.connectionStatus = 'connected';
      this.toastyService.success(probe.message || 'Geidea Terminal Connected Successfully! الجهاز متصل وجاهز للعمل');
    } catch (err: any) {
      this.connectionStatus = 'disconnected';
      this.toastyService.error('Connection test failed: ' + (err.message || err));
    } finally {
      this.isTestingConnection = false;
    }
  }

  async onSubmit(): Promise<void> {
    if (!this.terminalCode.trim()) {
      this.toastyService.warning('Please enter a terminal code');
      return;
    }

    if (!this.terminalName.trim()) {
      this.toastyService.warning('Please enter a terminal name');
      return;
    }

    if (!this.deviceId.trim()) {
      this.toastyService.warning('Please enter a device ID');
      return;
    }

    this.isSubmitting = true;

    try {
      const selectedPayments = this.availablePaymentOptions
        .filter(opt => opt.selected)
        .map(opt => ({
          id: opt.id,
          name: opt.name,
          icon: opt.icon || 'fa-credit-card',
          enabled: true
        }));

      const eftConfig = {
        enabled: this.eftEnabled,
        provider: this.eftProvider,
        mode: this.eftMode,
        ip: this.eftIp,
        port: this.eftPort,
        serial_port: this.eftSerialPort,
        baud_rate: Number(this.eftBaudRate),
        terminal_id: this.eftTid,
        merchant_id: this.eftMid
      };

      // Send payment_options and eft_terminal inside metadata
      const payload: any = {
        store_id: Number(this.storeId),
        terminal_code: this.terminalCode.trim(),
        terminal_name: this.terminalName.trim(),
        device_id: this.deviceId.trim(),
        is_active: this.isActive,
        payment_options: selectedPayments,
        metadata: {
          payment_options: selectedPayments,
          eft_terminal: eftConfig
        }
      };

      console.log('🔵 Creating POS terminal with EFT terminal configuration:', payload);
      await this.posTerminalService.createTerminal(payload);

      // If this terminal has EFT enabled, configure local POS Wails runtime immediately
      if (this.eftEnabled) {
        await this.geideaService.configure({
          mode: this.eftMode,
          ip: this.eftIp,
          port: this.eftPort,
          serial_port: this.eftSerialPort,
          baud_rate: Number(this.eftBaudRate),
          terminal_id: this.eftTid,
          merchant_id: this.eftMid,
          timeout_seconds: 120
        });
        localStorage.setItem('geidea_settings', JSON.stringify(eftConfig));
      }

      this.toastyService.success(`Terminal ${this.terminalCode} created successfully!`);
      this.goBack();
    } catch (error) {
      console.error('Error creating terminal:', error);
      this.toastyService.error('Failed to create POS terminal');
    } finally {
      this.isSubmitting = false;
    }
  }

  goBack(): void {
    this.router.navigate(['../list'], { relativeTo: this.route }).catch(() => {
      this.router.navigate(['/pos/terminals/list']);
    });
  }
}
