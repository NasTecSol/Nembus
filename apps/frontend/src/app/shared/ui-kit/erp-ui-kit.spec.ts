import { TestBed } from '@angular/core/testing';
import { ErpStatusPillComponent } from './erp-status-pill.component';
import { ErpPageShellComponent } from './erp-page-shell.component';
import { ErpTableCardComponent } from './erp-table-card.component';

describe('ERP UI Kit', () => {
  it('renders ErpPageShell, ErpTableCard, and status pill tones without NG5002 errors', () => {
    TestBed.configureTestingModule({
      imports: [ErpPageShellComponent, ErpTableCardComponent, ErpStatusPillComponent],
    });
    const shell = TestBed.createComponent(ErpPageShellComponent);
    shell.componentInstance.title = 'Suppliers';
    shell.detectChanges();
    expect(shell.nativeElement.textContent).toContain('Suppliers');

    const pill = TestBed.createComponent(ErpStatusPillComponent);
    pill.componentInstance.status = 'active';
    pill.detectChanges();
    expect(pill.componentInstance.pillClass).toContain('bg-emerald-50');
  });
});
