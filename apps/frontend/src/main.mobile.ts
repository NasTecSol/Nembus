import { bootstrapApplication } from '@angular/platform-browser';
import { mobileAppConfig } from './app/app.config.mobile';
import { MobileAppComponent } from './app/shells/mobile/mobile-app.component';

const root = document.documentElement;
root.classList.remove('pos-theme', 'bofc-theme');
root.classList.add('pos-theme');
root.setAttribute('data-app-mode', 'mobile');

bootstrapApplication(MobileAppComponent, mobileAppConfig).catch((err) =>
  console.error(err)
);
