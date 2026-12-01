import { bootstrapApplication } from '@angular/platform-browser';
import { posAppConfig } from './app/app.config.pos';
import { AppComponent } from './app/app.component';

const root = document.documentElement;
root.classList.remove('pos-theme', 'bofc-theme');
root.classList.add('pos-theme');
root.setAttribute('data-app-mode', 'pos');

bootstrapApplication(AppComponent, posAppConfig)
  .catch((err) => console.error(err));
