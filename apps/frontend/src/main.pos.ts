import { bootstrapApplication } from '@angular/platform-browser';
import { posAppConfig } from './app/app.config.pos';
import { PosAppComponent } from './app/shells/pos/pos-app.component';

const root = document.documentElement;
root.classList.remove('pos-theme', 'bofc-theme');
root.classList.add('pos-theme');
root.setAttribute('data-app-mode', 'pos');

bootstrapApplication(PosAppComponent, posAppConfig)
  .catch((err) => console.error(err));
