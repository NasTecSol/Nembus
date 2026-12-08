import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { ToastyService } from '../../../../core/services/toasty.service';
import { CommonModule, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CountryService } from '../../../../core/services/country.service';
import { AddUser } from '../../../../../../wailsjs/go/controllers/Controller';

@Component({
    selector: 'app-sign-up',
    imports: [CommonModule, FormsModule],
    templateUrl: './sign-up.html',
})
export class SignUpComponent {
    public countries: any;
    public isSubmitting: boolean = false;
    public rawNumber: string = '';

    public user: any = {
        firstName: '',
        surname: '',
        email: '',
        phoneNumber: {
            countryCode: 'SA',
            number: '',
        },
        loginId: '',
        password: '',
        address: '',
        address2: '',
        city: '',
        state: '',
        zip: '',
        authorizationCardNumber: '',
        pinForPOS: '',
        cashDrawer: '',
        biometrics: [
            {
                data: '',
                header: null,
                version: null,
            },
        ],
        userType: null,
        accessLevel: null,
        accessPermission: null,
        shiftInfo: null,
        employmentInfo: null,
    };

    constructor(
        private location: Location,
        private router: Router,
        private toasty: ToastyService,
        private countryService: CountryService
    ) {}

    ngOnInit() {
        this.countries = this.countryService.getCountry();
    }

    updateFullNumber() {
        const selectedCountry = this.countries.find(
            (c: any) => c.code === this.user.phoneNumber.countryCode
        );

        if (selectedCountry) {
            this.user.phoneNumber.number = `${selectedCountry.dial_code}${this.rawNumber}`;
        }
    }

    async submit(frm: any) {
        if (!frm || frm.invalid) {
            this.toasty.error('Invalid form. Please check your input.');
            return;
        }

        try {
            // Disable submit button (prevent double submission)
            this.isSubmitting = true;

            // Deep clone to avoid mutations
            const payload = { ...this.user };

            // Basic sanitization (trim strings, remove empty keys)
            Object.keys(payload).forEach((key) => {
                if (typeof payload[key] === 'string') {
                    payload[key] = payload[key].trim();
                }
                if (payload[key] === '' || payload[key] == null) {
                    delete payload[key];
                }
            });
            console.log(payload);

            // Call backend service
            const res = await AddUser(payload);

            // Since response has no response object right now,
            // we’ll use any property of res to confirm DB insertion
            if (res && res.data.firstName) {
                this.toasty.success('User created successfully');
                frm.reset(); // clear form after success
                this.router.navigate(['auth/login']);
            } else {
                this.toasty.error('Failed to create user');
            }
        } catch (err: any) {
            // Catch network/server errors
            console.error('Submit error:', err);
            this.toasty.error('Something went wrong. Please try again later.');
        } finally {
            // Re-enable submit button
            this.isSubmitting = false;
        }
    }

    goBack() {
        this.location.back();
    }
}
