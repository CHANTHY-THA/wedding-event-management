CREATE TABLE wedding_event_agenda_days (
  wedding_id INTEGER NOT NULL,
  event_id TEXT NOT NULL,
  day_index INTEGER NOT NULL CHECK (day_index >= 0),
  event_date DATE NOT NULL,
  PRIMARY KEY (wedding_id, event_id, day_index),
  FOREIGN KEY (wedding_id, event_id)
    REFERENCES wedding_events (wedding_id, id) ON DELETE CASCADE
);

CREATE TABLE wedding_event_agenda_items (
  wedding_id INTEGER NOT NULL,
  event_id TEXT NOT NULL,
  day_index INTEGER NOT NULL,
  program_index INTEGER NOT NULL CHECK (program_index >= 0),
  name TEXT NOT NULL,
  time TEXT NOT NULL,
  PRIMARY KEY (wedding_id, event_id, day_index, program_index),
  FOREIGN KEY (wedding_id, event_id, day_index)
    REFERENCES wedding_event_agenda_days (wedding_id, event_id, day_index) ON DELETE CASCADE
);

INSERT INTO wedding_event_agenda_days (wedding_id, event_id, day_index, event_date)
SELECT event.wedding_id, event.id, (agenda.ordinality - 1)::integer,
       (agenda.value->>'date')::date
  FROM wedding_events AS event
 CROSS JOIN LATERAL jsonb_array_elements(event.program_agenda)
   WITH ORDINALITY AS agenda(value, ordinality);

INSERT INTO wedding_event_agenda_items
  (wedding_id, event_id, day_index, program_index, name, time)
SELECT event.wedding_id, event.id, (agenda.ordinality - 1)::integer,
       (program.ordinality - 1)::integer, program.value->>'name', program.value->>'time'
  FROM wedding_events AS event
 CROSS JOIN LATERAL jsonb_array_elements(event.program_agenda)
   WITH ORDINALITY AS agenda(value, ordinality)
 CROSS JOIN LATERAL jsonb_array_elements(agenda.value->'programs')
   WITH ORDINALITY AS program(value, ordinality);

ALTER TABLE wedding_events DROP COLUMN program_agenda;
