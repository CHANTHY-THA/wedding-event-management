import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { AuthService } from './core/auth.service';
import { LocaleService } from './core/locale.service';
import { WeddingDataService } from './core/wedding-data.service';
import type { PublicInvitation } from './core/wedding.models';
import { FakeApi, fakeApiInterceptor } from '../testing/fake-api';
import { firstValueFrom } from 'rxjs';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes), provideHttpClient(withInterceptors([fakeApiInterceptor]))],
    }).compileComponents();
    await TestBed.inject(AuthService).login('admin@vows.local', 'vows-admin');
  });

  afterEach(() => {
    TestBed.inject(AuthService).logout();
    // Language and currency are remembered in storage; start every test in English and USD.
    localStorage.removeItem('vows.locale');
  });

  async function render(url: string) {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const dispatch = (element: Element, type: string) =>
      element.dispatchEvent(new root.ownerDocument.defaultView!.Event(type, { bubbles: true }));
    return { fixture, router, root, settle, dispatch };
  }

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  const statValue = (root: HTMLElement, index: number) =>
    root.querySelector(`.stat-card:nth-child(${index}) .stat-value`)?.textContent?.trim();

  it('should create, archive, and restore an independent wedding event', async () => {
    const wedding = TestBed.inject(WeddingDataService);
    const originalGuests = wedding.guests().length;
    const { root, router, settle, dispatch } = await render('/events');
    expect(root.querySelector('h1')?.textContent).toContain('Your events');
    expect(root.querySelectorAll('.event-card')).toHaveLength(1);

    (root.querySelector('.events-heading .create-event-button') as HTMLButtonElement).click();
    await settle();
    expect(router.url).toBe('/events/create');
    const fields = root.querySelectorAll('.create-form-grid input');
    const values = [
      'Alex & Jamie',
      'Alex',
      'Jamie',
      '2027-06-12',
      '15:00',
      'Garden Hall',
      'Phnom Penh',
    ];
    fields.forEach((field, index) => {
      (field as HTMLInputElement).value = values[index];
      dispatch(field, 'input');
    });
    root.querySelector<HTMLButtonElement>('.agenda-add-day')!.click();
    await settle();
    const agendaName = root.querySelector<HTMLInputElement>(
      '.agenda-program-row input[type="text"]',
    )!;
    agendaName.value = 'Welcome guests';
    dispatch(agendaName, 'input');
    const agendaTime = root.querySelector<HTMLInputElement>(
      '.agenda-program-row input[type="time"]',
    )!;
    agendaTime.value = '15:30';
    dispatch(agendaTime, 'input');
    await settle();
    (root.querySelector('.submit-event-button') as HTMLButtonElement).click();
    await settle();

    expect(router.url).toMatch(/^\/event\//);
    expect(root.querySelector('h1')?.textContent).toContain('Alex & Jamie');
    expect(wedding.details.partnerOne).toBe('Alex');
    expect(wedding.activeEvent()?.programAgenda).toEqual([
      { date: '2027-06-12', programs: [{ name: 'Welcome guests', time: '15:30' }] },
    ]);
    expect(wedding.guests()).toHaveLength(0);
    expect(wedding.schedule()).toHaveLength(0);

    await router.navigateByUrl('/events');
    await settle();
    expect(root.querySelectorAll('.event-card')).toHaveLength(2);
    (root.querySelector('.event-card-link') as HTMLAnchorElement).click();
    await settle();
    expect(router.url).toBe(`/event/${wedding.activeEventId()}`);
    expect(root.querySelector('h1')?.textContent).toBe('Simeng & Chanthy');
    await router.navigateByUrl('/events');
    await settle();
    (root.querySelectorAll('.event-menu-button')[1] as HTMLButtonElement).click();
    await settle();
    (root.querySelector('[data-action="archive"]') as HTMLButtonElement).click();
    await settle();

    expect(wedding.details.partnerOne).toBe('Simeng');
    expect(wedding.guests()).toHaveLength(originalGuests);
    expect(root.querySelectorAll('.event-card')).toHaveLength(1);

    (root.querySelector('.archive-filter-button') as HTMLButtonElement).click();
    await settle();
    expect(root.querySelector('.event-card h2')?.textContent).toContain('Alex & Jamie');
    (root.querySelector('.event-card .manage-event-button') as HTMLButtonElement).click();
    await settle();
    expect(root.querySelectorAll('.event-card')).toHaveLength(2);
  });

  it('should open the account menu and sign out from the events header', async () => {
    const { root, router, settle } = await render('/events');
    root.querySelector<HTMLButtonElement>('.profile-avatar')!.click();
    await settle();

    expect(root.querySelector('.account-menu-identity strong')?.textContent).toContain(
      'Simeng & Chanthy',
    );
    expect(root.querySelector('.account-menu-language')).toBeTruthy();
    expect(root.querySelector('.account-menu-logout')?.textContent).toContain('Logout');

    root.querySelector<HTMLButtonElement>('.account-menu-logout')!.click();
    await settle();
    expect(router.url).toBe('/login');
    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(false);
  });

  it('should show the shared account menu in the event dashboard header', async () => {
    const eventId = TestBed.inject(WeddingDataService).activeEventId();
    const { root, settle } = await render(`/event/${eventId}`);
    const avatar = root.querySelector<HTMLButtonElement>('.profile-avatar');

    expect(avatar?.textContent?.trim()).toBe('SC');
    avatar!.click();
    await settle();

    expect(root.querySelector('.account-menu-identity strong')?.textContent).toContain(
      'Simeng & Chanthy',
    );
    expect(root.querySelector('.account-menu-language')).toBeTruthy();
    expect(root.querySelector('.account-menu-currency')).toBeTruthy();

    const khrButton = root.querySelector<HTMLButtonElement>(
      '.currency-menu-options button[aria-label="KHR"]',
    )!;
    khrButton.click();
    await settle();
    expect(TestBed.inject(LocaleService).currency()).toBe('KHR');
    expect(khrButton.getAttribute('aria-pressed')).toBe('true');
  });

  it('shows chart details on focus and formats tooltip amounts in the selected currency', async () => {
    TestBed.inject(LocaleService).currency.set('USD');
    const eventId = TestBed.inject(WeddingDataService).activeEventId();
    const { root, settle } = await render(`/event/${eventId}`);
    const firstBar = root.querySelector<HTMLElement>('.bar-column');

    expect(firstBar?.getAttribute('role')).toBe('img');
    expect(firstBar?.getAttribute('tabindex')).toBe('0');
    expect(firstBar?.getAttribute('data-tooltip')).toContain('$');
    expect(root.querySelector('.guest-pie')?.getAttribute('data-tooltip')).toContain('Confirmed');

    TestBed.inject(LocaleService).currency.set('KHR');
    await settle();
    expect(firstBar?.getAttribute('data-tooltip')).toContain('៛');
  });

  it('should keep event sections inside the selected event dashboard', async () => {
    const eventId = TestBed.inject(WeddingDataService).activeEventId();
    const { root, router, settle } = await render(`/event/${eventId}`);
    const guestsTab = [...root.querySelectorAll<HTMLAnchorElement>('.dashboard-tab')].find((tab) =>
      tab.textContent?.includes('Guests'),
    )!;

    guestsTab.click();
    await settle();

    expect(router.url).toBe(`/event/${eventId}/guests`);
    expect(root.querySelector('.dashboard-topbar')).toBeTruthy();
    expect(root.querySelector('.dashboard-topbar .dashboard-tabs')).toBeTruthy();
    expect(root.querySelector('.dashboard-main .dashboard-tabs')).toBeNull();
    expect(
      [...root.querySelectorAll('.dashboard-tab')].find((tab) =>
        tab.textContent?.includes('Guests'),
      )?.classList,
    ).toContain('active');
    expect(root.querySelector('.guests-page h1')?.textContent).toContain('Guests & RSVP');
    expect(root.querySelector('.summary-grid')).toBeNull();
    expect(root.querySelector('.sidebar')).toBeNull();

    const sections = [
      { label: 'Expenses', path: 'budget', heading: 'Wedding budget' },
      { label: 'Wedding Gift', path: 'gifts', heading: 'Wedding Gifts' },
      { label: 'Template', path: 'templates', heading: 'Edit invitation template' },
      { label: 'Add Template', path: 'templates/add', heading: 'Invitation templates' },
    ];
    for (const section of sections) {
      const tab = [...root.querySelectorAll<HTMLAnchorElement>('.dashboard-tab')].find((item) =>
        item.textContent?.includes(section.label),
      )!;
      tab.click();
      await settle();

      expect(router.url).toBe(`/event/${eventId}/${section.path}`);
      expect(root.querySelector('.dashboard-topbar')).toBeTruthy();
      expect(root.querySelector('.dashboard-tabs')).toBeTruthy();
      expect(root.querySelector('.sidebar')).toBeNull();
      expect(root.textContent).toContain(section.heading);
    }
  });

  it('should manage event actions from the three-dot menu', async () => {
    const wedding = TestBed.inject(WeddingDataService);
    const event = await wedding.createEvent({
      name: 'Taylor & Morgan',
      type: 'Wedding',
      partnerOne: 'Taylor',
      partnerTwo: 'Morgan',
      date: '2027-08-14',
      time: '16:00',
      venue: 'Rose Garden',
      city: 'Phnom Penh',
      venueAddress: '',
      mapUrl: '',
      coverPhotoUrl: '',
      programAgenda: [],
    });
    const { root, router, settle, dispatch } = await render('/events');
    const eventCard = () =>
      [...root.querySelectorAll<HTMLElement>('.event-card')].find((card) =>
        card.textContent?.includes(event.name),
      )!;

    eventCard().querySelector<HTMLButtonElement>('.event-menu-button')!.click();
    await settle();
    expect(
      [...root.querySelectorAll<HTMLButtonElement>('.event-menu-option')].map((button) =>
        button.textContent?.trim(),
      ),
    ).toEqual(['Edit', 'Add managers', 'Archive', 'Delete']);

    root.querySelector<HTMLButtonElement>('[data-action="managers"]')!.click();
    await settle();
    const managerInput = root.querySelector<HTMLInputElement>('.manager-form input')!;
    managerInput.value = 'planner@example.com';
    dispatch(managerInput, 'input');
    root.querySelector<HTMLButtonElement>('.dialog-primary-button')!.click();
    await settle();
    expect(wedding.events().find((entry) => entry.id === event.id)?.managers).toEqual([
      'planner@example.com',
    ]);

    eventCard().querySelector<HTMLButtonElement>('.event-menu-button')!.click();
    await settle();
    root.querySelector<HTMLButtonElement>('[data-action="edit"]')!.click();
    await settle();
    expect(router.url).toBe(`/events/create?edit=${event.id}`);
    const nameInput = root.querySelector<HTMLInputElement>('.create-form-grid input')!;
    nameInput.value = 'Taylor & Morgan Celebration';
    dispatch(nameInput, 'input');
    root.querySelector<HTMLButtonElement>('.submit-event-button')!.click();
    await settle();
    expect(wedding.events().find((entry) => entry.id === event.id)?.name).toBe(
      'Taylor & Morgan Celebration',
    );

    eventCard().querySelector<HTMLButtonElement>('.event-menu-button')!.click();
    await settle();
    root.querySelector<HTMLButtonElement>('[data-action="delete"]')!.click();
    await settle();
    root.querySelector<HTMLButtonElement>('.dialog-danger-button')!.click();
    await settle();
    expect(wedding.events().some((entry) => entry.id === event.id)).toBe(false);
  });

  it('should render the dashboard from live data', async () => {
    const { root } = await render('/dashboard');
    expect(root.querySelector('h1')?.textContent).toContain('Simeng & Chanthy');
    expect(TestBed.inject(Title).getTitle()).toBe('Dashboard · Vows');
    expect(statValue(root, 1)).toBe('17');
    expect(statValue(root, 2)).toBe('10');
    expect(statValue(root, 3)).toBe('5');
    expect(statValue(root, 4)).toBe('2');
    expect(root.querySelector('#budget .budget-total')?.textContent).toContain('$18,400');
    expect(root.querySelector('.reply-row strong')?.textContent).toContain('Emma & James');
  });

  it('should tick off a task', async () => {
    const { root, settle, dispatch } = await render('/tasks');
    const row = () =>
      [...root.querySelectorAll('.checklist-row')].find((entry) =>
        entry.textContent?.includes(title),
      )!;
    const open = root.querySelector('.checklist-row:not(.done)')!;
    const title = open.querySelector('.checklist-main strong')!.textContent!.trim();
    const checkbox = open.querySelector('input[type="checkbox"]') as HTMLInputElement;

    checkbox.checked = true;
    dispatch(checkbox, 'change');
    await settle();

    expect(row().classList).toContain('done');
  });

  it('should check in a confirmed party', async () => {
    const { root, settle } = await render('/check-in');
    const checkInButton = root.querySelector('.checkin-button') as HTMLButtonElement;

    checkInButton.click();
    await settle();

    expect(checkInButton.textContent).toContain('Arrived');
    expect(statValue(root, 1)).toContain('4');
  });

  it('should add a new guest party', async () => {
    const { root, settle, dispatch } = await render('/guests');
    const data = TestBed.inject(WeddingDataService);

    const invitedBefore = data.invitedCount();
    (root.querySelector('.add-guest-button') as HTMLButtonElement).click();
    await settle();

    const nameInput = root.querySelector('#guest-name') as HTMLInputElement;
    nameInput.value = 'Alex Morgan';
    dispatch(nameInput, 'input');
    await settle();
    const submitButton = root.querySelector('.modal-actions .button-primary') as HTMLButtonElement;
    expect(submitButton.disabled).toBe(false);
    submitButton.click();
    await settle();

    expect(root.querySelector('#guest-name')).toBeNull();
    // One more invited guest than before (the seed data's own count may change over time).
    expect(data.invitedCount()).toBe(invitedBefore + 1);
    expect(data.guests()[0].name).toBe('Alex Morgan');
  });

  it('should explain instead of saving a guest without a name', async () => {
    const { root, settle } = await render('/guests');
    const before = TestBed.inject(WeddingDataService).guests().length;
    (root.querySelector('.add-guest-button') as HTMLButtonElement).click();
    await settle();

    (root.querySelector('.modal-actions .button-primary') as HTMLButtonElement).click();
    await settle();

    expect(root.querySelector('#guest-name-error')?.textContent).toContain('Please enter a name.');
    expect(root.querySelector('#guest-name')).not.toBeNull();
    expect(TestBed.inject(WeddingDataService).guests()).toHaveLength(before);
  });

  it('should edit, disable and restore a guest from the guest list', async () => {
    const { root, settle, dispatch } = await render('/guests');
    const wedding = TestBed.inject(WeddingDataService);
    await settle();
    // The guest in the first row on screen (the table sorts and pages the list).
    const firstMenu = root.querySelector('.guest-more-button');
    expect(firstMenu).not.toBeNull();
    const targetName = firstMenu!.getAttribute('aria-label')!.replace('More actions for ', '');
    const target = wedding.guests().find((guest) => guest.name === targetName)!;
    expect(target).toBeDefined();
    const openMenu = async (name: string) => {
      const button = [...root.querySelectorAll<HTMLButtonElement>('.guest-more-button')].find(
        (element) => element.getAttribute('aria-label') === `More actions for ${name}`,
      );
      expect(button, `row menu for ${name}`).toBeDefined();
      button!.click();
      await settle();
    };

    // Edit: change the name, nickname and invitation language; hidden fields are kept.
    await openMenu(target.name);
    (root.querySelectorAll('.guest-row-menu button')[0] as HTMLButtonElement).click();
    await settle();
    const nameInput = root.querySelector('#guest-name') as HTMLInputElement;
    expect(nameInput.value).toBe(target.name);
    nameInput.value = 'Renamed Guest';
    dispatch(nameInput, 'input');
    const nickname = root.querySelector('#guest-nickname') as HTMLInputElement;
    nickname.value = 'RG';
    dispatch(nickname, 'input');
    const phone = root.querySelector('#guest-phone') as HTMLInputElement;
    phone.value = ' 012 345 678 ';
    dispatch(phone, 'input');
    // Invited guests: type a value above the limit (clamped to 20), then step down once.
    const partySize = root.querySelector('#guest-party-size') as HTMLInputElement;
    partySize.value = '50';
    dispatch(partySize, 'change');
    await settle();
    expect(partySize.value).toBe('20');
    (root.querySelector('[aria-label="Decrease Invited guests"]') as HTMLButtonElement).click();
    (root.querySelector('input[name="guest-language"][value="km"]') as HTMLInputElement).click();
    await settle();
    (root.querySelector('.modal-actions .button-primary') as HTMLButtonElement).click();
    await settle();

    expect(root.querySelector('#guest-name')).toBeNull();
    expect(wedding.guests().find((guest) => guest.id === target.id)).toMatchObject({
      name: 'Renamed Guest',
      nickname: 'RG',
      language: 'km',
      phone: '012 345 678',
      partySize: 19,
      side: target.side,
      email: target.email,
    });
    expect(root.textContent).toContain('Renamed Guest');

    // Disable ("delete"): asks first, then moves the guest to the disabled list.
    await openMenu('Renamed Guest');
    (root.querySelector('.guest-row-menu-delete') as HTMLButtonElement).click();
    await settle();
    expect(root.querySelector('.guest-delete-dialog')).not.toBeNull();
    (root.querySelector('.guest-delete-dialog .button-danger') as HTMLButtonElement).click();
    await settle();
    expect(wedding.guests().some((guest) => guest.id === target.id)).toBe(false);
    expect(wedding.disabledGuests().some((guest) => guest.id === target.id)).toBe(true);

    // Restore from the "Disabled" filter.
    const statusFilter = root.querySelector(
      'select[aria-label="RSVP status"]',
    ) as HTMLSelectElement;
    statusFilter.value = 'disabled';
    dispatch(statusFilter, 'change');
    await settle();
    (root.querySelector('[aria-label="Restore Renamed Guest"]') as HTMLButtonElement).click();
    await settle();
    expect(wedding.guests().some((guest) => guest.id === target.id)).toBe(true);
    expect(wedding.disabledGuests().some((guest) => guest.id === target.id)).toBe(false);
  });

  it('should add an event to the run of show', async () => {
    const { root, router, settle, dispatch } = await render('/dashboard');
    await router.navigateByUrl('/schedule');
    await settle();
    expect(router.url).toBe('/schedule');
    expect(TestBed.inject(Title).getTitle()).toBe('Event schedule · Vows');

    (root.querySelector('.page-heading .button-primary') as HTMLButtonElement).click();
    await settle();

    const fill = (selector: string, value: string) => {
      const input = root.querySelector(selector) as HTMLInputElement;
      input.value = value;
      dispatch(input, 'input');
    };
    fill('#event-title', 'Garden photos');
    fill('#event-location', 'Rosewood Garden');
    fill('#event-owner', 'Dara Sok');
    fill('#event-date', '2026-10-25');
    await settle();

    (root.querySelector('.modal-actions .button-primary') as HTMLButtonElement).click();
    await settle();
    expect(root.textContent).toContain('Garden photos');
    expect(root.querySelectorAll('.timeline-day')).toHaveLength(2);
    expect(root.textContent).toContain('Sunday, October 25, 2026');
  });

  it('should edit and then delete a schedule event', async () => {
    const { root, settle, dispatch } = await render('/schedule');
    const wedding = TestBed.inject(WeddingDataService);

    (root.querySelector('[aria-label="Edit Lunch reception"]') as HTMLButtonElement).click();
    await settle();
    const title = root.querySelector('#event-title') as HTMLInputElement;
    expect(title.value).toBe('Lunch reception');
    expect(root.querySelector('#schedule-modal-title')?.textContent).toContain('Edit event');

    title.value = 'Garden lunch';
    dispatch(title, 'input');
    const start = root.querySelector('#event-start') as HTMLInputElement;
    start.value = '13:00';
    dispatch(start, 'input');
    await settle();
    (root.querySelector('.modal-actions .button-primary') as HTMLButtonElement).click();
    await settle();

    expect(wedding.schedule().find((item) => item.id === 3)).toEqual(
      expect.objectContaining({ title: 'Garden lunch', time: '13:00', endTime: '14:30' }),
    );
    expect(wedding.schedule()).toHaveLength(4);

    (root.querySelector('[aria-label="Edit Garden lunch"]') as HTMLButtonElement).click();
    await settle();
    const deleteButton = root.querySelector('.button-danger') as HTMLButtonElement;
    deleteButton.click();
    await settle();
    expect(deleteButton.textContent).toContain('Confirm delete');
    expect(wedding.schedule()).toHaveLength(4);
    deleteButton.click();
    await settle();

    expect(wedding.schedule().map((item) => item.title)).not.toContain('Garden lunch');
    expect(root.querySelector('#event-title')).toBeNull();
  });

  it('should import guest details from CSV', async () => {
    const { root, settle, dispatch } = await render('/guests');

    const csvInput = root.querySelector('.csv-button input') as HTMLInputElement;
    const FileConstructor = root.ownerDocument.defaultView!.File;
    const csvFile = new FileConstructor(
      [
        'name,group,side,relationship,email,phone,partySize,plusOnes,children,tags\n"Jamie Lee","Family","Bride","Cousin","jamie@example.com","+85512345678",2,1,0,"VIP;Transport"',
      ],
      'guests.csv',
      { type: 'text/csv' },
    );
    Object.defineProperty(csvInput, 'files', { configurable: true, value: [csvFile] });
    dispatch(csvInput, 'change');
    await settle();

    expect(root.querySelector('.csv-message')?.textContent).toContain('Imported 1 party');
    expect(root.textContent).toContain('Jamie Lee');
    expect(root.textContent).toContain('VIP');
  });

  it('should open a private invitation and update the live RSVP', async () => {
    // The classic reply form; the free design has its own (tested below).
    const { root, router, settle, dispatch } = await render(
      '/invite/a7d4e2c9f0614b83?template=floral',
    );
    expect(root.querySelector('.sidebar')).toBeNull();
    expect(root.textContent).toContain('Emma & James');
    expect(root.querySelector('.wedding-calendar')).toBeTruthy();
    expect(root.querySelector('.invitation-gallery img')?.getAttribute('src')).toBe(
      '/images/gallery/images1.jpg',
    );
    expect(root.querySelector('.hero-names')?.textContent).toContain('Simeng');
    expect(root.querySelector('.opening-guest')?.textContent).toContain('Emma & James');
    expect(root.querySelectorAll('.countdown-tile').length).toBe(4);
    expect(root.textContent).toContain('Wedding programme');
    expect(root.textContent).toContain('Welcome & family blessing');
    expect(root.textContent).toContain('Herb-roasted chicken');
    // The default KHQR files have not been added yet: once both fail to load, the section hides.
    const probes = [...root.querySelectorAll('img.visually-hidden[src^="/gifts/"]')];
    expect(probes.map((probe) => probe.getAttribute('src'))).toEqual([
      '/gifts/khqr-riel.png',
      '/gifts/khqr-dollar.png',
    ]);
    probes.forEach((probe) => probe.dispatchEvent(new Event('error')));
    await settle();
    expect(root.querySelector('.gift-card')).toBeNull();
    const attendeeSelect = root.querySelector('#attendees') as HTMLSelectElement;
    attendeeSelect.value = '1';
    dispatch(attendeeSelect, 'change');
    const mealSelect = root.querySelector('#meal') as HTMLSelectElement;
    mealSelect.value = 'Vegan';
    dispatch(mealSelect, 'change');
    await settle();
    (root.querySelector('.invitation-submit') as HTMLButtonElement).click();
    await settle();

    expect(root.textContent).toContain('Your response has been recorded');
    const invitation = await firstValueFrom(
      TestBed.inject(HttpClient).get<PublicInvitation>('/api/public/invitations/a7d4e2c9f0614b83'),
    );
    expect(invitation.guest).toMatchObject({
      rsvp: 'Confirmed',
      attendingCount: 1,
      mealChoice: 'Vegan',
      wish: 'See you soon',
    });

    await router.navigateByUrl('/dashboard');
    await settle();
    expect(statValue(root, 2)).toBe('9');

    await router.navigateByUrl('/templates');
    await settle();
    expect(root.querySelector('.photo-manager-item img')?.getAttribute('src')).toBe(
      '/images/gallery/images1.jpg',
    );
  });

  it('should show a back-to-top button after scrolling down', async () => {
    // The free design has its own scroll button in its bottom menu (tested below).
    const { root, settle } = await render('/invite/a7d4e2c9f0614b83?template=floral');
    const previousScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    try {
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 500 });
      window.dispatchEvent(new Event('scroll'));
      await settle();
      expect(root.querySelector('.back-to-top')).toBeTruthy();

      (root.querySelector('.back-to-top') as HTMLButtonElement).click();
      expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });

      Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
      window.dispatchEvent(new Event('scroll'));
      await settle();
      expect(root.querySelector('.back-to-top')).toBeNull();
    } finally {
      scrollTo.mockRestore();
      if (previousScrollY) {
        Object.defineProperty(window, 'scrollY', previousScrollY);
      } else {
        Reflect.deleteProperty(window, 'scrollY');
      }
    }
  });

  it('should open the free design with a tap and show its sections and menu', async () => {
    const { root, settle } = await render('/invite/a7d4e2c9f0614b83');
    expect(root.querySelector('main.invite')?.getAttribute('data-template')).toBe('split');
    expect(root.querySelector('.opening .opening-guest')?.textContent?.trim()).toBeTruthy();
    expect(root.querySelector('.split-nav')).toBeNull();

    // A tap anywhere on the cover opens the invitation.
    (root.querySelector('.opening') as HTMLElement).click();
    await settle();
    expect(root.querySelector('.opening')).toBeNull();
    expect(root.querySelector('.hero-guest')?.textContent?.trim()).toBeTruthy();
    expect(root.querySelector('#couple-title')).toBeTruthy();
    expect(root.querySelectorAll('.split-couple-name').length).toBe(2);
    expect(root.querySelector('.split-date-row strong')?.textContent?.trim()).toBeTruthy();
    expect(root.querySelector('.split-countdown-title')).toBeTruthy();
    expect(root.querySelector('#location-title')).toBeTruthy();
    expect(root.querySelector('.split-location .split-map-link')?.getAttribute('href')).toMatch(
      /^https:\/\//,
    );
    const menu = [...root.querySelectorAll<HTMLAnchorElement>('.split-nav a')];
    expect(menu.map((link) => link.getAttribute('href'))).toContain('#rsvp-title');
    expect(root.querySelector('.split-nav a.is-active')?.getAttribute('href')).toBe(
      '#invitation-home',
    );
    expect(root.querySelector('.split-scroll')).toBeTruthy();
    expect(root.querySelector('.back-to-top')).toBeNull();
  });

  /** The sample guest has already replied: open the form again. */
  async function reopenReply(root: HTMLElement, settle: () => Promise<void>): Promise<void> {
    (root.querySelector('.rsvp-success .link-button') as HTMLButtonElement | null)?.click();
    await settle();
  }

  it('should send wishes and the party size from the free design', async () => {
    const { root, settle, dispatch } = await render('/invite/a7d4e2c9f0614b83');
    await reopenReply(root, settle);
    const send = root.querySelector('.split-rsvp-send') as HTMLButtonElement;

    // Sending before choosing asks the guest to choose.
    send.click();
    await settle();
    expect(root.querySelector('.split-rsvp .rsvp-error')).toBeTruthy();

    (root.querySelector('.split-rsvp-choice.is-yes') as HTMLButtonElement).click();
    await settle();
    expect(root.querySelector('.split-rsvp .rsvp-error')).toBeNull();
    // The stepper stays between 1 and the number invited.
    const [fewer, more] = [...root.querySelectorAll<HTMLButtonElement>('.split-stepper-button')];
    for (let i = 0; i < 10; i++) fewer.click();
    await settle();
    expect(root.querySelector('#split-attendees')?.textContent?.trim()).toBe('1');
    expect(fewer.disabled).toBe(true);
    more.click();
    await settle();
    expect(root.querySelector('#split-attendees')?.textContent?.trim()).toBe('2');
    // The free design asks no meal question.
    expect(root.querySelector('#split-meal')).toBeNull();
    const wish = root.querySelector('#split-wish') as HTMLTextAreaElement;
    wish.value = 'Wishing you joy';
    dispatch(wish, 'input');
    await settle();
    send.click();
    await settle();

    expect(root.querySelector('.rsvp-success')).toBeTruthy();
    const invitation = await firstValueFrom(
      TestBed.inject(HttpClient).get<PublicInvitation>('/api/public/invitations/a7d4e2c9f0614b83'),
    );
    expect(invitation.guest).toMatchObject({
      rsvp: 'Confirmed',
      attendingCount: 2,
    });
  });

  it('should hide the party size when a guest declines on the free design', async () => {
    const { root, settle } = await render('/invite/a7d4e2c9f0614b83');
    await reopenReply(root, settle);
    expect(root.querySelector('#split-attendees')).toBeTruthy();
    (root.querySelector('.split-rsvp-choice.is-no') as HTMLButtonElement).click();
    await settle();
    expect(root.querySelector('#split-attendees')).toBeNull();
    expect(
      root.querySelector('.split-rsvp-choice.is-no')?.getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('should hide the free design controls after a quiet moment and bring them back', async () => {
    const { root, settle } = await render('/invite/a7d4e2c9f0614b83');
    (root.querySelector('.opening') as HTMLElement).click();
    await settle();
    const invite = root.querySelector('main.invite')!;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      window.dispatchEvent(new Event('pointerdown'));
      vi.advanceTimersByTime(2900);
      await settle();
      expect(invite.classList).not.toContain('controls-idle');

      vi.advanceTimersByTime(200);
      await settle();
      expect(invite.classList).toContain('controls-idle');

      // Any activity brings them back.
      window.dispatchEvent(new Event('pointermove'));
      await settle();
      expect(invite.classList).not.toContain('controls-idle');
    } finally {
      vi.useRealTimers();
    }
  });

  it('should display an invitation link without requiring an admin login', async () => {
    TestBed.inject(AuthService).logout();
    const { root, router } = await render('/invite/a7d4e2c9f0614b83');

    expect(router.url).toBe('/invite/a7d4e2c9f0614b83');
    expect(root.querySelector('.sidebar')).toBeNull();
    expect(root.querySelector('.hero-names')?.textContent).toContain('Simeng');
    expect(root.textContent).toContain('Kimhong & Sreypich');
  });

  it('should add, pay off and filter budget items', async () => {
    const { root, router, settle, dispatch } = await render('/dashboard');
    (root.querySelector('.main-nav a[href="/budget"]') as HTMLAnchorElement).click();
    await settle();
    expect(router.url).toBe('/budget');
    expect(TestBed.inject(Title).getTitle()).toBe('Budget · Vows');
    expect(statValue(root, 2)).toBe('$23,500');
    expect(statValue(root, 3)).toBe('$18,400');
    expect(root.querySelector('.upcoming-row strong')?.textContent).toContain(
      'Floral arrangements',
    );

    (root.querySelector('.page-heading .button-primary') as HTMLButtonElement).click();
    await settle();
    const fill = (selector: string, value: string) => {
      const input = root.querySelector(selector) as HTMLInputElement;
      input.value = value;
      dispatch(input, 'input');
    };
    fill('#expense-name', 'Live band');
    const vendor = root.querySelector('#expense-vendor') as HTMLSelectElement;
    vendor.value = '5';
    dispatch(vendor, 'change');
    const category = root.querySelector('#expense-category') as HTMLSelectElement;
    category.value = 'Music & entertainment';
    dispatch(category, 'change');
    fill('#expense-estimated', '1200');
    fill('#expense-paid', '300');
    await settle();
    (root.querySelector('.modal-actions .button-primary') as HTMLButtonElement).click();
    await settle();

    expect(root.querySelector('#expense-name')).toBeNull();
    expect(statValue(root, 2)).toBe('$24,700');
    expect(root.textContent).toContain('Live band');

    (root.querySelector('[aria-label="Edit Live band"]') as HTMLButtonElement).click();
    await settle();
    (root.querySelector('.expense-paid-link') as HTMLButtonElement).click();
    await settle();
    (root.querySelector('.modal-actions .button-primary') as HTMLButtonElement).click();
    await settle();
    expect(statValue(root, 3)).toBe('$19,600');

    const unpaidTab = [...root.querySelectorAll('.filter-tabs button')].find(
      (button) => button.textContent?.trim() === 'Unpaid',
    ) as HTMLButtonElement;
    unpaidTab.click();
    await settle();
    const rows = [...root.querySelectorAll('.expense-table tbody strong')].map((cell) =>
      cell.textContent?.trim(),
    );
    expect(rows).toEqual(['Hair & makeup']);

    await router.navigateByUrl('/dashboard');
    await settle();
    expect(root.querySelector('#budget .budget-total')?.textContent).toContain('$19,600');
  });

  it('should add, complete and filter checklist tasks', async () => {
    const { root, router, settle, dispatch } = await render('/dashboard');
    await router.navigateByUrl('/tasks');
    await settle();
    expect(router.url).toBe('/tasks');
    expect(TestBed.inject(Title).getTitle()).toBe('Planning checklist · Vows');
    expect(root.querySelector('.task-phase-heading h3')?.textContent).toContain('12+ months');

    (root.querySelector('.page-heading .button-primary') as HTMLButtonElement).click();
    await settle();
    const title = root.querySelector('#task-title') as HTMLInputElement;
    title.value = 'Book the wedding car';
    dispatch(title, 'input');
    const owner = root.querySelector('#task-owner') as HTMLInputElement;
    owner.value = 'Uncle Vuthy';
    dispatch(owner, 'input');
    const weekBefore = [...root.querySelectorAll('.preset-chip')].find(
      (chip) => chip.textContent?.trim() === '1 week before',
    ) as HTMLButtonElement;
    weekBefore.click();
    await settle();
    expect(root.querySelector('.task-phase-hint')?.textContent).toContain('Final month');
    (root.querySelector('.modal-actions .button-primary') as HTMLButtonElement).click();
    await settle();

    const wedding = TestBed.inject(WeddingDataService);
    const added = wedding.tasks().find((task) => task.title === 'Book the wedding car');
    expect(added).toMatchObject({ owner: 'Uncle Vuthy', dueDate: '2028-01-01', done: false });

    const uncle = [...root.querySelectorAll('.workload-row')].find((row) =>
      row.textContent?.includes('Uncle Vuthy'),
    ) as HTMLButtonElement;
    uncle.click();
    await settle();
    const rows = root.querySelectorAll('.checklist-row');
    expect(rows.length).toBe(1);

    const checkbox = rows[0].querySelector('input[type="checkbox"]') as HTMLInputElement;
    checkbox.checked = true;
    dispatch(checkbox, 'change');
    await settle();
    expect(wedding.tasks().find((task) => task.id === added!.id)?.done).toBe(true);
    expect(root.querySelector('.checklist-row')?.classList).toContain('done');
  });

  it("should not repeat the apology when the couple's thank-you already gives one", async () => {
    const wedding = TestBed.inject(WeddingDataService);
    const apology = 'សូមអភ័យទោស ដែលពុំបានជូនលិខិតអញ្ជើញដោយផ្ទាល់។';
    await wedding.updateInvitation({ thankYouMessage: `សូមអរគុណ។ ${apology}` });
    TestBed.inject(LocaleService).language.set('km');
    const { root } = await render('/invite/a7d4e2c9f0614b83');
    const message = root.querySelector('.split-thanks .invite-message')?.textContent ?? '';
    expect(message).toContain(apology);
    expect(message.split('អភ័យទោស').length - 1).toBe(1);

    // Without an apology of their own, the built-in one is added.
    await wedding.updateInvitation({ thankYouMessage: 'សូមអរគុណ។' });
    const again = await render('/invite/a7d4e2c9f0614b83');
    expect(again.root.querySelector('.split-thanks .invite-message')?.textContent).toContain(
      'អភ័យទោស',
    );
  });

  it('should write the reply-by date in Khmer', async () => {
    TestBed.inject(LocaleService).language.set('km');
    const { root, settle } = await render('/invite/a7d4e2c9f0614b83');
    await reopenReply(root, settle);
    const deadline = root.querySelector('.split-rsvp .rsvp-deadline')?.textContent ?? '';
    expect(deadline).toMatch(/ទី[០-៩]+ ខែ\S+ ឆ្នាំ[០-៩]{4}/);
    expect(deadline).not.toMatch(/[0-9]|[A-Za-z]/);
  });

  it('should show the invitation card in Khmer with gift QR tabs', async () => {
    const wedding = TestBed.inject(WeddingDataService);
    await wedding.updateInvitation({
      giftQrKhr: '/khr-qr.png',
      giftQrUsd: '/usd-qr.png',
      lunarDate: 'ថ្ងៃសៅរ៍ ១២កើត',
    });
    TestBed.inject(LocaleService).language.set('km');
    const { root, settle } = await render('/invite/a7d4e2c9f0614b83');

    expect(root.querySelector('.hero-title')?.textContent).toContain('សិរីមង្គលអាពាហ៍ពិពាហ៍');
    expect(root.querySelector('.hero-names')?.textContent).toContain('ចាន់ធី');
    // The free design's cover: the lunar date, then the date and time it falls on.
    expect(root.querySelector('.hero-date')?.textContent).toContain('ថ្ងៃសៅរ៍ ១២កើត');
    expect(root.querySelector('.hero-time')?.textContent).toContain(
      'ត្រូវនឹងថ្ងៃទី៨ ខែមករា ឆ្នាំ២០២៨ វេលាម៉ោង',
    );
    expect(root.querySelector('.event-details')?.textContent).toContain('ថ្ងៃសៅរ៍ ១២កើត');
    // The free design opens the gift on USD; the guest can switch to riel.
    expect(root.querySelector('.gift-qr img')?.getAttribute('src')).toBe('/usd-qr.png');

    const rielTab = [...root.querySelectorAll('.gift-tabs button')].find((tab) =>
      tab.textContent?.includes('រៀល'),
    ) as HTMLButtonElement;
    rielTab.click();
    await settle();
    expect(root.querySelector('.gift-qr img')?.getAttribute('src')).toBe('/khr-qr.png');
  });

  it("should show guests the couple's saved album", async () => {
    const api = TestBed.inject(FakeApi);
    api.photos.splice(0, api.photos.length, { id: 7, name: 'Angkor', url: '/saved/angkor.jpg' });
    const { root } = await render('/invite/a7d4e2c9f0614b83');
    expect(root.querySelector('.wedding-calendar')).toBeTruthy();
    const images = [...root.querySelectorAll('.invitation-gallery img')];
    expect(images.map((image) => image.getAttribute('src'))).toEqual(['/saved/angkor.jpg']);
  });

  it('should show guests the sample photos until the couple uploads their own', async () => {
    TestBed.inject(FakeApi).photos.splice(0);
    const { root } = await render('/invite/a7d4e2c9f0614b83');
    expect(root.querySelector('.invitation-gallery img')?.getAttribute('src')).toBe(
      '/images/gallery/images1.jpg',
    );
  });

  it('should fall back to the first pre-wedding photo when the cover file is missing', async () => {
    const { root, settle } = await render('/invite/a7d4e2c9f0614b83');
    expect(root.querySelector('.opening .hero-photo')?.getAttribute('src')).toBe(
      '/images/cover.jpg',
    );

    root
      .querySelector('img.visually-hidden[src="/images/cover.jpg"]')!
      .dispatchEvent(new Event('error'));
    await settle();
    expect(root.querySelector('.opening .hero-photo')?.getAttribute('src')).toBe(
      '/images/gallery/images1.jpg',
    );
  });

  it('should hide only the gift tab whose QR image is missing', async () => {
    const { root, settle } = await render('/invite/a7d4e2c9f0614b83');
    root
      .querySelector('img.visually-hidden[src="/gifts/khqr-riel.png"]')!
      .dispatchEvent(new Event('error'));
    await settle();

    const tabs = [...root.querySelectorAll('.gift-tabs button')].map((tab) =>
      tab.textContent?.trim(),
    );
    expect(tabs).toEqual(['$ USD']);
    expect(root.querySelector('.gift-qr-frame img')?.getAttribute('src')).toBe(
      '/gifts/khqr-dollar.png',
    );
  });

  it('should start the music when the guest opens the invitation', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const { root, settle } = await render('/invite/a7d4e2c9f0614b83');
    expect(root.querySelector('.opening-guest')?.textContent).toContain('Emma & James');
    expect(root.querySelector('audio')?.getAttribute('src')).toBe('/music/wedding-song.mp3');

    (root.querySelector('.opening-button') as HTMLButtonElement).click();
    await settle();

    expect(play).toHaveBeenCalled();
    expect(root.querySelector('.opening')).toBeNull();
    expect(root.querySelector('.music-button')?.classList).toContain('playing');
    play.mockRestore();
  });

  it('should hide the music button when the song file is missing', async () => {
    const { root, settle } = await render('/invite/a7d4e2c9f0614b83');
    root.querySelector('audio')!.dispatchEvent(new Event('error'));
    (root.querySelector('.opening-button') as HTMLButtonElement).click();
    await settle();
    expect(root.querySelector('.music-button')).toBeNull();
  });

  it('should browse invitation photos in the full-screen viewer', async () => {
    const api = TestBed.inject(FakeApi);
    api.photos.splice(
      0,
      api.photos.length,
      { id: 1, name: 'First', url: '/first.jpg' },
      { id: 2, name: 'Second', url: '/second.jpg' },
      { id: 3, name: 'Third', url: '/third.jpg' },
    );
    const { root, settle } = await render('/invite/a7d4e2c9f0614b83');
    (root.querySelectorAll('.gallery-open')[1] as HTMLButtonElement).click();
    await settle();
    expect(root.querySelector('.lightbox-count')?.textContent?.trim()).toBe('2 / 3');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    await settle();
    expect(root.querySelector('.lightbox-stage img')?.getAttribute('src')).toBe('/third.jpg');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle();
    expect(root.querySelector('.lightbox')).toBeNull();
  });

  it('should save the invitation design from the Template page', async () => {
    const { root, router, settle, dispatch } = await render('/templates');

    const nameOne = root.querySelector('#design-name-one') as HTMLInputElement;
    nameOne.value = 'ផា ចាន់ធី';
    dispatch(nameOne, 'input');
    const time = root.querySelector('#design-time') as HTMLInputElement;
    time.value = '12:00';
    dispatch(time, 'input');
    const date = root.querySelector('#design-date') as HTMLInputElement;
    expect(date.value).toBe('2028-01-08');
    date.value = '2028-02-14';
    dispatch(date, 'input');
    const englishName = root.querySelector('#design-name-one-en') as HTMLInputElement;
    englishName.value = 'Chanthy';
    dispatch(englishName, 'input');
    const programTitle = root.querySelector('#design-program-en') as HTMLInputElement;
    programTitle.value = 'Wedding celebration';
    dispatch(programTitle, 'input');
    const titleFont = root.querySelector('#design-title-font') as HTMLSelectElement;
    titleFont.value = 'script';
    dispatch(titleFont, 'change');
    const galleryLayout = root.querySelector('#design-gallery-layout') as HTMLSelectElement;
    galleryLayout.value = 'carousel';
    dispatch(galleryLayout, 'change');
    const titleColor = root.querySelector('#design-title-color') as HTMLInputElement;
    titleColor.value = '#123456';
    dispatch(titleColor, 'input');
    const textShadow = [...root.querySelectorAll('.design-toggle')]
      .find((toggle) => toggle.textContent?.includes('soft name shadow'))!
      .querySelector('input') as HTMLInputElement;
    textShadow.checked = true;
    dispatch(textShadow, 'change');
    await settle();
    root.querySelector('#invitation-design-form')!.dispatchEvent(new Event('submit'));
    await settle();

    const settings = TestBed.inject(WeddingDataService).invitation();
    expect(settings.nameOne).toBe('ផា ចាន់ធី');
    expect(settings.ceremonyTime).toBe('12:00');
    // The date is saved to the event, which the invitation and every page read.
    expect(TestBed.inject(WeddingDataService).activeEvent()?.details.date).toBe('2028-02-14');
    expect(settings.nameOneEnglish).toBe('Chanthy');
    expect(settings.programTitleEnglish).toBe('Wedding celebration');
    expect(settings.titleFont).toBe('script');
    expect(settings.galleryLayout).toBe('carousel');
    expect(settings.titleColor).toBe('#123456');
    expect(settings.textShadow).toBe(true);

    await router.navigateByUrl('/invite/a7d4e2c9f0614b83');
    await settle();
    const invitation = root.querySelector('main.invite');
    expect(invitation?.getAttribute('data-title-font')).toBe('script');
    expect(invitation?.getAttribute('data-gallery-layout')).toBe('carousel');
    expect(root.querySelector('#program-title')?.textContent).toContain('Wedding celebration');
    expect(root.querySelector('.invite-signoff')?.textContent).toContain('Chanthy');
  });

  it('should buy a template and show it on the guest invitation', async () => {
    await TestBed.inject(AuthService).login('planner@vows.local', 'vows-planner');
    const { root, router, settle } = await render('/event/seed-wedding/templates/add');
    const card = (name: string) =>
      [...root.querySelectorAll('.template-card')].find((entry) =>
        entry.querySelector('h2')?.textContent?.includes(name),
      )!;
    expect(card('Split photo & paper').classList).toContain('is-active');
    expect(card('Royal night gold').querySelector('.template-price')?.textContent).toContain(
      '$25.49',
    );

    const button = (label: string) =>
      [...root.querySelectorAll('.modal-actions button')].find(
        (entry) => entry.textContent?.trim() === label,
      ) as HTMLButtonElement;

    (card('Royal night gold').querySelector('.button-buy') as HTMLButtonElement).click();
    await settle();
    await settle();
    // The server sets the amount and returns a QR for this order.
    expect(root.querySelector('#checkout-title')?.textContent).toContain('Royal night gold');
    expect(root.querySelector('.checkout-summary strong')?.textContent).toContain('$25.49');
    expect(root.querySelector('.checkout-summary code')?.textContent).toMatch(/^VW-\d{8}$/);
    expect(root.querySelector('.checkout-test')?.textContent).toContain('Test mode');
    expect(TestBed.inject(FakeApi).owned.has('royal')).toBe(false);

    button('Simulate payment').click();
    await settle();
    await settle();
    expect(root.querySelector('.checkout-panel')).toBeNull();
    expect(card('Royal night gold').classList).toContain('is-active');
    expect(TestBed.inject(FakeApi).activeTemplateId).toBe('royal');

    await router.navigateByUrl('/invite/a7d4e2c9f0614b83');
    await settle();
    expect(root.querySelector('main.invite')?.getAttribute('data-template')).toBe('royal');
    expect(root.querySelector('.preview-ribbon')).toBeNull();
  });

  it('should show only the editor and save the program agenda from the template menu', async () => {
    await TestBed.inject(AuthService).login('planner@vows.local', 'vows-planner');
    const { root, settle, dispatch } = await render('/templates');
    expect(root.querySelector('.design-page-preview')).toBeTruthy();
    expect(root.querySelector('#invitation-settings-panel')).toBeTruthy();
    expect(root.querySelector('#invitation-example-panel')).toBeTruthy();
    expect(root.querySelector('[role="dialog"]')).toBeNull();
    expect(root.querySelector('.design-tabs')).toBeNull();
    expect(root.querySelector('.template-grid')).toBeNull();

    (root.querySelector('.design-agenda-add-day') as HTMLButtonElement).click();
    await settle();
    const fill = (selector: string, value: string) => {
      const input = root.querySelector(selector) as HTMLInputElement;
      input.value = value;
      dispatch(input, 'input');
    };
    fill('.design-agenda-program input[type="text"]', 'Ceremony');
    fill('.design-agenda-program input[type="time"]', '15:30');
    (
      root.querySelector('.design-preview-actions button[type="submit"]') as HTMLButtonElement
    ).click();
    await settle();
    await settle();
    expect(TestBed.inject(WeddingDataService).activeEvent()?.programAgenda[0].programs).toEqual([
      { name: 'Ceremony', time: '15:30' },
    ]);

    expect(root.querySelector('.design-page-preview')).toBeTruthy();
  });

  it('should reorder agenda programs with the drag handle', async () => {
    await TestBed.inject(AuthService).login('planner@vows.local', 'vows-planner');
    const { root, settle, dispatch } = await render('/templates');
    (root.querySelector('.design-agenda-add-day') as HTMLButtonElement).click();
    await settle();
    const day = () => [...root.querySelectorAll('.design-agenda-day')].at(-1)!;
    (day().querySelector('.design-agenda-add:not(.design-agenda-add-day)') as HTMLButtonElement).click();
    await settle();
    const names = () =>
      [...day().querySelectorAll<HTMLInputElement>('.design-agenda-program input[type="text"]')];
    const times = () =>
      [...day().querySelectorAll<HTMLInputElement>('.design-agenda-program input[type="time"]')];
    for (const [index, [name, time]] of [['Ceremony', '15:00'], ['Dinner', '18:00']].entries()) {
      names()[index].value = name;
      dispatch(names()[index], 'input');
      times()[index].value = time;
      dispatch(times()[index], 'input');
    }
    await settle();
    const grips = day().querySelectorAll<HTMLButtonElement>('.design-agenda-grip');
    expect(grips.length).toBe(2);
    grips[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    await settle();
    expect(names().map((input) => input.value)).toEqual(['Dinner', 'Ceremony']);
    expect(document.activeElement).toBe(day().querySelectorAll('.design-agenda-grip')[0]);

    (
      root.querySelector('.design-preview-actions button[type="submit"]') as HTMLButtonElement
    ).click();
    await settle();
    await settle();
    expect(TestBed.inject(WeddingDataService).activeEvent()?.programAgenda.at(-1)?.programs).toEqual([
      { name: 'Dinner', time: '18:00' },
      { name: 'Ceremony', time: '15:00' },
    ]);

    // Out of time order: the editor offers to sort the day.
    const sort = day().querySelector<HTMLButtonElement>('.design-agenda-order button');
    expect(sort).toBeTruthy();
    sort!.click();
    await settle();
    expect(names().map((input) => input.value)).toEqual(['Ceremony', 'Dinner']);
    expect(day().querySelector('.design-agenda-order')).toBeNull();
  });

  it('should save the reply-by date from the template editor', async () => {
    await TestBed.inject(AuthService).login('planner@vows.local', 'vows-planner');
    const { root, settle, dispatch } = await render('/templates');
    const data = TestBed.inject(WeddingDataService);
    const weddingDate = data.activeEvent()!.details.date;
    const replyBy = root.querySelector('#design-reply-by') as HTMLInputElement;
    expect(replyBy.value).toBe(data.activeEvent()!.details.rsvpDeadline);
    const submit = () =>
      (root.querySelector('.design-preview-actions button[type="submit"]') as HTMLButtonElement).click();

    // A date after the wedding is refused, and nothing is saved.
    replyBy.value = '2999-01-01';
    dispatch(replyBy, 'input');
    submit();
    await settle();
    expect(data.activeEvent()!.details.rsvpDeadline).not.toBe('2999-01-01');

    // A week before the wedding is saved to the event.
    const weekBefore = new Date(`${weddingDate}T12:00:00Z`);
    weekBefore.setUTCDate(weekBefore.getUTCDate() - 7);
    const expected = weekBefore.toISOString().slice(0, 10);
    replyBy.value = expected;
    dispatch(replyBy, 'input');
    submit();
    await settle();
    await settle();
    expect(data.activeEvent()!.details.rsvpDeadline).toBe(expected);

    // Left empty, it falls back to the wedding date.
    replyBy.value = '';
    dispatch(replyBy, 'input');
    submit();
    await settle();
    await settle();
    expect(data.activeEvent()!.details.rsvpDeadline).toBe(weddingDate);
  });

  it('should list available templates from the Add Template menu', async () => {
    await TestBed.inject(AuthService).login('planner@vows.local', 'vows-planner');
    const { root, router, settle } = await render('/event/seed-wedding');
    (root.querySelector('.add-template-tab') as HTMLAnchorElement).click();
    await settle();
    await settle();

    expect(router.url).toBe('/event/seed-wedding/templates/add');
    expect(root.querySelector('.template-grid')).toBeTruthy();
    expect(root.querySelectorAll('.template-card').length).toBeGreaterThan(0);
    expect(root.querySelector('.design-page-preview')).toBeNull();
  });

  it('should show guests the template their couple chose on the server', async () => {
    TestBed.inject(FakeApi).activeTemplateId = 'floral';
    const { root } = await render('/invite/a7d4e2c9f0614b83');
    expect(root.querySelector('main.invite')?.getAttribute('data-template')).toBe('floral');
    expect(root.querySelector('.preview-ribbon')).toBeNull();
  });

  it('should offer a new QR once an unpaid order expires', async () => {
    await TestBed.inject(AuthService).login('planner@vows.local', 'vows-planner');
    const { root, settle } = await render('/event/seed-wedding/templates/add');
    const button = (label: string) =>
      [...root.querySelectorAll('.modal-actions button')].find(
        (entry) => entry.textContent?.trim() === label,
      ) as HTMLButtonElement;
    (root.querySelector('.template-card .button-buy') as HTMLButtonElement).click();
    await settle();
    await settle();
    const firstReference = root.querySelector('.checkout-summary code')?.textContent;

    TestBed.inject(FakeApi).orders.get(1)!.status = 'expired';
    button('Check payment now').click();
    await settle();
    await settle();
    expect(root.querySelector('.checkout-panel')?.textContent).toContain('has expired');

    button('Get a new QR').click();
    await settle();
    await settle();
    expect(root.querySelector('.checkout-summary code')?.textContent).not.toBe(firstReference);
  });

  it('should mark a store preview of a template guests do not see', async () => {
    const { root } = await render('/invite/a7d4e2c9f0614b83?template=floral');
    expect(root.querySelector('main.invite')?.getAttribute('data-template')).toBe('floral');
    expect(root.querySelector('.preview-ribbon')?.textContent).toContain('Preview');
  });

  it('should select the blush watercolor design and show its section navigation', async () => {
    const { root, router, settle } = await render('/event/seed-wedding/templates/add');
    await settle();
    expect(root.querySelectorAll('.template-card').length).toBeGreaterThan(0);
    expect(root.querySelector('.template-preview iframe')).toBeTruthy();
    const card = [...root.querySelectorAll('.template-card')].find((entry) =>
      entry.querySelector('h2')?.textContent?.includes('Blush watercolor gold'),
    )!;
    expect(card.querySelector('.template-price')?.textContent).toContain('Free');

    (card.querySelector('.button-primary') as HTMLButtonElement).click();
    await settle();
    expect(card.classList).toContain('is-active');

    await router.navigateByUrl('/invite/a7d4e2c9f0614b83');
    await settle();
    expect(root.querySelector('main.invite')?.getAttribute('data-template')).toBe('watercolor');
    expect(root.querySelector('.watercolor-opening')).toBeTruthy();
    (root.querySelector('.watercolor-open-button') as HTMLButtonElement).click();
    await settle();
    expect(root.querySelector('.watercolor-opening')).toBeNull();
    expect(root.querySelector('.wedding-calendar')).toBeTruthy();
    expect(root.querySelector('.wedding-calendar-day.is-wedding-day')).toBeTruthy();
    expect(root.querySelectorAll('.watercolor-nav a').length).toBeGreaterThanOrEqual(3);
    expect(root.querySelector('.watercolor-nav a[href="#program-title"]')).toBeTruthy();
  });

  it('should let the admin use premium templates without purchasing them', async () => {
    const { root, settle } = await render('/event/seed-wedding/templates/add');
    const royal = [...root.querySelectorAll('.template-card')].find((entry) =>
      entry.querySelector('h2')?.textContent?.includes('Royal night gold'),
    )!;
    expect(royal.querySelector('.button-buy')).toBeNull();
    (royal.querySelector('.button-primary') as HTMLButtonElement).click();
    await settle();
    expect(royal.classList).toContain('is-active');
    expect(TestBed.inject(FakeApi).owned.has('royal')).toBe(false);
  });

  it('should record a riel envelope and track the thank-you', async () => {
    const { root, router, settle, dispatch } = await render('/dashboard');
    await router.navigateByUrl('/gifts');
    await settle();
    expect(router.url).toBe('/gifts');
    expect(statValue(root, 2)).toBe('400,000 ៛');

    (root.querySelector('.page-heading .button-primary') as HTMLButtonElement).click();
    await settle();
    const guest = root.querySelector('#gift-guest') as HTMLSelectElement;
    guest.value = '7';
    dispatch(guest, 'change');
    await settle();
    const currency = root.querySelector('#gift-currency') as HTMLSelectElement;
    currency.value = 'KHR';
    dispatch(currency, 'change');
    const amount = root.querySelector('#gift-amount') as HTMLInputElement;
    amount.value = '200000';
    dispatch(amount, 'input');
    await settle();
    (root.querySelector('.modal-actions .button-primary') as HTMLButtonElement).click();
    await settle();

    expect(statValue(root, 2)).toBe('600,000 ៛');
    expect(root.querySelector('.gift-table tbody strong')?.textContent).toContain('Harper & Lucas');
    const unthanked = Number(statValue(root, 4));
    (root.querySelector('.gift-table tbody .thanks-toggle') as HTMLButtonElement).click();
    await settle();
    expect(Number(statValue(root, 4))).toBe(unthanked - 1);
  });

  it('should seat parties and warn when a table is over capacity', async () => {
    const { root, settle, dispatch } = await render('/seating');
    const wedding = TestBed.inject(WeddingDataService);
    const move = (name: string, tableId: string) => {
      // Matched by hand: the test DOM mis-parses "&" inside attribute selectors.
      const select = [...root.querySelectorAll('.party-move')].find(
        (element) => element.getAttribute('aria-label') === `Move ${name} to a table`,
      ) as HTMLSelectElement;
      select.value = tableId;
      dispatch(select, 'change');
    };

    move('David & Lina', '2');
    await settle();
    expect(wedding.guests().find((guest) => guest.name === 'David & Lina')?.tableId).toBe(2);
    expect(root.querySelector('.seating-warnings')?.textContent).toContain(
      'Friends table has David & Lina still waiting to RSVP.',
    );

    move('The Miller Family', '2');
    await settle();
    expect(root.querySelector('.seating-warnings')?.textContent).toContain(
      'Friends table is over capacity: 9 guests for 6 seats.',
    );
    expect(root.querySelector('.table-card.over h2')?.textContent).toContain('Friends table');

    const lookup = root.querySelector('[aria-label="Look up a guest"]') as HTMLInputElement;
    lookup.value = 'emma';
    dispatch(lookup, 'input');
    await settle();
    expect(root.querySelector('.lookup-results')?.textContent).toContain('Family table');
  });

  it('should show vendor contracts, payments and timeline links', async () => {
    const { root, settle, dispatch } = await render('/vendors');
    const lens = [...root.querySelectorAll('.vendor-card')].find((card) =>
      card.textContent?.includes('Lens & Light Studio'),
    )!;
    expect(lens.textContent).toContain('Paid $2,600 / $3,000');
    expect(lens.textContent).toContain('Welcome & family blessing');

    (root.querySelector('.page-heading .button-primary') as HTMLButtonElement).click();
    await settle();
    const fill = (selector: string, value: string) => {
      const input = root.querySelector(selector) as HTMLInputElement;
      input.value = value;
      dispatch(input, 'input');
    };
    fill('#vendor-name', 'Mekong Strings');
    fill('#vendor-service', 'Live band');
    await settle();
    (root.querySelector('.modal-actions .button-primary') as HTMLButtonElement).click();
    await settle();
    expect(root.textContent).toContain('Mekong Strings');
    expect(root.textContent).toContain('No budget items linked yet.');
  });

  it('should show amounts in riel and the menu in Khmer', async () => {
    const { root, settle } = await render('/budget');
    (root.querySelector('.main-topbar .profile-avatar') as HTMLButtonElement).click();
    await settle();
    const segmented = (label: string) =>
      [...root.querySelectorAll('.account-menu button')].find(
        (button) => button.textContent?.trim() === label,
      ) as HTMLButtonElement;

    segmented('KHR').click();
    await settle();
    expect(statValue(root, 3)).toBe('75,440,000 ៛');

    segmented('ខ្មែរ').click();
    await settle();
    expect(root.querySelector('.main-nav a[href="/budget"]')?.textContent).toContain('ថវិកា');
    expect(root.querySelector('h1')?.textContent).toContain('ថវិកាមង្គលការ');
    expect(TestBed.inject(LocaleService).language()).toBe('km');
    expect(document.documentElement.lang).toBe('km');
  });

  describe('guest photo sharing', () => {
    const SHARE_PATH = '/share/sd2026-k7q4m9';

    beforeEach(() => {
      // The test DOM has no object URLs; any stable string works as an image source here.
      vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:test-photo');
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    const choosePhotos = (
      root: HTMLElement,
      files: File[],
      dispatch: (element: Element, type: string) => boolean,
    ) => {
      const input = root.querySelector('.share-upload-button input') as HTMLInputElement;
      Object.defineProperty(input, 'files', { configurable: true, value: files });
      dispatch(input, 'change');
    };

    it('should let a guest add photos from the QR link', async () => {
      TestBed.inject(AuthService).logout();
      const { root, settle, dispatch } = await render(SHARE_PATH);
      expect(root.querySelector('.share-hero h1')?.textContent).toContain('Simeng & Chanthy');

      const name = root.querySelector('#share-name') as HTMLInputElement;
      name.value = 'Cousin Vanna';
      dispatch(name, 'input');
      choosePhotos(
        root,
        [
          new File(['a'], 'dance.jpg', { type: 'image/jpeg' }),
          new File(['b'], 'notes.pdf', { type: 'application/pdf' }),
        ],
        dispatch,
      );
      await settle();

      expect(root.querySelector('.share-success')?.textContent).toContain(
        'Your photo is in the gallery',
      );
      expect(root.querySelector('.share-error')?.textContent).toContain('notes.pdf');
      expect(root.querySelector('.share-grid figcaption')?.textContent).toContain('Cousin Vanna');
      expect(TestBed.inject(WeddingDataService).sharedPhotos().length).toBe(2);
    });

    it('should reject an unknown gallery link', async () => {
      const { root } = await render('/share/not-the-code');
      expect(root.querySelector('.share-invalid h1')?.textContent).toContain(
        'This link is not valid',
      );
      expect(root.querySelector('.share-upload-button')).toBeNull();
    });

    it('should let the couple hide photos and close uploads', async () => {
      const { root, router, settle } = await render('/dashboard');
      (root.querySelector('.main-nav a[href="/gallery"]') as HTMLAnchorElement).click();
      await settle();
      expect(router.url).toBe('/gallery');
      expect(root.querySelector('.share-url')?.textContent).toContain(SHARE_PATH);

      const hide = [...root.querySelectorAll('.photo-actions .button')].find(
        (button) => button.textContent?.trim() === 'Hide',
      ) as HTMLButtonElement;
      hide.click();
      await settle();
      expect(root.querySelector('.photo-tile')?.classList).toContain('is-hidden');
      expect(TestBed.inject(WeddingDataService).visibleSharedPhotos()).toEqual([]);

      (root.querySelector('.switch') as HTMLButtonElement).click();
      await settle();
      await router.navigateByUrl(SHARE_PATH);
      await settle();
      expect(root.querySelector('.share-card h2')?.textContent).toContain('Uploads are closed');
      expect(root.querySelector('.share-empty')?.textContent).toContain('Be the first');
    });
  });

  describe('roles', () => {
    const signInAs = async (email: string, password: string) => {
      const auth = TestBed.inject(AuthService);
      auth.logout();
      await auth.login(email, password);
    };
    const navLabels = (root: HTMLElement) =>
      [...root.querySelectorAll('.main-nav .nav-link')].map((link) =>
        link.textContent?.replace(/\d+/g, '').trim(),
      );

    it('should limit check-in staff to the check-in page', async () => {
      await signInAs('staff@vows.local', 'vows-staff');
      const { root, router, settle } = await render('/gifts');
      expect(router.url).toBe('/check-in');
      expect(navLabels(root)).toEqual([]);

      await router.navigateByUrl('/budget');
      await settle();
      expect(router.url).toBe('/check-in');
    });

    it('should give family helpers the gift book but not the budget', async () => {
      await signInAs('helper@vows.local', 'vows-helper');
      const { root, router } = await render('/dashboard');
      expect(router.url).toBe('/gifts');
      expect(navLabels(root)).toEqual([]);
    });

    it('should keep gifts private from planners', async () => {
      await signInAs('planner@vows.local', 'vows-planner');
      const { root, router } = await render('/gifts');
      expect(router.url).toBe('/events');
      expect(navLabels(root)).not.toContain('Gifts');
      expect(root.querySelector('h1')?.textContent).toContain('Your events');
    });
  });

  describe('admin login', () => {
    beforeEach(() => {
      TestBed.inject(AuthService).logout();
    });

    const fillLogin = (
      root: HTMLElement,
      email: string,
      password: string,
      dispatch: (element: Element, type: string) => boolean,
    ) => {
      const emailInput = root.querySelector('#login-email') as HTMLInputElement;
      const passwordInput = root.querySelector('#login-password') as HTMLInputElement;
      emailInput.value = email;
      dispatch(emailInput, 'input');
      passwordInput.value = password;
      dispatch(passwordInput, 'input');
    };

    it('should send signed-out visitors to the login page', async () => {
      const { root, router } = await render('/guests');

      expect(router.url).toBe('/login?returnUrl=%2Fguests');
      expect(root.querySelector('.sidebar')).toBeNull();
      expect(root.querySelector('h1')?.textContent).toContain('Login Account');
      expect(root.querySelector('.login-brand')?.textContent).toContain('E-Planner');
      expect(root.querySelectorAll('.social-login-button')).toHaveLength(2);
      expect(root.querySelector('#login-email')).toBeTruthy();
    });

    it('should reject a wrong password', async () => {
      const { root, router, settle, dispatch } = await render('/dashboard');
      fillLogin(root, 'admin@vows.local', 'wrong', dispatch);
      (root.querySelector('.login-submit') as HTMLButtonElement).click();
      await settle();

      expect(root.querySelector('.form-error')?.textContent).toContain('do not match');
      expect(router.url).toContain('/login');
    });

    it('should sign in, return to the requested page, and sign out', async () => {
      const { root, router, settle, dispatch } = await render('/guests');
      fillLogin(root, 'Admin@Vows.local', 'vows-admin', dispatch);
      (root.querySelector('.login-submit') as HTMLButtonElement).click();
      await settle();

      expect(router.url).toBe('/guests');
      (root.querySelector('.main-topbar .profile-avatar') as HTMLButtonElement).click();
      await settle();
      expect(root.querySelector('.account-menu-identity')?.textContent).toContain('admin@vows.local');

      (root.querySelector('.account-menu-logout') as HTMLButtonElement).click();
      await settle();

      expect(router.url).toBe('/login');
      expect(TestBed.inject(AuthService).isAuthenticated()).toBe(false);
    });

    it('should restore the session the server remembers after a page reload', async () => {
      TestBed.inject(FakeApi).session = {
        email: 'planner@vows.local',
        name: 'Malis Chan',
        role: 'planner',
        wedding: { id: 1, name: 'Simeng & Chanthy' },
      };
      // A new AuthService is what a reloaded page starts with: no session until it asks.
      const reloaded = TestBed.runInInjectionContext(() => new AuthService());
      expect(reloaded.isAuthenticated()).toBe(false);

      await reloaded.ensureLoaded();
      expect(reloaded.session()?.email).toBe('planner@vows.local');
    });

    it('should keep guest invitations public', async () => {
      const { root, router } = await render('/invite/a7d4e2c9f0614b83');

      expect(router.url).toBe('/invite/a7d4e2c9f0614b83');
      expect(root.textContent).toContain('Emma & James');
    });
  });
});
