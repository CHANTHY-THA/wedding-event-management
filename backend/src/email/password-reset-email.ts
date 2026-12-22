import type { Email } from './mailer.js';

export type EmailLanguage = 'en' | 'km';

const COPY = {
  en: {
    subject: 'Reset your E-Planning password',
    greeting: (name: string) => `Hi ${name},`,
    intro:
      'We received a request to reset the password for your E-Planning account. ' +
      'Use the button below to choose a new password.',
    button: 'Reset password',
    expiry: (minutes: number) =>
      `This link expires in ${minutes} minutes and can only be used once.`,
    ignore:
      "If you didn't ask to reset your password, you can ignore this email. " +
      "Your password won't change.",
    fallback: "If the button doesn't work, copy this link into your browser:",
  },
  km: {
    subject: 'កំណត់ពាក្យសម្ងាត់ E-Planning របស់អ្នកឡើងវិញ',
    greeting: (name: string) => `សួស្តី ${name},`,
    intro:
      'យើងបានទទួលសំណើកំណត់ពាក្យសម្ងាត់ឡើងវិញសម្រាប់គណនី E-Planning របស់អ្នក។ ' +
      'សូមចុចប៊ូតុងខាងក្រោម ដើម្បីជ្រើសរើសពាក្យសម្ងាត់ថ្មី។',
    button: 'កំណត់ពាក្យសម្ងាត់ឡើងវិញ',
    expiry: (minutes: number) =>
      `តំណនេះនឹងផុតកំណត់ក្នុងរយៈពេល ${minutes} នាទី ហើយអាចប្រើបានតែម្តងប៉ុណ្ណោះ។`,
    ignore:
      'ប្រសិនបើអ្នកមិនបានស្នើសុំកំណត់ពាក្យសម្ងាត់ឡើងវិញទេ អ្នកអាចមិនអើពើនឹងអ៊ីមែលនេះបាន។ ' +
      'ពាក្យសម្ងាត់របស់អ្នកនឹងមិនផ្លាស់ប្តូរទេ។',
    fallback: 'ប្រសិនបើប៊ូតុងមិនដំណើរការ សូមចម្លងតំណនេះទៅក្នុងកម្មវិធីរុករករបស់អ្នក៖',
  },
} as const;

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );

export function passwordResetEmail(options: {
  to: string;
  name: string;
  link: string;
  minutes: number;
  language: EmailLanguage;
}): Email {
  const copy = COPY[options.language];
  const name = escapeHtml(options.name);
  const link = escapeHtml(options.link);
  const paragraph = 'margin:0 0 16px;font-size:15px;line-height:1.6;color:#3f3f46;';

  const html = `<!DOCTYPE html>
<html lang="${options.language}">
  <body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:Arial,'Noto Sans Khmer',sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;">
      <tr>
        <td style="padding:32px 28px;">
          <p style="margin:0 0 24px;font-size:20px;font-weight:700;color:#c91435;">E-Planning</p>
          <p style="${paragraph}">${copy.greeting(name)}</p>
          <p style="${paragraph}">${copy.intro}</p>
          <p style="margin:24px 0;">
            <a href="${link}" style="display:inline-block;padding:12px 22px;border-radius:12px;background:#c91435;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;">${copy.button}</a>
          </p>
          <p style="${paragraph}">${copy.expiry(options.minutes)}</p>
          <p style="${paragraph}">${copy.ignore}</p>
          <p style="margin:24px 0 0;font-size:13px;line-height:1.5;color:#71717a;">${copy.fallback}<br />
            <a href="${link}" style="color:#c91435;word-break:break-all;">${link}</a>
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    copy.greeting(options.name),
    '',
    copy.intro,
    '',
    options.link,
    '',
    copy.expiry(options.minutes),
    copy.ignore,
  ].join('\n');

  return { to: options.to, subject: copy.subject, html, text };
}
