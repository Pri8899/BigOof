// commands/contests.js — Show upcoming contests across CF, AtCoder, Toph, and Custom
const { SlashCommandBuilder } = require('discord.js');
const { getUpcomingContests, getConfig } = require('../database/db');
const { buildContestListEmbed } = require('../utils/embeds');
const { buildContestRadarComponents } = require('../tasks/contestFetcher');
const { getPlatformEmojis } = require('../utils/emojis');
const { getCalendarEmoji, getCalendarEmojisForDates } = require('../utils/calendarEmoji');
const { getTimeZone } = require('../utils/time');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('contests')
    .setDescription('View upcoming competitive programming contests')
    .addStringOption(opt =>
      opt.setName('platform')
        .setDescription('Filter by platform (default: all)')
        .setRequired(false)
        .addChoices(
          { name: '🌐 All Platforms',   value: 'all' },
          { name: 'Codeforces',         value: 'codeforces' },
          { name: 'AtCoder',            value: 'atcoder' },
          { name: 'Toph',               value: 'toph' },
          { name: '🌟 Custom Contests', value: 'custom' }
        )
    ),

  async execute(interaction) {
    await interaction.deferReply();

    const platform = interaction.options.getString('platform') ?? 'all';
    const contests = getUpcomingContests(7 * 24 * 3600);
    const apiStatus = {
      cf: getConfig('cf_api_online') !== '0',
      ac: getConfig('ac_api_online') !== '0',
      toph: getConfig('toph_api_online') !== '0'
    };

    const TZ = getTimeZone();
    const now = new Date();
    const todayLabel = now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: TZ });

    const { getUiEmojis, getBotAvatarUrl } = require('../utils/uiEmojis');
    const [emojis, todayCal, dateEmojis, ui] = await Promise.all([
      getPlatformEmojis(interaction.guild, interaction.client),
      getCalendarEmoji(interaction.client, now, TZ),
      getCalendarEmojisForDates(interaction.client, contests.map(c => c.start_time).filter(Boolean), TZ),
      getUiEmojis(interaction.client)
    ]);

    const embed = buildContestListEmbed(contests, platform, apiStatus, emojis, {
      todayCal,
      dateEmojis,
      todayLabel,
      botAvatarUrl: getBotAvatarUrl(interaction.client),
      ui
    });
    const filteredForMenu = platform === 'all'
      ? contests
      : contests.filter(c => String(c.platform || '').toLowerCase().startsWith(platform.toLowerCase()));
    const components = buildContestRadarComponents(filteredForMenu);
    return interaction.editReply({ embeds: [embed], components });
  }
};
