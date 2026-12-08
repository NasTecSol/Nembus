import { NgModule } from '@angular/core';
import { RouterModule } from '@angular/router';
import { NOTIFICATIONS_ROUTES } from './notifications.routes';

@NgModule({
  imports: [
    RouterModule.forChild(NOTIFICATIONS_ROUTES),
  ],
})
export class NotificationsModule {}

