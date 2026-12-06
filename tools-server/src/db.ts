import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import type { SeatsWord } from './activenet.js';
import type { Quote } from './quote.js';

export type Db = ReturnType<typeof openDb>;

export function openDb(file: string) {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS class_cache (
      id INTEGER PRIMARY KEY,
      name TEXT, date TEXT, time TEXT, audience TEXT, price_text TEXT, register_url TEXT,
      seats_word TEXT NOT NULL,
      fetched_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS quotes (
      id TEXT PRIMARY KEY,
      people INTEGER NOT NULL,
      subtotal REAL NOT NULL,
      gst REAL NOT NULL,
      total REAL NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);

  const getSeats = db.prepare<[number], { seats_word: SeatsWord; fetched_at: number }>(
    'SELECT seats_word, fetched_at FROM class_cache WHERE id = ?',
  );
  const putSeats = db.prepare(`
    INSERT INTO class_cache (id, name, date, time, audience, price_text, register_url, seats_word, fetched_at)
    VALUES (@id, @name, @date, @time, @audience, @price_text, @register_url, @seats_word, @fetched_at)
    ON CONFLICT(id) DO UPDATE SET seats_word = excluded.seats_word, fetched_at = excluded.fetched_at,
      name = excluded.name, date = excluded.date, time = excluded.time, audience = excluded.audience,
      price_text = excluded.price_text, register_url = excluded.register_url
  `);
  const insertQuote = db.prepare(
    'INSERT INTO quotes (id, people, subtotal, gst, total, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const getQuote = db.prepare<[string], { id: string }>('SELECT id FROM quotes WHERE id = ?');

  return {
    raw: db,
    getSeats: (id: number) => getSeats.get(id),
    putSeats: (row: {
      id: number; name: string; date: string; time: string; audience: string; price_text: string;
      register_url: string; seats_word: SeatsWord; fetched_at: number;
    }) => putSeats.run(row),
    saveQuote(q: Quote, now = Date.now()): string {
      const id = `q_${randomBytes(8).toString('hex')}`;
      insertQuote.run(id, q.people, q.subtotal, q.gst, q.total, now);
      return id;
    },
    quoteExists: (id: string) => Boolean(getQuote.get(id)),
    close: () => db.close(),
  };
}
