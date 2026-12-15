export const playerKey = p => p.profileId || p.id;
export const selectedPlayers = f => Array.isArray(f.players) && f.players.length ? f.players : f.player ? [f.player] : [];
export const matchesPlayer = (p, f = {}) => !selectedPlayers(f).length || selectedPlayers(f).some(id => [p.profileId, p.id, p.name].includes(id));
export const beijingDay = n => new Date(n+8*3600000).toISOString().slice(0,10);
export function summarizePlayers(hands, roster = [], filter = {}) {
  const rows = new Map();
  const ensure = p => {
    const id = playerKey(p);
    if (!rows.has(id)) rows.set(id, { id, name:p.name, avatar:p.avatar, hands:0, wins:0, trips:0, straightFlush:0, flush:0, breakerWins:0, net:0, durationMs:0, maxWinStreak:0, maxLoseStreak:0, winStreak:0, loseStreak:0, sessions:new Set() });
    return rows.get(id);
  };
  for (const p of roster) if (matchesPlayer(p,filter)) Object.assign(ensure(p), { name:p.name, avatar:p.avatar, balance:p.balance, present:p.present });
  for (const h of [...hands].sort((a,b)=>a.startedAt-b.startedAt || a.hand-b.hand)) for (const p of h.players) {
    if (!matchesPlayer(p, filter)) continue;
    const row=ensure(p);row.hands++;row.wins+=p.won?1:0;row.sessions.add(h.roomId);
    row.winStreak=p.won?row.winStreak+1:0;row.loseStreak=p.won?0:row.loseStreak+1;
    row.maxWinStreak=Math.max(row.maxWinStreak,row.winStreak);row.maxLoseStreak=Math.max(row.maxLoseStreak,row.loseStreak);
    row.trips+=p.cardType==='豹子'?1:0;row.straightFlush+=p.cardType==='顺金'?1:0;row.flush+=p.cardType==='金花'?1:0;
    row.breakerWins+=p.cardType==='单牌 · 235'&&p.won?1:0;
    row.net+=(p.endBalance??p.startBalance)-p.startBalance-((p.transferEnd||0)-(p.transferStart||0));
    row.durationMs+=Math.max(0,Math.min(p.endedAt||h.endedAt,h.endedAt)-h.startedAt);
  }
  return [...rows.values()].map(r=>({...r,sessions:r.sessions.size,winRate:r.hands?r.wins/r.hands:0}));
}
