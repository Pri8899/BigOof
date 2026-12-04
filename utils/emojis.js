// utils/emojis.js — Custom application & guild circular logo manager for Codeforces, AtCoder, and Toph
const fs = require('fs');
const path = require('path');

const FALLBACK_EMOJIS = { cf: '🔵', ac: '🔴', toph: '🟣' };
const PLATFORM_INFO = {
  cf:     { name: 'Codeforces', choiceName: 'Codeforces', fallbackEmoji: '🔵' },
  ac:     { name: 'AtCoder',    choiceName: 'AtCoder',    fallbackEmoji: '🔴' },
  toph:   { name: 'Toph',       choiceName: 'Toph',       fallbackEmoji: '🟣' },
  github: { name: 'GitHub',     choiceName: 'GitHub',     fallbackEmoji: '🐙' }
};
const ALL_PLATFORM_CHOICES = Object.entries(PLATFORM_INFO).map(([value, info]) => ({
  name: info.choiceName,
  value
}));

const guildEmojiCache = new Map(); // guildId -> { value, expiresAt, complete }
const appLogoCache = new Map();    // appId -> { emojis, iconUrls, complete }
const appInFlight = new Map();

const PLATFORM_ASSETS = [
  { key: 'cf',   emojiName: 'codeforces', file: 'codeforces.png' },
  { key: 'ac',   emojiName: 'atcoder',    file: 'atcoder.png' },
  { key: 'toph', emojiName: 'toph',       file: 'toph.png' }
];

function emojiCdnUrl(id) {
  return id ? `https://cdn.discordapp.com/emojis/${id}.png` : undefined;
}

function extractEmojiId(emojiStr) {
  if (typeof emojiStr !== 'string') return null;
  const m = emojiStr.match(/^<a?:\w+:(\d+)>$/);
  return m ? m[1] : null;
}

function resolvePlatformKey(platform) {
  const s = String(platform || '').toLowerCase().trim();
  if (!s) return null;
  if (s === 'cf' || s.includes('codeforces')) return 'cf';
  if (s === 'ac' || s.includes('atcoder')) return 'ac';
  if (s.includes('toph')) return 'toph';
  if (s.includes('github')) return 'github';
  if (s.includes('custom')) return 'custom';
  return null;
}

function attachIconUrls(emojisObj, iconUrls) {
  Object.defineProperty(emojisObj, 'iconUrls', {
    value: { ...iconUrls },
    enumerable: false,
    configurable: true,
    writable: true
  });
  return emojisObj;
}

function getCachedAppPlatformLogos(client = null) {
  const appId = client?.application?.id || client?.user?.id;
  if (appId && appLogoCache.has(appId)) {
    return appLogoCache.get(appId);
  }
  if (appLogoCache.size > 0) {
    return appLogoCache.values().next().value;
  }
  return { emojis: { ...FALLBACK_EMOJIS }, iconUrls: {}, complete: false };
}

/**
 * Sync/resolve circular transparent PNG platform logos via Discord Application Emojis
 * so both inline custom emojis (<:codeforces:id>) and CDN iconURLs work in all servers & DMs.
 */
async function getAppPlatformLogos(client) {
  if (!client?.application?.emojis) {
    return getCachedAppPlatformLogos(client);
  }

  const appId = client.application.id || client.user?.id || 'default';
  const cached = appLogoCache.get(appId);
  if (cached?.complete) return cached;
  if (appInFlight.has(appId)) return appInFlight.get(appId);

  const job = (async () => {
    const emojis = { ...FALLBACK_EMOJIS };
    const iconUrls = {};
    let uploadedCount = 0;

    try {
      const existing = await client.application.emojis.fetch().catch(() => null);
      const byName = new Map();
      if (existing) {
        for (const emoji of existing.values()) {
          if (emoji?.name) byName.set(emoji.name, emoji);
        }
      }

      let needsReset = false;
      try {
        const { getConfig, setConfig } = require('../database/db');
        if (getConfig('app_platform_logos_v1') !== 'true') {
          needsReset = true;
          setConfig('app_platform_logos_v1', 'true');
        }
      } catch (_) {}

      if (needsReset) {
        for (const { emojiName } of PLATFORM_ASSETS) {
          const old = byName.get(emojiName);
          if (old) {
            await old.delete('Refreshing circular platform logo asset').catch(() => {});
            byName.delete(emojiName);
          }
        }
      }

      for (const { key, emojiName, file } of PLATFORM_ASSETS) {
        let emoji = byName.get(emojiName) || null;
        if (!emoji) {
          const assetPath = path.join(__dirname, '..', 'assets', file);
          if (fs.existsSync(assetPath)) {
            emoji = await client.application.emojis.create({
              attachment: fs.readFileSync(assetPath),
              name: emojiName
            }).catch(err => {
              console.warn(`[Emojis] App emoji ${emojiName} upload failed:`, err.message);
              return null;
            });
          }
        }
        if (emoji) {
          uploadedCount++;
          emojis[key] = `<:${emoji.name}:${emoji.id}>`;
          iconUrls[key] = emojiCdnUrl(emoji.id);
        }
      }
    } catch (err) {
      console.warn('[Emojis] App platform logo fetch error:', err.message);
    } finally {
      appInFlight.delete(appId);
    }

    const complete = uploadedCount === PLATFORM_ASSETS.length;
    const entry = { emojis: attachIconUrls(emojis, iconUrls), iconUrls, complete };
    if (complete) appLogoCache.set(appId, entry);
    return entry;
  })();

  appInFlight.set(appId, job);
  return job;
}

/**
 * Get circular platform logos as custom emojis + CDN iconUrls.
 * Uses Application Emojis first (works in all guilds & DMs), then falls back to guild emojis.
 */
async function getPlatformEmojis(guild = null, client = null) {
  const activeClient = client || guild?.client || null;
  if (activeClient) {
    const appData = await getAppPlatformLogos(activeClient);
    if (appData.complete) {
      return appData.emojis;
    }
  }

  if (!guild) {
    const cached = getCachedAppPlatformLogos(activeClient);
    return attachIconUrls({ ...cached.emojis }, cached.iconUrls);
  }

  const cached = guildEmojiCache.get(guild.id);
  if (cached && Date.now() < cached.expiresAt) {
    const stillValid = !cached.complete || PLATFORM_ASSETS.every(({ emojiName }) =>
      guild.emojis.cache.some(e => e.name === emojiName)
    );
    if (stillValid) return cached.value;
  }

  try {
    await guild.emojis.fetch().catch(e => console.warn('[Emojis] Fetch failed:', e.message));

    try {
      const { getFullGuildConfig, setConfig } = require('../database/db');
      const guildCfg = getFullGuildConfig(guild.id);
      if (guildCfg.reset_circle_emojis_v3 !== 'true') {
        console.log(`[Emojis] v3 reset in guild '${guild.name}' — refreshing platform logos...`);
        for (const { emojiName } of PLATFORM_ASSETS) {
          const old = guild.emojis.cache.find(e => e.name === emojiName);
          if (old) await old.delete().catch(() => {});
        }
        await guild.emojis.fetch().catch(() => {});
        setConfig('reset_circle_emojis_v3', 'true', guild.id);
      }
    } catch (_) {}

    const result = {};
    const iconUrls = {};
    let uploadedCount = 0;

    for (const { key, emojiName, file } of PLATFORM_ASSETS) {
      let emoji = guild.emojis.cache.find(e => e.name === emojiName);
      if (!emoji) {
        const assetPath = path.join(__dirname, '..', 'assets', file);
        if (fs.existsSync(assetPath)) {
          console.log(`[Emojis] Uploading ${emojiName} logo in '${guild.name}'...`);
          emoji = await guild.emojis.create({
            attachment: fs.readFileSync(assetPath),
            name: emojiName
          }).catch(err => {
            console.warn(`[Emojis] ${emojiName} upload failed in '${guild.name}':`, err.message);
            return null;
          });
        }
      }
      if (emoji) {
        uploadedCount++;
        result[key] = `<:${emoji.name}:${emoji.id}>`;
        iconUrls[key] = emojiCdnUrl(emoji.id);
      } else {
        result[key] = FALLBACK_EMOJIS[key];
      }
    }

    attachIconUrls(result, iconUrls);
    const complete = uploadedCount === PLATFORM_ASSETS.length;
    guildEmojiCache.set(guild.id, {
      value: result,
      complete,
      expiresAt: Date.now() + (complete ? 60 * 60 * 1000 : 10 * 60 * 1000)
    });

    return result;
  } catch (err) {
    console.error(`[Emojis] Failed in guild '${guild?.name}':`, err.message);
    return attachIconUrls({ ...FALLBACK_EMOJIS }, {});
  }
}

/**
 * Resolve a transparent circular CDN iconURL for Codeforces / AtCoder / Toph from
 * resolved emoji maps or the cached Application Emoji store.
 */
function getPlatformIconUrl(platform, emojisOrClient = null, client = null) {
  const key = resolvePlatformKey(platform);
  if (!key || key === 'github' || key === 'custom') return undefined;

  if (emojisOrClient) {
    if (emojisOrClient.iconUrls?.[key]) return emojisOrClient.iconUrls[key];
    const parsedId = extractEmojiId(emojisOrClient[key]);
    if (parsedId) return emojiCdnUrl(parsedId);
  }

  const clientCandidate = client || (emojisOrClient?.application || emojisOrClient?.user ? emojisOrClient : null);
  const cached = getCachedAppPlatformLogos(clientCandidate);
  return cached?.iconUrls?.[key] || undefined;
}

module.exports = {
  getPlatformEmojis,
  getAppPlatformLogos,
  getCachedAppPlatformLogos,
  getPlatformIconUrl,
  resolvePlatformKey,
  PLATFORM_INFO,
  ALL_PLATFORM_CHOICES
};
