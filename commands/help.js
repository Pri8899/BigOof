// commands/help.js — Universal interactive command guide matching actual command signatures
const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ComponentType } = require('discord.js');

const CATEGORIES = {
  general: {
    label: 'Overview',
    emoji: '🧭',
    title: '🏆 BigOof — Command & Feature Directory',
    description: [
      'Welcome to **BigOof**, the autonomous competitive programming companion for Discord.',
      '*Because every O(n²) solution ends in a Big Oof 💀*',
      '',
      '**Quick Start:**',
      '1. Link your platform accounts with `/link`',
      '2. View your stats with `/profile`, `/solved`, and `/skills` *(includes Practice Weakest Topic coach)*',
      '3. Set pre-contest DM alerts with `/remind` or the Contest Radar dropdown',
      '4. Compete in duels (`/vs`), simulated rounds (`/vc start`), and check standings on `/arena`',
      '5. Collaborate on the **Study To-Do Board** (`Add / Edit / Tick / Remove`) and deploy feeds with `/set-channel`',
      '',
      'Use the dropdown below to explore commands by category.'
    ].join('\n')
  },
  accounts: {
    label: 'Accounts & Profile',
    emoji: '👤',
    title: '👤 Account & Profile Commands',
    fields: [
      { name: '`/link <platform> <handle>`', value: 'Link your Codeforces, AtCoder, Toph, or GitHub account.' },
      { name: '`/unlink <platform>`', value: 'Remove a linked account from your Discord profile.' },
      { name: '`/profile [member]`', value: 'View your profile card with ratings, solves, rank badges, and streaks.' },
      { name: '`/compare [user1] [user2] [handle1] [handle2]`', value: 'Head-to-head clash comparing ratings, solves, overlap, and duel history.' },
      { name: '`/solved [member]`', value: 'Detailed Codeforces division breakdown (Div 1 through Div 4).' },
      { name: '`/graph <platform> [member]`', value: 'Generate a rating history progression line chart.' },
      { name: '`/skills [member]`', value: 'RPG-style skill sheet with a **Practice Weakest Topic** trainer button.' }
    ]
  },
  contests: {
    label: 'Contests & Problems',
    emoji: '🏆',
    title: '🏆 Contests & Problem Solving',
    fields: [
      { name: '`/contests [platform]`', value: 'View upcoming contests across Codeforces, AtCoder, Toph, and custom server events.' },
      { name: '`/remind <list|auto|clear>`', value: 'Configure personal pre-contest DM alerts (or toggle from Contest Radar / reminders).' },
      { name: '`/wrapup [contest] [broadcast]`', value: 'View finished Codeforces contest standings, rating delta, and upsolve roadblock.' },
      { name: '`/leaderboard`', value: 'Display the server ranking leaderboard filtered to current members.' },
      { name: '`/suggest [platform] [tag] [rating] [div] [problems]`', value: 'Smart Codeforces or AtCoder problem recommender tailored to your rating.' },
      { name: '`/whosolved <link>`', value: 'Find everyone in this server who has solved a Codeforces problem.' },
      { name: '`/ask-help <problem> [image1..image5]`', value: 'Request community hints with optional code/screenshot attachments.' },
      { name: '`/announce [channel] [mode] [ping] [file1..file3]`', value: 'Post a clean Formal Card or Paste Whole Thing (with optional link button & image/PDF/file attachments) to `#announcements` / `#useful-links` (Admins: any channel).' }
    ]
  },
  competitions: {
    label: 'Duels & Contests',
    emoji: '⚔️',
    title: '⚔️ Duels & Virtual Contests',
    fields: [
      { name: '`/vs <rating> [mode] [tag] [duration] [problems] [division]`', value: 'Start a 3x3 Battle Grid (1st AC: 100%, later: 1/3) or Classic Race.' },
      { name: '`/arena`', value: 'View club-wide `/vs` duel records, 1st-AC First Blood counts, and `/vc` podium standings.' },
      { name: '`/vc start <difficulty> [duration] [problems] [tag] [division] [type] [teams]`', value: 'Start an individual or team Virtual Contest round.' },
      { name: '`/vc status`', value: 'Check remaining time, problem set, and participants of the active VC.' },
      { name: '`/vc end`', value: 'Conclude the active Virtual Contest early and tally final scores.' },
      { name: '`/build-teams`', value: 'Auto-generate balanced 3-person ICPC teams based on CF ratings & tags.' }
    ]
  },
  github: {
    label: 'GitHub Integration',
    emoji: '🐙',
    title: '🐙 GitHub Integration Suite',
    fields: [
      { name: '`/github profile [user]`', value: 'View a GitHub developer card with repositories and followers.' },
      { name: '`/github sync`', value: 'Instantly scan and post unannounced GitHub activities to your GitHub channel.' },
      { name: '`/link` & `/unlink`', value: 'Connect or disconnect your GitHub username under `platform:GitHub`.' }
    ]
  },
  admin: {
    label: 'Server Administration',
    emoji: '⚙️',
    title: '⚙️ Server Administration Commands (Admin Only)',
    fields: [
      { name: '`/set-channel <feature> <channel>`', value: 'Route contest radar, dashboard, feeds, daily challenges, study to-do, and alerts.' },
      { name: '`/view-channels`', value: 'Inspect all currently configured channels for this server.' },
      { name: '`/setup-roles`', value: 'Create and assign `CP`, CF Rank tiers, and Streak roles (`7d` to `2+ yr`).' },
      { name: '`/custom-contest <add|edit|delete|list>`', value: 'Schedule, edit, list, or delete custom server contests.' },
      { name: '`/force-unlink <member> [platform]`', value: 'Admin command to unlink or purge accounts for a member.' },
      { name: '`/set-bot <avatar|username|status>`', value: 'Update bot avatar, username, or live Discord status (Bot Owner only).' },
      { name: '`/backupdb` / `/restoredb`', value: 'Manage SQLite database backups & restores (Bot Owner only).' }
    ]
  }
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('Explore all BigOof commands and features'),

  async execute(interaction) {
    const buildCategoryEmbed = (catKey) => {
      const cat = CATEGORIES[catKey] || CATEGORIES.general;
      const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle(cat.title)
        .setThumbnail(interaction.client.user.displayAvatarURL({ dynamic: true }))
        .setFooter({ text: 'BigOof · The Competitive Programming Discord Companion', iconURL: interaction.client.user.displayAvatarURL({ dynamic: true }) })
        .setTimestamp();

      if (cat.description) embed.setDescription(cat.description);
      if (cat.fields) embed.addFields(cat.fields);
      return embed;
    };

    const selectMenu = new StringSelectMenuBuilder()
      .setCustomId('help_category_select')
      .setPlaceholder('Select a category to view commands...')
      .addOptions(
        Object.entries(CATEGORIES).map(([key, data]) => ({
          label: data.label,
          value: key,
          emoji: data.emoji,
          description: `View ${data.label.toLowerCase()} commands`
        }))
      );

    const row = new ActionRowBuilder().addComponents(selectMenu);
    const reply = await interaction.reply({
      embeds: [buildCategoryEmbed('general')],
      components: [row]
    });

    const collector = reply.createMessageComponentCollector({
      componentType: ComponentType.StringSelect,
      time: 120000
    });

    collector.on('collect', async i => {
      if (i.user.id !== interaction.user.id) {
        return i.reply({ content: 'Only the command invoker can change categories.', flags: 64 });
      }
      await i.update({ embeds: [buildCategoryEmbed(i.values[0])], components: [row] });
    });

    collector.on('end', () => {
      interaction.editReply({ components: [] }).catch(() => {});
    });
  }
};
