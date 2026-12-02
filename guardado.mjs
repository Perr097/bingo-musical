import { analyzeCard, artistKeys, balanceTargets, decade, freshRound, normalize, prizeStatus, songKey, validSong } from './juego.mjs';
import { currentMedia } from './youtube.mjs';
import { printDesign } from './cartones.mjs';

export const STORAGE = 'bingo-musical-v1';
export const BACKUP = `${STORAGE}-anterior`;
export const TV = `${STORAGE}-tv`;
const fail = () => { throw new Error('El respaldo tiene un formato inválido o datos que no corresponden a los cartones.'); };
const range = (number, min, max) => Number.isInteger(number) && number >= min && number <= max;
const text = (value, max) => typeof value === 'string' && value.length <= max && value.trim().length > 0;
const unique = values => new Set(values).size === values.length;

export const sanitizeLibrary = library => library.map(song => ({
  id: song.id, title: song.title, artist: song.artist, artists: song.artists, year: song.year, genre: song.genre, enabled: song.enabled,
  start: song.start, duration: song.duration, media: currentMedia(song.media),
}));

function validateGame(game, rehearsal) {
  if (game === null) return;
  if (!game || !text(game.id, 80) || !/^[A-F0-9]{8}$/.test(game.code) || !text(game.name, 70)
      || typeof game.distinct !== 'boolean' || typeof game.separate !== 'boolean' || !game.songs || !Array.isArray(game.plans)
      || !range(game.plans.length, 1, 3) || !Array.isArray(game.rounds) || game.plans.length !== game.rounds.length
      || !range(game.active, 0, game.rounds.length - 1)) fail();
  const songs = Object.entries(game.songs);
  if (!range(songs.length, 25, 1000) || !songs.every(([id, song]) => validSong(song) && song.id === id) || !unique(songs.map(([, s]) => songKey(s)))) fail();
  const poolSongs = new Set();
  const signatures = new Set();
  const assigned = { line: new Set(), bingo: new Set() };
  let number = 0;
  game.plans.forEach((plan, index) => {
    const round = game.rounds[index];
    if (!plan || !Array.isArray(plan.pool) || plan.pool.length < 25 || !unique(plan.pool) || !plan.pool.every(id => Object.hasOwn(game.songs, id))
        || (!game.separate && plan.pool.length !== songs.length) || !Array.isArray(plan.cards) || !range(plan.cards.length, game.distinct ? 3 : 2, 500)
        || plan.cards.length !== game.plans[0].cards.length || !round || !Array.isArray(round.drawn) || !Array.isArray(round.skipped)
        || !Array.isArray(round.winners) || round.winners.length > 3) fail();
    const pool = new Set(plan.pool);
    const targets = balanceTargets(plan.pool.map(id => game.songs[id]));
    if (game.separate && plan.pool.some(id => poolSongs.has(id))) fail();
    plan.pool.forEach(id => poolSongs.add(id));
    for (const card of plan.cards) {
      if (card?.number !== ++number || !Array.isArray(card.cells) || card.cells.length !== 25 || !unique(card.cells) || !card.cells.every(id => pool.has(id))) fail();
      if (!unique(card.cells.flatMap(id => artistKeys(game.songs[id].artists)))) fail();
      const signature = [...card.cells].sort().join('|');
      if (signatures.has(signature)) fail();
      signatures.add(signature);
      const cardSongs = card.cells.map(id => game.songs[id]);
      for (const [group, count] of Object.entries(targets.genre)) {
        if (Math.abs(cardSongs.filter(song => song.genre === group).length - count) > 1) fail();
      }
      for (const [group, count] of Object.entries(targets.decade)) {
        if (Math.abs(cardSongs.filter(song => decade(song.year) === +group).length - count) > 1) fail();
      }
    }
    const eligibleSources = rehearsal ? ['youtube', 'externo', 'ensayo'] : ['youtube', 'externo'];
    if (round.drawn.length > pool.size || !round.drawn.every(item => item && pool.has(item.song) && eligibleSources.includes(item.source) && text(item.time, 40) && Number.isFinite(Date.parse(item.time)))) fail();
    const sequence = [...round.drawn.map(item => item.song), ...round.skipped, ...(round.pending === null ? [] : [round.pending])];
    if (!unique(sequence) || !sequence.every(id => pool.has(id))) fail();
    let prior = 0;
    const used = new Set();
    const players = new Set();
    round.winners.forEach((winner, slot) => {
      const kind = slot < 2 ? 'line' : 'bingo';
      const card = plan.cards.find(item => item.number === winner?.card);
      if (!winner || winner.kind !== kind || !card || !text(winner.player, 70) || !normalize(winner.player)
          || !range(winner.registeredAt, Math.max(1, prior), round.drawn.length) || !range(winner.turn, 1, winner.registeredAt)
          || ((kind === 'line' || game.distinct) && (used.has(winner.card) || players.has(normalize(winner.player))))
          || (winner.prize !== null && (!range(winner.prize, 1, game.plans.length * (kind === 'line' ? 2 : 1)) || assigned[kind].has(winner.prize)))) fail();
      const drawn = round.drawn.slice(0, winner.registeredAt);
      if (analyzeCard(card, drawn)[kind] !== winner.turn) fail();
      const rounds = game.rounds.map((item, i) => i === index ? { ...item, drawn, winners: item.winners.slice(0, slot) } : item);
      if (!prizeStatus({ ...game, rounds }, index).eligible.includes(winner.card)) fail();
      prior = winner.registeredAt;
      used.add(winner.card);
      players.add(normalize(winner.player));
      if (winner.prize !== null) assigned[kind].add(winner.prize);
    });
    if (round.winners.length === 3 && round.pending !== null) fail();
  });
  if (poolSongs.size !== songs.length) fail();
}

export function decode(raw) {
  if (typeof raw !== 'string' || raw.length > 3_000_000) fail();
  let data;
  try { data = JSON.parse(raw); } catch { fail(); }
  if (data?.version !== 1 || !range(data.revision, 0, Number.MAX_SAFE_INTEGER) || !range(data.duration, 1, 600)
      || !['live', 'rehearsal'].includes(data.mode) || !Array.isArray(data.library) || data.library.length > 1000
      || !data.library.every(song => validSong(song) && typeof song.enabled === 'boolean' && range(song.start, 0, 1800)
        && (song.duration === null || range(song.duration, 1, 600)))
      || !unique(data.library.map(song => song.id)) || !unique(data.library.map(songKey))) fail();
  validateGame(data.live, false);
  validateGame(data.rehearsal, true);
  if (data.mode === 'rehearsal' && !data.rehearsal) fail();
  const design = typeof data.printDesign?.useBirthdayPhoto === 'boolean' ? data.printDesign : undefined;
  return { version: 1, revision: data.revision, duration: data.duration, mode: data.mode, library: sanitizeLibrary(data.library),
    printDesign: printDesign(design), live: data.live, rehearsal: data.rehearsal };
}

export function initialStore(library) {
  return { version: 1, revision: 0, duration: 45, mode: 'live', library: sanitizeLibrary(library), printDesign: printDesign(), live: null, rehearsal: null };
}

export function loadStore(storage, library) {
  let raw = null;
  try {
    raw = storage.getItem(STORAGE);
    if (raw !== null) {
      try { return { state: decode(raw), raw, message: '' }; }
      catch {
        const previous = storage.getItem(BACKUP);
        const state = decode(previous);
        return { state, raw, recovery: previous, message: 'Se recuperó la copia automática anterior.' };
      }
    }
    return { state: initialStore(library), raw: null, message: '' };
  } catch {
    return { state: initialStore(library), raw, unavailable: true, message: 'No se pudo leer el guardado local. Buscá tu respaldo JSON antes de jugar.' };
  }
}

export function writeStore(storage, state, expected, recovery) {
  const current = storage.getItem(STORAGE);
  if (current !== expected) throw new Error('Otra ventana actualizó el juego. Recargá este panel para recuperar el estado actual.');
  const next = JSON.stringify(state);
  const previous = recovery ?? current;
  if (previous !== null) storage.setItem(BACKUP, previous);
  storage.setItem(STORAGE, next);
  return next;
}

export function rehearsalFrom(game) {
  return { ...structuredClone(game), id: globalThis.crypto.randomUUID(), active: 0, rounds: game.plans.map(freshRound) };
}
