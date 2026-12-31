import { Routes } from '@angular/router';
import { NotificationChannelComponent } from './components/notification-channels/notification-channel.component';
import { NotificationRuleComponent } from './components/notification-rules/notification-rule.component';

export const NOTIFICATIONS_ROUTES: Routes = [
  {
    path: '',
    redirectTo: 'channel',
    pathMatch: 'full',
  },
  {
    path: 'channels',
    component: NotificationChannelComponent,
  },
  {
    path: 'rules',
    component: NotificationRuleComponent,
  },
  {
    path: 'inbox',
    loadComponent: () =>
      import('./components/notification-inbox/notification-inbox.component').then(
        (m) => m.NotificationInboxComponent
      ),
  },
  {
    path: 'alerts',
    redirectTo: 'inbox',
    pathMatch: 'full',
  },
];
