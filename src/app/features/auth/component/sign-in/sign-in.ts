import { Component } from '@angular/core';
import { Router } from '@angular/router';

@Component({
  selector: 'app-auth',
  templateUrl: './sign-in.html',
})
export class SignInComponent {
  constructor(private router: Router) {}
}
