import { Guest, RsvpStatus } from '../../core/wedding.models';

export type RsvpFilter = 'all' | RsvpStatus;

export const MAX_PARTY_SIZE = 20;

export function isValidParty(partySize: number, plusOnes: number, children: number): boolean {
  return (
    Number.isInteger(partySize) &&
    partySize >= 1 &&
    partySize <= MAX_PARTY_SIZE &&
    Number.isInteger(plusOnes) &&
    plusOnes >= 0 &&
    Number.isInteger(children) &&
    children >= 0 &&
    plusOnes + children <= partySize
  );
}

export function filterGuests(guests: Guest[], searchTerm: string, status: RsvpFilter): Guest[] {
  const query = searchTerm.trim().toLowerCase();

  return guests.filter((guest) => {
    const matchesQuery = [
      guest.name,
      guest.nickname ?? '',
      guest.group,
      guest.relationship,
      guest.email,
      guest.phone,
      guest.wish ?? '',
      guest.note ?? '',
      ...guest.tags,
    ].some((value) => value.toLowerCase().includes(query));
    const matchesStatus = status === 'all' || guest.rsvp === status;

    return matchesQuery && matchesStatus;
  });
}
