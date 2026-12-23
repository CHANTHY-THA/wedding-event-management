import { Routes } from '@angular/router';
import { authGuard, roleGuard, signedOutGuard } from './core/auth.guard';
import { unsavedChangesGuard } from './core/unsaved-changes';

export const routes: Routes = [
  {
    path: 'events/create',
    title: 'Create an event · E-Planner',
    canActivate: [authGuard],
    canActivateChild: [roleGuard],
    children: [
      {
        path: '',
        title: 'Create an event · E-Planner',
        data: { page: 'events' },
        loadComponent: () =>
          import('./features/events/event-create-page').then((m) => m.EventCreatePage),
      },
    ],
  },
  {
    path: 'events',
    title: 'Your events · E-Planner',
    canActivate: [authGuard],
    canActivateChild: [roleGuard],
    children: [
      {
        path: '',
        title: 'Your events · E-Planner',
        data: { page: 'events' },
        loadComponent: () =>
          import('./features/events/events-page').then((m) => m.EventsPage),
      },
    ],
  },
  {
    path: 'event/:eventId',
    title: 'Wedding dashboard · E-Planner',
    canActivate: [authGuard],
    canActivateChild: [roleGuard],
    children: [
      {
        path: '',
        title: 'Wedding dashboard · E-Planner',
        data: { page: 'dashboard' },
        loadComponent: () =>
          import('./features/events/event-dashboard-page').then((m) => m.EventDashboardPage),
      },
      {
        path: 'guests',
        title: 'Guest management · E-Planner',
        data: { page: 'guests' },
        loadComponent: () =>
          import('./features/events/event-dashboard-page').then((m) => m.EventDashboardPage),
      },
      {
        path: 'budget',
        title: 'Budget · E-Planner',
        data: { page: 'budget' },
        loadComponent: () =>
          import('./features/events/event-dashboard-page').then((m) => m.EventDashboardPage),
      },
      {
        path: 'gifts',
        title: 'Wedding gifts · E-Planner',
        data: { page: 'gifts' },
        loadComponent: () =>
          import('./features/events/event-dashboard-page').then((m) => m.EventDashboardPage),
      },
      {
        path: 'templates/add',
        title: 'Add invitation template · E-Planner',
        data: { page: 'addTemplate' },
        loadComponent: () =>
          import('./features/events/event-dashboard-page').then((m) => m.EventDashboardPage),
      },
      {
        path: 'templates',
        title: 'Edit invitation template · E-Planner',
        data: { page: 'templates' },
        canDeactivate: [unsavedChangesGuard],
        loadComponent: () =>
          import('./features/events/event-dashboard-page').then((m) => m.EventDashboardPage),
      },
    ],
  },
  {
    path: 'invite/:token',
    title: 'You are invited',
    loadComponent: () =>
      import('./features/guest-invitation/guest-invitation-page').then(
        (m) => m.GuestInvitationPage,
      ),
  },
  {
    path: 'share/:code',
    title: 'Share your photos',
    loadComponent: () =>
      import('./features/photo-share/photo-share-page').then((m) => m.PhotoSharePage),
  },
  {
    path: 'login',
    title: 'Sign in · Vows',
    canActivate: [signedOutGuard],
    loadComponent: () => import('./features/login/login-page').then((m) => m.LoginPage),
  },
  {
    path: 'forgot-password',
    title: 'Forgot password · Vows',
    canActivate: [signedOutGuard],
    loadComponent: () =>
      import('./features/login/forgot-password-page').then((m) => m.ForgotPasswordPage),
  },
  {
    // No guard: the link must work even in a browser that is still signed in.
    path: 'reset-password',
    title: 'Choose a new password · Vows',
    loadComponent: () =>
      import('./features/login/reset-password-page').then((m) => m.ResetPasswordPage),
  },
  {
    path: '',
    loadComponent: () =>
      import('./layout/dashboard-layout/dashboard-layout').then((m) => m.DashboardLayout),
    canActivate: [authGuard],
    canActivateChild: [roleGuard],
    children: [
      {
        path: 'dashboard',
        title: 'Dashboard · Vows',
        data: { page: 'dashboard' },
        // The same event dashboard as the top-tabs layout's /event/:id.
        loadComponent: () =>
          import('./features/events/sidebar-dashboard-page').then((m) => m.SidebarDashboardPage),
      },
      {
        path: 'schedule',
        title: 'Event schedule · Vows',
        data: { page: 'schedule' },
        loadComponent: () =>
          import('./features/schedule/schedule-page').then((m) => m.SchedulePage),
      },
      {
        path: 'guests',
        title: 'Guest management · Vows',
        data: { page: 'guests' },
        loadComponent: () => import('./features/guests/guests-page').then((m) => m.GuestsPage),
      },
      {
        path: 'invitations',
        title: 'Invitations & RSVP · Vows',
        data: { page: 'invitations' },
        canDeactivate: [unsavedChangesGuard],
        loadComponent: () =>
          import('./features/invitations/invitations-page').then((m) => m.InvitationsPage),
      },
      {
        path: 'templates',
        title: 'Edit invitation template · Vows',
        data: { page: 'templates' },
        canDeactivate: [unsavedChangesGuard],
        loadComponent: () =>
          import('./features/templates/templates-page').then((m) => m.TemplatesPage),
      },
      {
        path: 'seating',
        title: 'Seating chart · Vows',
        data: { page: 'seating' },
        loadComponent: () => import('./features/seating/seating-page').then((m) => m.SeatingPage),
      },
      {
        path: 'gallery',
        title: 'Guest photo gallery · Vows',
        data: { page: 'gallery' },
        loadComponent: () => import('./features/gallery/gallery-page').then((m) => m.GalleryPage),
      },
      {
        path: 'check-in',
        title: 'Check-in · Vows',
        data: { page: 'checkIn' },
        loadComponent: () => import('./features/check-in/check-in-page').then((m) => m.CheckInPage),
      },
      {
        path: 'gifts',
        title: 'Gifts & envelopes · Vows',
        data: { page: 'gifts' },
        loadComponent: () => import('./features/gifts/gifts-page').then((m) => m.GiftsPage),
      },
      {
        path: 'budget',
        title: 'Budget · Vows',
        data: { page: 'budget' },
        loadComponent: () => import('./features/budget/budget-page').then((m) => m.BudgetPage),
      },
      {
        path: 'vendors',
        title: 'Vendors · Vows',
        data: { page: 'vendors' },
        loadComponent: () => import('./features/vendors/vendors-page').then((m) => m.VendorsPage),
      },
      {
        path: 'tasks',
        title: 'Planning checklist · Vows',
        data: { page: 'tasks' },
        loadComponent: () => import('./features/tasks/tasks-page').then((m) => m.TasksPage),
      },
    ],
  },
  { path: '', pathMatch: 'full', redirectTo: 'events' },
  { path: '**', redirectTo: 'events' },
];
