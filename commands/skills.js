// commands/skills.js — CP RPG & Skill Tree character sheet built from Codeforces solves
const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getUser, getRatings } = require('../database/db');
const { getCFStatus, getCFProblems, extractSolvedIds } = require('../utils/codeforces');
const { getPlatformEmojis, getPlatformIconUrl } = require('../utils/emojis');
const { getBotAvatarUrl } = require('../utils/uiEmojis');

const RPG_CLASSES = {
  attack: {
    name: '🗡️ Attack',
    description: 'Greedy, brute force, and games',
    tags: ['greedy', 'brute force', 'games', 'schedules']
  },
  defense: {
    name: '🛡️ Defense',
    description: 'Implementation, constructive algorithms, and interactive',
    tags: ['implementation', 'constructive algorithms', 'interactive']
  },
  magic: {
    name: '🧙‍♂️ Magic',
    description: 'Math, number theory, combinatorics, probabilities, matrices',
    tags: ['math', 'number theory', 'combinatorics', 'probabilities', 'matrices']
  },
  chrono: {
    name: '🌀 Chrono',
    description: 'Dynamic programming',
    tags: ['dp']
  },
  inventory: {
    name: '📦 Inventory',
    description: 'Data structures, DSU, and bitmasks',
    tags: ['data structures', 'dsu', 'bitmasks']
  },
  exploration: {
    name: '🗺️ Exploration',
    description: 'Graphs, trees, paths, flows, and search algorithms',
    tags: ['graphs', 'trees', 'shortest paths', 'dfs and similar', 'flows', 'graph matchings']
  },
  precision: {
    name: '🏹 Precision',
    description: 'Binary search, sortings, two pointers, geometry, divide and conquer',
    tags: ['binary search', 'sortings', 'two pointers', 'geometry', 'divide and conquer', 'ternary search', 'meet-in-the-middle']
  },
  runes: {
    name: '✍️ Runes',
    description: 'Strings, parsing, and suffix structures',
    tags: ['strings', 'expression parsing', 'string suffix structures', 'hashing']
  }
};

function calculateLevel(totalExp) {
  let lvl = 0;
  let expNeeded = 100;
  let tempExp = totalExp;
  while (tempExp >= expNeeded) {
    tempExp -= expNeeded;
    lvl++;
    expNeeded += 100;
  }
  return { level: lvl, currentExp: tempExp, nextLevelExp: expNeeded };
}

function getCharacterTitle(levels, overallLvl) {
  if (overallLvl === 0) return 'Novice Adventurer';

  let highestKey = null;
  let highestVal = -1;
  for (const [key, val] of Object.entries(levels)) {
    if (val > highestVal) {
      highestVal = val;
      highestKey = key;
    }
  }

  const titles = {
    attack: ['Greedy Raider', 'Blade Master', 'Grand Berserker'],
    defense: ['Fortress Guard', 'Grand Architect', 'Iron Bastion'],
    magic: ['Math Acolyte', 'Archmage of Numbers', 'Grand Oracle'],
    chrono: ['Time Bender', 'Chrono Sage', 'Lord of Recursion'],
    inventory: ['Vault Keeper', 'Data Structurer', 'Legendary Archivist'],
    exploration: ['Pathfinder', 'Graph Navigator', 'Explorer of the Abyss'],
    precision: ['Binary Scout', 'Hawkeye Shooter', 'Deadeye Sniper'],
    runes: ['Rune Carver', 'String Weaver', 'Lexical Scribe']
  };

  const list = titles[highestKey] || ['Novice Adventurer'];
  const idx = highestVal >= 10 ? 2 : (highestVal >= 5 ? 1 : 0);
  return list[idx];
}

function drawProgressBar(current, target, size = 8) {
  const percentage = Math.min(1, current / target);
  const filled = Math.round(percentage * size);
  const empty = size - filled;
  return '▰'.repeat(filled) + '▱'.repeat(empty) + ` \`${Math.round(percentage * 100)}%\``;
}

function analyzeCFSkillsFromSubs(subs) {
  const solvedProblems = new Map();
  for (const sub of subs) {
    if (sub.verdict === 'OK' && sub.problem) {
      const key = sub.problem.contestId !== undefined && sub.problem.index !== undefined
        ? `${sub.problem.contestId}-${sub.problem.index}`
        : sub.problem.name;
      if (key && !solvedProblems.has(key)) solvedProblems.set(key, sub.problem);
    }
  }

  const classExps = {
    attack: 0, defense: 0, magic: 0, chrono: 0,
    inventory: 0, exploration: 0, precision: 0, runes: 0
  };

  let totalSolvesCount = 0;
  let totalRatingSum = 0;
  let ratedSolvesCount = 0;

  for (const problem of solvedProblems.values()) {
    totalSolvesCount++;
    const rating = problem.rating;
    const exp = rating ? Math.round(rating / 100) : 8;

    if (rating) {
      totalRatingSum += rating;
      ratedSolvesCount++;
    }

    const tags = problem.tags || [];
    let matched = false;
    for (const [classKey, classInfo] of Object.entries(RPG_CLASSES)) {
      if (tags.some(tag => classInfo.tags.includes(tag.toLowerCase()))) {
        classExps[classKey] += exp;
        matched = true;
      }
    }
    if (!matched) classExps.defense += exp;
  }

  const classLevels = {};
  const lvlMap = {};
  let totalCumulativeExp = 0;
  let weakestKey = 'chrono';
  let lowestExp = Infinity;

  for (const [classKey, exp] of Object.entries(classExps)) {
    classLevels[classKey] = calculateLevel(exp);
    lvlMap[classKey] = classLevels[classKey].level;
    totalCumulativeExp += exp;
    if (exp < lowestExp) {
      lowestExp = exp;
      weakestKey = classKey;
    }
  }

  const overallLevelInfo = calculateLevel(totalCumulativeExp);
  const title = getCharacterTitle(lvlMap, overallLevelInfo.level);
  const averageRating = ratedSolvesCount > 0 ? Math.round(totalRatingSum / ratedSolvesCount) : 0;
  const weakOrder = Object.entries(classExps)
    .sort((a, b) => a[1] - b[1])
    .map(([k]) => k);

  return {
    classLevels,
    lvlMap,
    overallLevelInfo,
    title,
    averageRating,
    totalSolvesCount,
    weakestKey,
    weakOrder
  };
}

async function handleSkillsTrainButton(interaction) {
  await interaction.deferReply({ flags: 64 });
  const targetUserId = interaction.customId.slice('skills-train:'.length) || interaction.user.id;
  const targetDbUser = getUser(targetUserId);

  if (!targetDbUser || !targetDbUser.cf_handle) {
    return interaction.editReply({ content: '⚠️ Could not find a linked Codeforces handle for that skill card.' });
  }

  const subs = await getCFStatus(targetDbUser.cf_handle, 5000);
  if (!subs) {
    return interaction.editReply({ content: '❌ Codeforces API temporarily unavailable. Please try again in a moment.' });
  }

  const { weakestKey, weakOrder, classLevels } = analyzeCFSkillsFromSubs(subs);
  let chosenKey = weakestKey;

  const clickerId = interaction.user.id;
  const clickerDb = getUser(clickerId);
  const excludeIds = new Set();

  if (clickerDb?.cf_handle && clickerId !== targetUserId) {
    extractSolvedIds(await getCFStatus(clickerDb.cf_handle, 5000), excludeIds);
  } else {
    extractSolvedIds(subs, excludeIds);
  }

  const cfRating = getRatings(clickerDb?.cf_handle ? clickerId : targetUserId).find(r => r.platform === 'cf')?.rating ?? 0;
  let effectiveMin = cfRating > 0 ? Math.max(800, cfRating - 100) : 800;
  let effectiveMax = cfRating > 0 ? Math.min(3500, cfRating + 200) : 1000;

  const picked = [];
  const seen = new Set();

  async function collectForClass(classKey, lo, hi) {
    const shuffledTags = [...RPG_CLASSES[classKey].tags].sort(() => Math.random() - 0.5);
    for (const tag of shuffledTags) {
      if (picked.length >= 3) break;
      const batch = await getCFProblems(lo, hi, tag, 3, excludeIds, null);
      for (const p of batch) {
        if (!seen.has(p.url) && picked.length < 3) {
          seen.add(p.url);
          picked.push(p);
        }
      }
    }
  }

  for (const key of weakOrder) {
    chosenKey = key;
    await collectForClass(key, effectiveMin, effectiveMax);
    if (picked.length > 0) break;

    const wideMin = Math.max(800, effectiveMin - 200);
    const wideMax = Math.min(3500, effectiveMax + 400);
    await collectForClass(key, wideMin, wideMax);
    if (picked.length > 0) {
      effectiveMin = wideMin;
      effectiveMax = wideMax;
      break;
    }
  }

  const weakClass = RPG_CLASSES[chosenKey];
  const weakInfo = classLevels[chosenKey];

  if (picked.length === 0) {
    return interaction.editReply({
      content: `⚠️ No unsolved **${weakClass.name}** problems found in \`${effectiveMin}–${effectiveMax}\`. Try \`/suggest\` with custom bounds!`
    });
  }

  const botAvatarUrl = getBotAvatarUrl(interaction.client);
  const emojis = await getPlatformEmojis(interaction.guild, interaction.client);
  const cfIconUrl = getPlatformIconUrl('cf', emojis, interaction.client) || botAvatarUrl;
  const embed = new EmbedBuilder()
    .setColor(0x7C4DFF)
    .setAuthor({
      name: `Weakest-Topic Coach · ${weakClass.name}`,
      ...(cfIconUrl ? { iconURL: cfIconUrl } : {})
    })
    .setTitle(`🎯 Train ${weakClass.name} (Level ${weakInfo.level})`)
    .setDescription([
      `> 🧠 **Focus Area:** ${weakClass.description}`,
      `> 📈 **Target Rating:** \`${effectiveMin} ➔ ${effectiveMax}\``,
      `> 👤 **Based on:** <@${targetUserId}>'s skill profile`
    ].join('\n'))
    .setFooter({
      text: 'BigOof Skill Coach · Turn weak topics into strengths!',
      ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {})
    })
    .setTimestamp();

  picked.forEach((p, idx) => {
    const tagStr = p.tags?.slice(0, 4).map(t => `\`${t}\``).join(' • ') || '`General`';
    embed.addFields({
      name: `\`#${idx + 1}\` ${p.name} · ⭐ **${p.rating || 'N/A'}**`,
      value: `> 🔗 [**Solve Challenge on Codeforces ↗️**](${p.url})\n> 🏷️ ${tagStr}`,
      inline: false
    });
  });

  return interaction.editReply({ embeds: [embed] });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('skills')
    .setDescription('View competitive programming RPG character sheet and skill levels')
    .addUserOption(opt =>
      opt.setName('member')
        .setDescription('Member to inspect (defaults to yourself)')
        .setRequired(false)
    ),

  handleSkillsTrainButton,

  async execute(interaction) {
    await interaction.deferReply();

    const targetUser = interaction.options.getUser('member') ?? interaction.user;
    const dbUser = getUser(targetUser.id);

    if (!dbUser || !dbUser.cf_handle) {
      const isSelf = targetUser.id === interaction.user.id;
      return interaction.editReply({
        content: `⚠️ ${isSelf ? "You haven't" : `${targetUser.username} hasn't`} linked a Codeforces account! Use \`/link\` first.`
      });
    }

    const subs = await getCFStatus(dbUser.cf_handle, 5000);
    if (!subs) {
      return interaction.editReply({
        content: `❌ Failed to retrieve Codeforces data for \`${dbUser.cf_handle}\`. Codeforces API may be temporarily unavailable.`
      });
    }

    const {
      classLevels,
      overallLevelInfo,
      title,
      averageRating,
      totalSolvesCount,
      weakestKey
    } = analyzeCFSkillsFromSubs(subs);
    const emojis = await getPlatformEmojis(interaction.guild, interaction.client);
    const encodedHandle = encodeURIComponent(dbUser.cf_handle);

    const botAvatarUrl = getBotAvatarUrl(interaction.client);
    const userAvatar = targetUser.displayAvatarURL({ dynamic: true });
    const embed = new EmbedBuilder()
      .setColor(0x7C4DFF)
      .setAuthor({
        name: 'Competitive Programming RPG Archetype',
        ...(userAvatar ? { iconURL: userAvatar } : {})
      })
      .setDescription([
        `> 🏆 **Class Title:** \`${title}\``,
        `> 👤 **Codeforces:** [\`${dbUser.cf_handle}\`](https://codeforces.com/profile/${encodedHandle})`,
        `> 📊 **Mastery:** **Level ${overallLevelInfo.level}** (\`${overallLevelInfo.currentExp}/${overallLevelInfo.nextLevelExp}\` EXP)`,
        `> 📈 **XP Bar:** ${drawProgressBar(overallLevelInfo.currentExp, overallLevelInfo.nextLevelExp, 12)}`
      ].join('\n'))
      .setThumbnail(userAvatar)
      .addFields(
        {
          name: '⚔️ Combat & Core Disciplines',
          value:
            `🗡️ **Greedy/BF**: Lvl ${classLevels.attack.level}\n${drawProgressBar(classLevels.attack.currentExp, classLevels.attack.nextLevelExp)} (\`${classLevels.attack.currentExp}/${classLevels.attack.nextLevelExp}\`)\n\n` +
            `🛡️ **Implementation**: Lvl ${classLevels.defense.level}\n${drawProgressBar(classLevels.defense.currentExp, classLevels.defense.nextLevelExp)} (\`${classLevels.defense.currentExp}/${classLevels.defense.nextLevelExp}\`)\n\n` +
            `🏹 **Search/Two Ptrs/Geo**: Lvl ${classLevels.precision.level}\n${drawProgressBar(classLevels.precision.currentExp, classLevels.precision.nextLevelExp)} (\`${classLevels.precision.currentExp}/${classLevels.precision.nextLevelExp}\`)\n\n` +
            `✍️ **Strings & Hash**: Lvl ${classLevels.runes.level}\n${drawProgressBar(classLevels.runes.currentExp, classLevels.runes.nextLevelExp)} (\`${classLevels.runes.currentExp}/${classLevels.runes.nextLevelExp}\`)`,
          inline: true
        },
        {
          name: '🔮 Arcane & Advanced Structures',
          value:
            `🧙‍♂️ **Math & Number Theory**: Lvl ${classLevels.magic.level}\n${drawProgressBar(classLevels.magic.currentExp, classLevels.magic.nextLevelExp)} (\`${classLevels.magic.currentExp}/${classLevels.magic.nextLevelExp}\`)\n\n` +
            `🌀 **Dynamic Programming**: Lvl ${classLevels.chrono.level}\n${drawProgressBar(classLevels.chrono.currentExp, classLevels.chrono.nextLevelExp)} (\`${classLevels.chrono.currentExp}/${classLevels.chrono.nextLevelExp}\`)\n\n` +
            `📦 **Structures & Bitmasks**: Lvl ${classLevels.inventory.level}\n${drawProgressBar(classLevels.inventory.currentExp, classLevels.inventory.nextLevelExp)} (\`${classLevels.inventory.currentExp}/${classLevels.inventory.nextLevelExp}\`)\n\n` +
            `🗺️ **Graphs & Trees**: Lvl ${classLevels.exploration.level}\n${drawProgressBar(classLevels.exploration.currentExp, classLevels.exploration.nextLevelExp)} (\`${classLevels.exploration.currentExp}/${classLevels.exploration.nextLevelExp}\`)`,
          inline: true
        },
        {
          name: '📊 Competitive Profile & Metric',
          value: `> ${emojis.cf} **Total Solved**: \`${totalSolvesCount}\` problems\n> ⭐ **Mean Solved Rating**: \`${averageRating || '—'}\``,
          inline: false
        }
      )
      .setFooter({
        text: 'BigOof Skill Matrix · Analyzed from Codeforces solves',
        ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {})
      })
      .setTimestamp();

    const weakLabel = RPG_CLASSES[weakestKey].name.split(' ').slice(1).join(' ');
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`skills-train:${targetUser.id}`)
        .setLabel(`🎯 Practice Weakest: ${weakLabel}`)
        .setStyle(ButtonStyle.Primary)
    );

    return interaction.editReply({ embeds: [embed], components: [row] });
  }
};
