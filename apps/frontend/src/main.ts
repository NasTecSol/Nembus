import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { AppComponent } from './app/app.component';
import { environment } from './environments/environment';
import { isPosMode } from './environments/environment.model';

const isPos = isPosMode(environment);
const root = document.documentElement;
root.classList.remove('pos-theme', 'bofc-theme');
root.classList.add(isPos ? 'pos-theme' : 'bofc-theme');
if (!isPos) {
  const shellLayout = localStorage.getItem('bofc-shell-layout');
  const modern = shellLayout === 'modern';
  root.classList.add(modern ? 'bofc-layout-modern' : 'bofc-layout-legacy');
}
root.setAttribute('data-app-mode', isPos ? 'pos' : 'bofc');

bootstrapApplication(AppComponent, appConfig)
  .catch((err) => console.error(err));
