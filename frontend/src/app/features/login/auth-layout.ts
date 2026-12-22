import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

/**
 * The frame shared by the sign-in, forgot-password and reset-password pages: a brand panel on
 * wide screens and a card that holds the page's form.
 */
@Component({
  selector: 'app-auth-layout',
  imports: [TranslatePipe, RouterLink],
  templateUrl: './auth-layout.html',
  styleUrl: './auth-layout.scss',
})
export class AuthLayout {}
