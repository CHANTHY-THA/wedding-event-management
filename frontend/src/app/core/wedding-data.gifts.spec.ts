import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { FakeApi, fakeApiInterceptor } from '../../testing/fake-api';
import { WeddingDataService } from './wedding-data.service';

describe('WeddingDataService gift API', () => {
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

  it('loads and persists gift changes through the API', async () => {
    const data = TestBed.inject(WeddingDataService);
    await data.ensureGiftsLoaded();
    expect(data.gifts()).toHaveLength(4);

    const created = await data.addGift({
      guestId: null,
      giverName: 'Aunt Sreymom',
      type: 'Cash',
      amount: 75,
      currency: 'USD',
      item: '',
      receivedAt: '2026-10-22',
      recordedBy: 'Chanthy',
      thanked: false,
      notes: '',
    });
    expect(data.gifts()).toContain(created);

    await data.setGiftThanked(created.id, true);
    expect(data.gifts().find((gift) => gift.id === created.id)?.thanked).toBe(true);

    await data.removeGift(created.id);
    await data.loadGifts();
    expect(data.gifts().some((gift) => gift.id === created.id)).toBe(false);
  });

  it('keeps wedding gifts loaded when switching event workspaces', async () => {
    const data = TestBed.inject(WeddingDataService);
    await data.ensureGiftsLoaded();
    const firstEvent = data.activeEvent()!;
    const secondEvent = { ...firstEvent, id: 'another-event', name: 'Another event' };
    data.events.set([...data.events(), secondEvent]);

    expect(data.activateEvent(secondEvent.id)).toBe(true);
    expect(data.gifts()).toHaveLength(4);

    expect(data.activateEvent(firstEvent.id)).toBe(true);
    expect(data.gifts()).toHaveLength(4);
  });
});
