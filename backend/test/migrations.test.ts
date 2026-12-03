import { describe, expect, it } from 'vitest';
import { migrate } from '../src/migrate.js';
import { connectTestDatabase } from './test-db.js';

describe('database migrations', () => {
  it('moves event program agendas into normalized tables without losing entries', async () => {
    const db = await connectTestDatabase();
    try {
      await migrate(db);
      const [wedding] = await db.query<{ id: number }>(
        'INSERT INTO weddings (name) VALUES ($1) RETURNING id',
        ['Event migration test'],
      );
      await db.query(
        'ALTER TABLE wedding_events ADD COLUMN program_agenda JSONB NOT NULL DEFAULT \'[]\'::jsonb',
      );
      const agenda = [
        {
          date: '2027-06-12',
          programs: [
            { name: 'Welcome guests', time: '15:00' },
            { name: 'Ceremony', time: '16:00' },
          ],
        },
        { date: '2027-06-13', programs: [{ name: 'Brunch', time: '10:00' }] },
      ];
      await db.query(
        `INSERT INTO wedding_events
           (wedding_id, id, name, type, partner_one, partner_two, event_date, rsvp_deadline,
            time, venue, city, program_agenda)
         VALUES ($1, 'agenda-test', 'Test wedding', 'Wedding', 'A', 'B', '2027-06-12',
                 '2027-05-01', '15:00', 'Test venue', 'Test city', $2::jsonb)`,
        [wedding.id, JSON.stringify(agenda)],
      );
      await db.exec(
        'DROP TABLE wedding_event_agenda_items; DROP TABLE wedding_event_agenda_days',
      );
      await db.query('DELETE FROM schema_migrations WHERE name = $1', [
        '012_normalize_event_agendas.sql',
      ]);

      expect(await migrate(db)).toEqual(['012_normalize_event_agendas.sql']);
      expect(
        await db.query<{ event_date: string; day_index: number }>(
          `SELECT event_date::text AS event_date, day_index FROM wedding_event_agenda_days
            WHERE wedding_id = $1 AND event_id = $2 ORDER BY day_index`,
          [wedding.id, 'agenda-test'],
        ),
      ).toEqual([
        { event_date: '2027-06-12', day_index: 0 },
        { event_date: '2027-06-13', day_index: 1 },
      ]);
      expect(
        await db.query<{ name: string; time: string; program_index: number }>(
          `SELECT name, time, program_index FROM wedding_event_agenda_items
            WHERE wedding_id = $1 AND event_id = $2
            ORDER BY day_index, program_index`,
          [wedding.id, 'agenda-test'],
        ),
      ).toEqual([
        { name: 'Welcome guests', time: '15:00', program_index: 0 },
        { name: 'Ceremony', time: '16:00', program_index: 1 },
        { name: 'Brunch', time: '10:00', program_index: 0 },
      ]);
      const columns = await db.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
          WHERE table_name = 'wedding_events' AND column_name = 'program_agenda'`,
      );
      expect(columns).toEqual([]);
    } finally {
      await db.close();
    }
  });

  it('adds the vendor name column to existing budget tables', async () => {
    const db = await connectTestDatabase();
    try {
      await migrate(db);
      const [wedding] = await db.query<{ id: number }>(
        'INSERT INTO weddings (name) VALUES ($1) RETURNING id',
        ['Migration test'],
      );
      await db.query(
        `INSERT INTO budget_expenses (wedding_id, name, category, estimated)
         VALUES ($1, $2, $3, $4)`,
        [wedding.id, 'Venue', 'Reception', 100],
      );

      await db.exec('ALTER TABLE budget_expenses DROP COLUMN vendor_name');
      await db.query('DELETE FROM schema_migrations WHERE name = $1', [
        '009_budget_vendor_name.sql',
      ]);

      expect(await migrate(db)).toEqual(['009_budget_vendor_name.sql']);
      expect(await db.query<{ vendor_name: string }>(
        'SELECT vendor_name FROM budget_expenses',
      )).toEqual([{ vendor_name: '' }]);
    } finally {
      await db.close();
    }
  });
});
