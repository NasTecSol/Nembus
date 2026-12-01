import { bootstrapApplication } from '@angular/platform-browser';
import { cloudAppConfig } from './app/app.config.cloud';
import { AppComponent } from './app/app.component';

const root = document.documentElement;
root.classList.remove('pos-theme', 'bofc-theme');
root.classList.add('bofc-theme');
const shellLayout = localStorage.getItem('bofc-shell-layout');
const modern = shellLayout === 'modern';
root.classList.add(modern ? 'bofc-layout-modern' : 'bofc-layout-legacy');
root.setAttribute('data-app-mode', 'bofc');

bootstrapApplication(AppComponent, cloudAppConfig)
  .catch((err) => console.error(err));
