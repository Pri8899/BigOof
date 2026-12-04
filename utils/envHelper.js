// utils/envHelper.js — Environment validation, owner checks, shared channel defs, and guild-isolated routing
const { getConfig, setConfig } = require('../database/db');

const CHANNEL_DEFS = [
  { key: 'contest_channel_id',      label: '🏆 Contest Radar',        shortLabel: 'Contest Radar',        desc: 'Upcoming contests & reminders',                        optionDesc: 'Upcoming contests & reminders',             group: 'core' },
  { key: 'dashboard_channel_id',    label: '📊 Leaderboard Dashboard', shortLabel: 'Leaderboard Dashboard', desc: 'Live auto-updating member rankings',                   optionDesc: 'Auto-updating rankings',                    group: 'core' },
  { key: 'rating_channel_id',       label: '📈 Rating Updates',        shortLabel: 'Rating Updates',        desc: 'Rating change & tier promotion alerts',                optionDesc: 'Rating change & rank alerts',               group: 'core' },
  { key: 'suggest_channel_id',      label: '💡 Daily Challenges',      shortLabel: 'Daily Challenges',      desc: 'Daily algorithmic challenges',                         optionDesc: 'Daily problem suggestions',                 group: 'core' },
  { key: 'feed_channel_id',         label: '⚡ Live Submissions Feed', shortLabel: 'Live Submissions Feed', desc: 'Accepted solves posted as they happen',                optionDesc: 'Real-time accepted solves',                 group: 'core' },
  { key: 'wrapup_channel_id',       label: '🌅 Contest Wrap-up',       shortLabel: 'Contest Wrap-up',       desc: 'Next-day 9AM recap & upsolve radar',                   optionDesc: 'Next-day 9AM contest recap & upsolve',      group: 'core' },
  { key: 'github_channel_id',       label: '🐙 GitHub Activity Feed',  shortLabel: 'GitHub Activity Feed',  desc: 'Commits, releases, PRs, and new repos',                optionDesc: 'Commits, PRs, and repositories',            group: 'comm' },
  { key: 'announcement_channel_id', label: '📢 Announcements',         shortLabel: 'Announcements',         desc: 'Channel used by /announce',                            optionDesc: 'Broadcast channel for /announce',           group: 'comm' },
  { key: 'useful_links_channel_id', label: '🔗 Useful Links',          shortLabel: 'Useful Links',          desc: 'Shared resources & allowed member /announce channel',  optionDesc: 'Resource links & allowed /announce target', group: 'comm' },
  { key: 'general_channel_id',      label: '💬 General Channel',       shortLabel: 'General Channel',       desc: 'Submissions, weekly digest, first blood & sweep alerts', optionDesc: 'Submissions, weekly digest, first blood & sweep', group: 'comm' },
  { key: 'study_channel_id',        label: '✅ Study To-Do',           shortLabel: 'Study To-Do',           desc: 'Interactive study checklist (auto-replaces at 100%)', optionDesc: 'Interactive study checklist board',         group: 'comm' }
];

function getValidId(val, fallback = null) {
  if (val && typeof val === 'string' && !val.includes('your_') && /^\d+$/.test(val.trim())) {
    return val.trim();
  }
  return fallback;
}

/**
 * Checks if the interacting user is the configured bot owner or Discord application owner/team member.
 */
function isBotOwner(interaction) {
  const userId = interaction?.user?.id;
  if (!userId) return false;
  const ownerEnvId = getValidId(process.env.OWNER_ID, null);
  if (ownerEnvId && userId === ownerEnvId) return true;

  const owner = interaction?.client?.application?.owner;
  if (!owner) return false;
  if (owner.id === userId) return true;
  return Boolean(owner.members?.has(userId));
}

async function fetchGuildTextChannel(client, channelId, expectedGuildId = null) {
  if (!channelId) return null;
  const ch = await client.channels.fetch(channelId).catch(() => null);
  if (!ch || !ch.isTextBased()) return null;
  if (expectedGuildId && ch.guildId !== expectedGuildId) return null;
  return ch;
}

/**
 * Guild-isolated channel lookup:
 * 1. Guild DB config for `configKey`
 * 2. Guild DB config for `general_channel_id` (unless `options.strictKey` or system keys)
 * 3. Global DB config / env var ONLY if resolving without guildId OR channel belongs to `guildId`
 * 4. Explicit `fallbackId` (verified against `guildId` when provided)
 */
async function getTargetChannel(client, configKey, envVarName = null, guildId = null, fallbackId = null, options = {}) {
  const strictKey = Boolean(options.strictKey);

  if (guildId) {
    const guildDbId = getConfig(configKey, guildId);
    const guildCh = await fetchGuildTextChannel(client, guildDbId, guildId);
    if (guildCh) return guildCh;

    if (!strictKey && configKey !== 'backup_channel_id' && configKey !== 'general_channel_id') {
      const generalDbId = getConfig('general_channel_id', guildId);
      const generalCh = await fetchGuildTextChannel(client, generalDbId, guildId);
      if (generalCh) return generalCh;
    }
  }

  // Only allow global/env defaults when un-scoped OR when the resolved channel belongs to `guildId`
  const globalDbId = getConfig(configKey, 'global');
  const globalCh = await fetchGuildTextChannel(client, globalDbId, guildId);
  if (globalCh) return globalCh;

  if (envVarName) {
    const envId = getValidId(process.env[envVarName], null);
    const envCh = await fetchGuildTextChannel(client, envId, guildId);
    if (envCh) return envCh;
  }

  if (fallbackId) {
    const fallbackCh = await fetchGuildTextChannel(client, fallbackId, guildId);
    if (fallbackCh) return fallbackCh;
  }

  return null;
}

/**
 * Resolves an ordered fallback list of `{ key, env }` strictly before falling back to `general_channel_id`.
 */
async function resolveChannelChain(client, candidates, guildId = null) {
  for (const { key, env } of candidates) {
    const ch = await getTargetChannel(client, key, env, guildId, null, { strictKey: true });
    if (ch) return ch;
  }
  return getTargetChannel(client, 'general_channel_id', 'GENERAL_CHANNEL_ID', guildId, null, { strictKey: true });
}

/**
 * Resolves unique `{ guild_id, channel }` targets across guilds (or for a single guild).
 */
async function getGuildTargetChannels(client, configKey, envVarName = null, specificGuildId = null) {
  const targets = [];
  const seenChannelIds = new Set();

  if (specificGuildId) {
    const ch = await getTargetChannel(client, configKey, envVarName, specificGuildId);
    if (ch) targets.push({ guild_id: specificGuildId, channel: ch });
    return targets;
  }

  for (const guild of client.guilds.cache.values()) {
    const ch = await getTargetChannel(client, configKey, envVarName, guild.id);
    if (ch && !seenChannelIds.has(ch.id)) {
      seenChannelIds.add(ch.id);
      targets.push({ guild_id: guild.id, channel: ch });
    }
  }

  if (targets.length === 0) {
    const globalCh = await getTargetChannel(client, configKey, envVarName);
    if (globalCh) targets.push({ guild_id: 'global', channel: globalCh });
  }

  return targets;
}

const recentBotMessagesCache = new Map(); // channelId -> { fetchedAt, limit, messages }

/**
 * Caches and returns recent messages sent by this bot in a channel to prevent duplicate posts after DB rollbacks.
 */
async function fetchRecentBotMessages(channel, client, limit = 30, cacheTtlMs = 20000) {
  if (!channel?.id || !channel?.messages?.fetch) return [];
  const botId = client?.user?.id || channel.client?.user?.id;
  const cached = recentBotMessagesCache.get(channel.id);
  if (cached && (Date.now() - cached.fetchedAt) < cacheTtlMs && cached.limit >= limit) {
    return cached.messages;
  }

  const fetched = await channel.messages.fetch({ limit }).catch(() => null);
  if (!fetched) return [];

  const list = Array.isArray(fetched) ? fetched : [...fetched.values()];
  const messages = list.filter(m => !botId || m?.author?.id === botId);
  recentBotMessagesCache.set(channel.id, { fetchedAt: Date.now(), limit, messages });
  return messages;
}

function recordChannelBotPost(channelId, message) {
  if (!channelId || !message) return;
  const cached = recentBotMessagesCache.get(channelId);
  if (cached) {
    cached.messages = [message, ...cached.messages.filter(m => m?.id !== message.id)].slice(0, Math.max(cached.limit, 40));
    cached.fetchedAt = Date.now();
  }
}

async function hasRecentBotPost(channel, client, matcherFn, { limit = 30, cacheTtlMs = 20000, maxAgeMs = null } = {}) {
  if (!channel || typeof matcherFn !== 'function') return false;
  const messages = await fetchRecentBotMessages(channel, client, limit, cacheTtlMs);
  const now = Date.now();
  return messages.some(m => {
    if (maxAgeMs && m?.createdTimestamp && (now - m.createdTimestamp) > maxAgeMs) return false;
    const rawEmbed = m?.embeds?.[0];
    const embedData = rawEmbed?.data || (typeof rawEmbed?.toJSON === 'function' ? rawEmbed.toJSON() : rawEmbed) || {};
    try {
      return Boolean(matcherFn(m, embedData));
    } catch {
      return false;
    }
  });
}

/**
 * Deletes previous matching bot messages in a channel and posts a fresh replacement message.
 */
async function replaceChannelBotMessage(
  client,
  channel,
  { matchMessage, storedConfigKey = null, guildId = null, payload, fallbackPayload = null, logLabel = 'Bot' }
) {
  const deletedIds = new Set();
  recentBotMessagesCache.delete(channel.id);

  try {
    const messages = await channel.messages.fetch({ limit: 50 });
    for (const msg of messages.values()) {
      if (msg.author.id === client.user.id && matchMessage(msg)) {
        deletedIds.add(msg.id);
        await msg.delete().catch(() => {});
      }
    }
  } catch (err) {
    console.warn(`[${logLabel}] Failed fetching messages in #${channel.name}:`, err.message);
  }

  if (storedConfigKey && guildId) {
    const storedId = getConfig(storedConfigKey, guildId);
    if (storedId && !deletedIds.has(storedId)) {
      const oldMsg = await channel.messages.fetch(storedId).catch(() => null);
      if (oldMsg && oldMsg.author.id === client.user.id) {
        await oldMsg.delete().catch(() => {});
      }
    }
  }

  let newMsg = await channel.send(payload).catch(async err => {
    if (fallbackPayload) {
      return channel.send(fallbackPayload).catch(err2 => {
        console.warn(`[${logLabel}] Failed sending fallback message to #${channel.name}:`, err2.message);
        return null;
      });
    }
    console.warn(`[${logLabel}] Failed sending message to #${channel.name}:`, err.message);
    return null;
  });

  if (newMsg && storedConfigKey && guildId) {
    setConfig(storedConfigKey, newMsg.id, guildId);
  }
  if (newMsg) recordChannelBotPost(channel.id, newMsg);
  return newMsg;
}

/**
 * Splits a list of lines into safe embed field values <= maxLen characters.
 */
function chunkLines(lines, maxLen = 1000, separator = '\n') {
  const chunks = [];
  let current = '';

  for (const rawLine of lines) {
    const line = String(rawLine);
    const safeLine = line.length > maxLen ? `${line.slice(0, maxLen - 3)}...` : line;
    const candidate = current ? `${current}${separator}${safeLine}` : safeLine;

    if (candidate.length > maxLen) {
      if (current) chunks.push(current);
      current = safeLine;
    } else {
      current = candidate;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

const DEFAULT_BOT_ACTIVITY = { name: 'Your O(n²) Get TLE 💀', type: 3 };
const VALID_ACTIVITY_TYPES = new Set([0, 2, 3, 5]);

/**
 * Applies the stored global bot activity presence (or default BigOof O(n²) status).
 */
function applyBotPresence(client) {
  const savedText = getConfig('bot_status_text', 'global');
  const rawType = getConfig('bot_status_type', 'global');
  const parsedType = (rawType !== null && rawType !== undefined && String(rawType).trim() !== '')
    ? Number(rawType)
    : DEFAULT_BOT_ACTIVITY.type;
  const name = (savedText && savedText.trim()) ? savedText.trim() : DEFAULT_BOT_ACTIVITY.name;
  const type = VALID_ACTIVITY_TYPES.has(parsedType) ? parsedType : DEFAULT_BOT_ACTIVITY.type;
  client?.user?.setActivity(name, { type });
  return { name, type };
}

module.exports = {
  CHANNEL_DEFS,
  getValidId,
  isBotOwner,
  getTargetChannel,
  resolveChannelChain,
  getGuildTargetChannels,
  hasRecentBotPost,
  recordChannelBotPost,
  replaceChannelBotMessage,
  chunkLines,
  applyBotPresence
};
