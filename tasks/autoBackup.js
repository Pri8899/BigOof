// tasks/autoBackup.js — Consistent WAL-safe hourly SQLite backup & startup auto-restore
const cron = require('node-cron');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { AttachmentBuilder } = require('discord.js');
const {
  DB_PATH,
  createBackupCopy,
  getConfig,
  getAllUsers,
  reloadDatabase
} = require('../database/db');
const { getValidId } = require('../utils/envHelper');
const { getTimeZone } = require('../utils/time');

let isBackingUp = false;
let lastBackupAt = 0;
let pendingBackupTimer = null;

async function getBackupChannel(client) {
  let channelId = getConfig('backup_channel_id', 'global');
  if (channelId) {
    const ch = await client.channels.fetch(channelId).catch(() => null);
    if (ch && ch.isTextBased()) return ch;
  }

  channelId = getValidId(process.env.BACKUP_CHANNEL_ID, null);
  if (channelId) {
    const ch = await client.channels.fetch(channelId).catch(() => null);
    if (ch && ch.isTextBased()) return ch;
  }

  return null;
}

/**
 * Creates a clean online SQLite backup copy and uploads it to the backup channel.
 */
async function runBackup(client, { throwOnError = false } = {}) {
  if (isBackingUp) {
    if (throwOnError) throw new Error('A backup upload is already in progress.');
    return false;
  }
  if (!fs.existsSync(DB_PATH)) {
    const msg = `Database file not found at ${DB_PATH}`;
    console.warn(`[Backup] ${msg}`);
    if (throwOnError) throw new Error(msg);
    return false;
  }

  isBackingUp = true;
  const now = new Date();
  const timestamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const fileName = `bigoof-backup-${timestamp}.db`;
  const tempCopyPath = `${DB_PATH}.upload-${Date.now()}.tmp`;

  try {
    const channel = await getBackupChannel(client);
    if (!channel) {
      const msg = 'No backup channel configured or accessible (set BACKUP_CHANNEL_ID or run /set-channel feature:Database Backups).';
      console.warn(`[Backup] ${msg}`);
      if (throwOnError) throw new Error(msg);
      return false;
    }

    await createBackupCopy(tempCopyPath);
    const attachment = new AttachmentBuilder(tempCopyPath, { name: fileName });

    await channel.send({
      content: `🗄️ **Auto Backup** — \`${timestamp} UTC\`\nFile: \`${fileName}\` — Use \`/restoredb\` → "latest" to restore this.`,
      files: [attachment]
    });

    lastBackupAt = Date.now();
    console.log(`[Backup] Uploaded ${fileName} to #${channel.name}.`);
    return true;
  } catch (err) {
    console.error('[Backup] Failed to upload backup:', err.message);
    if (throwOnError) throw err;
    return false;
  } finally {
    isBackingUp = false;
    if (fs.existsSync(tempCopyPath)) {
      try { fs.unlinkSync(tempCopyPath); } catch (_) {}
    }
  }
}

async function autoRestoreIfEmpty(client) {
  try {
    const users = getAllUsers();
    if (users && users.length > 0) {
      console.log(`[AutoRestore] Database active with ${users.length} users. Skipping auto-restore.`);
      return false;
    }

    console.log('[AutoRestore] Database is empty (0 users). Checking backup channel...');
    const channel = await getBackupChannel(client);
    if (!channel) {
      console.warn('[AutoRestore] Backup channel not found.');
      return false;
    }

    const messages = await channel.messages.fetch({ limit: 50 }).catch(() => null);
    if (!messages || messages.size === 0) return false;

    let latestBackup = null;
    for (const [, msg] of messages) {
      const dbAttach = msg.attachments.find(a => a.name.endsWith('.db') || a.name.endsWith('.sqlite'));
      if (dbAttach) {
        latestBackup = { url: dbAttach.url, name: dbAttach.name };
        break;
      }
    }

    if (!latestBackup) {
      console.log('[AutoRestore] No backup files found in backup channel.');
      return false;
    }

    console.log(`[AutoRestore] Found latest backup: ${latestBackup.name}. Restoring...`);
    const response = await axios.get(latestBackup.url, { responseType: 'arraybuffer', timeout: 30000 });
    const data = Buffer.from(response.data);

    reloadDatabase(data);

    const { updateDashboard } = require('./ratingSync');
    await updateDashboard(client).catch(() => {});

    const restoredUsers = getAllUsers();
    console.log(`[AutoRestore] Auto-restored database (${restoredUsers.length} users loaded).`);
    return true;
  } catch (err) {
    console.error('[AutoRestore] Error during automatic database restore:', err.message);
    return false;
  }
}

/**
 * Schedules a debounced/throttled backup after state-mutating activity to minimize ephemeral-host state loss.
 */
function requestBackup(client, { delayMs = 20000, minIntervalMs = 5 * 60 * 1000 } = {}) {
  if (!client || isBackingUp || pendingBackupTimer) return;
  try {
    const hasChannel = Boolean(getConfig('backup_channel_id', 'global') || getValidId(process.env.BACKUP_CHANNEL_ID, null));
    if (!hasChannel) return;
  } catch (_) {
    return;
  }

  const waitMs = Math.max(delayMs, lastBackupAt ? Math.max(0, minIntervalMs - (Date.now() - lastBackupAt)) : delayMs);
  pendingBackupTimer = setTimeout(() => {
    pendingBackupTimer = null;
    runBackup(client).catch(() => {});
  }, waitMs);
  if (typeof pendingBackupTimer.unref === 'function') pendingBackupTimer.unref();
}

function startAutoBackup(client) {
  const tz = getTimeZone();

  // Take a clean initial snapshot once any DB restore check has already completed in index.js
  setTimeout(async () => {
    const users = getAllUsers();
    if (users && users.length > 0) {
      await runBackup(client);
    }
  }, 30000);

  cron.schedule('0 * * * *', () => {
    runBackup(client);
  }, { timezone: tz, noOverlap: true });

  console.log(`[Backup] Auto-backup task started (hourly + event-throttled in ${tz}).`);
}

module.exports = { startAutoBackup, runBackup, requestBackup, autoRestoreIfEmpty, getBackupChannel };
