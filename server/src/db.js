import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.PHOTO_DB || join(__dirname, '..', 'data.sqlite');

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function migrate() {
  db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin','technician','doctor'))
  );

  CREATE TABLE IF NOT EXISTS cabins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    device_type TEXT NOT NULL,
    wavelength_nm INTEGER,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS patients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    gender TEXT,
    age INTEGER,
    diagnosis TEXT,
    attending_doctor_id INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS courses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL REFERENCES patients(id),
    body_part TEXT NOT NULL,
    modality TEXT NOT NULL,
    total_sessions INTEGER NOT NULL,
    start_month TEXT NOT NULL,
    dose_mj INTEGER NOT NULL DEFAULT 500,
    reaction_threshold INTEGER NOT NULL DEFAULT 2,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id INTEGER NOT NULL REFERENCES courses(id),
    patient_id INTEGER NOT NULL REFERENCES patients(id),
    cabin_id INTEGER NOT NULL REFERENCES cabins(id),
    session_no INTEGER NOT NULL,
    scheduled_date TEXT NOT NULL,
    start_min INTEGER NOT NULL,
    duration_min INTEGER NOT NULL DEFAULT 20,
    status TEXT NOT NULL DEFAULT 'scheduled'
      CHECK (status IN ('scheduled','completed','cancelled')),
    actual_dose_mj INTEGER,
    reaction_grade INTEGER,
    note TEXT,
    completed_at TEXT,
    UNIQUE (course_id, session_no)
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_date ON sessions(scheduled_date);
  CREATE INDEX IF NOT EXISTS idx_sessions_cabin_date ON sessions(cabin_id, scheduled_date);
  CREATE INDEX IF NOT EXISTS idx_sessions_patient ON sessions(patient_id);

  CREATE TABLE IF NOT EXISTS monthly_remaining (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id INTEGER NOT NULL REFERENCES courses(id),
    month TEXT NOT NULL,
    planned_sessions INTEGER NOT NULL,
    carried_in INTEGER NOT NULL DEFAULT 0,
    UNIQUE (course_id, month)
  );

  CREATE TABLE IF NOT EXISTS daily_summaries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    summary_date TEXT NOT NULL UNIQUE,
    submitted_by INTEGER REFERENCES users(id),
    total_sessions INTEGER NOT NULL,
    completed_sessions INTEGER NOT NULL,
    cancelled_sessions INTEGER NOT NULL,
    flagged_sessions INTEGER NOT NULL,
    total_dose_mj INTEGER NOT NULL,
    note TEXT,
    submitted_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL REFERENCES patients(id),
    taken_on TEXT NOT NULL,
    caption TEXT,
    svg TEXT NOT NULL
  );
  `);
}
