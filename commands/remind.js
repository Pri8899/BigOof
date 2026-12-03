// commands/remind.js — Manage personal pre-contest DM alerts and platform auto-reminders
const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const {
  getUserContestSubscriptions,
  clearUserContestSubscriptions,
  getUserContestPrefs,
  setUserContestPrefs
} = require('../database/db');
const { successEmbed } = require('../utils/embeds');
const { getBotAvatarUrl } = require('../utils/uiEmojis');
const { getPlatformEmojis, resolvePlatformKey } = require('../utils/emojis');

const ALL_PLATFORMS = ['Codeforces', 'AtCoder', 'Toph', 'Custom'];

module.exports = {
  data: new SlashCommandBuilder()
    .setName('remind')
    .setDescription('Configure personal pre-contest DM alerts')
    .addSubcommand(sub =>
      sub.setName('list')
        .setDescription('View your upcoming contest DM alerts and auto-notify preferences')
    )
    .addSubcommand(sub =>
      sub.setName('auto')
        .setDescription('Auto-DM before all upcoming contests on chosen platforms')
        .addStringOption(opt =>
          opt.setName('platform')
            .setDescription('Platform scope to auto-notify')
            .setRequired(true)
            .addChoices(
              { name: '🌐 All Platforms', value: 'all' },
              { name: 'Codeforces Only', value: 'Codeforces' },
              { name: 'AtCoder Only', value: 'AtCoder' },
              { name: 'Toph Only', value: 'Toph' },
              { name: '🌟 Custom Contests Only', value: 'Custom' },
              { name: '🔕 Disable Auto-Alerts', value: 'off' }
            )
        )
        .addIntegerOption(opt =>
          opt.setName('minutes')
            .setDescription('How many minutes before contest start to DM you (default: 15)')
            .setRequired(false)
            .addChoices(
              { name: '5 minutes before', value: 5 },
              { name: '10 minutes before', value: 10 },
              { name: '15 minutes before (Default)', value: 15 },
              { name: '30 minutes before', value: 30 },
              { name: '60 minutes before', value: 60 }
            )
        )
    )
    .addSubcommand(sub =>
      sub.setName('clear')
        .setDescription('Cancel all your queued contest DM alerts and turn off auto-notify')
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const userId = interaction.user.id;
    const botAvatarUrl = getBotAvatarUrl(interaction.client);

    if (sub === 'list') {
      const prefs = getUserContestPrefs(userId);
      const subs = getUserContestSubscriptions(userId);
      const emojis = await getPlatformEmojis(interaction.guild, interaction.client);

      const autoText = prefs.dm_enabled && prefs.platforms.length > 0
        ? `🟢 **Enabled** · **${prefs.platforms.join(', ')}** (\`${prefs.lead_minutes}m\` before start)`
        : '⚪ **Disabled** *(use `/remind auto` or click **🔔 Remind Me** on Contest Radar)*';

      const subsText = subs.length > 0
        ? subs.slice(0, 12).map(c => {
            const pKey = resolvePlatformKey(c.platform);
            const badge = (pKey && emojis[pKey]) ? `${emojis[pKey]} ` : '';
            return `• ${badge}[**${c.name}**](${c.url}) (${c.platform}) · <t:${c.start_time}:R>${c.dm_sent ? ' ✅ *DM sent*' : ''}`;
          }).join('\n')
        : '_No individual contests pinned yet._';

      const embed = new EmbedBuilder()
        .setColor(0x00B8D4)
        .setAuthor({
          name: 'BigOof · Personal Contest Reminders',
          ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {})
        })
        .setTitle('🔔 Your Contest DM Alerts')
        .addFields(
          { name: '⚙️ Auto-Notify Preferences', value: autoText, inline: false },
          { name: `📌 Queued Contest Reminders (${subs.length})`, value: subsText, inline: false }
        )
        .setFooter({
          text: 'Tip: Pick any contest directly from the Contest Radar dropdown',
          ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {})
        })
        .setTimestamp();

      return interaction.reply({ embeds: [embed], flags: 64 });
    }

    if (sub === 'auto') {
      const choice = interaction.options.getString('platform');
      const prev = getUserContestPrefs(userId);
      const leadMinutes = interaction.options.getInteger('minutes') ?? prev.lead_minutes ?? 15;

      if (choice === 'off') {
        setUserContestPrefs(userId, { platforms: [], leadMinutes, dmEnabled: false });
        return interaction.reply({
          embeds: [successEmbed('Auto-Reminders Disabled', '🔕 Automatic contest DM alerts have been turned off.', { botAvatarUrl })],
          flags: 64
        });
      }

      const platforms = choice === 'all' ? [...ALL_PLATFORMS] : [choice];
      setUserContestPrefs(userId, { platforms, leadMinutes, dmEnabled: true });

      return interaction.reply({
        embeds: [successEmbed(
          'Auto-Reminders Updated!',
          `🔔 You will receive a private DM **${leadMinutes} minutes** before contests start on:\n> **${platforms.join(', ')}**\n\n*(Make sure server member DMs are open so BigOof can message you.)*`,
          { botAvatarUrl }
        )],
        flags: 64
      });
    }

    if (sub === 'clear') {
      clearUserContestSubscriptions(userId);
      setUserContestPrefs(userId, { platforms: [], leadMinutes: 15, dmEnabled: false });
      return interaction.reply({
        embeds: [successEmbed('Reminders Cleared', '🧹 Cleared all upcoming contest DM alerts and disabled auto-notify.', { botAvatarUrl })],
        flags: 64
      });
    }
  }
};
