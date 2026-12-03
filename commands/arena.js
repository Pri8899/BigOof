// commands/arena.js — Server-wide /vs Battle Grid, Classic Duel, & /vc Standings
const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getGuildArenaStats } = require('../database/db');
const { chunkLines } = require('../utils/envHelper');
const { getBotAvatarUrl } = require('../utils/uiEmojis');

module.exports = {
  guildOnly: true,
  data: new SlashCommandBuilder()
    .setName('arena')
    .setDescription('View server-wide /vs duel & Battle Grid and /vc Virtual Contest standings'),

  async execute(interaction) {
    await interaction.deferReply();

    const { rankings, recentMatches, totalDuels, totalVCs } = getGuildArenaStats(interaction.guild.id);
    const botAvatarUrl = getBotAvatarUrl(interaction.client);

    const embed = new EmbedBuilder()
      .setColor(0x7C4DFF)
      .setAuthor({
        name: `${interaction.guild.name} · Competitive Arena`,
        ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {})
      })
      .setTitle('⚔️ Club Arena Standings & Match History')
      .setDescription(`> ⚔️ **Completed Duels:** \`${totalDuels}\` · ⏱️ **Virtual Contests:** \`${totalVCs}\``)
      .setFooter({
        text: 'BigOof Arena · Start matches with /vs or /vc start',
        ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {})
      })
      .setTimestamp();

    if (rankings.length === 0) {
      embed.addFields({
        name: 'No Arena History Yet',
        value: '> Start a **3x3 Battle Grid** with `/vs` or a **Virtual Contest** with `/vc start` to claim the top spot!'
      });
      return interaction.editReply({ embeds: [embed] });
    }

    const medals = ['🥇', '🥈', '🥉'];
    const lines = rankings.slice(0, 12).map((p, idx) => {
      const medal = medals[idx] ?? `\`#${(idx + 1).toString().padStart(2, '0')}\``;
      const record = p.duels > 0
        ? `**${p.wins}W-${p.losses}L${p.ties > 0 ? `-${p.ties}T` : ''}**`
        : '`0 Duels`';
      const fbPart = p.firstBloods > 0 ? ` · ⚡ \`${p.firstBloods} 1st-AC\`` : '';
      const ptsPart = p.totalPoints > 0 ? ` · ⭐ \`${p.totalPoints} pts\`` : '';
      const vcPart = p.vcPodiums > 0 ? ` · 🏆 \`${p.vcPodiums} VC win${p.vcPodiums > 1 ? 's' : ''}\`` : '';
      return `${medal} <@${p.discord_id}> (\`${p.cf_handle}\`) · ${record}${fbPart}${ptsPart}${vcPart}`;
    });

    chunkLines(lines, 1000).forEach((chunk, idx) => {
      embed.addFields({
        name: idx === 0 ? '🏅 Top Arena Contenders' : '🏅 Arena Contenders (cont.)',
        value: chunk,
        inline: false
      });
    });

    if (recentMatches.length > 0) {
      const recentLines = recentMatches.map(m => {
        const modeLabel = m.mode === 'classic' ? 'Race' : '3x3 Grid';
        const winText = m.winners.length > 0
          ? m.winners.map(w => `<@${w.discord_id}> (\`${w.score} pts\`)`).join(' & ')
          : '*No solves*';
        const timePart = m.ends_at ? ` · <t:${m.ends_at}:R>` : '';
        return `• \`${m.id}\` **${modeLabel}** (\`★${m.rating}\`) — 👑 ${winText}${timePart}`;
      });
      embed.addFields({
        name: '🕒 Recent /vs Battles',
        value: recentLines.join('\n').slice(0, 1024),
        inline: false
      });
    }

    return interaction.editReply({ embeds: [embed] });
  }
};
