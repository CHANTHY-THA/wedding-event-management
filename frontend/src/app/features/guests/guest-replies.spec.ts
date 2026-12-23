import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from '../../app';
import { routes } from '../../app.routes';
import { AuthService } from '../../core/auth.service';
import { WeddingDataService } from '../../core/wedding-data.service';
import { whatsAppNumber } from '../../shared/utils/invitation-reminders';
import { fakeApiInterceptor } from '../../../testing/fake-api';

describe('Guests & RSVP page', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes), provideHttpClient(withInterceptors([fakeApiInterceptor]))],
    }).compileComponents();
  });

  afterEach(() => TestBed.inject(AuthService).logout());

  async function openPage(url = '/guests?tab=replies') {
    await TestBed.inject(AuthService).login('admin@vows.local', 'vows-admin');
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      for (let round = 0; round < 4; round++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        await fixture.whenStable();
        fixture.detectChanges();
      }
    };
    await settle();
    const active = () =>
      TestBed.inject(WeddingDataService)
        .guests()
        .filter((guest) => !guest.disabledAt);
    return { root, router, settle, data: TestBed.inject(WeddingDataService), active };
  }

  const rows = (root: HTMLElement) => [
    ...root.querySelectorAll<HTMLTableRowElement>('.invitations-table tbody tr'),
  ];
  const tab = (root: HTMLElement, name: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('.guests-tab')].find((button) =>
      button.textContent?.includes(name),
    )!;

  it('switches between the guest list and the replies, keeping the tab in the address', async () => {
    const { root, router, settle } = await openPage('/guests');
    expect(tab(root, 'Guest list').getAttribute('aria-selected')).toBe('true');
    expect(root.querySelector('.guest-table-panel')).toBeTruthy();
    expect(root.querySelector('app-guest-replies')).toBeNull();

    tab(root, 'Replies & reminders').click();
    await settle();
    expect(router.url).toBe('/guests?tab=replies');
    expect(root.querySelector('app-guest-replies')).toBeTruthy();
    expect(root.querySelector('.guest-table-panel')).toBeNull();
    // The CSV buttons belong to the guest list.
    expect(root.querySelector('.csv-actions')).toBeNull();

    tab(root, 'Guest list').click();
    await settle();
    expect(router.url).toBe('/guests');
    expect(root.querySelector('.guest-table-panel')).toBeTruthy();
  });

  it('sends old Invitations links to the replies tab', async () => {
    const { root, router } = await openPage('/invitations');
    expect(router.url).toBe('/guests?tab=replies');
    expect(root.querySelector('app-guest-replies')).toBeTruthy();
    expect(root.textContent).not.toContain('Invitations & RSVP');
  });

  it('lists the newest replies with their wishes', async () => {
    const { root, data } = await openPage();
    const replies = data.latestReplies().filter((guest) => !guest.disabledAt);
    expect(replies.length).toBeGreaterThan(0);

    const items = [...root.querySelectorAll('.reply-item')];
    expect(items.length).toBe(Math.min(replies.length, 6));
    expect(items[0].querySelector('strong')?.textContent).toBe(replies[0].name);
    const withWish = replies.slice(0, 6).find((guest) => guest.wish);
    if (withWish) {
      expect(root.querySelector('.reply-wish')?.textContent).toContain(withWish.wish!.slice(0, 20));
    }
  });

  it('starts on the guests awaiting a reply, and filters by reply and by search', async () => {
    const { root, settle, active } = await openPage();
    const pending = active().filter((guest) => guest.rsvp === 'Pending');
    expect(rows(root).length).toBe(pending.length);
    rows(root).forEach((row) => expect(row.querySelector('.rsvp-badge')?.textContent).toContain('Pending'));

    const allButton = [...root.querySelectorAll<HTMLButtonElement>('.invite-filter')].find((button) =>
      button.textContent?.includes('All'),
    )!;
    allButton.click();
    await settle();
    expect(rows(root).length).toBe(active().length);

    const search = root.querySelector<HTMLInputElement>('.invite-search input')!;
    search.value = active()[0].name.slice(0, 5).toUpperCase();
    search.dispatchEvent(new Event('input'));
    await settle();
    expect(rows(root).map((row) => row.querySelector('strong')?.textContent)).toContain(active()[0].name);

    search.value = 'nobody-has-this-name';
    search.dispatchEvent(new Event('input'));
    await settle();
    expect(rows(root)).toHaveLength(0);
    expect(root.textContent).toContain('No guests match these filters.');
  });

  it('only offers reminders the guest can receive, in their language', async () => {
    const { root, settle, data } = await openPage();
    [...root.querySelectorAll<HTMLButtonElement>('.invite-filter')]
      .find((button) => button.textContent?.includes('All'))!
      .click();
    await settle();
    for (const row of rows(root)) {
      const name = row.querySelector('strong')!.textContent!;
      const guest = data.guests().find((item) => item.name === name)!;
      const links = [...row.querySelectorAll<HTMLAnchorElement>('.reminder-actions a')];
      const channels = links.map((link) => link.className);
      expect(channels.includes('reminder-email')).toBe(!!guest.email);
      expect(channels.includes('reminder-sms')).toBe(!!guest.phone);

      const whatsApp = links.find((link) => link.className === 'reminder-whatsapp')!.href;
      expect(whatsApp.startsWith(`https://wa.me/${whatsAppNumber(guest.phone)}?text=`)).toBe(true);
      const text = decodeURIComponent(whatsApp.split('text=')[1]);
      expect(text).toContain(`/invite/${guest.invitationToken}`);
      if (guest.language === 'km') {
        expect(text).toContain('សូមគោរព');
      } else {
        expect(text.startsWith('Dear ')).toBe(true);
      }
    }
  });

  it('shows the attending headcount and the declined parties', async () => {
    const { root, data, active } = await openPage();
    const cards = [...root.querySelectorAll('app-guest-replies .stat-card')];
    const declined = active().filter((guest) => guest.rsvp === 'Declined');
    expect(cards[1].querySelector('.stat-value')?.textContent?.trim()).toBe(String(data.confirmedCount()));
    expect(cards[3].querySelector('.stat-label')?.textContent).toContain('Declined');
    expect(cards[3].querySelector('.stat-value')?.textContent?.trim()).toBe(String(declined.length));
  });

  it("sends the invitation from a guest's Invite dialog", async () => {
    const { root, settle, active } = await openPage('/guests');
    const guest = active().find((item) => item.phone) ?? active()[0];
    const row = [...root.querySelectorAll('tr')].find((item) => item.textContent?.includes(guest.name))!;
    row.querySelector<HTMLButtonElement>('.guest-invite-button')!.click();
    await settle();

    const links = [...root.querySelectorAll<HTMLAnchorElement>('.invite-send-link')];
    expect(links.map((link) => link.textContent?.trim())).toContain('WhatsApp');
    expect(links.some((link) => link.textContent?.trim() === 'SMS')).toBe(!!guest.phone);
    const whatsApp = links.find((link) => link.textContent?.trim() === 'WhatsApp')!.href;
    expect(decodeURIComponent(whatsApp)).toContain(`/invite/${guest.invitationToken}`);
  });
});

describe('whatsAppNumber', () => {
  it('turns phone numbers into the form wa.me needs', () => {
    expect(whatsAppNumber('+855 12 345 678')).toBe('85512345678');
    expect(whatsAppNumber('012 345 678')).toBe('85512345678');
    expect(whatsAppNumber('00855 12 345 678')).toBe('85512345678');
    expect(whatsAppNumber('85512345678')).toBe('85512345678');
    expect(whatsAppNumber('')).toBe('');
    expect(whatsAppNumber('123')).toBe('');
  });
});
