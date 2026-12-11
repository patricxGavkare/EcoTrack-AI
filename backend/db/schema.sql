CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    college TEXT NOT NULL DEFAULT 'VIT Pune',
    green_points INTEGER NOT NULL DEFAULT 0,
    streak_days INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS activities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL DEFAULT 1,
    category TEXT NOT NULL,
    sub_type TEXT NOT NULL,
    amount REAL NOT NULL,
    co2e REAL NOT NULL,
    logged_at TEXT NOT NULL,
    period TEXT NOT NULL DEFAULT 'daily'
);

CREATE INDEX IF NOT EXISTS idx_activities_user_logged ON activities (user_id, logged_at);
