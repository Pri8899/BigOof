// commands/suggest.js — On-demand Codeforces & AtCoder problem recommender
const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getUser, getRatings } = require('../database/db');
const {
  CF_TAGS,
  DIV_CHOICES,
  getCFProblems,
  getCFStatus,
  extractSolvedIds,
  respondRatingAutocomplete
} = require('../utils/codeforces');
const { getACSolvedIds, getACProblems } = require('../utils/atcoder');
const { getPlatformEmojis, getPlatformIconUrl } = require('../utils/emojis');
const { errorEmbed } = require('../utils/embeds');
const { getBotAvatarUrl } = require('../utils/uiEmojis');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('suggest')
    .setDescription('Get personalized Codeforces or AtCoder problem suggestions')
    .addStringOption(opt =>
      opt.setName('platform')
        .setDescription('Problem platform (default: Codeforces)')
        .setRequired(false)
        .addChoices(
          { name: 'Codeforces', value: 'cf' },
          { name: 'AtCoder',    value: 'ac' }
        )
    )
    .addStringOption(opt =>
      opt.setName('tag')
        .setDescription('Filter by Codeforces topic tag')
        .setRequired(false)
        .addChoices(...CF_TAGS.map(t => ({ name: t, value: t })))
    )
    .addIntegerOption(opt =>
      opt.setName('rating')
        .setDescription('Target difficulty/rating (800–3500 CF, 100–3500 AtCoder)')
        .setRequired(false)
        .setMinValue(100)
        .setMaxValue(3500)
        .setAutocomplete(true)
    )
    .addStringOption(opt =>
      opt.setName('div')
        .setDescription('Filter by Codeforces division')
        .setRequired(false)
        .addChoices(...DIV_CHOICES)
    )
    .addIntegerOption(opt =>
      opt.setName('problems')
        .setDescription('Number of problems to suggest (default: 5, min: 1, max: 10)')
        .setRequired(false)
        .setMinValue(1)
        .setMaxValue(10)
    ),

  async autocomplete(interaction) {
    return respondRatingAutocomplete(interaction, getRatings);
  },

  async execute(interaction) {
    await interaction.deferReply();

    const platform = interaction.options.getString('platform') ?? 'cf';
    const tag = interaction.options.getString('tag');
    const ratingOption = interaction.options.getInteger('rating');
    const division = interaction.options.getString('div');
    const problemCount = interaction.options.getInteger('problems') ?? 5;
    const userId = interaction.user.id;

    const user = getUser(userId);
    const userRatings = getRatings(userId);
    const emojis = await getPlatformEmojis(interaction.guild, interaction.client);
    const botAvatarUrl = getBotAvatarUrl(interaction.client);
    const userAvatar = typeof interaction.user?.displayAvatarURL === 'function'
      ? interaction.user.displayAvatarURL({ size: 256 })
      : undefined;

    if (platform === 'ac') {
      const acRating = userRatings.find(r => r.platform === 'ac')?.rating ?? 0;
      const minR = ratingOption ?? (acRating > 0 ? Math.max(100, acRating - 100) : 100);
      const maxR = ratingOption ?? (acRating > 0 ? Math.min(3500, acRating + 200) : 500);

      const excludeIds = user?.ac_handle ? await getACSolvedIds(user.ac_handle) : new Set();
      const problems = await getACProblems(minR, maxR, problemCount, excludeIds);

      if (problems.length === 0) {
        return interaction.editReply({
          embeds: [errorEmbed('No Problems Found', 'No AtCoder problems found matching that difficulty range.')]
        });
      }

      const acAuthorIcon = getPlatformIconUrl('ac', emojis, interaction.client) || botAvatarUrl;
      const embed = new EmbedBuilder()
        .setColor(0x00BCD4)
        .setAuthor({
          name: 'AtCoder Practice Recommender',
          ...(acAuthorIcon ? { iconURL: acAuthorIcon } : {})
        })
        .setDescription([
          `> ${emojis.ac} **Difficulty Window:** **\`${minR}\` ➔ \`${maxR}\`**`,
          (tag || division) ? '> ℹ️ *CF tag/division filters are ignored for AtCoder*' : null,
          `> 👤 **Tailored For:** <@${userId}> (${acRating > 0 ? `Rating **${acRating}**` : 'Unrated'})`
        ].filter(Boolean).join('\n'));

      if (userAvatar) embed.setThumbnail(userAvatar);

      problems.forEach((p, i) => {
        embed.addFields({
          name: `\`#${i + 1}\` ${p.name} · ⭐ **${p.rating}**`,
          value: `> 🔗 [**Solve Task on AtCoder ↗️**](${p.url})\n> 🏟️ Contest: \`${String(p.contestId || '').toUpperCase()}\``,
          inline: false
        });
      });

      embed
        .setFooter({
          text: 'BigOof Recommender · Powered by Kenkoooo AtCoder Problems',
          ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {})
        })
        .setTimestamp();

      return interaction.editReply({ embeds: [embed] });
    }

    const rawCfRating = userRatings.find(r => r.platform === 'cf')?.rating ?? 0;
    const minR = ratingOption !== null
      ? Math.max(800, ratingOption)
      : (rawCfRating > 0 ? Math.max(800, rawCfRating - 100) : 800);
    const maxR = ratingOption !== null
      ? Math.max(800, ratingOption)
      : (rawCfRating > 0 ? Math.min(3500, rawCfRating + 100) : 1000);

    const excludeIds = new Set();
    if (user?.cf_handle) {
      extractSolvedIds(await getCFStatus(user.cf_handle, 5000), excludeIds);
    }

    const problems = await getCFProblems(minR, maxR, tag, problemCount, excludeIds, division);

    if (problems.length === 0) {
      return interaction.editReply({
        embeds: [errorEmbed('No Problems Found', 'No problems found matching your selected tag, rating, and division filters.')]
      });
    }

    const cfAuthorIcon = getPlatformIconUrl('cf', emojis, interaction.client) || botAvatarUrl;
    const embed = new EmbedBuilder()
      .setColor(0x7C4DFF)
      .setAuthor({
        name: 'Codeforces Practice Recommender',
        ...(cfAuthorIcon ? { iconURL: cfAuthorIcon } : {})
      })
      .setDescription([
        `> ${emojis.cf} **Rating Window:** **\`${minR}\` ➔ \`${maxR}\`**`,
        tag ? `> 🏷️ **Tag Filter:** \`${tag}\`` : null,
        division ? `> 🏆 **Division:** **${division.toUpperCase().replace('DIV', 'Div. ')}**` : null,
        `> 👤 **Tailored For:** <@${userId}> (${rawCfRating > 0 ? `Rating **${rawCfRating}**` : 'Unrated'})`
      ].filter(Boolean).join('\n'));

    if (userAvatar) embed.setThumbnail(userAvatar);

    problems.forEach((p, i) => {
      const tagStr = p.tags?.length > 0 ? p.tags.slice(0, 4).map(t => `\`${t}\``).join(' • ') : '`General`';
      embed.addFields({
        name: `\`#${i + 1}\` ${p.name} · ⭐ **${p.rating}**`,
        value: `> 🔗 [**Solve Challenge on Codeforces ↗️**](${p.url})\n> 🏷️ ${tagStr}`,
        inline: false
      });
    });

    embed
      .setFooter({
        text: 'BigOof Recommender · Solve to advance your skill tier',
        ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {})
      })
      .setTimestamp();

    return interaction.editReply({ embeds: [embed] });
  }
};
