import { Routes } from '@angular/router';
import { SignInComponent } from './components/sign-in/sign-in';
import { AuthRedirectGuard } from './guards/auth-redirect.guard';

/** BOFC auth routes avoid loading the POS and mobile sign-in/setup modules. */
export const CLOUD_AUTH_ROUTES: Routes = [
  {
    path: 'login',
    component: SignInComponent,
    canActivate: [AuthRedirectGuard],
  },
  { path: '', pathMatch: 'full', redirectTo: 'login' },
  { path: '**', redirectTo: 'login' },
];
