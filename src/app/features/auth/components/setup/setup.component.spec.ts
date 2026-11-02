import { fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { SetupComponent } from './setup.component';

describe('Setup ZATCA organization policy and device checks', () => {
    let component: SetupComponent;
    let service: { getSetupStatus: jasmine.Spy; onboard: jasmine.Spy };

    beforeEach(() => {
        service = { getSetupStatus: jasmine.createSpy(), onboard: jasmine.createSpy() };
        component = new SetupComponent({} as any, {} as any, {} as any, {} as any,
            {} as any, {} as any, service as any, {} as any, {} as any, {} as any);
    });

    afterEach(() => component.ngOnDestroy());

    it('defaults to organization enablement, allows opting out, and blocks a disabled organization', fakeAsync(() => {
        service.getSetupStatus.and.returnValue(Promise.resolve({ enabled: true }));
        component.selectOrganization({ id: 1 });
        flushMicrotasks();
        expect(component.enableZatca).toBeTrue();
        component.onZatcaToggle(false);
        expect(component.enableZatca).toBeFalse();

        service.getSetupStatus.and.returnValue(Promise.resolve({ enabled: false }));
        component.selectOrganization({ id: 2 });
        flushMicrotasks();
        component.onZatcaToggle(true);
        expect(component.enableZatca).toBeFalse();
        void component.onboardZatca();
        flushMicrotasks();
        expect(service.onboard).not.toHaveBeenCalled();
    }));

    it('keeps onboarding disabled when the organization setting cannot be verified', fakeAsync(() => {
        service.getSetupStatus.and.returnValue(Promise.reject(new Error('offline')));
        component.selectOrganization({ id: 1 });
        flushMicrotasks();
        expect(component.enableZatca).toBeFalse();
        expect(component.zatcaPolicyMessage).toContain('Could not check');
    }));

    function prepareDevice() {
        component.selectedOrganization = { id: 1 };
        component.selectedStore = { id: 2 };
        component.selectedTerminal = { id: 8 };
        component.enableZatca = component.organizationZatcaAllowed = true;
        component.zatcaSerial = 'POS-08';
    }

    it('recognizes a ready registration without submitting another onboarding request', fakeAsync(() => {
        prepareDevice();
        service.getSetupStatus.and.returnValue(Promise.resolve({ enabled: true, device_id: 3,
            env: 'simulation', reporting_ready: true, is_active: true, store_id: 2, pos_terminal_id: 8 }));
        component.scheduleZatcaDeviceCheck();
        tick(500);
        flushMicrotasks();
        expect(service.getSetupStatus).toHaveBeenCalledWith(1, 'POS-08');
        expect(component.zatcaStatus).toBe('success');
        expect(component.zatcaMessage).toContain('already registered');
        expect(component.zatcaResult.id).toBe(3);
        void component.onboardZatca();
        flushMicrotasks();
        expect(service.onboard).not.toHaveBeenCalled();
    }));

    it('distinguishes a missing device from a failed status request', fakeAsync(() => {
        prepareDevice();
        service.getSetupStatus.and.returnValue(Promise.reject({ status: 404, error: { message: 'device not found' } }));
        void component.checkZatcaDevice();
        flushMicrotasks();
        expect(component.zatcaDeviceCheckFailed).toBeFalse();
        expect(component.zatcaDeviceMessage).toContain('not registered');

        service.getSetupStatus.and.returnValue(Promise.reject({ status: 401 }));
        void component.checkZatcaDevice();
        flushMicrotasks();
        expect(component.zatcaDeviceCheckFailed).toBeTrue();
    }));

    it('ignores a late response after the user changes the serial', fakeAsync(() => {
        prepareDevice();
        let resolve: (value: any) => void = () => {};
        service.getSetupStatus.and.returnValue(new Promise(r => resolve = r));
        void component.checkZatcaDevice();
        component.zatcaSerial = '';
        component.scheduleZatcaDeviceCheck();
        resolve({ enabled: true, device_id: 3, env: 'simulation', reporting_ready: true, is_active: true });
        flushMicrotasks();
        expect(component.zatcaStatus).toBe('idle');
        expect(component.zatcaResult).toBeNull();
    }));

    it('offers resume for incomplete registration and blocks a different terminal', fakeAsync(() => {
        prepareDevice();
        service.getSetupStatus.and.returnValue(Promise.resolve({ enabled: true, device_id: 3,
            env: 'simulation', reporting_ready: false, is_active: true, pos_terminal_id: 8 }));
        void component.checkZatcaDevice();
        flushMicrotasks();
        expect(component.zatcaStatus).toBe('pending');
        expect(component.zatcaResult).toBeNull();

        service.getSetupStatus.and.returnValue(Promise.resolve({ enabled: true, device_id: 3,
            env: 'simulation', reporting_ready: true, is_active: true, pos_terminal_id: 99 }));
        component.scheduleZatcaDeviceCheck();
        tick(500);
        flushMicrotasks();
        expect(component.zatcaDeviceCheckFailed).toBeTrue();
        expect(component.zatcaResult).toBeNull();
    }));
});
