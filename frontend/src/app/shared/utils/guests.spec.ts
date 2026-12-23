import { Guest } from '../../core/wedding.models';
import { filterGuests } from './guests';

const guest: Guest = {
  id: 1,
  invitationToken: 'test-token',
  name: 'Jamie Lee',
  group: 'Family',
  initials: 'JL',
  partySize: 2,
  attendingCount: 1,
  plusOnes: 0,
  children: 0,
  side: 'Bride',
  relationship: 'Cousin',
  nickname: 'J',
  email: 'jamie@example.com',
  phone: '+85512345678',
  tags: ['VIP'],
  rsvp: 'Confirmed',
  checkedIn: false,
  mealChoice: '',
  wish: 'See you soon',
  note: 'Vegetarian meal',
  tableId: null,
};

describe('filterGuests', () => {
  it.each(['jamie', 'cousin', 'vip', 'example.com', '+855', 'vegetarian'])(
    'matches a search in guest details: %s',
    (query) => {
      expect(filterGuests([guest], query, 'all')).toEqual([guest]);
    },
  );

  it('combines search text and RSVP status filters', () => {
    expect(filterGuests([guest], 'cousin', 'Confirmed')).toEqual([guest]);
    expect(filterGuests([guest], 'cousin', 'Pending')).toEqual([]);
  });
});
