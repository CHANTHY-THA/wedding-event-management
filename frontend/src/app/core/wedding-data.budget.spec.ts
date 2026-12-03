import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { FakeApi, fakeApiInterceptor } from '../../testing/fake-api';
import { WeddingDataService } from './wedding-data.service';

describe('WeddingDataService budget API', () => {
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

  it('loads the wedding budget and persists total and expense changes through the API', async () => {
    const data = TestBed.inject(WeddingDataService);
    await data.ensureBudgetLoaded();
    expect(data.budgetLoaded()).toBe(true);
    expect(data.budgetTotal()).toBe(0);
    expect(data.expenses()).toEqual([]);

    await data.setBudgetTotal(25000);
    expect(data.budgetTotal()).toBe(25000);

    const created = await data.addExpense({
      name: 'Reception hall',
      vendorId: 3,
      vendorName: 'Lotus Hotel',
      category: 'Venue & catering',
      estimated: 12000,
      paid: 2500,
      dueDate: '2026-10-25',
      notes: 'Deposit paid.',
    });
    expect(data.expenses()).toContain(created);

    const updated = { ...created, paid: 5000 };
    await data.updateExpense(updated);
    expect(data.expenses().find((expense) => expense.id === created.id)?.paid).toBe(5000);

    await data.removeExpense(created.id);
    await data.loadBudget();
    expect(data.budgetTotal()).toBe(25000);
    expect(data.expenses()).toEqual([]);
  });
});
