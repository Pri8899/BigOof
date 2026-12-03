// utils/embeds.js — Modernized, limit-safe Discord embed builders for BigOof
const { EmbedBuilder } = require('discord.js');
const { chunkLines } = require('./envHelper');
const { detectLanguage } = require('./github');
const { resolveCalendarDateKey } = require('./calendarEmoji');
const { getTimeZone } = require('./time');
const { resolveUiEmojis, formatExecMetrics } = require('./uiEmojis');

const STREAK_ROLES = [
  { name: '☄️ 2+ Year Streak',  min: 730, color: 0xFF0055, badge: '☄️' },
  { name: '🏆 1+ Year Streak',  min: 365, color: 0x00F5D4, badge: '🏆' },
  { name: '🔱 300+ Day Streak', min: 300, color: 0x9B5DE5, badge: '🔱' },
  { name: '💎 200+ Day Streak', min: 200, color: 0x00BBF9, badge: '💎' },
  { name: '💯 100+ Day Streak', min: 100, color: 0xF72585, badge: '💯' },
  { name: '🚀 60+ Day Streak',  min: 60,  color: 0x7C4DFF, badge: '🚀' },
  { name: '💫 30+ Day Streak',  min: 30,  color: 0xE0115F, badge: '💫' },
  { name: '👑 15+ Day Streak',  min: 15,  color: 0xF1C40F, badge: '👑' },
  { name: '🔥 7+ Day Streak',   min: 7,   color: 0xE67E22, badge: '🔥' }
];

const CF_ROLES = [
  { name: 'Legendary Grandmaster',     min: 3000, color: 0xFF0000 },
  { name: 'International Grandmaster', min: 2600, color: 0xFF0000 },
  { name: 'Grandmaster',               min: 2400, color: 0xFF0000 },
  { name: 'International Master',      min: 2300, color: 0xFF8C00 },
  { name: 'Master',                    min: 2100, color: 0xFF8C00 },
  { name: 'Candidate Master',          min: 1900, color: 0xAA00AA },
  { name: 'Expert',                    min: 1600, color: 0x0000FF },
  { name: 'Specialist',                min: 1400, color: 0x03A89E },
  { name: 'Pupil',                     min: 1200, color: 0x008000 },
  { name: 'Newbie',                    min: 0,    color: 0x808080 }
];

const COLORS = {
  Codeforces: 0x1F8DD6,
  AtCoder:    0x00BCD4,
  Toph:       0x7B2FBE,
  Custom:     0xFFD700,
  Success:    0x00E676,
  Error:      0xFF5252,
  Warning:    0xFFAB00,
  FirstBlood: 0xFF1744,
  Duel:       0x7C4DFF,
  default:    0x5865F2
};

const PLATFORM_BADGE = {
  Codeforces: '🏆 Codeforces',
  AtCoder:    '🎯 AtCoder',
  Toph:       '⚡ Toph',
  Custom:     '🌟 Custom Contest'
};

function getCFRankColor(rating) {
  if (!rating || rating === 0) return 0x808080;
  if (rating >= 3000) return 0x880000;
  if (rating >= 2600) return 0xFF0000;
  if (rating >= 2400) return 0xFF3333;
  if (rating >= 2300) return 0xFF8C00;
  if (rating >= 2100) return 0xFFAA00;
  if (rating >= 1900) return 0xAA00AA;
  if (rating >= 1600) return 0x2979FF;
  if (rating >= 1400) return 0x03A89E;
  if (rating >= 1200) return 0x00C853;
  return 0x9E9E9E;
}

function renderProgressBar(val1, val2, totalBlocks = 12) {
  if (!val1 && !val2) return '`[════════════]` (Tied)';
  const total = (val1 || 0) + (val2 || 0);
  if (total === 0) return '`[════════════]` (Tied)';
  const ratio1 = Math.min(totalBlocks, Math.max(0, Math.round(((val1 || 0) / total) * totalBlocks)));
  const ratio2 = totalBlocks - ratio1;
  return `\`[${'█'.repeat(ratio1)}${'░'.repeat(ratio2)}]\``;
}

function getStreakBadge(n, compact = false) {
  if (n === null || n === undefined) return compact ? '' : '`N/A`';
  if (n < 1) return compact ? '' : '`0d`';
  const tier = STREAK_ROLES.find(r => n >= r.min);
  const icon = tier ? tier.badge : '⚡';
  return compact ? `${icon} ${n}d` : `${icon} **${n} Days**`;
}

function resolveTargetMeta(target, fallbackIcon = undefined) {
  const id = target?.id ?? null;
  const displayName = target?.displayName || target?.username || 'Member';
  const avatarUrl = typeof target?.user?.displayAvatarURL === 'function'
    ? target.user.displayAvatarURL({ dynamic: true })
    : (typeof target?.displayAvatarURL === 'function' ? target.displayAvatarURL({ dynamic: true }) : fallbackIcon);
  return { id, displayName, avatarUrl };
}

function successEmbed(title, description, { botAvatarUrl = undefined, ui = null } = {}) {
  const { check } = resolveUiEmojis(ui);
  const authorOpts = { name: 'BigOof · Action Succeeded' };
  if (botAvatarUrl) authorOpts.iconURL = botAvatarUrl;

  return new EmbedBuilder()
    .setColor(COLORS.Success)
    .setAuthor(authorOpts)
    .setTitle(`✅ ${String(title || 'Success')}`.slice(0, 256))
    .setDescription(`${check} ${String(description || '').trim()}`.slice(0, 4096))
    .setFooter({ text: 'BigOof · Competitive Programming Companion' })
    .setTimestamp();
}

function errorEmbed(title, description, { botAvatarUrl = undefined } = {}) {
  const authorOpts = { name: 'BigOof · Notice' };
  if (botAvatarUrl) authorOpts.iconURL = botAvatarUrl;

  return new EmbedBuilder()
    .setColor(COLORS.Error)
    .setAuthor(authorOpts)
    .setTitle(`❌ ${String(title || 'Error')}`.slice(0, 256))
    .setDescription(String(description || '').slice(0, 4096))
    .setFooter({ text: 'BigOof · Competitive Programming Companion' })
    .setTimestamp();
}

// ── 1. Contest Notification Embed (24h / 1h alerts) ─────────────

function buildContestEmbed(
  contest,
  timeUntilLabel = 'Starting Soon!',
  { calEmoji = '🕒', botAvatarUrl = undefined, ui = null } = {}
) {
  const { radar, bolt } = resolveUiEmojis(ui);
  const startTime = contest.startTime ?? contest.start_time;
  const durSec = contest.durationSec ?? contest.duration_sec;
  const platform = contest.platform;
  const name = contest.name;
  const url = contest.url;

  const durationH = Math.floor((durSec || 0) / 3600);
  const durationM = Math.floor(((durSec || 0) % 3600) / 60);
  let durationStr = '';
  if (durationH > 0) durationStr += `${durationH}h`;
  if (durationM > 0) durationStr += ` ${durationM}m`;
  if (!durationStr.trim()) durationStr = 'TBD';

  const color = COLORS[platform] ?? COLORS.default;
  const authorOpts = { name: PLATFORM_BADGE[platform] ?? platform, url };
  if (botAvatarUrl) authorOpts.iconURL = botAvatarUrl;

  return new EmbedBuilder()
    .setColor(color)
    .setAuthor(authorOpts)
    .setTitle(`🏆 ${name}`.slice(0, 256))
    .setURL(url)
    .setDescription([
      `${radar} **${timeUntilLabel}**`,
      '',
      `> ⏳ **Starts:** ${startTime ? `<t:${startTime}:R> · <t:${startTime}:F>` : 'Starting Soon!'}`,
      `> ${calEmoji} **Duration:** \`${durationStr.trim()}\``,
      `> 🧹 *Auto-clears from this channel when the contest ends*`,
      '',
      `${bolt} [**Open Contest & Register ↗**](${url})`
    ].join('\n'))
    .setFooter({ text: `BigOof Contest Radar · ${timeUntilLabel}`, ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {}) })
    .setTimestamp();
}

// ── 2. Profile Summary Embed ─────────────────────────────────────

function buildProfileEmbed(
  target,
  user,
  ratings,
  emojis = { cf: '🔵', ac: '🔴', toph: '🟣' },
  streaks = [],
  { botAvatarUrl = undefined, ui = null } = {}
) {
  const { star, fire } = resolveUiEmojis(ui);
  const ratingMap = {};
  for (const r of ratings) ratingMap[r.platform] = r;

  const streakMap = {};
  for (const s of streaks) streakMap[s.platform] = s;

  const cf = ratingMap.cf;
  const ac = ratingMap.ac;
  const toph = ratingMap.toph;

  const totalSolved = (cf?.solved || 0) + (ac?.solved || 0) + (toph?.solved || 0);
  const embedColor = getCFRankColor(cf?.rating || 0);

  const { displayName, avatarUrl } = resolveTargetMeta(target);

  const embed = new EmbedBuilder()
    .setColor(embedColor)
    .setAuthor({
      name: `${displayName} · Competitive Profile`,
      ...(avatarUrl ? { iconURL: avatarUrl } : {})
    })
    .setTitle('📊 Performance Portfolio')
    .setDescription(
      `${star} **Total Solved:** \`${totalSolved.toLocaleString()}\` problems across linked judges`
    );

  if (avatarUrl) embed.setThumbnail(avatarUrl);

  if (user?.cf_handle) {
    const st = streakMap.cf?.current_streak || 0;
    const cfUrl = `https://codeforces.com/profile/${encodeURIComponent(user.cf_handle)}`;
    embed.addFields({
      name: `${emojis.cf || '🔵'} Codeforces`,
      value: cf
        ? [
            `> 🔗 **Handle:** [\`${user.cf_handle}\`](${cfUrl})`,
            `> 🏆 **Rating:** **${cf.rating}** *(Peak ${cf.max_rating})* · ${cf.rank_title}`,
            `> 🧩 **Solved:** \`${cf.solved}\` · ${st > 0 ? fire : '🔥'} ${getStreakBadge(st)}`
          ].join('\n')
        : `> 🔗 **Handle:** [\`${user.cf_handle}\`](${cfUrl})\n> *Stats syncing...*`,
      inline: false
    });
  } else {
    embed.addFields({
      name: `${emojis.cf || '🔵'} Codeforces`,
      value: '> *Not linked yet* · Run `/link platform:Codeforces`',
      inline: false
    });
  }

  if (user?.ac_handle) {
    const st = streakMap.ac?.current_streak || 0;
    const acUrl = `https://atcoder.jp/users/${encodeURIComponent(user.ac_handle)}`;
    embed.addFields({
      name: `${emojis.ac || '🔴'} AtCoder`,
      value: ac
        ? [
            `> 🔗 [\`${user.ac_handle}\`](${acUrl})`,
            `> 🎯 **${ac.rating}** *(Peak ${ac.max_rating})* · ${ac.rank_title}`,
            `> 🧩 \`${ac.solved}\` solved · ${getStreakBadge(st)}`
          ].join('\n')
        : `> 🔗 [\`${user.ac_handle}\`](${acUrl})\n> *Stats syncing...*`,
      inline: true
    });
  }

  if (user?.toph_handle) {
    const st = streakMap.toph?.current_streak || 0;
    const tophUrl = `https://toph.co/u/${encodeURIComponent(user.toph_handle)}`;
    embed.addFields({
      name: `${emojis.toph || '🟣'} Toph`,
      value: toph
        ? [
            `> 🔗 [\`${user.toph_handle}\`](${tophUrl})`,
            `> ⚡ **${toph.rating}** · ${toph.rank_title}`,
            `> 🧩 \`${toph.solved}\` solved · ${getStreakBadge(st)}`
          ].join('\n')
        : `> 🔗 [\`${user.toph_handle}\`](${tophUrl})\n> *Stats syncing...*`,
      inline: true
    });
  }

  if (user?.github_handle) {
    const ghUrl = `https://github.com/${encodeURIComponent(user.github_handle)}`;
    embed.addFields({
      name: '🐙 GitHub',
      value: `> 🔗 [\`${user.github_handle}\`](${ghUrl}) · Commits, PRs & releases tracked live`,
      inline: false
    });
  }

  embed.setFooter({ text: 'BigOof · Live Rating & Submission Sync', ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {}) });
  embed.setTimestamp();
  return embed;
}

// ── 3. Leaderboard & Pinned Dashboard ────────────────────────────

function buildDashboardEmbed(
  rows,
  streaks = [],
  emojis = { cf: '🔵', ac: '🔴', toph: '🟣' },
  { botAvatarUrl = undefined, ui = null } = {}
) {
  const { trophy, fire } = resolveUiEmojis(ui);
  const medals = ['🥇', '🥈', '🥉'];

  const streakMap = {};
  for (const s of streaks) {
    if (!streakMap[s.discord_id]) streakMap[s.discord_id] = {};
    streakMap[s.discord_id][s.platform] = s.current_streak;
  }

  function cfRankLabel(rating) {
    if (!rating || rating === 0) return 'Unrated';
    if (rating >= 3000) return 'LGM';
    if (rating >= 2600) return 'IGM';
    if (rating >= 2400) return 'GM';
    if (rating >= 2300) return 'IM';
    if (rating >= 2100) return 'Master';
    if (rating >= 1900) return 'CM';
    if (rating >= 1600) return 'Expert';
    if (rating >= 1400) return 'Specialist';
    if (rating >= 1200) return 'Pupil';
    return 'Newbie';
  }

  const totalClubSolves = rows.reduce((sum, r) => sum + (r.cf_solved || 0) + (r.ac_solved || 0) + (r.toph_solved || 0), 0);
  const authorOpts = { name: 'BigOof · Live Standings' };
  if (botAvatarUrl) authorOpts.iconURL = botAvatarUrl;

  const embed = new EmbedBuilder()
    .setColor(0xFFD700)
    .setAuthor(authorOpts)
    .setTitle('🏆 Server Leaderboard')
    .setDescription(
      rows.length > 0
        ? [
            `${trophy} **${rows.length}** Linked Coder${rows.length === 1 ? '' : 's'} · **\`${totalClubSolves.toLocaleString()}\`** Combined Solves`,
            `> Ranked by **Codeforces rating**, solved problems & active daily streaks`
          ].join('\n')
        : `${trophy} Ranked by **Codeforces rating**, solved problems & active daily streaks.`
    );

  if (rows.length === 0) {
    embed.addFields({
      name: 'No Active Members',
      value: '> *No members have linked their accounts yet.*\n> Run `/link platform:Codeforces handle:your_handle` to join the board!'
    });
  } else {
    const listLines = rows.slice(0, 15).map((row, i) => {
      const medal = medals[i] ?? `\`#${(i + 1).toString().padStart(2, '0')}\``;

      if (row.cf_linked) {
        const name = (row.cf_handle || row.username || 'Coder').replace(/([_*~|`\\])/g, '\\$1');
        const rank = cfRankLabel(row.cf_rating || 0);
        const rating = row.cf_rating > 0 ? `⭐ **${row.cf_rating}** (${rank})` : '⭐ *Unrated*';
        const solves = `\`${(row.cf_solved || 0).toLocaleString()} solved\``;
        const cfStreak = streakMap[row.discord_id]?.cf ?? row.cf_streak ?? 0;
        const streak = getStreakBadge(cfStreak, true);
        return `${medal} **${name}** · ${rating} · ${solves}${streak ? ` · ${i === 0 ? `${fire} ` : ''}${streak}` : ''}`;
      }

      if (row.ac_linked && (row.ac_rating >= row.toph_rating || !row.toph_linked)) {
        const name = (row.ac_handle || row.username || 'Coder').replace(/([_*~|`\\])/g, '\\$1');
        const rating = row.ac_rating > 0 ? `🎯 **${row.ac_rating}** (${row.ac_rank || 'AtCoder'})` : '🎯 *AtCoder Unrated*';
        const solves = `\`${(row.ac_solved || 0).toLocaleString()} solved\``;
        const st = getStreakBadge(streakMap[row.discord_id]?.ac ?? row.ac_streak ?? 0, true);
        return `${medal} **${name}** · ${rating} · ${solves}${st ? ` · ${st}` : ''}`;
      }

      const name = (row.toph_handle || row.username || 'Coder').replace(/([_*~|`\\])/g, '\\$1');
      const rating = row.toph_rating > 0 ? `⚡ **${row.toph_rating}** (${row.toph_rank || 'Toph'})` : '⚡ *Toph Unrated*';
      const solves = `\`${(row.toph_solved || 0).toLocaleString()} solved\``;
      const st = getStreakBadge(streakMap[row.discord_id]?.toph ?? row.toph_streak ?? 0, true);
      return `${medal} **${name}** · ${rating} · ${solves}${st ? ` · ${st}` : ''}`;
    });

    const fieldChunks = chunkLines(listLines, 1000);
    fieldChunks.forEach((chunk, idx) => {
      embed.addFields({
        name: idx === 0 ? `🏅 Top ${Math.min(rows.length, 15)} Competitors` : '🏅 Leaderboard (cont.)',
        value: chunk
      });
    });
  }

  embed.setFooter({
    text: 'BigOof Live Dashboard · Updates on activity & daily 9:00 AM',
    ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {})
  });
  embed.setTimestamp();
  return embed;
}

// ── 4. Full Contest Schedule Radar ───────────────────────────────

function contestSortTier(contest, nowSec) {
  const start = Number(contest.startTime ?? contest.start_time ?? 0);
  const dur = Number(contest.durationSec ?? contest.duration_sec ?? 0);
  const isLive = start > 0 && dur > 0 && start <= nowSec && (start + dur) > nowSec;
  // Priority: 0 = regular live contest (<=6h), 1 = upcoming contest, 2 = multi-day ongoing practice/marathon
  if (isLive && dur <= 6 * 3600) return 0;
  if (!isLive && start > nowSec) return 1;
  return 2;
}

function buildContestListEmbed(
  contests,
  platform = 'all',
  apiStatus = {},
  emojis = { cf: '🔵', ac: '🔴', toph: '🟣' },
  { todayCal = '🕒', dateEmojis = null, todayLabel = null, botAvatarUrl = undefined, ui = null } = {}
) {
  const { radar, live } = resolveUiEmojis(ui);
  const PLATFORM_ORDER = ['Codeforces', 'AtCoder', 'Toph', 'Custom'];
  const PLATFORM_HEADER = {
    Codeforces: `${emojis.cf || '🔵'} Codeforces Rounds`,
    AtCoder:    `${emojis.ac || '🔴'} AtCoder Contests`,
    Toph:       `${emojis.toph || '🟣'} Toph Events`,
    Custom:     '🌟 Community Custom Contests'
  };
  const TZ = getTimeZone();
  const nowSec = Math.floor(Date.now() / 1000);

  const filtered = platform === 'all'
    ? contests.filter(c => PLATFORM_ORDER.includes(c.platform))
    : contests.filter(c => c.platform.toLowerCase().startsWith(platform.toLowerCase()));

  const dateLine = todayLabel
    ? `${radar} **Today (${todayLabel}):** Live contest schedule & countdowns`
    : `${radar} Live contest schedule with real-time countdowns`;

  const statusIcons = [
    apiStatus.cf !== false ? '🟢 CF' : '🔴 CF',
    apiStatus.ac !== false ? '🟢 AC' : '🔴 AC',
    apiStatus.toph !== false ? '🟢 Toph' : '🔴 Toph'
  ].join(' · ');

  const authorOpts = { name: 'BigOof · Autonomous Contest Radar' };
  if (botAvatarUrl) authorOpts.iconURL = botAvatarUrl;

  const embed = new EmbedBuilder()
    .setColor(0x00B8D4)
    .setAuthor(authorOpts)
    .setTitle('🏁 Competitive Programming Schedule')
    .setDescription([
      dateLine,
      `> 🔔 Alerts at **24h** & **1h** · Reminders auto-remove when a contest ends`,
      `> ${todayCal} **Feeds:** ${statusIcons}`
    ].join('\n'));

  if (filtered.length === 0) {
    embed.addFields({
      name: 'No Contests Scheduled',
      value: '> *No upcoming contests found matching your selected platform filter.*'
    });
    embed.setFooter({
      text: 'BigOof Contest Radar · 0 contests listed',
      ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {})
    });
    embed.setTimestamp();
    return embed;
  }

  const grouped = {};
  for (const p of PLATFORM_ORDER) grouped[p] = [];
  for (const c of filtered) {
    if (grouped[c.platform]) grouped[c.platform].push(c);
  }

  let totalCount = 0;
  for (const p of PLATFORM_ORDER) {
    const list = grouped[p].sort((a, b) => {
      const ta = contestSortTier(a, nowSec);
      const tb = contestSortTier(b, nowSec);
      if (ta !== tb) return ta - tb;
      return (a.startTime ?? a.start_time ?? 0) - (b.startTime ?? b.start_time ?? 0);
    });

    if (list.length > 0) {
      const topList = list.slice(0, 5);
      totalCount += topList.length;

      const lines = topList.map((c, i) => {
        const start = c.startTime ?? c.start_time;
        const durSec = c.durationSec ?? c.duration_sec;
        let durStr = 'TBD';
        if (durSec && durSec > 0) {
          const dh = Math.floor(durSec / 3600);
          const dm = Math.floor((durSec % 3600) / 60);
          durStr = dh > 0 ? (dm > 0 ? `${dh}h ${dm}m` : `${dh}h`) : `${dm}m`;
        }

        const isLive = start && durSec && start <= nowSec && (start + durSec) > nowSec;
        const rowCal = (start && dateEmojis?.get(resolveCalendarDateKey(start, TZ))) || todayCal || '🕒';
        const statusText = isLive
          ? `${live} **LIVE** · Ends <t:${start + durSec}:R>`
          : (start ? `${rowCal} Starts <t:${start}:R> (<t:${start}:d>)` : `${rowCal} TBD`);

        return `\`${i + 1}.\` [**${c.name}**](${c.url})\n> ⏱️ \`${durStr}\` · ${statusText}`;
      });

      const chunks = chunkLines(lines, 1000);
      chunks.forEach((chunk, idx) => {
        embed.addFields({
          name: idx === 0 ? (PLATFORM_HEADER[p] || p) : `${PLATFORM_HEADER[p] || p} (cont.)`,
          value: chunk
        });
      });
    }
  }

  embed.setFooter({
    text: `BigOof Contest Radar · ${totalCount} contest${totalCount === 1 ? '' : 's'} tracked`,
    ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {})
  });
  embed.setTimestamp();
  return embed;
}

// ── 5. Live Submission Celebrations ──────────────────────────────

function isICPCProblem(problem) {
  const contestName = String(problem?.contestName || '');
  if (problem?.isICPC) return true;
  if (/\bicpc\b/i.test(contestName)) return true;
  if (Array.isArray(problem?.tags) && problem.tags.some(t => /\bicpc\b/i.test(String(t)))) return true;
  return false;
}

function buildSubmissionEmbed(
  user,
  problem,
  platform,
  { avatarUrl = undefined, botAvatarUrl = undefined, ui = null } = {}
) {
  const { check, bolt } = resolveUiEmojis(ui);
  const isCF = platform === 'cf';
  const isAC = platform === 'ac';
  const platName = isCF ? 'Codeforces' : isAC ? 'AtCoder' : 'Toph';
  const isICPC = isICPCProblem(problem);

  const diffVal = problem.rating || problem.difficulty;
  let diffBadge = '⭐ Standard';
  if (diffVal) {
    const d = Number(diffVal);
    const tier = d >= 2400 ? '🔴 Very Hard' : d >= 1900 ? '🟠 Hard' : d >= 1400 ? '🟡 Medium' : d >= 800 ? '🟢 Easy' : '⚪ Beginner';
    diffBadge = `${tier} (${d})`;
  }

  const tags = (problem.tags && problem.tags.length)
    ? problem.tags.slice(0, 4).map(t => `\`${t}\``).join(' · ')
    : '`General`';

  const rawContestName = problem.contestName || (problem.contestId ? `Round #${problem.contestId}` : 'Practice');
  let contestUrl = problem.contestUrl || null;
  if (!contestUrl && problem.contestId) {
    if (isCF) {
      contestUrl = Number(problem.contestId) >= 100000
        ? `https://codeforces.com/gym/${problem.contestId}`
        : `https://codeforces.com/contest/${problem.contestId}`;
    } else if (isAC) {
      contestUrl = `https://atcoder.jp/contests/${problem.contestId}`;
    }
  }
  const contestLine = contestUrl ? `[${rawContestName}](${contestUrl})` : rawContestName;

  const execParts = formatExecMetrics({
    timeMs: problem.timeMs,
    timeSec: problem.timeSec,
    memBytes: problem.memoryBytes,
    memMb: problem.memoryMb
  });
  const execLine = execParts.length > 0
    ? `> ${bolt} **Execution:** ${execParts.map(x => `\`${x}\``).join(' · ')} · \`Accepted\`\n`
    : '';

  const authorName = isICPC
    ? `ICPC Accepted · ${platName}`
    : `Accepted Solution · ${platName}`;
  const headline = isICPC
    ? `🥇 ${user.username || 'Competitor'} solved an ICPC problem!`
    : `🎉 ${user.username || 'Competitor'} solved a problem!`;
  const thumbUrl = avatarUrl || botAvatarUrl || undefined;

  const embed = new EmbedBuilder()
    .setColor(isICPC ? COLORS.Custom : COLORS.Success)
    .setAuthor({ name: authorName, ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {}) })
    .setTitle(headline.slice(0, 256))
    .setDescription(
      `${check} **<@${user.discord_id}>** conquered [**${problem.index ? `${problem.index}. ` : ''}${problem.name}**](${problem.url})\n\n` +
      `> 🏟️ **Contest:** ${contestLine}\n` +
      `> 🎯 **Difficulty:** ${diffBadge}\n` +
      execLine +
      `> 🏷️ **Topics:** ${tags}`
    )
    .setFooter({
      text: isICPC
        ? 'BigOof Live Submission Feed · ICPC Glory!'
        : 'BigOof Live Submission Feed · Keep the streak alive!',
      ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {})
    })
    .setTimestamp();

  if (thumbUrl) embed.setThumbnail(thumbUrl);
  return embed;
}

// ── 6. Weekly Wrap-Up Embed ──────────────────────────────────────

function buildWeeklyWrapupEmbed(
  allSolved,
  allRatingGains,
  { calEmoji = null, weekLabel = null, botAvatarUrl = undefined, ui = null } = {}
) {
  const { trophy, fire, star } = resolveUiEmojis(ui);
  const topClimber = allRatingGains[0];
  const topGrinder = allSolved[0];

  const descLines = [
    calEmoji && weekLabel ? `> ${calEmoji} **Week Ended:** **${weekLabel}**` : null,
    `${trophy} Celebrating this week's top rating climbers & problem grinders.`
  ].filter(Boolean);

  const authorOpts = { name: 'BigOof · Weekly Hall of Fame' };
  if (botAvatarUrl) authorOpts.iconURL = botAvatarUrl;

  const embed = new EmbedBuilder()
    .setColor(0xFFD700)
    .setAuthor(authorOpts)
    .setTitle('📰 Weekly Community Digest')
    .setDescription(descLines.join('\n'));

  if (topClimber && (topClimber.gain > 0 || topClimber.rating_gained > 0)) {
    const gainVal = topClimber.gain ?? topClimber.rating_gained ?? 0;
    const startVal = topClimber.start ?? topClimber.cf_start ?? 0;
    const endVal = topClimber.end ?? topClimber.cf_end ?? 0;
    const climberPing = topClimber.discord_id ? `<@${topClimber.discord_id}>` : `**${topClimber.username}**`;
    embed.addFields({
      name: '🚀 Rating Climber MVP',
      value: `${star} ${climberPing} gained **\`+${gainVal} rating\`** (${startVal} ➔ ${endVal})`,
      inline: false
    });
  }

  if (topGrinder && topGrinder.solved_this_week > 0) {
    const grinderPing = topGrinder.discord_id ? `<@${topGrinder.discord_id}>` : `**${topGrinder.username}**`;
    embed.addFields({
      name: '🔨 Problem Grinder MVP',
      value: `${fire} ${grinderPing} conquered **\`${topGrinder.solved_this_week}\`** Accepted problems this week!`,
      inline: false
    });
  }

  const topSolvers = allSolved.filter(s => s.solved_this_week > 0).slice(0, 3);
  if (topSolvers.length > 0) {
    const lines = topSolvers.map((s, idx) => {
      const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : '🥉';
      const userRef = s.discord_id ? `<@${s.discord_id}>` : `**${s.username || 'Coder'}**`;
      return `${medal} ${userRef} · \`${s.solved_this_week} solved\``;
    });
    embed.addFields({ name: '🎯 Top Problem Solvers', value: lines.join('\n'), inline: false });
  } else if (!(topClimber && (topClimber.gain > 0 || topClimber.rating_gained > 0)) && !(topGrinder && topGrinder.solved_this_week > 0)) {
    embed.addFields({
      name: '🌱 Quiet Week',
      value: '> *No new rating gains or solved problems recorded this week yet — keep grinding!*',
      inline: false
    });
  }

  embed.setFooter({
    text: 'BigOof Weekly Digest · Posted every Sunday at 9:00 PM',
    ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {})
  });
  embed.setTimestamp();
  return embed;
}

// ── 7. Head-to-Head Comparison Embed ─────────────────────────────

function buildCompareEmbed(opts) {
  const {
    name1, name2,
    avatar1, avatar2,
    cfHandle1, cfHandle2,
    cfData1, cfData2,
    solvedSet1Size, solvedSet2Size,
    commonCount, unique1, unique2,
    h2h, streak1, streak2,
    botAvatarUrl = undefined,
    ui = null
  } = opts;
  const { sword, fire } = resolveUiEmojis(ui);

  const r1 = cfData1.rating || 0;
  const r2 = cfData2.rating || 0;
  const maxR1 = cfData1.max_rating || 0;
  const maxR2 = cfData2.max_rating || 0;

  const crown1 = r1 > r2 ? ' 👑' : '';
  const crown2 = r2 > r1 ? ' 👑' : '';
  const solveCrown1 = solvedSet1Size > solvedSet2Size ? ' 👑' : '';
  const solveCrown2 = solvedSet2Size > solvedSet1Size ? ' 👑' : '';

  const ratingBar = renderProgressBar(r1, r2, 12);
  const solvesBar = renderProgressBar(solvedSet1Size, solvedSet2Size, 12);
  const embedColor = r1 >= r2 ? getCFRankColor(r1) : getCFRankColor(r2);

  const embed = new EmbedBuilder()
    .setColor(embedColor)
    .setAuthor({
      name: 'BigOof · Head-to-Head Clash',
      ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {})
    })
    .setTitle(`⚔️ ${name1} VS ${name2}`.slice(0, 256))
    .setDescription(
      `${sword} **${name1}** (\`${cfHandle1}\`) **vs** **${name2}** (\`${cfHandle2}\`)`
    )
    .addFields(
      {
        name: '🏆 Codeforces Rating & Rank',
        value: [
          `> **${name1}**: \`${r1}\` (${cfData1.rank_title})${crown1}`,
          `> **${name2}**: \`${r2}\` (${cfData2.rank_title})${crown2}`,
          `> ${ratingBar} *${r1 !== r2 ? `${r1 > r2 ? name1 : name2} leads by ${Math.abs(r1 - r2)}` : 'Dead even!'}*`
        ].join('\n'),
        inline: false
      },
      {
        name: '📈 Peak Rating',
        value: `> **${name1}**: \`${maxR1}\`\n> **${name2}**: \`${maxR2}\``,
        inline: true
      },
      {
        name: '🔥 Active Streak',
        value: `> **${name1}**: ${fire} ${getStreakBadge(streak1)}\n> **${name2}**: ${getStreakBadge(streak2)}`,
        inline: true
      },
      {
        name: '🧩 Total Problems Solved',
        value: [
          `> **${name1}**: \`${solvedSet1Size}\` solves${solveCrown1}`,
          `> **${name2}**: \`${solvedSet2Size}\` solves${solveCrown2}`,
          `> ${solvesBar}`
        ].join('\n'),
        inline: false
      },
      {
        name: '🤝 Problem Overlap',
        value: [
          `> 👥 **Both Solved:** \`${commonCount}\``,
          `> 🌟 **Unique:** **${name1}** \`${unique1}\` · **${name2}** \`${unique2}\``
        ].join('\n'),
        inline: false
      }
    );

  if (avatar1 || avatar2) embed.setThumbnail(avatar1 || avatar2);

  if (h2h && h2h.total > 0) {
    embed.addFields({
      name: '⚔️ Server Duels History (/vs)',
      value: `> **${name1}** \`${h2h.wins1}W - ${h2h.wins2}W\` **${name2}** *(${h2h.total} duel${h2h.total > 1 ? 's' : ''} played)*`,
      inline: false
    });
  }

  embed.setFooter({ text: 'BigOof · May the best algorithm win!', ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {}) });
  embed.setTimestamp();
  return embed;
}

// ── 8. GitHub Profile & Activity Embeds ──────────────────────────

function buildGitHubProfileEmbed(ghUser, { ui = null } = {}) {
  const { star } = resolveUiEmojis(ui);
  const profileUrl = ghUser.profileUrl || `https://github.com/${encodeURIComponent(ghUser.login)}`;
  const embed = new EmbedBuilder()
    .setColor(0x24292E)
    .setAuthor({
      name: `${ghUser.name || ghUser.login} · GitHub Profile`,
      ...(ghUser.avatarUrl ? { iconURL: ghUser.avatarUrl } : {}),
      url: profileUrl
    })
    .setTitle(`🐙 ${ghUser.login}`)
    .setURL(profileUrl)
    .setDescription([
      ghUser.bio ? `> *${ghUser.bio}*` : null,
      `${star} **Repositories:** \`${ghUser.publicRepos ?? 0}\` · **Followers:** \`${ghUser.followers ?? 0}\` · **Following:** \`${ghUser.following ?? 0}\``,
      `[**Open Full GitHub Profile ↗**](${profileUrl})`
    ].filter(Boolean).join('\n'))
    .setFooter({ text: 'BigOof GitHub Integration' })
    .setTimestamp();

  if (ghUser.avatarUrl) embed.setThumbnail(ghUser.avatarUrl);
  return embed;
}

function buildGitHubActivityEmbed(user, event, commitDetails = null, { botAvatarUrl = undefined, ui = null } = {}) {
  const { bolt, star } = resolveUiEmojis(ui);
  const repoName = event.repo?.name || 'repository';
  const repoUrl = `https://github.com/${repoName}`;
  const actor = event.actor?.login || user.github_handle || user.username || 'Developer';
  const actorMention = user.discord_id ? `<@${user.discord_id}>` : `**${actor}**`;

  const eventDate = event?.created_at ? new Date(event.created_at) : null;
  const eventUnix = eventDate && !Number.isNaN(eventDate.getTime())
    ? Math.floor(eventDate.getTime() / 1000)
    : null;
  const footerTimestamp = eventUnix ? eventDate : new Date();
  const timeSuffix = eventUnix ? ` · 🕒 <t:${eventUnix}:R>` : '';

  if (event.type === 'PushEvent') {
    const branch = event.payload?.ref?.replace('refs/heads/', '') || 'main';
    const commitUrl = commitDetails?.commitUrl || event.payload?.commits?.[0]?.url || repoUrl;
    const grouped = Array.isArray(commitDetails?.groupedCommits) && commitDetails.groupedCommits.length > 1
      ? commitDetails.groupedCommits
      : null;

    const shortSha = commitDetails?.shortSha || event.payload?.head?.slice(0, 7) || 'commit';
    const filesCount = commitDetails?.files?.length ?? event.payload?.commits?.length ?? 1;
    const stats = commitDetails?.stats;
    const topFile = commitDetails?.files?.[0]?.filename;
    const lang = topFile ? detectLanguage(topFile) : null;

    let bodyLines;
    if (grouped) {
      const displayList = grouped.slice(-5).map(c => {
        const msgFirstLine = String(c.message || 'Commit pushed').split('\n')[0].slice(0, 120);
        const link = c.url ? `[\`${c.shortSha}\`](${c.url})` : `\`${c.shortSha}\``;
        return `> • ${link} ${msgFirstLine}`;
      });
      if (grouped.length > 5) {
        displayList.unshift(`> *…and ${grouped.length - 5} earlier commit(s) in this push*`);
      }
      bodyLines = displayList;
    } else {
      const rawMsg = commitDetails?.message || event.payload?.commits?.[0]?.message || 'Pushed new changes';
      const commitMsg = rawMsg.split('\n')[0].slice(0, 300);
      bodyLines = [`> **${commitMsg}**`];
    }

    const lines = [
      `${bolt} ${actorMention} pushed${grouped ? ` **${grouped.length} commits**` : ''} to **\`${repoName}\`**`,
      '',
      ...bodyLines,
      `🌿 **Branch:** \`${branch}\` · 📁 **Files:** \`${filesCount}\`${stats ? ` · \`+${stats.additions}/-${stats.deletions}\`` : ''}${lang ? ` · ${lang.emoji} ${lang.name}` : ''}${timeSuffix}`,
      `[**Inspect Commit [${shortSha}] on GitHub ↗**](${commitUrl})`
    ];

    const embed = new EmbedBuilder()
      .setColor(0x2EA44F)
      .setAuthor({
        name: `${actor} · GitHub Push`,
        ...(event.actor?.avatar_url ? { iconURL: event.actor.avatar_url } : {}),
        url: repoUrl
      })
      .setTitle(
        (grouped
          ? `🔨 Push to ${repoName} (${grouped.length} commits) [${shortSha}]`
          : `🔨 Push to ${repoName} [${shortSha}]`
        ).slice(0, 256)
      )
      .setURL(commitUrl)
      .setDescription(lines.join('\n'))
      .setFooter({ text: 'BigOof GitHub Stream', ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {}) })
      .setTimestamp(footerTimestamp);

    if (event.actor?.avatar_url) embed.setThumbnail(event.actor.avatar_url);
    return embed;
  }

  let title = `📦 Activity in ${repoName}`;
  let summary = `${star} Activity by ${actorMention} in **[${repoName}](${repoUrl})**`;

  if (event.type === 'CreateEvent') {
    const refType = event.payload?.ref_type || 'resource';
    const refName = event.payload?.ref ? `\`${event.payload.ref}\`` : '';
    title = `✨ Created ${refType} in ${repoName}`;
    summary = `${star} ${actorMention} created ${refType} ${refName} in **[${repoName}](${repoUrl})**`;
  } else if (event.type === 'PullRequestEvent') {
    const action = event.payload?.action || 'updated';
    const pr = event.payload?.pull_request;
    title = `🔀 Pull Request ${action}: #${pr?.number || ''}`;
    summary = `${star} ${actorMention} **${action}** PR **[${pr?.title || repoName}](${pr?.html_url || repoUrl})**`;
  } else if (event.type === 'IssuesEvent') {
    const action = event.payload?.action || 'updated';
    const issue = event.payload?.issue;
    title = `🐛 Issue ${action}: #${issue?.number || ''}`;
    summary = `${star} ${actorMention} **${action}** issue **[${issue?.title || repoName}](${issue?.html_url || repoUrl})**`;
  } else if (event.type === 'ReleaseEvent') {
    const rel = event.payload?.release;
    title = `🏷️ New Release: ${rel?.tag_name || repoName}`;
    summary = `${star} ${actorMention} published release **[${rel?.name || rel?.tag_name || repoName}](${rel?.html_url || repoUrl})**`;
  } else if (event.type === 'ForkEvent') {
    title = `🍴 Forked ${repoName}`;
    summary = `${star} ${actorMention} forked **[${repoName}](${repoUrl})**`;
  }

  const embed = new EmbedBuilder()
    .setColor(0x8957E5)
    .setAuthor({
      name: `${actor} on GitHub`,
      ...(event.actor?.avatar_url ? { iconURL: event.actor.avatar_url } : {}),
      url: repoUrl
    })
    .setTitle(title.slice(0, 256))
    .setURL(repoUrl)
    .setDescription(`${summary}${timeSuffix ? `\n> 🕒 **Occurred:** <t:${eventUnix}:f> (<t:${eventUnix}:R>)` : ''}\n\n[**Open ${repoName} on GitHub ↗**](${repoUrl})`)
    .setFooter({ text: 'BigOof GitHub Stream', ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {}) })
    .setTimestamp(footerTimestamp);

  if (event.actor?.avatar_url) embed.setThumbnail(event.actor.avatar_url);
  return embed;
}

module.exports = {
  buildContestEmbed,
  buildProfileEmbed,
  buildDashboardEmbed,
  buildContestListEmbed,
  successEmbed,
  errorEmbed,
  buildSubmissionEmbed,
  buildWeeklyWrapupEmbed,
  buildGitHubProfileEmbed,
  buildGitHubActivityEmbed,
  buildCompareEmbed,
  getCFRankColor,
  resolveTargetMeta,
  STREAK_ROLES,
  CF_ROLES
};
