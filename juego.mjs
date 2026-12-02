export const SIZE = 5;
export const CELLS = SIZE ** 2;
export const DECADES = [1990, 2000, 2010, 2020];
export const GENRES = ['Rock', 'Pop', 'Tropical', 'Urbano', 'Reggae y ska'];
export const normalize = input => String(input).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const decade = year => Math.floor(year / 10) * 10;
export const songKey = song => `${normalize(song.title)}|${normalize(song.artist)}`;
const artistAliases = new Map([
  ['tini stoessel', 'tini'], ['martina stoessel', 'tini'], ['rodrigo bueno', 'rodrigo'], ['el potro rodrigo', 'rodrigo'],
  ['la mosca tse tse', 'la mosca'], ['lgante', 'l gante'],
]);
export const artistKeys = artists => [...new Set(artists.map(artist => {
  const name = normalize(artist);
  return artistAliases.get(name) ?? name;
}).filter(Boolean))];

const positions = Array.from({ length: SIZE }, (_, i) => i);
export const LINES = [
  ...positions.map(row => ({ name: `Fila ${row + 1}`, cells: positions.map(i => row * SIZE + i) })),
  ...positions.map(col => ({ name: `Columna ${col + 1}`, cells: positions.map(i => i * SIZE + col) })),
  { name: 'Diagonal principal', cells: positions.map(i => i * (SIZE + 1)) },
  { name: 'Diagonal inversa', cells: positions.map(i => (i + 1) * (SIZE - 1)) },
];

export function shuffle(items, random = Math.random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function quota(rows, groups, key) {
  const caps = Object.fromEntries(groups.map(group => {
    const members = rows.filter(row => row[key] === group);
    return [group, new Set(members.map(row => row.artists[0])).size];
  }));
  const targets = Object.fromEntries(groups.map(group => [group, 0]));
  for (let i = 0; i < CELLS; i++) {
    const next = groups.filter(group => targets[group] < caps[group]).sort((a, b) => targets[a] - targets[b] || caps[b] - caps[a])[0];
    if (next === undefined) break;
    targets[next]++;
  }
  return targets;
}

export function balanceTargets(songs) {
  const rows = songs.map(song => ({ ...song, decade: decade(song.year), artists: artistKeys(song.artists) }));
  const genres = [...new Set(rows.map(row => row.genre))].sort();
  return { genre: quota(rows, genres, 'genre'), decade: quota(rows, DECADES, 'decade') };
}

function buildCards(songs, count, first, seen, random) {
  const rows = songs.map(song => ({ ...song, decade: decade(song.year), artists: artistKeys(song.artists) }));
  const targets = balanceTargets(songs);
  const cards = [];
  if (new Set(rows.map(row => row.artists[0])).size < CELLS) return cards;
  for (let attempt = 0; attempt < 350 + count * 35 && cards.length < count; attempt++) {
    const artists = new Set();
    const selected = [];
    const counts = { genre: {}, decade: {} };
    let remaining = rows.map(row => ({ row, jitter: random() }));
    const deficit = (row, field) => targets[field][row[field]] - (counts[field][row[field]] || 0);
    while (selected.length < CELLS) {
      let best, score = -Infinity;
      for (const candidate of remaining) {
        const { row, jitter } = candidate;
        const byGenre = deficit(row, 'genre'), byDecade = deficit(row, 'decade');
        if (byGenre < 0 || byDecade < 0) continue;
        const points = Math.min(3, byGenre) * 1.5 + Math.min(3, byDecade) * 1.7 + jitter * 4 - (row.artists.length - 1) * 0.5;
        if (points > score) { score = points; best = row; }
      }
      if (!best) break;
      selected.push(best.id);
      best.artists.forEach(artist => artists.add(artist));
      counts.genre[best.genre] = (counts.genre[best.genre] || 0) + 1;
      counts.decade[best.decade] = (counts.decade[best.decade] || 0) + 1;
      remaining = remaining.filter(({ row }) => !row.artists.some(artist => artists.has(artist)));
    }
    if (selected.length !== CELLS) continue;
    if (Object.entries(targets.genre).some(([key, target]) => (counts.genre[key] || 0) < target - 1)) continue;
    if (Object.entries(targets.decade).some(([key, target]) => (counts.decade[key] || 0) < target - 1)) continue;
    const signature = [...selected].sort().join('|');
    if (seen.has(signature)) continue;
    seen.add(signature);
    cards.push({ number: first + cards.length, cells: shuffle(selected, random) });
  }
  return cards;
}

function roundPools(songs, roundCount, separate, random) {
  if (!separate) return Array.from({ length: roundCount }, () => songs);
  const groups = new Map();
  for (const song of shuffle(songs, random)) {
    const key = `${decade(song.year)}|${song.genre}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(song);
  }
  const pools = Array.from({ length: roundCount }, () => []);
  let index = 0;
  for (const rows of groups.values()) {
    for (const song of rows) pools[index++ % roundCount].push(song);
  }
  return pools;
}

export function freshRound() {
  return { drawn: [], skipped: [], pending: null, winners: [] };
}

export function createGame(library, options, random = Math.random, id = globalThis.crypto.randomUUID()) {
  const { count, roundCount, separate, distinct } = options;
  if (!Number.isInteger(count) || count < (distinct ? 3 : 2) || count > 500) throw new Error(`Elegí entre ${distinct ? 3 : 2} y 500 cartones por partida.`);
  if (!Number.isInteger(roundCount) || roundCount < 1 || roundCount > 3) throw new Error('Elegí entre 1 y 3 partidas.');
  const songs = library.filter(song => song.enabled);
  if (!songs.every(validSong) || new Set(songs.map(songKey)).size !== songs.length || new Set(songs.map(song => song.id)).size !== songs.length) {
    throw new Error('Revisá las canciones duplicadas y los datos de la biblioteca.');
  }
  if (songs.length < CELLS * (separate ? roundCount : 1)) throw new Error('La biblioteca activa tiene menos de 25 canciones por bolsa.');
  const name = String(options.name ?? '').trim().slice(0, 70) || 'Bingo Musical';
  for (let attempt = 0; attempt < (separate ? 16 : 1); attempt++) {
    const pools = roundPools(songs, roundCount, separate, random);
    const seen = new Set();
    const plans = [];
    for (const [i, pool] of pools.entries()) {
      const cards = buildCards(pool, count, i * count + 1, seen, random);
      if (cards.length < count) break;
      plans.push({ pool: pool.map(song => song.id), cards, targets: balanceTargets(pool) });
    }
    if (plans.length === roundCount) {
      const frozenSongs = Object.fromEntries(songs.map(song => {
        const { id: songId, title, artist, artists, genre, year } = song;
        return [songId, { id: songId, title, artist, artists: [...artists], genre, year }];
      }));
      return { id, name, code: id.replaceAll('-', '').slice(0, 8).toUpperCase(), distinct, separate,
        songs: frozenSongs, plans, rounds: plans.map(freshRound), active: 0 };
    }
  }
  throw new Error('No alcanzan las combinaciones equilibradas sin repetir artistas. Agregá artistas de los géneros y décadas con menos canciones, reducí los cartones o usá una bolsa compartida.');
}

export function validSong(song) {
  return song && typeof song.id === 'string' && /^[\w-]{1,80}$/.test(song.id) && typeof song.title === 'string' && song.title.trim().length > 0 && song.title.length <= 120
    && typeof song.artist === 'string' && song.artist.trim().length > 0 && song.artist.length <= 140
    && Array.isArray(song.artists) && song.artists.length > 0 && song.artists.length <= 20
    && song.artists.every(artist => typeof artist === 'string' && artist.length <= 100 && normalize(artist))
    && artistKeys(song.artists).length === song.artists.length
    && GENRES.includes(song.genre) && Number.isInteger(song.year) && song.year >= 1990 && song.year <= 2026;
}

export function analyzeCard(card, drawn) {
  const turns = new Map(drawn.map((item, i) => [item.song, i + 1]));
  const completion = cells => Math.max(...cells.map(id => turns.get(id) ?? Infinity));
  const lines = LINES.map(line => ({ ...line, turn: completion(line.cells.map(i => card.cells[i])) }));
  const marked = card.cells.map(id => turns.has(id));
  return { lines, marked, line: Math.min(...lines.map(line => line.turn)), bingo: completion(card.cells) };
}

export function prizeStatus(game, index = game.active) {
  const round = game.rounds[index];
  const slot = round.winners.length;
  const kind = slot < 2 ? 'line' : 'bingo';
  const used = new Set(round.winners.map(winner => winner.card));
  const candidates = slot >= 3 ? [] : game.plans[index].cards.flatMap(card => {
    if ((kind === 'line' || game.distinct) && used.has(card.number)) return [];
    const turn = analyzeCard(card, round.drawn)[kind];
    return Number.isFinite(turn) ? [{ card: card.number, turn }] : [];
  });
  const earliest = Math.min(...candidates.map(candidate => candidate.turn));
  return { slot, kind, turn: earliest, eligible: candidates.filter(candidate => candidate.turn === earliest).map(candidate => candidate.card) };
}

export function claimPrize(game, card, player) {
  const status = prizeStatus(game);
  const winners = game.rounds[game.active].winners;
  const name = String(player).trim();
  const key = normalize(name);
  if (!key || name.length > 70) throw new Error('Ingresá el nombre de la persona que presenta el cartón.');
  if (!status.eligible.includes(card)) throw new Error('El cartón no corresponde al próximo premio según las canciones reproducidas.');
  if ((status.kind === 'line' || game.distinct) && winners.some(winner => normalize(winner.player) === key)) {
    throw new Error('Esta persona ya ganó un premio de esta partida.');
  }
  const winner = { card, player: name, kind: status.kind, turn: status.turn, registeredAt: game.rounds[game.active].drawn.length, prize: null };
  winners.push(winner);
  return winner;
}

export function drawNext(game, random = Math.random) {
  const round = game.rounds[game.active];
  if (round.winners.length >= 3) return null;
  if (round.pending) return round.pending;
  const seen = new Set([...round.drawn.map(item => item.song), ...round.skipped]);
  const available = game.plans[game.active].pool.filter(id => !seen.has(id));
  round.pending = available[Math.floor(random() * available.length)] ?? null;
  return round.pending;
}

export function recordDraw(round, song, source, time = new Date().toISOString()) {
  if (round.pending !== song || round.drawn.some(item => item.song === song)) return false;
  round.drawn.push({ song, source, time });
  round.pending = null;
  return true;
}

export function redoSkipped(round) { round.skipped = []; }

export function undoDraw(round) {
  round.pending = null;
  const removed = round.drawn.pop();
  round.winners = round.winners.filter(winner => winner.registeredAt <= round.drawn.length);
  return removed;
}

export function simulate(game, trials = 150, random = Math.random) {
  const plan = game.plans[game.active];
  const totals = [0, 0, 0];
  for (let i = 0; i < trials; i++) {
    const drawn = shuffle(plan.pool, random).map(song => ({ song }));
    const outcomes = plan.cards.map(card => analyzeCard(card, drawn)).sort((a, b) => a.line - b.line);
    totals[0] += outcomes[0].line;
    totals[1] += outcomes[1].line;
    const bingo = Math.min(...outcomes.slice(game.distinct ? 2 : 0).map(outcome => outcome.bingo));
    totals[2] += Math.max(outcomes[1].line, bingo);
  }
  return totals.map(total => total / trials);
}
