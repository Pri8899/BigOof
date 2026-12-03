// database/db.js — SQLite setup, migrations, transactions, and helper functions
const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

let defaultDbPath = path.join(__dirname, '..', 'bigoof.db');
if (!fs.existsSync(defaultDbPath) && fs.existsSync(path.join(__dirname, '..', 'cpbot.db'))) {
  defaultDbPath = path.join(__dirname, '..', 'cpbot.db');
}

const DB_PATH = process.env.DATABASE_PATH || defaultDbPath;
let dbInstance;

function ensureSchema(instance) {
  instance.exec(`
    CREATE TABLE IF NOT EXISTS users (
      discord_id    TEXT PRIMARY KEY,
      username      TEXT,
      cf_handle     TEXT,
      lc_handle     TEXT,
      ac_handle     TEXT,
      toph_handle   TEXT,
      github_handle TEXT,
      joined_at     INTEGER DEFAULT (strftime('%s','now'))
    );

    CREATE TABLE IF NOT EXISTS ratings (
      discord_id   TEXT NOT NULL,
      platform     TEXT NOT NULL,
      rating       INTEGER DEFAULT 0,
      max_rating   INTEGER DEFAULT 0,
      rank_title   TEXT DEFAULT 'Unrated',
      solved       INTEGER DEFAULT 0,
      acceptance   REAL DEFAULT 0,
      updated_at   INTEGER DEFAULT (strftime('%s','now')),
      PRIMARY KEY (discord_id, platform)
    );

    CREATE TABLE IF NOT EXISTS cf_contest_cache (
      contest_id   TEXT PRIMARY KEY,
      name         TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notified_contests (
      contest_id     TEXT PRIMARY KEY,
      platform       TEXT NOT NULL,
      name           TEXT,
      start_time     INTEGER,
      duration_sec   INTEGER,
      url            TEXT,
      notified_24h   INTEGER DEFAULT 0,
      notified_1h    INTEGER DEFAULT 0,
      discord_msg_id TEXT,
      time_na        INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS contest_reminder_messages (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      contest_id TEXT NOT NULL,
      guild_id   TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contest_user_subscriptions (
      contest_id TEXT NOT NULL,
      discord_id TEXT NOT NULL,
      dm_sent    INTEGER DEFAULT 0,
      created_at INTEGER DEFAULT (strftime('%s','now')),
      PRIMARY KEY (contest_id, discord_id)
    );

    CREATE TABLE IF NOT EXISTS user_contest_prefs (
      discord_id   TEXT PRIMARY KEY,
      platforms    TEXT DEFAULT '[]',
      lead_minutes INTEGER DEFAULT 15,
      dm_enabled   INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS guild_config (
      guild_id TEXT NOT NULL DEFAULT 'global',
      key      TEXT NOT NULL,
      value    TEXT,
      PRIMARY KEY (guild_id, key)
    );

    CREATE TABLE IF NOT EXISTS rating_history (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      discord_id   TEXT NOT NULL,
      platform     TEXT NOT NULL,
      rating       INTEGER NOT NULL,
      recorded_at  INTEGER DEFAULT (strftime('%s','now'))
    );

    CREATE TABLE IF NOT EXISTS streaks (
      discord_id       TEXT NOT NULL,
      platform         TEXT NOT NULL,
      current_streak   INTEGER DEFAULT 0,
      max_streak       INTEGER DEFAULT 0,
      last_active_date TEXT,
      PRIMARY KEY (discord_id, platform)
    );

    CREATE TABLE IF NOT EXISTS vs_matches (
      id             TEXT PRIMARY KEY,
      channel_id     TEXT NOT NULL,
      guild_id       TEXT NOT NULL,
      creator_id     TEXT NOT NULL,
      rating         INTEGER NOT NULL,
      tag            TEXT,
      division       TEXT,
      duration_min   INTEGER NOT NULL,
      problems_count INTEGER NOT NULL,
      problems       TEXT,
      mode           TEXT DEFAULT 'grid',
      locks          TEXT DEFAULT '{}',
      status         TEXT NOT NULL DEFAULT 'lobby',
      started_at     INTEGER,
      ends_at        INTEGER
    );

    CREATE TABLE IF NOT EXISTS vs_participants (
      match_id       TEXT NOT NULL,
      discord_id     TEXT NOT NULL,
      cf_handle      TEXT NOT NULL,
      score          INTEGER DEFAULT 0,
      solves         TEXT DEFAULT '{}',
      wrong_attempts TEXT DEFAULT '{}',
      PRIMARY KEY (match_id, discord_id)
    );

    CREATE TABLE IF NOT EXISTS virtual_contests (
      id           TEXT PRIMARY KEY,
      channel_id   TEXT NOT NULL,
      guild_id     TEXT NOT NULL,
      started_by   TEXT NOT NULL,
      difficulty   TEXT NOT NULL,
      duration_sec INTEGER NOT NULL,
      started_at   INTEGER NOT NULL,
      ends_at      INTEGER NOT NULL,
      ended        INTEGER DEFAULT 0,
      problems     TEXT,
      type         TEXT DEFAULT 'individual'
    );

    CREATE TABLE IF NOT EXISTS vc_participants (
      vc_id       TEXT NOT NULL,
      discord_id  TEXT NOT NULL,
      cf_handle   TEXT,
      solved      INTEGER DEFAULT 0,
      finish_time INTEGER,
      team        TEXT DEFAULT NULL,
      PRIMARY KEY (vc_id, discord_id)
    );

    CREATE TABLE IF NOT EXISTS daily_problems (
      date_str        TEXT PRIMARY KEY,
      p1_id           TEXT,
      p2_id           TEXT,
      p3_id           TEXT,
      p4_id           TEXT,
      p5_id           TEXT,
      first_blood_1   TEXT,
      first_blood_2   TEXT,
      first_blood_3   TEXT,
      first_blood_4   TEXT,
      first_blood_5   TEXT,
      sweep_announced TEXT DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS last_submissions (
      discord_id TEXT NOT NULL,
      platform   TEXT NOT NULL,
      last_id    INTEGER,
      PRIMARY KEY (discord_id, platform)
    );

    CREATE TABLE IF NOT EXISTS weekly_snapshots (
      discord_id    TEXT NOT NULL,
      platform      TEXT NOT NULL,
      rating        INTEGER DEFAULT 0,
      solved        INTEGER DEFAULT 0,
      snapshot_date TEXT,
      PRIMARY KEY (discord_id, platform)
    );

    CREATE TABLE IF NOT EXISTS processed_submissions (
      id        TEXT PRIMARY KEY,
      timestamp INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contest_wrapups (
      contest_id TEXT NOT NULL,
      guild_id   TEXT NOT NULL,
      posted_at  INTEGER DEFAULT (strftime('%s','now')),
      PRIMARY KEY (contest_id, guild_id)
    );

    CREATE TABLE IF NOT EXISTS processed_github_commits (
      sha        TEXT PRIMARY KEY,
      repo       TEXT NOT NULL,
      author     TEXT,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    );

    CREATE TABLE IF NOT EXISTS study_forms (
      id         TEXT PRIMARY KEY,
      guild_id   TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      message_id TEXT,
      date_str   TEXT NOT NULL,
      created_at INTEGER DEFAULT (strftime('%s','now')),
      completed  INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS study_items (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      form_id    TEXT NOT NULL,
      subject    TEXT NOT NULL,
      details    TEXT NOT NULL,
      added_by   TEXT NOT NULL,
      updated_by TEXT,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    );

    CREATE TABLE IF NOT EXISTS study_ticks (
      item_id    INTEGER NOT NULL,
      discord_id TEXT NOT NULL,
      ticked_at  INTEGER DEFAULT (strftime('%s','now')),
      PRIMARY KEY (item_id, discord_id)
    );
  `);
}

function addColumnIfMissing(instance, table, colDef) {
  const colName = colDef.trim().split(/\s+/)[0];
  const cols = instance.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some(c => c.name === colName)) {
    instance.exec(`ALTER TABLE ${table} ADD COLUMN ${colDef};`);
  }
}

function runMigrations(instance) {
  ensureSchema(instance);

  addColumnIfMissing(instance, 'users', 'cf_handle TEXT');
  addColumnIfMissing(instance, 'users', 'lc_handle TEXT');
  addColumnIfMissing(instance, 'users', 'ac_handle TEXT');
  addColumnIfMissing(instance, 'users', 'toph_handle TEXT');
  addColumnIfMissing(instance, 'users', 'github_handle TEXT');
  addColumnIfMissing(instance, 'users', 'joined_at INTEGER');
  addColumnIfMissing(instance, 'notified_contests', 'discord_msg_id TEXT');
  addColumnIfMissing(instance, 'notified_contests', 'time_na INTEGER DEFAULT 0');
  addColumnIfMissing(instance, 'virtual_contests', "type TEXT DEFAULT 'individual'");
  addColumnIfMissing(instance, 'vc_participants', 'team TEXT DEFAULT NULL');
  addColumnIfMissing(instance, 'daily_problems', "sweep_announced TEXT DEFAULT '[]'");
  ['p4_id TEXT', 'p5_id TEXT', 'first_blood_4 TEXT', 'first_blood_5 TEXT'].forEach(col =>
    addColumnIfMissing(instance, 'daily_problems', col)
  );
  addColumnIfMissing(instance, 'vs_matches', 'division TEXT');
  addColumnIfMissing(instance, 'vs_matches', "mode TEXT DEFAULT 'grid'");
  addColumnIfMissing(instance, 'vs_matches', "locks TEXT DEFAULT '{}'");

  // Upgrade legacy single-guild guild_config schema if needed
  try {
    const tableInfo = instance.prepare('PRAGMA table_info(guild_config)').all();
    const hasGuildId = tableInfo.some(col => col.name === 'guild_id');
    if (tableInfo.length > 0 && !hasGuildId) {
      instance.exec(`
        CREATE TABLE guild_config_new (
          guild_id TEXT NOT NULL DEFAULT 'global',
          key      TEXT NOT NULL,
          value    TEXT,
          PRIMARY KEY (guild_id, key)
        );
        INSERT OR IGNORE INTO guild_config_new (guild_id, key, value)
        SELECT 'global', key, value FROM guild_config;
        DROP TABLE guild_config;
        ALTER TABLE guild_config_new RENAME TO guild_config;
      `);
      console.log('[Migration] Upgraded guild_config to multi-guild schema.');
    }
  } catch (e) {
    console.error('[Migration] guild_config check error:', e.message);
  }
}

function initDb() {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  try {
    dbInstance = new Database(DB_PATH);
    dbInstance.pragma('journal_mode = WAL');
    runMigrations(dbInstance);
  } catch (err) {
    if (err.message && err.message.toLowerCase().includes('malformed')) {
      const stamp = Date.now();
      console.warn(`[Database] Database is malformed! Preserving corrupt copy as .corrupt-${stamp} and recreating...`);
      for (const suffix of ['', '-wal', '-shm']) {
        const src = DB_PATH + suffix;
        if (fs.existsSync(src)) {
          fs.renameSync(src, `${src}.corrupt-${stamp}`);
        }
      }
      dbInstance = new Database(DB_PATH);
      dbInstance.pragma('journal_mode = WAL');
      runMigrations(dbInstance);
    } else {
      throw err;
    }
  }
}

initDb();

const db = new Proxy({}, {
  get(target, prop) {
    const val = dbInstance[prop];
    return typeof val === 'function' ? val.bind(dbInstance) : val;
  }
});

/**
 * Wraps a SQLite transaction so it automatically rebinds if `reloadDatabase` swaps `dbInstance`.
 */
function makeTransaction(fn) {
  let cachedInstance = null;
  let cachedTx = null;
  return (...args) => {
    if (cachedInstance !== dbInstance || !cachedTx) {
      cachedInstance = dbInstance;
      cachedTx = dbInstance.transaction(fn);
    }
    return cachedTx(...args);
  };
}

function checkpointWal() {
  if (dbInstance) {
    dbInstance.pragma('wal_checkpoint(TRUNCATE)');
  }
}

async function createBackupCopy(destPath) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  await dbInstance.backup(destPath);
}

/**
 * Validates an uploaded/fetched SQLite buffer, backs up current DB, swaps safely, and re-runs migrations.
 */
function reloadDatabase(dataBuffer) {
  if (!Buffer.isBuffer(dataBuffer) || dataBuffer.length < 100) {
    throw new Error('Invalid or empty database file buffer.');
  }

  const header = dataBuffer.subarray(0, 16).toString('utf8');
  if (!header.startsWith('SQLite format 3\0')) {
    throw new Error('File is not a valid SQLite 3 database.');
  }

  const tmpPath = `${DB_PATH}.restore-${Date.now()}`;
  try {
    fs.writeFileSync(tmpPath, dataBuffer);
    const probe = new Database(tmpPath, { fileMustExist: true });
    try {
      const integrity = probe.pragma('quick_check', { simple: true });
      if (integrity !== 'ok') {
        throw new Error(`SQLite integrity check failed: ${integrity}`);
      }
      const requiredTables = probe.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('users', 'guild_config')"
      ).all();
      if (requiredTables.length < 2) {
        throw new Error('Uploaded file does not match BigOof database schema (missing users or guild_config).');
      }
    } finally {
      probe.close();
    }

    if (fs.existsSync(DB_PATH)) {
      try {
        checkpointWal();
        fs.copyFileSync(DB_PATH, `${DB_PATH}.pre-restore.bak`);
      } catch (_) {}
    }

    try {
      dbInstance.close();
    } catch (_) {}

    if (fs.existsSync(DB_PATH + '-wal')) fs.unlinkSync(DB_PATH + '-wal');
    if (fs.existsSync(DB_PATH + '-shm')) fs.unlinkSync(DB_PATH + '-shm');

    fs.renameSync(tmpPath, DB_PATH);
    initDb();
    console.log('[Database] Successfully reloaded & migrated database in memory.');
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      try { fs.unlinkSync(tmpPath); } catch (_) {}
    }
    if (!dbInstance || !dbInstance.open) {
      initDb();
    }
    throw err;
  }
}

// ─── Allowlists for dynamic column names ──────────────────────
const ALLOWED_PLATFORMS = new Set(['cf', 'ac', 'toph', 'github']);
const ALLOWED_CONTEST_NOTIFY_FIELDS = new Set(['notified_24h', 'notified_1h']);
const ALLOWED_FIRST_BLOOD_FIELDS = new Set([
  'first_blood_1', 'first_blood_2', 'first_blood_3', 'first_blood_4', 'first_blood_5'
]);

function assertAllowed(set, val, label) {
  if (!set.has(val)) {
    throw new Error(`Invalid ${label}: ${val}`);
  }
}

// ─── User Helpers ────────────────────────────────────────────
function getUser(discordId) {
  return db.prepare('SELECT * FROM users WHERE discord_id = ?').get(discordId);
}

function upsertUser(discordId, username) {
  db.prepare(`
    INSERT INTO users (discord_id, username) VALUES (?, ?)
    ON CONFLICT(discord_id) DO UPDATE SET username = excluded.username
  `).run(discordId, username);
}

function linkPlatform(discordId, platform, handle) {
  assertAllowed(ALLOWED_PLATFORMS, platform, 'platform');
  const col = `${platform}_handle`;
  db.prepare(`UPDATE users SET ${col} = ? WHERE discord_id = ?`).run(handle, discordId);
}

const unlinkPlatform = makeTransaction((discordId, platform) => {
  assertAllowed(ALLOWED_PLATFORMS, platform, 'platform');
  const col = `${platform}_handle`;
  db.prepare(`UPDATE users SET ${col} = NULL WHERE discord_id = ?`).run(discordId);
  db.prepare('DELETE FROM ratings WHERE discord_id = ? AND platform = ?').run(discordId, platform);
  db.prepare('DELETE FROM last_submissions WHERE discord_id = ? AND platform = ?').run(discordId, platform);
  db.prepare('DELETE FROM streaks WHERE discord_id = ? AND platform = ?').run(discordId, platform);
  db.prepare('DELETE FROM weekly_snapshots WHERE discord_id = ? AND platform = ?').run(discordId, platform);
  db.prepare('DELETE FROM rating_history WHERE discord_id = ? AND platform = ?').run(discordId, platform);
  db.prepare('DELETE FROM processed_submissions WHERE id LIKE ?').run(`${platform}_prob_${discordId}_%`);
});

const purgeUser = makeTransaction((discordId) => {
  const user = getUser(discordId);
  if (!user) return false;

  db.prepare(`
    DELETE FROM vs_participants
    WHERE match_id IN (SELECT id FROM vs_matches WHERE creator_id = ? AND status = 'lobby')
  `).run(discordId);
  db.prepare("DELETE FROM vs_matches WHERE creator_id = ? AND status = 'lobby'").run(discordId);
  db.prepare('DELETE FROM vs_participants WHERE discord_id = ?').run(discordId);
  db.prepare('DELETE FROM vc_participants WHERE discord_id = ?').run(discordId);
  db.prepare('DELETE FROM virtual_contests WHERE started_by = ? AND ended = 0').run(discordId);
  db.prepare('DELETE FROM processed_submissions WHERE id LIKE ?').run(`%_prob_${discordId}_%`);
  db.prepare('DELETE FROM study_ticks WHERE discord_id = ?').run(discordId);
  db.prepare('DELETE FROM contest_user_subscriptions WHERE discord_id = ?').run(discordId);
  db.prepare('DELETE FROM user_contest_prefs WHERE discord_id = ?').run(discordId);
  db.prepare('DELETE FROM ratings WHERE discord_id = ?').run(discordId);
  db.prepare('DELETE FROM last_submissions WHERE discord_id = ?').run(discordId);
  db.prepare('DELETE FROM streaks WHERE discord_id = ?').run(discordId);
  db.prepare('DELETE FROM weekly_snapshots WHERE discord_id = ?').run(discordId);
  db.prepare('DELETE FROM rating_history WHERE discord_id = ?').run(discordId);
  db.prepare('DELETE FROM users WHERE discord_id = ?').run(discordId);

  return true;
});

function getAllUsers() {
  return db.prepare('SELECT * FROM users').all();
}

// ─── Rating Helpers ──────────────────────────────────────────
function upsertRating(discordId, platform, data) {
  db.prepare(`
    INSERT INTO ratings (discord_id, platform, rating, max_rating, rank_title, solved, acceptance, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%s','now'))
    ON CONFLICT(discord_id, platform) DO UPDATE SET
      rating     = excluded.rating,
      max_rating = MAX(ratings.max_rating, excluded.max_rating),
      rank_title = excluded.rank_title,
      solved     = MAX(ratings.solved, excluded.solved),
      acceptance = excluded.acceptance,
      updated_at = excluded.updated_at
  `).run(
    discordId,
    platform,
    data.rating ?? 0,
    data.max_rating ?? 0,
    data.rank_title ?? 'Unrated',
    data.solved ?? 0,
    data.acceptance ?? 0
  );
}

function getRatings(discordId) {
  return db.prepare('SELECT * FROM ratings WHERE discord_id = ?').all(discordId);
}

function getAllRatings() {
  return db.prepare('SELECT * FROM ratings').all();
}

// ─── Contest Helpers ──────────────────────────────────────────
function upsertContest(contestId, platform, name, startTime, durationSec, url) {
  const existing = db.prepare('SELECT start_time, duration_sec FROM notified_contests WHERE contest_id = ?').get(contestId);

  if (existing) {
    let query = 'UPDATE notified_contests SET name = ?, start_time = ?, duration_sec = ?, url = ?';
    const params = [name, startTime, durationSec, url];
    if (existing.start_time !== startTime) {
      query += ', notified_24h = 0, notified_1h = 0';
    }
    query += ' WHERE contest_id = ?';
    params.push(contestId);
    db.prepare(query).run(...params);

    if (startTime && (existing.start_time !== startTime || existing.duration_sec !== durationSec)) {
      const dur = Number(durationSec) > 0 ? Number(durationSec) : 3600;
      db.prepare('UPDATE contest_reminder_messages SET expires_at = ? WHERE contest_id = ?')
        .run(Number(startTime) + dur, contestId);
    }
  } else {
    db.prepare(`
      INSERT INTO notified_contests (contest_id, platform, name, start_time, duration_sec, url)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(contestId, platform, name, startTime, durationSec, url);
  }
}

function getUpcomingContests(maxSeconds = 7 * 24 * 3600) {
  const now = Math.floor(Date.now() / 1000);
  return db.prepare(`
    SELECT * FROM notified_contests
    WHERE ((start_time + COALESCE(duration_sec, 0)) > ? AND start_time < ?)
       OR (platform = 'Custom' AND start_time IS NULL)
    ORDER BY COALESCE(start_time, 9999999999) ASC
  `).all(now, now + maxSeconds);
}

function getContestsNeedingReminders() {
  const now = Math.floor(Date.now() / 1000);
  return db.prepare(`
    SELECT * FROM notified_contests
    WHERE start_time IS NOT NULL
      AND start_time > ?
      AND start_time <= ?
      AND (notified_24h = 0 OR notified_1h = 0)
    ORDER BY start_time ASC
  `).all(now, now + 24 * 3600);
}

function markContestNotified(contestId, field) {
  assertAllowed(ALLOWED_CONTEST_NOTIFY_FIELDS, field, 'notification field');
  db.prepare(`UPDATE notified_contests SET ${field} = 1 WHERE contest_id = ?`).run(contestId);
}

function addContestReminderMessage(contestId, guildId, channelId, messageId, expiresAt) {
  db.prepare(`
    INSERT INTO contest_reminder_messages (contest_id, guild_id, channel_id, message_id, expires_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(contestId, String(guildId), String(channelId), String(messageId), Number(expiresAt));
}

function getExpiredContestReminderMessages(nowSec = Math.floor(Date.now() / 1000)) {
  return db.prepare('SELECT * FROM contest_reminder_messages WHERE expires_at <= ?').all(Number(nowSec));
}

function getContestReminderMessagesByHorizon(maxExpiresAt) {
  return db.prepare('SELECT * FROM contest_reminder_messages WHERE expires_at <= ?').all(Number(maxExpiresAt));
}

function getContestReminderMessagesByContest(contestId) {
  return db.prepare('SELECT * FROM contest_reminder_messages WHERE contest_id = ?').all(contestId);
}

function deleteContestReminderMessageRecord(id) {
  db.prepare('DELETE FROM contest_reminder_messages WHERE id = ?').run(Number(id));
}

function deleteContestReminderMessagesByContest(contestId) {
  db.prepare('DELETE FROM contest_reminder_messages WHERE contest_id = ?').run(contestId);
}

function deleteContestReminderMessagesByChannel(channelId) {
  db.prepare('DELETE FROM contest_reminder_messages WHERE channel_id = ?').run(String(channelId));
}

function getContestByUrl(url) {
  if (!url) return null;
  return db.prepare('SELECT * FROM notified_contests WHERE url = ? LIMIT 1').get(url);
}

function getContestById(contestId) {
  if (!contestId) return null;
  return db.prepare('SELECT * FROM notified_contests WHERE contest_id = ?').get(String(contestId));
}

function toggleContestSubscription(contestId, discordId) {
  const cId = String(contestId);
  const uId = String(discordId);
  const existing = db.prepare(
    'SELECT dm_sent FROM contest_user_subscriptions WHERE contest_id = ? AND discord_id = ?'
  ).get(cId, uId);
  if (existing) {
    db.prepare('DELETE FROM contest_user_subscriptions WHERE contest_id = ? AND discord_id = ?').run(cId, uId);
    return { subscribed: false };
  }
  db.prepare(
    'INSERT INTO contest_user_subscriptions (contest_id, discord_id, dm_sent) VALUES (?, ?, 0)'
  ).run(cId, uId);
  return { subscribed: true };
}

function getUserContestSubscriptions(discordId) {
  const now = Math.floor(Date.now() / 1000);
  return db.prepare(`
    SELECT c.*, s.dm_sent, s.created_at
    FROM contest_user_subscriptions s
    JOIN notified_contests c ON c.contest_id = s.contest_id
    WHERE s.discord_id = ? AND c.start_time IS NOT NULL AND c.start_time > ?
    ORDER BY c.start_time ASC
  `).all(String(discordId), now - 300);
}

function clearUserContestSubscriptions(discordId) {
  db.prepare('DELETE FROM contest_user_subscriptions WHERE discord_id = ?').run(String(discordId));
}

function getUserContestPrefs(discordId) {
  const row = db.prepare('SELECT * FROM user_contest_prefs WHERE discord_id = ?').get(String(discordId));
  if (!row) {
    return { discord_id: String(discordId), platforms: [], lead_minutes: 15, dm_enabled: 0 };
  }
  let platforms = [];
  try { platforms = JSON.parse(row.platforms || '[]'); } catch { platforms = []; }
  return {
    discord_id: row.discord_id,
    platforms: Array.isArray(platforms) ? platforms : [],
    lead_minutes: Number(row.lead_minutes) || 15,
    dm_enabled: Number(row.dm_enabled) ? 1 : 0
  };
}

function setUserContestPrefs(discordId, { platforms = [], leadMinutes = 15, dmEnabled = true } = {}) {
  db.prepare(`
    INSERT INTO user_contest_prefs (discord_id, platforms, lead_minutes, dm_enabled)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(discord_id) DO UPDATE SET
      platforms    = excluded.platforms,
      lead_minutes = excluded.lead_minutes,
      dm_enabled   = excluded.dm_enabled
  `).run(String(discordId), JSON.stringify(platforms), Number(leadMinutes) || 15, dmEnabled ? 1 : 0);
}

function getPendingPersonalContestDMs(nowSec = Math.floor(Date.now() / 1000)) {
  const upcoming = db.prepare(`
    SELECT * FROM notified_contests
    WHERE start_time IS NOT NULL AND start_time > ? AND start_time <= ?
    ORDER BY start_time ASC
  `).all(nowSec, nowSec + 3660);

  if (upcoming.length === 0) return [];

  const prefsRows = db.prepare('SELECT * FROM user_contest_prefs').all();
  const prefsByUser = new Map();
  const autoUsers = [];
  for (const r of prefsRows) {
    let platforms = [];
    try { platforms = JSON.parse(r.platforms || '[]'); } catch { platforms = []; }
    const pref = {
      discord_id: r.discord_id,
      platforms: Array.isArray(platforms) ? platforms : [],
      lead_minutes: Math.max(5, Math.min(60, Number(r.lead_minutes) || 15)),
      dm_enabled: Number(r.dm_enabled) ? 1 : 0
    };
    prefsByUser.set(r.discord_id, pref);
    if (pref.dm_enabled && pref.platforms.length > 0) autoUsers.push(pref);
  }

  const subRows = db.prepare(`
    SELECT contest_id, discord_id, dm_sent
    FROM contest_user_subscriptions
  `).all();
  const subByKey = new Map();
  for (const s of subRows) {
    subByKey.set(`${s.contest_id}:${s.discord_id}`, s);
  }

  const due = [];
  const dedup = new Set();

  for (const contest of upcoming) {
    const timeLeft = contest.start_time - nowSec;

    // 1. Explicit per-contest subscriptions
    for (const s of subRows) {
      if (s.contest_id !== contest.contest_id || s.dm_sent) continue;
      const leadSec = (prefsByUser.get(s.discord_id)?.lead_minutes || 15) * 60;
      if (timeLeft <= leadSec) {
        const k = `${contest.contest_id}:${s.discord_id}`;
        if (!dedup.has(k)) {
          dedup.add(k);
          due.push({ contest, discord_id: s.discord_id, leadMinutes: Math.round(leadSec / 60) });
        }
      }
    }

    // 2. Platform-wide auto-reminders
    for (const pref of autoUsers) {
      if (!pref.platforms.includes(contest.platform)) continue;
      if (timeLeft <= pref.lead_minutes * 60) {
        const k = `${contest.contest_id}:${pref.discord_id}`;
        const existingSub = subByKey.get(k);
        if (existingSub?.dm_sent) continue;
        if (!dedup.has(k)) {
          dedup.add(k);
          due.push({ contest, discord_id: pref.discord_id, leadMinutes: pref.lead_minutes });
        }
      }
    }
  }

  return due;
}

function markContestUserDmSent(contestId, discordId) {
  db.prepare(`
    INSERT INTO contest_user_subscriptions (contest_id, discord_id, dm_sent)
    VALUES (?, ?, 1)
    ON CONFLICT(contest_id, discord_id) DO UPDATE SET dm_sent = 1
  `).run(String(contestId), String(discordId));
}

function pruneOldContestSubscriptions(cutoffSec = Math.floor(Date.now() / 1000) - 7200) {
  db.prepare(`
    DELETE FROM contest_user_subscriptions
    WHERE contest_id IN (
      SELECT contest_id FROM notified_contests WHERE start_time IS NOT NULL AND start_time < ?
    )
  `).run(cutoffSec);
}

// ─── Rating History Helpers ──────────────────────────────────
function insertRatingHistory(discordId, platform, rating) {
  const last = db.prepare(`
    SELECT rating FROM rating_history
    WHERE discord_id = ? AND platform = ?
    ORDER BY recorded_at DESC, id DESC LIMIT 1
  `).get(discordId, platform);
  if (!last || last.rating !== rating) {
    db.prepare('INSERT INTO rating_history (discord_id, platform, rating) VALUES (?, ?, ?)').run(discordId, platform, rating);
  }
}

function getRatingHistory(discordId, platform, limit = 30) {
  return db.prepare(`
    SELECT rating, recorded_at FROM (
      SELECT id, rating, recorded_at FROM rating_history
      WHERE discord_id = ? AND platform = ?
      ORDER BY recorded_at DESC, id DESC
      LIMIT ?
    )
    ORDER BY recorded_at ASC, id ASC
  `).all(discordId, platform, limit);
}

// ─── Streak Helpers ──────────────────────────────────────────
function upsertStreak(discordId, platform, currentStreak, maxStreak, lastActiveDate) {
  db.prepare(`
    INSERT INTO streaks (discord_id, platform, current_streak, max_streak, last_active_date)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(discord_id, platform) DO UPDATE SET
      current_streak   = excluded.current_streak,
      max_streak       = MAX(streaks.max_streak, excluded.max_streak),
      last_active_date = excluded.last_active_date
  `).run(discordId, platform, currentStreak, maxStreak, lastActiveDate);
}

function getStreak(discordId, platform) {
  return db.prepare('SELECT * FROM streaks WHERE discord_id = ? AND platform = ?').get(discordId, platform);
}

function getAllStreaks() {
  return db.prepare('SELECT * FROM streaks').all();
}

// ─── Virtual Contest Helpers ──────────────────────────────────
function parseVC(row) {
  if (!row) return row;
  if (typeof row.problems === 'string') {
    try { row.problems = JSON.parse(row.problems); } catch { row.problems = []; }
  }
  return row;
}

function createVC(id, channelId, guildId, startedBy, difficulty, durationSec, problems, type = 'individual') {
  const now = Math.floor(Date.now() / 1000);
  const endsAt = now + durationSec;
  db.prepare(`
    INSERT INTO virtual_contests (id, channel_id, guild_id, started_by, difficulty, duration_sec, started_at, ends_at, problems, type)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, channelId, guildId, startedBy, difficulty, durationSec, now, endsAt, JSON.stringify(problems), type);
}

function getVC(id) {
  return parseVC(db.prepare('SELECT * FROM virtual_contests WHERE id = ?').get(id));
}

function getAllActiveVCs() {
  return db.prepare('SELECT * FROM virtual_contests WHERE ended = 0').all().map(parseVC);
}

function markVCEndedIfActive(id) {
  const info = db.prepare('UPDATE virtual_contests SET ended = 1 WHERE id = ? AND ended = 0').run(id);
  return info.changes > 0;
}

function joinVC(vcId, discordId, cfHandle, team = null) {
  db.prepare(`
    INSERT OR REPLACE INTO vc_participants (vc_id, discord_id, cf_handle, team) VALUES (?, ?, ?, ?)
  `).run(vcId, discordId, cfHandle, team);
}

function getVCParticipants(vcId) {
  return db.prepare('SELECT * FROM vc_participants WHERE vc_id = ?').all(vcId);
}

function updateVCSolved(vcId, discordId, solved) {
  const now = Math.floor(Date.now() / 1000);
  db.prepare('UPDATE vc_participants SET solved = ?, finish_time = ? WHERE vc_id = ? AND discord_id = ?')
    .run(solved, now, vcId, discordId);
}

function getActiveVCForChannel(channelId) {
  const now = Math.floor(Date.now() / 1000);
  const row = db.prepare(`
    SELECT * FROM virtual_contests
    WHERE channel_id = ? AND ended = 0 AND ends_at > ?
    ORDER BY started_at DESC LIMIT 1
  `).get(channelId, now);
  return parseVC(row);
}

// ─── Daily Problems Helpers ──────────────────────────────────
function setDailyProblems(dateStr, p1Id, p2Id, p3Id, p4Id, p5Id) {
  db.prepare(`
    INSERT INTO daily_problems (date_str, p1_id, p2_id, p3_id, p4_id, p5_id)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(date_str) DO UPDATE SET
      p1_id = excluded.p1_id, p2_id = excluded.p2_id, p3_id = excluded.p3_id,
      p4_id = excluded.p4_id, p5_id = excluded.p5_id
  `).run(dateStr, p1Id, p2Id, p3Id, p4Id, p5Id);
}

function getDailyProblems(dateStr) {
  return db.prepare('SELECT * FROM daily_problems WHERE date_str = ?').get(dateStr);
}

function tryClaimFirstBlood(dateStr, field, discordId) {
  assertAllowed(ALLOWED_FIRST_BLOOD_FIELDS, field, 'first_blood field');
  const info = db.prepare(
    `UPDATE daily_problems SET ${field} = ? WHERE date_str = ? AND ${field} IS NULL`
  ).run(discordId, dateStr);
  return info.changes > 0;
}

const tryMarkSweepAnnounced = makeTransaction((dateStr, discordId) => {
  const row = db.prepare('SELECT sweep_announced FROM daily_problems WHERE date_str = ?').get(dateStr);
  if (!row) return false;
  let list = [];
  try { list = JSON.parse(row.sweep_announced || '[]'); } catch { list = []; }
  if (list.includes(discordId)) return false;
  list.push(discordId);
  db.prepare('UPDATE daily_problems SET sweep_announced = ? WHERE date_str = ?').run(JSON.stringify(list), dateStr);
  return true;
});

// ─── Config Helpers ───────────────────────────────────────────
function getConfig(key, guildId = 'global') {
  if (guildId && guildId !== 'global') {
    const row = db.prepare('SELECT value FROM guild_config WHERE guild_id = ? AND key = ?').get(String(guildId), key);
    if (row && row.value !== null) return row.value;
  }
  const globalRow = db.prepare('SELECT value FROM guild_config WHERE guild_id = ? AND key = ?').get('global', key);
  return globalRow ? globalRow.value : null;
}

function setConfig(key, value, guildId = 'global') {
  const gid = guildId ? String(guildId) : 'global';
  db.prepare(`
    INSERT INTO guild_config (guild_id, key, value) VALUES (?, ?, ?)
    ON CONFLICT(guild_id, key) DO UPDATE SET value = excluded.value
  `).run(gid, key, value !== null && value !== undefined ? String(value) : null);
}

function getFullGuildConfig(guildId) {
  const gid = guildId ? String(guildId) : 'global';
  const rows = db.prepare('SELECT key, value FROM guild_config WHERE guild_id = ?').all(gid);
  const result = {};
  for (const r of rows) result[r.key] = r.value;
  return result;
}

// ─── Live Submissions Helpers ─────────────────────────────────
function getLastSubmission(discordId, platform) {
  const row = db.prepare('SELECT last_id FROM last_submissions WHERE discord_id = ? AND platform = ?').get(discordId, platform);
  return row ? row.last_id : null;
}

function setLastSubmission(discordId, platform, lastId) {
  db.prepare(`
    INSERT INTO last_submissions (discord_id, platform, last_id) VALUES (?, ?, ?)
    ON CONFLICT(discord_id, platform) DO UPDATE SET last_id = excluded.last_id
  `).run(discordId, platform, lastId);
}

// ─── Weekly Wrap-Up Helpers ───────────────────────────────────
function getWeeklySnapshot(discordId, platform) {
  return db.prepare('SELECT * FROM weekly_snapshots WHERE discord_id = ? AND platform = ?').get(discordId, platform);
}

function setWeeklySnapshot(discordId, platform, rating, solved, dateStr) {
  db.prepare(`
    INSERT INTO weekly_snapshots (discord_id, platform, rating, solved, snapshot_date)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(discord_id, platform) DO UPDATE SET
      rating = excluded.rating,
      solved = excluded.solved,
      snapshot_date = excluded.snapshot_date
  `).run(discordId, platform, rating, solved, dateStr);
}

function getCachedContestName(contestId) {
  const row = db.prepare('SELECT name FROM cf_contest_cache WHERE contest_id = ?').get(String(contestId));
  return row ? row.name : null;
}

function cacheContestName(contestId, name) {
  db.prepare('INSERT OR REPLACE INTO cf_contest_cache (contest_id, name) VALUES (?, ?)').run(String(contestId), name);
}

// ─── Contest Wrap-up Helpers ──────────────────────────────────
function isContestWrappedUp(contestId, guildId = 'global') {
  const gid = guildId ? String(guildId) : 'global';
  const row = db.prepare('SELECT 1 FROM contest_wrapups WHERE contest_id = ? AND guild_id = ?').get(String(contestId), gid);
  return Boolean(row);
}

function markContestWrappedUp(contestId, guildId = 'global') {
  const gid = guildId ? String(guildId) : 'global';
  db.prepare(`
    INSERT OR REPLACE INTO contest_wrapups (contest_id, guild_id, posted_at)
    VALUES (?, ?, strftime('%s','now'))
  `).run(String(contestId), gid);
}

// ─── Versus Match Helpers ─────────────────────────────────────
function parseVSMatch(row) {
  if (!row) return row;
  if (typeof row.problems === 'string') {
    try { row.problems = JSON.parse(row.problems); } catch { row.problems = []; }
  }
  if (typeof row.locks === 'string') {
    try { row.locks = JSON.parse(row.locks); } catch { row.locks = {}; }
  } else if (!row.locks) {
    row.locks = {};
  }
  return row;
}

function createVSMatch(id, channelId, guildId, creatorId, rating, tag, division, durationMin, problemsCount, mode = 'grid') {
  db.prepare(`
    INSERT INTO vs_matches (id, channel_id, guild_id, creator_id, rating, tag, division, duration_min, problems_count, mode, locks, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 'lobby')
  `).run(id, channelId, guildId, creatorId, rating, tag, division, durationMin, problemsCount, mode);
}

function getVSMatch(id) {
  return parseVSMatch(db.prepare('SELECT * FROM vs_matches WHERE id = ?').get(id));
}

function claimVSMatchStart(id, problems, startedAt, endsAt) {
  const info = db.prepare(`
    UPDATE vs_matches
    SET status = 'active', problems = ?, started_at = ?, ends_at = ?
    WHERE id = ? AND status = 'lobby'
  `).run(JSON.stringify(problems), startedAt, endsAt, id);
  return info.changes > 0;
}

function concludeVSMatchIfActive(id, startedAt = null, endsAt = null) {
  const info = db.prepare(`
    UPDATE vs_matches
    SET status = 'concluded',
        started_at = COALESCE(?, started_at),
        ends_at = COALESCE(?, ends_at)
    WHERE id = ? AND status = 'active'
  `).run(startedAt, endsAt, id);
  return info.changes > 0;
}

function updateVSMatchLocks(id, locks) {
  db.prepare('UPDATE vs_matches SET locks = ? WHERE id = ?').run(JSON.stringify(locks), id);
}

function joinVSMatch(matchId, discordId, cfHandle) {
  db.prepare('INSERT OR IGNORE INTO vs_participants (match_id, discord_id, cf_handle) VALUES (?, ?, ?)')
    .run(matchId, discordId, cfHandle);
}

function getVSParticipants(matchId) {
  const rows = db.prepare('SELECT * FROM vs_participants WHERE match_id = ?').all(matchId);
  return rows.map(r => {
    try { r.solves = JSON.parse(r.solves || '{}'); } catch { r.solves = {}; }
    try { r.wrong_attempts = JSON.parse(r.wrong_attempts || '{}'); } catch { r.wrong_attempts = {}; }
    return r;
  });
}

function updateVSParticipantScore(matchId, discordId, score, solvesJson, wrongAttemptsJson) {
  db.prepare(`
    UPDATE vs_participants SET score = ?, solves = ?, wrong_attempts = ?
    WHERE match_id = ? AND discord_id = ?
  `).run(score, solvesJson, wrongAttemptsJson, matchId, discordId);
}

function getActiveVSMatches() {
  return db.prepare("SELECT * FROM vs_matches WHERE status = 'active'").all().map(parseVSMatch);
}

const removeVSMatch = makeTransaction((id) => {
  db.prepare('DELETE FROM vs_participants WHERE match_id = ?').run(id);
  db.prepare('DELETE FROM vs_matches WHERE id = ?').run(id);
});

function getHeadToHeadVersus(discordId1, discordId2) {
  try {
    const rows = db.prepare(`
      SELECT p1.score AS score1, p2.score AS score2
      FROM vs_participants p1
      JOIN vs_participants p2 ON p1.match_id = p2.match_id
      JOIN vs_matches m ON m.id = p1.match_id
      WHERE p1.discord_id = ? AND p2.discord_id = ? AND m.status = 'concluded'
    `).all(discordId1, discordId2);

    let wins1 = 0;
    let wins2 = 0;
    let ties = 0;
    for (const r of rows) {
      if (r.score1 > r.score2) wins1++;
      else if (r.score2 > r.score1) wins2++;
      else ties++;
    }
    return { total: rows.length, wins1, wins2, ties };
  } catch (err) {
    console.error('[DB] getHeadToHeadVersus error:', err.message);
    return { total: 0, wins1: 0, wins2: 0, ties: 0 };
  }
}

function getGuildArenaStats(guildId) {
  const gId = String(guildId);
  const statsMap = new Map();
  const ensurePlayer = (discordId, cfHandle) => {
    if (!statsMap.has(discordId)) {
      statsMap.set(discordId, {
        discord_id: discordId,
        cf_handle: cfHandle || 'Coder',
        wins: 0,
        losses: 0,
        ties: 0,
        duels: 0,
        firstBloods: 0,
        totalPoints: 0,
        vcPodiums: 0,
        vcSolves: 0,
        vcCount: 0
      });
    }
    const entry = statsMap.get(discordId);
    if (cfHandle && entry.cf_handle === 'Coder') entry.cf_handle = cfHandle;
    return entry;
  };

  // 1. Aggregate concluded /vs duels & Battle Grids
  const matches = db.prepare(`
    SELECT id, mode, rating, ends_at
    FROM vs_matches
    WHERE guild_id = ? AND status = 'concluded'
    ORDER BY COALESCE(ends_at, 0) DESC
  `).all(gId);

  const recentMatches = [];
  for (const m of matches) {
    const parts = getVSParticipants(m.id);
    if (parts.length === 0) continue;

    const maxScore = Math.max(...parts.map(p => p.score || 0));
    const winners = maxScore > 0 ? parts.filter(p => (p.score || 0) === maxScore) : [];
    const isTie = winners.length > 1;

    for (const p of parts) {
      const st = ensurePlayer(p.discord_id, p.cf_handle);
      st.duels++;
      st.totalPoints += (p.score || 0);
      st.firstBloods += Object.values(p.solves || {}).filter(s => s && s.isFirst).length;
      if (maxScore > 0) {
        if ((p.score || 0) === maxScore) {
          if (isTie) st.ties++;
          else st.wins++;
        } else {
          st.losses++;
        }
      }
    }

    if (recentMatches.length < 5) {
      recentMatches.push({
        id: m.id,
        mode: m.mode || 'grid',
        rating: m.rating,
        ends_at: m.ends_at,
        winners: winners.map(w => ({ discord_id: w.discord_id, cf_handle: w.cf_handle, score: w.score })),
        participantCount: parts.length
      });
    }
  }

  // 2. Aggregate ended /vc Virtual Contests
  const vcs = db.prepare(`
    SELECT id, difficulty, ended, ends_at
    FROM virtual_contests
    WHERE guild_id = ? AND ended = 1
    ORDER BY COALESCE(ends_at, 0) DESC
  `).all(gId);

  for (const vc of vcs) {
    const parts = getVCParticipants(vc.id);
    if (parts.length === 0) continue;
    const maxSolved = Math.max(...parts.map(p => p.solved || 0));
    for (const p of parts) {
      const st = ensurePlayer(p.discord_id, p.cf_handle);
      st.vcCount++;
      st.vcSolves += (p.solved || 0);
      if (maxSolved > 0 && (p.solved || 0) === maxSolved) {
        st.vcPodiums++;
      }
    }
  }

  const rankings = [...statsMap.values()].sort((a, b) =>
    (b.wins - a.wins) ||
    (b.firstBloods - a.firstBloods) ||
    (b.vcPodiums - a.vcPodiums) ||
    (b.totalPoints - a.totalPoints) ||
    (b.vcSolves - a.vcSolves)
  );

  return {
    rankings,
    recentMatches,
    totalDuels: matches.length,
    totalVCs: vcs.length
  };
}

// ─── Study To-Do Helpers ─────────────────────────────────────
function createStudyForm(id, guildId, channelId, messageId, dateStr, createdAt = null) {
  const ts = createdAt !== null ? Number(createdAt) : Math.floor(Date.now() / 1000);
  db.prepare(`
    INSERT INTO study_forms (id, guild_id, channel_id, message_id, date_str, created_at, completed)
    VALUES (?, ?, ?, ?, ?, ?, 0)
  `).run(id, String(guildId), String(channelId), messageId || null, dateStr, ts);
}

function getStudyForm(id) {
  return db.prepare('SELECT * FROM study_forms WHERE id = ?').get(id);
}

function getActiveStudyForms(guildId = null) {
  if (guildId) {
    return db.prepare('SELECT * FROM study_forms WHERE guild_id = ? AND completed = 0 ORDER BY created_at ASC').all(String(guildId));
  }
  return db.prepare('SELECT * FROM study_forms WHERE completed = 0 ORDER BY created_at ASC').all();
}

function updateStudyFormMessage(id, messageId, dateStr = null) {
  if (dateStr) {
    db.prepare('UPDATE study_forms SET message_id = ?, date_str = ? WHERE id = ?').run(messageId, dateStr, id);
  } else {
    db.prepare('UPDATE study_forms SET message_id = ? WHERE id = ?').run(messageId, id);
  }
}

const completeAndClearStudyForm = makeTransaction((id) => {
  const info = db.prepare('UPDATE study_forms SET completed = 1, message_id = NULL WHERE id = ? AND completed = 0').run(id);
  if (info.changes === 0) return false;
  db.prepare('DELETE FROM study_ticks WHERE item_id IN (SELECT id FROM study_items WHERE form_id = ?)').run(id);
  db.prepare('DELETE FROM study_items WHERE form_id = ?').run(id);
  return true;
});

function addStudyItem(formId, subject, details, addedBy) {
  const info = db.prepare(`
    INSERT INTO study_items (form_id, subject, details, added_by)
    VALUES (?, ?, ?, ?)
  `).run(formId, subject, details, addedBy);
  return Number(info.lastInsertRowid);
}

function getStudyItem(itemId) {
  return db.prepare('SELECT * FROM study_items WHERE id = ?').get(Number(itemId));
}

function getStudyItems(formId) {
  return db.prepare('SELECT * FROM study_items WHERE form_id = ? ORDER BY id ASC').all(formId);
}

function updateStudyItem(itemId, subject, details, updatedBy) {
  const info = db.prepare(`
    UPDATE study_items SET subject = ?, details = ?, updated_by = ?
    WHERE id = ?
  `).run(subject, details, updatedBy, Number(itemId));
  return info.changes > 0;
}

const deleteStudyItem = makeTransaction((itemId) => {
  const numId = Number(itemId);
  db.prepare('DELETE FROM study_ticks WHERE item_id = ?').run(numId);
  const info = db.prepare('DELETE FROM study_items WHERE id = ?').run(numId);
  return info.changes > 0;
});

const addStudyTicks = makeTransaction((itemIds, discordId) => {
  const stmt = db.prepare('INSERT OR IGNORE INTO study_ticks (item_id, discord_id) VALUES (?, ?)');
  let added = 0;
  for (const id of itemIds) {
    const info = stmt.run(Number(id), discordId);
    if (info.changes > 0) added++;
  }
  return added;
});

function getStudyTicksForForm(formId) {
  return db.prepare(`
    SELECT t.item_id, t.discord_id, t.ticked_at
    FROM study_ticks t
    JOIN study_items i ON i.id = t.item_id
    WHERE i.form_id = ?
  `).all(formId);
}

module.exports = {
  DB_PATH,
  db,
  checkpointWal,
  createBackupCopy,
  reloadDatabase,
  getUser,
  upsertUser,
  linkPlatform,
  unlinkPlatform,
  purgeUser,
  getAllUsers,
  upsertRating,
  getRatings,
  getAllRatings,
  upsertContest,
  getUpcomingContests,
  getContestsNeedingReminders,
  markContestNotified,
  addContestReminderMessage,
  getExpiredContestReminderMessages,
  getContestReminderMessagesByHorizon,
  getContestReminderMessagesByContest,
  deleteContestReminderMessageRecord,
  deleteContestReminderMessagesByContest,
  deleteContestReminderMessagesByChannel,
  getContestByUrl,
  getContestById,
  toggleContestSubscription,
  getUserContestSubscriptions,
  clearUserContestSubscriptions,
  getUserContestPrefs,
  setUserContestPrefs,
  getPendingPersonalContestDMs,
  markContestUserDmSent,
  pruneOldContestSubscriptions,
  getConfig,
  setConfig,
  getFullGuildConfig,
  insertRatingHistory,
  getRatingHistory,
  upsertStreak,
  getStreak,
  getAllStreaks,
  createVC,
  getVC,
  getAllActiveVCs,
  markVCEndedIfActive,
  joinVC,
  getVCParticipants,
  updateVCSolved,
  getActiveVCForChannel,
  setDailyProblems,
  getDailyProblems,
  tryClaimFirstBlood,
  tryMarkSweepAnnounced,
  getLastSubmission,
  setLastSubmission,
  getWeeklySnapshot,
  setWeeklySnapshot,
  getCachedContestName,
  cacheContestName,
  isContestWrappedUp,
  markContestWrappedUp,
  createVSMatch,
  getVSMatch,
  claimVSMatchStart,
  concludeVSMatchIfActive,
  updateVSMatchLocks,
  joinVSMatch,
  getVSParticipants,
  updateVSParticipantScore,
  getActiveVSMatches,
  removeVSMatch,
  getHeadToHeadVersus,
  getGuildArenaStats,
  createStudyForm,
  getStudyForm,
  getActiveStudyForms,
  updateStudyFormMessage,
  completeAndClearStudyForm,
  addStudyItem,
  getStudyItem,
  getStudyItems,
  updateStudyItem,
  deleteStudyItem,
  addStudyTicks,
  getStudyTicksForForm
};
