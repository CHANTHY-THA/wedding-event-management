import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { FakeApi, fakeApiInterceptor } from '../../testing/fake-api';
import { WeddingDataService } from './wedding-data.service';

describe('WeddingDataService guest CRUD', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([fakeApiInterceptor]))],
    });
    TestBed.inject(FakeApi).session = {
      email: 'admin@vows.local',
      name: 'Simeng & Chanthy',
      role: 'couple',
      wedding: { id: 1, name: 'Simeng & Chanthy' },
    };
  });

  it('creates, updates, disables, and restores guests through the API', async () => {
    const data = TestBed.inject(WeddingDataService);
    await data.loadGuests();
    const created = await data.addGuest({
      name: 'Jamie Lee',
      group: 'Family',
      partySize: 2,
      plusOnes: 1,
      children: 0,
      side: 'Bride',
      relationship: 'Cousin',
      email: 'jamie@example.com',
      phone: '',
      tags: ['VIP'],
    });
    expect(created.name).toBe('Jamie Lee');
    expect(data.guests()[0].id).toBe(created.id);

    await data.updateGuest({ ...created, name: 'Jamie Updated' });
    expect(data.guests().find((guest) => guest.id === created.id)?.name).toBe('Jamie Updated');

    await data.disableGuests(new Set([created.id]));
    expect(data.guests().some((guest) => guest.id === created.id)).toBe(false);
    expect(data.allGuests().some((guest) => guest.id === created.id)).toBe(true);
    await data.loadDisabledGuests();
    expect(data.disabledGuests().some((guest) => guest.id === created.id)).toBe(true);

    await data.restoreGuest(created.id);
    expect(data.disabledGuests().some((guest) => guest.id === created.id)).toBe(false);
    expect(data.guests().some((guest) => guest.id === created.id)).toBe(true);
  });

  // Signing out and back in without reloading leaves no event selected. If the guest list then
  // arrives before the event list, opening the first event must keep it, not swap in an empty
  // one (the dashboard showed 0 guests until the Guests page was opened).
  it('keeps guests that arrive before the events after signing in again', async () => {
    const data = TestBed.inject(WeddingDataService);
    data.clearEvents();
    data.clearGuests();
    expect(data.activeEventId()).toBe('');

    await data.ensureGuestsLoaded();
    const loaded = data.guests().length;
    expect(loaded).toBeGreaterThan(0);

    await data.ensureEventsLoaded();
    expect(data.activeEvent()).not.toBeNull();
    expect(data.guests()).toHaveLength(loaded);
  });
});
