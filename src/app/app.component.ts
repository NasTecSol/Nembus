// app.component.ts
import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterOutlet, Router } from '@angular/router';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent implements OnInit {
  constructor(private router: Router) { }

  async ngOnInit() {
    console.log('AppComponent initialized');

    try {
      // @ts-ignore
      if (window.go && window.go.main && window.go.main.App) {
        // Running inside Wails desktop app — check if already configured
        // @ts-ignore
        const isSetup = await window.go.main.App.IsAppSetup();
        console.log('Is app setup?', isSetup);

        if (isSetup) {
          console.log('Navigating to login...');
          await this.router.navigate(['/auth/login']);
        } else {
          console.log('Navigating to setup...');
          await this.router.navigate(['/auth/setup']);
        }
      }
      // Running in browser — do nothing here.
      // Angular router + AuthGuard handle all navigation automatically.
    } catch (err) {
      console.error('Error checking setup status:', err);
      // Do NOT redirect to auth/setup on error in browser mode.
    }
  }
}
