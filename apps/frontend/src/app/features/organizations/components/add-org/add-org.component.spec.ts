import { ActivatedRoute, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { AddOrgComponent } from './add-org.component';
import { Organization, OrganizationService, ZatcaSeller } from '../../../../core/services/organization.service';
import { ToastyService } from '../../../../core/services/toasty.service';

describe('AddOrgComponent ZATCA metadata', () => {
  let component: AddOrgComponent;
  let service: jasmine.SpyObj<OrganizationService>;
  const seller: ZatcaSeller = {
    city: 'Tabuk', street: 'Street 1', district: 'Tabuk', postal_code: '04400',
    country_code: 'SA', building_number: '0035', commercial_registration_number: '0165476231'
  };
  const organization: Organization = {
    id: 12, name: 'Example', code: 'ORG001', legal_name: null, tax_id: '300000000000003',
    currency_code: 'SAR', fiscal_year_variant: null, is_active: true,
    metadata: { other: 'preserved', zatca: { enabled: true, seller, environment: 'sandbox' } }
  };

  beforeEach(() => {
    service = jasmine.createSpyObj('OrganizationService', [
      'getOrganization', 'getZatcaConfig', 'createOrganization', 'updateOrganization', 'updateZatcaConfig'
    ]);
    service.getOrganization.and.returnValue(of(organization));
    service.getZatcaConfig.and.returnValue(of({ enabled: false }));
    service.createOrganization.and.returnValue(of(organization));
    service.updateOrganization.and.returnValue(of(organization));
    service.updateZatcaConfig.and.returnValue(of({ enabled: true }));
    component = new AddOrgComponent(
      { snapshot: { paramMap: new Map([['id', '12']]) } } as unknown as ActivatedRoute,
      jasmine.createSpyObj<Router>('Router', ['navigate']), service,
      jasmine.createSpyObj<ToastyService>('ToastyService', ['success', 'warning', 'error'])
    );
  });

  it('loads seller details and the existing toggle from organization metadata', () => {
    component.ngOnInit();
    expect(component.zatcaSeller).toEqual(seller);
    expect(component.zatcaSeller).not.toBe(seller);
    expect(component.zatcaEnabled).toBeTrue();
  });

  it('blocks saving when any enabled ZATCA seller field is blank or whitespace', () => {
    component.form = { ...organization };
    component.zatcaEnabled = true;
    for (const field of component.zatcaSellerFields) {
      for (const emptyValue of ['', '   ']) {
        component.zatcaSeller = { ...seller, [field.key]: emptyValue };
        component.onSubmit();
        expect(component.errors[field.key]).toBe(`${field.label} is required`);
        expect(component.isSaving).toBeFalse();
      }
    }
    expect(service.createOrganization).not.toHaveBeenCalled();
    expect(service.updateOrganization).not.toHaveBeenCalled();
    expect(service.updateZatcaConfig).not.toHaveBeenCalled();
  });

  it('does not require seller fields after ZATCA is disabled', () => {
    component.form = { ...organization };
    component.zatcaEnabled = true;
    expect(component.validate()).toBeFalse();
    component.zatcaEnabled = false;
    component.onSubmit();
    expect(component.errors).toEqual({});
    expect(service.createOrganization).toHaveBeenCalled();
  });

  it('blocks create and update with an empty Tax ID when ZATCA is enabled', () => {
    component.zatcaEnabled = true;
    component.zatcaSeller = { ...seller };
    for (const isEditMode of [false, true]) {
      component.isEditMode = isEditMode;
      for (const taxId of [null, '', '   ']) {
        component.form = { ...organization, tax_id: taxId };
        component.onSubmit();
        expect(component.errors.tax_id).toBe('Tax ID is required when ZATCA is enabled');
        expect(component.isSaving).toBeFalse();
      }
    }
    expect(service.createOrganization).not.toHaveBeenCalled();
    expect(service.updateOrganization).not.toHaveBeenCalled();
    expect(service.updateZatcaConfig).not.toHaveBeenCalled();
  });

  it('allows an empty Tax ID when ZATCA is disabled', () => {
    component.form = { ...organization, tax_id: null };
    component.zatcaEnabled = true;
    component.zatcaSeller = { ...seller };
    expect(component.validate()).toBeFalse();
    component.zatcaEnabled = false;
    expect(component.validate()).toBeTrue();
    expect(component.errors.tax_id).toBeUndefined();
  });

  it('retains metadata details when the separate configuration request fails', () => {
    spyOn(console, 'warn');
    service.getZatcaConfig.and.returnValue(throwError(() => new Error('Unavailable')));
    component.ngOnInit();
    expect(component.zatcaSeller).toEqual(seller);
    expect(component.zatcaEnabled).toBeTrue();
  });

  it('sends seller fields and enabled on create, preserving leading zeros', () => {
    component.form = { ...organization, metadata: undefined };
    component.zatcaSeller = { ...seller };
    component.zatcaEnabled = true;
    component.onSubmit();
    expect(service.createOrganization.calls.mostRecent().args[0].metadata).toEqual({
      zatca: { seller, enabled: true }
    });
    expect(service.updateZatcaConfig).toHaveBeenCalledWith(12, { enabled: true });
  });

  it('preserves unrelated metadata and waits for the organization update before syncing the toggle', () => {
    component.ngOnInit();
    component.zatcaSeller.city = 'Riyadh';
    component.zatcaEnabled = false;
    const pendingUpdate = new Subject<Organization>();
    service.updateOrganization.and.returnValue(pendingUpdate);
    component.onSubmit();
    expect(service.updateOrganization.calls.mostRecent().args[1].metadata).toEqual({
      other: 'preserved',
      zatca: { enabled: false, seller: { ...seller, city: 'Riyadh' }, environment: 'sandbox' }
    });
    expect(service.updateZatcaConfig).not.toHaveBeenCalled();
    pendingUpdate.next(organization);
    pendingUpdate.complete();
    expect(service.updateZatcaConfig).toHaveBeenCalledWith(12, { enabled: false });
    expect(organization.metadata.zatca.seller.city).toBe('Tabuk');
  });
});
