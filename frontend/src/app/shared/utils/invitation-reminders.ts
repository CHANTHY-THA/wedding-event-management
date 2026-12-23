import { Guest, InvitationSettings } from '../../core/wedding.models';

export type ReminderChannel = 'email' | 'sms' | 'whatsapp' | 'telegram';

export interface ReminderLink {
  channel: ReminderChannel;
  label: string;
  href: string;
  /** WhatsApp and Telegram open in a new tab; email and SMS open an app. */
  external: boolean;
}

export interface ReminderMessage {
  subject: string;
  text: string;
}

/** The address of a guest's own invitation. */
export const invitePath = (token: string) => `/invite/${encodeURIComponent(token)}`;

/**
 * The invitation message for a guest, in their own language (else `appLanguage`). It asks for a
 * reply while they have not answered yet.
 */
export function reminderMessage(
  guest: Guest,
  inviteUrl: string,
  card: Pick<InvitationSettings, 'nameOne' | 'nameTwo' | 'nameOneEnglish' | 'nameTwoEnglish'>,
  coupleNames: string,
  appLanguage: string,
): ReminderMessage {
  const name = guest.nickname || guest.name;
  if ((guest.language || appLanguage) === 'km') {
    const couple = card.nameOne && card.nameTwo ? `${card.nameOne} និង ${card.nameTwo}` : coupleNames;
    const ask =
      guest.rsvp === 'Pending' ? 'សូមជួយឆ្លើយតបថាអាចចូលរួមបានឬទេ' : 'នេះជាលិខិតអញ្ជើញរបស់អ្នក';
    return {
      subject: `លិខិតអញ្ជើញមង្គលការ ${couple}`,
      text: `សូមគោរព ${name}! យើងខ្ញុំសូមគោរពអញ្ជើញចូលរួមពិធីមង្គលការរបស់ ${couple}។ ${ask}៖ ${inviteUrl}`,
    };
  }
  const couple =
    card.nameOneEnglish && card.nameTwoEnglish
      ? `${card.nameOneEnglish} & ${card.nameTwoEnglish}`
      : coupleNames;
  const ask = guest.rsvp === 'Pending' ? 'Please let us know if you can come' : 'Here is your invitation';
  return {
    subject: `Your wedding invitation from ${couple}`,
    text: `Dear ${name}, you're invited to ${couple}'s wedding. ${ask}: ${inviteUrl}`,
  };
}

/**
 * The ways to send a guest their message. Email and SMS need their address or number; WhatsApp
 * opens their own chat when the number is known, else lets you choose the chat.
 */
export function reminderLinks(guest: Guest, inviteUrl: string, message: ReminderMessage): ReminderLink[] {
  const { subject, text } = message;
  const links: ReminderLink[] = [];
  if (guest.email) {
    links.push({
      channel: 'email',
      label: 'Email',
      external: false,
      href: `mailto:${encodeURIComponent(guest.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`,
    });
  }
  if (guest.phone) {
    links.push({
      channel: 'sms',
      label: 'SMS',
      external: false,
      href: `sms:${encodeURIComponent(guest.phone)}?body=${encodeURIComponent(text)}`,
    });
  }
  links.push(
    {
      channel: 'whatsapp',
      label: 'WhatsApp',
      external: true,
      href: `https://wa.me/${whatsAppNumber(guest.phone)}?text=${encodeURIComponent(text)}`,
    },
    {
      channel: 'telegram',
      label: 'Telegram',
      external: true,
      href: `https://t.me/share/url?url=${encodeURIComponent(inviteUrl)}&text=${encodeURIComponent(subject)}`,
    },
  );
  return links;
}

/**
 * The number as wa.me wants it: digits only, with the country code. Local Cambodian numbers
 * ("012 345 678") get 855 in place of the leading 0. Empty when there is no usable number.
 */
export function whatsAppNumber(phone: string): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length < 8) {
    return '';
  }
  if ((phone ?? '').trim().startsWith('+') || !digits.startsWith('0')) {
    return digits;
  }
  if (digits.startsWith('00')) {
    return digits.slice(2);
  }
  return `855${digits.slice(1)}`;
}
