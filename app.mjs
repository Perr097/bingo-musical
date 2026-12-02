import { catalog } from './biblioteca.mjs';
import { BIRTHDAY_PHOTO_URL, esc, MAX_PORTRAIT_LENGTH, pad, PORTRAIT_POSITIONS, PORTRAIT_PREFIX, PRINT_THEMES, renderSheets } from './cartones.mjs';
import { analyzeCard, claimPrize, createGame, drawNext, freshRound, GENRES, normalize, prizeStatus, recordDraw, redoSkipped, simulate, songKey, undoDraw, validSong } from './juego.mjs';
import { decode, loadStore, rehearsalFrom, sanitizeLibrary, STORAGE, TV, writeStore } from './guardado.mjs';
import { currentMedia, findVideos, FragmentPlayer, videoId, videoUrl } from './youtube.mjs';
import { openWheel } from './ruleta.mjs';

const $ = selector => document.querySelector(selector);
const titles = ['Primera línea', 'Segunda línea', 'Bingo completo'];
const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
const sourceLabels = { youtube: 'YouTube', externo: 'Reproducción externa', ensayo: 'Simulada' };
const keyStorage = 'bingo-musical-youtube-key';
const getKey = () => { try { return sessionStorage.getItem(keyStorage) || ''; } catch { return ''; } };
const nowTime = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit' });
const initial = loadStore(window.localStorage, catalog);
let state = initial.state, saved = initial.raw, recovery = initial.recovery;
let view = 'control', checkedCard = 0, firstPrint = 1, lastPrint = Infinity, filter = '', editId = null;
let tvReveal = false, tvEvent = '', clip = null, mediaState = 'idle', externalOpened = false, simulation = '';
let autoplayUnlocked = false;
let lookup = null, lookupToken = 0, libraryTask = false, wheelOpen = false, hostWakeLock = null;
let staleTab = false;
let portraitRequest = 0;
let portraitPreview = { data: null, url: '' };
const attempted = new Set();

const game = () => state[state.mode];
const round = () => game()?.rounds[game().active];
const plan = () => game()?.plans[game().active];
const hotSong = () => round()?.pending ?? round()?.drawn.at(-1)?.song;
const findSong = id => state.library.find(song => song.id === id);
const hasMedia = song => Boolean(currentMedia(song?.media));
const songLabel = song => `${song?.title ?? ''} · ${song?.artist ?? ''}`;
const pendingClip = () => Boolean(clip && round()?.pending === clip.song && clip.game === game()?.id && clip.round === game()?.active);
const option = (text, value, selected) => `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(text)}</option>`;
const btn = (label, action, css = 'outline', extra = '') => `<button type="button" class="btn ${css}" data-action="${action}" ${extra}>${label}</button>`;
const formBtn = (label, css = 'primary') => `<button class="btn ${css}" type="submit">${label}</button>`;
const noGame = () => `<div class="panel"><p>Generá una partida para preparar los cartones y el sorteo.</p>${btn('Preparar partida', 'setup', 'primary')}</div>`;

function notice(message = '', error = false) {
  const element = $('#notice');
  element.textContent = message;
  element.dataset.error = String(error);
  element.hidden = !message;
}

function showSave(message, error = false) {
  $('#save-status').textContent = message;
  $('#save-status').dataset.error = String(error);
}

function commit(mutate) {
  const next = structuredClone(state);
  mutate(next);
  next.library = sanitizeLibrary(next.library);
  next.revision = state.revision + 1;
  try { saved = writeStore(localStorage, next, saved, recovery); }
  catch (error) { showSave('Error de guardado', true); throw error; }
  recovery = undefined;
  state = next;
  showSave('Guardado local');
  broadcast();
}

function broadcast() {
  if (staleTab) return;
  const active = game(), r = round(), audioSong = clip?.game === active?.id && clip?.round === active?.active ? clip?.song : null;
  const song = active?.songs[tvReveal ? audioSong ?? hotSong() : ''];
  const message = active ? {
    name: active.name, round: active.active + 1, turn: r.drawn.length, rehearsal: state.mode === 'rehearsal', title: song?.title, artist: song?.artist,
    status: mediaState === 'playing' ? 'Escuchá el fragmento' : r.pending ? 'Próxima canción' : r.drawn.length ? 'Esperando al animador' : 'Prepará tu cartón',
    prizes: r.winners.map(winner => ({ card: pad(winner.card), prize: winner.prize })), event: tvEvent,
  } : null;
  try { localStorage.setItem(TV, JSON.stringify(message)); } catch { /* El panel ya informa si el guardado falla. */ }
}

function reportMedia(phase, message, loaded) {
  if (clip !== loaded) return;
  mediaState = phase;
  $('#music-status').textContent = message;
  $('#music-status').dataset.state = phase;
  $('#retry-player').hidden = phase !== 'error';
  $('#unlock-autoplay').hidden = !['blocked', 'ready'].includes(phase) || autoplayUnlocked;
  $('#external').hidden = !pendingClip() || !externalOpened;
  for (const name of ['play', 'pause', 'repeat', 'advance']) {
    $(`[data-action=${name}]`).disabled = ['loading', 'error', 'idle', 'missing'].includes(phase) || (name === 'advance' && !['playing', 'paused'].includes(phase));
  }
  if (phase === 'playing' && pendingClip()) {
    try { record('youtube'); }
    catch (error) { player.pause(); notice(error.message, true); }
  } else broadcast();
}

const player = new FragmentPlayer($('#embed'), reportMedia);

function clearClip() {
  player.clear();
  clip = null;
  externalOpened = false;
  mediaState = 'idle';
  tvReveal = false;
  updateMusic();
}

function updateMusic() {
  $('#music').hidden = !(view === 'control' && clip && !wheelOpen);
}

function prepareSong(id, dedicated = false) {
  const song = findSong(id);
  const media = currentMedia(song?.media);
  player.clear();
  externalOpened = false;
  clip = { id: media?.id, song: id, game: dedicated ? null : game()?.id, round: game()?.active,
    start: 10, duration: song?.duration ?? state.duration };
  const prepared = clip;
  const link = $('#music-source');
  link.hidden = !media;
  link.href = media ? `${videoUrl(media.id)}&t=${clip.start}s` : '#';
  updateMusic();
  if (!media) {
    reportMedia('missing', 'Esta canción necesita un enlace. Buscala o pegá un enlace válido en la biblioteca.', prepared);
    return;
  }
  player.prepare(prepared).catch(error => reportMedia('error', error.message, prepared));
}

function record(source) {
  const id = round()?.pending;
  if (!id) return;
  commit(next => recordDraw(next[next.mode].rounds[game().active], id, source));
  $('#external').hidden = true;
  render();
}

function setView(name) {
  if (name !== 'control') player.pause();
  view = name;
  notice();
  render();
  window.scrollTo(0, 0);
}

function control() {
  const g = game(), r = round(), p = plan();
  if (!g) return `<section class="hero"><h1>Tu noche de <span class="accent">Bingo Musical</span></h1><p>Prepará la partida, imprimí los cartones y dirigí el juego desde acá.</p></section>${noGame()}`;
  const id = hotSong(), song = (clip?.game === null && findSong(clip.song)) || g.songs[id];
  const current = prizeStatus(g);
  const countLeft = p.pool.length - r.drawn.length - r.skipped.length - Number(Boolean(r.pending));
  const label = clip?.game === null ? 'Prueba de la biblioteca' : r.pending ? 'Canción pendiente' : r.drawn.length ? 'Última canción sorteada' : '';
  return `<section class="hero"><div class="panel-head"><h1>${esc(g.name)}</h1><span class="mode-tag">${state.mode === 'live' ? 'Partida real' : 'Ensayo'}</span></div></section>
  <div class="tools rounds" aria-label="Elegir partida">${g.rounds.map((item, i) => btn(`Partida ${i + 1} · ${item.winners.length === 3 ? 'terminada' : `${item.drawn.length} canciones`}`, 'round', 'outline pill', `data-round="${i}" aria-pressed="${g.active === i}"`)).join('')}</div>
  <div class="columns play-columns">
    <section class="panel song-panel" aria-labelledby="now-title">
      <p class="counter">${r.drawn.length} reproducidas · ${countLeft} por sortear${r.skipped.length ? ` · ${r.skipped.length} omitidas` : ''}</p>
      <p class="status-line">${label}</p>
      <h2 class="song-name" id="now-title">${esc(song?.title || 'Listos para jugar')}</h2>
      ${song ? `<p class="song-artist">${esc(song.artist)}</p>` : '<p class="song-artist">Repartí un cartón por persona.</p>'}
      <div class="tools">${btn(r.pending ? 'Preparar canción pendiente' : 'Continuar · siguiente canción', 'draw', 'primary', r.winners.length === 3 || (!r.pending && countLeft <= 0) ? 'disabled' : '')}
        ${r.pending ? btn('Omitir pendiente', 'skip') : ''}
        ${state.mode === 'rehearsal' && r.winners.length < 3 && (r.pending || countLeft > 0) ? btn('Simular reproducción', 'simulate-draw') : ''}
        ${r.pending && !hasMedia(findSong(r.pending)) ? btn('Buscar enlace', 'edit-pending') : ''}
        ${id && !r.pending ? btn(tvReveal ? 'Ocultar canción en TV' : 'Mostrar canción en TV', 'reveal') : ''}
      </div>
      ${r.skipped.length || r.drawn.length ? `<details class="draw-extra"><summary>Opciones del sorteo</summary><div class="tools">${r.skipped.length ? btn('Reincorporar omitidas', 'return-skipped') : ''}${r.drawn.length ? btn('Deshacer última canción', 'undo') : ''}</div></details>` : ''}
    </section>
    <section class="panel" aria-labelledby="prizes-title"><h2 id="prizes-title">Premios de la partida</h2>
    <ul class="winners">${titles.map((title, i) => {
      const w = r.winners[i];
      return `<li><span><strong>${title}</strong>${w ? `${esc(w.player)} · Cartón ${pad(w.card)}` : 'Pendiente'}</span>${w ? `<div class="tools">${w.prize ? `<span class="chip">Premio ${w.prize}</span>` : btn('Ruleta', 'wheel', 'outline', `data-slot="${i}"`)}${btn('Quitar', 'remove-winner', 'outline', `data-slot="${i}" aria-label="Quitar ${title.toLowerCase()}"`)}</div>` : ''}</li>`;
    }).join('')}</ul>
    ${current.eligible.length ? `<p class="status-line">${current.eligible.length > 1 ? 'Empate' : 'Cartón elegible'} · canción ${current.turn}</p><div class="tools">${current.eligible.map(number => btn(pad(number), 'validate-id', 'outline', `data-card="${number}" aria-label="Validar cartón ${pad(number)}"`)).join('')}</div>` : ''}
    ${btn('Validar cartón', 'validate', 'outline action-margin')}
    </section>
  </div>
  <section id="history" class="panel" aria-labelledby="history-title"><div class="panel-head"><h2 id="history-title">Historial</h2><span class="dim">${r.drawn.length} canciones</span></div>
    ${r.drawn.length ? `<ol class="history" reversed>${r.drawn.slice().reverse().map((item, i) => {
      const entry = g.songs[item.song];
      return `<li><span><b>${r.drawn.length - i}. ${esc(entry.title)}</b><small>${esc(entry.artist)} · ${sourceLabels[item.source]} · ${nowTime.format(new Date(item.time))}</small></span>${btn('Preparar repetición', 'history', 'outline', `data-song="${esc(item.song)}" ${r.pending ? 'disabled' : ''}`)}</li>`;
    }).join('')}</ol>` : '<p class="dim">Todavía no se reprodujeron canciones.</p>'}
  </section>`;
}

function validation() {
  if (!game()) return `<section class="hero"><h1>Validar cartón</h1></section>${noGame()}`;
  const g = game(), p = plan(), r = round(), result = prizeStatus(g);
  const card = p.cards.find(candidate => candidate.number === checkedCard);
  const belongs = g.plans.findIndex(candidate => candidate.cards.some(item => item.number === checkedCard));
  const data = card && analyzeCard(card, r.drawn);
  const eligible = result.eligible.includes(checkedCard);
  let details = '';
  if (checkedCard && !data) details = `<p class="status-line">${belongs === -1 ? 'No existe ese cartón en este lote.' : `Ese cartón corresponde a la partida ${belongs + 1}.`}</p>`;
  if (data) {
    const completed = data.lines.filter(line => Number.isFinite(line.turn));
    const lineCells = new Set(completed.flatMap(line => line.cells));
    details = `<section class="panel"><div class="panel-head"><h2>Cartón ${pad(card.number)}</h2><span class="chip">${data.marked.filter(Boolean).length}/25 canciones</span></div>
      <p>${completed.length ? completed.map(line => `${line.name} · canción ${line.turn}`).join(' / ') : 'Todavía no hay una línea completa.'}</p>
      ${Number.isFinite(data.bingo) ? `<p>Bingo completo con la canción ${data.bingo}.</p>` : ''}
      <div class="check-grid">${card.cells.map((id, index) => `<div class="check-cell${lineCells.has(index) ? ' line' : data.marked[index] ? ' marked' : ''}"><b>${esc(g.songs[id].title)}</b><span>${esc(g.songs[id].artist)}</span></div>`).join('')}</div>
      ${eligible ? `<form data-form="claim"><p class="status-line">${result.eligible.length > 1 ? 'Empate por ' : 'Válido para '}${titles[result.slot].toLowerCase()} · canción ${result.turn}</p><label class="simple-fields">Nombre de quien presenta el cartón<input name="player" required maxlength="70" autocomplete="off"></label><div class="tools action-margin">${formBtn('Confirmar ganador')}</div></form>` : '<p class="dim">El cartón no está entre los candidatos al próximo premio.</p>'}
    </section>`;
  }
  return `<section class="hero"><h1>Validar cartón</h1><p>Partida ${g.active + 1} · Código impreso ${esc(g.code)}</p></section>
    <section class="panel"><form data-form="validate" class="fields"><label class="compact">Número de cartón<input name="number" type="number" inputmode="numeric" min="1" max="${g.plans.at(-1).cards.at(-1).number}" required value="${checkedCard || ''}"></label>${formBtn('Comprobar cartón')}</form>
    ${result.eligible.length > 1 ? `<p class="status-line">Empate en la canción ${result.turn}. Elegí entre ${result.eligible.map(pad).join(', ')}.</p>` : ''}</section>${details}`;
}

function portraitSource(data) {
  if (portraitPreview.data === data) return portraitPreview.url;
  if (portraitPreview.url) URL.revokeObjectURL(portraitPreview.url);
  const bytes = data ? Uint8Array.from(atob(data.slice(PORTRAIT_PREFIX.length)), letter => letter.charCodeAt(0)) : null;
  portraitPreview = { data, url: bytes ? URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })) : '' };
  return portraitPreview.url;
}

function designPanel() {
  const { theme, portrait, position, useBirthdayPhoto } = state.printDesign;
  const birthdayPhoto = useBirthdayPhoto && !portrait;
  const photo = birthdayPhoto ? BIRTHDAY_PHOTO_URL : portraitSource(portrait);
  const palettes = Object.entries(PRINT_THEMES).map(([id, name]) => btn(`<span class="palette-swatch" data-palette="${id}" aria-hidden="true"></span>${name}`, 'print-theme', 'outline palette-choice', `data-theme="${id}" aria-pressed="${theme === id}"`)).join('');
  return `<section class="panel print-options" aria-labelledby="print-options-title"><h2 id="print-options-title">Diseño de los cartones</h2>
    <div class="tools" role="group" aria-label="Colores">${palettes}</div>
    <div class="fields print-photo-fields">
      ${photo ? `<img class="print-photo-preview${birthdayPhoto ? ' print-photo-birthday' : ''}" src="${esc(photo)}" data-position="${position}" alt="Vista previa de la foto">` : ''}
      <label class="grow">Foto para el costado<input id="print-photo" type="file" accept="image/*" aria-describedby="photo-help"></label>
      ${portrait ? `<label class="compact">Encuadre<select id="print-position">${Object.entries(PORTRAIT_POSITIONS).map(([id, label]) => option(label, id, position)).join('')}</select></label>` : ''}
      ${photo ? btn('Quitar foto', 'remove-portrait') : ''}
      ${birthdayPhoto ? '' : btn('Usar foto del cumple', 'restore-portrait')}
    </div>
    <small id="photo-help">Las fotos que cargues se guardan en este navegador y se incluyen en el respaldo JSON.</small>
  </section>`;
}

function cards() {
  const g = game();
  const design = designPanel();
  if (!g) return `<section class="hero no-print"><h1>Cartones PDF</h1></section><div class="no-print">${design}${noGame()}</div>`;
  const max = g.plans.at(-1).cards.at(-1).number;
  const end = Math.min(lastPrint, max);
  return `<div class="no-print"><section class="hero"><h1>Cartones PDF</h1><p>Código del lote ${esc(g.code)} · Dos cartones por hoja A4</p></section>
    ${design}<section class="panel"><div class="tools">${btn('Todos los cartones', 'print-range', 'outline', `data-first="1" data-last="${max}"`)}
      ${g.plans.map((p, i) => btn(`Partida ${i + 1}`, 'print-range', 'outline', `data-first="${p.cards[0].number}" data-last="${p.cards.at(-1).number}"`)).join('')}</div>
      <form data-form="print" class="fields"><label class="compact">Desde<input name="first" type="number" required min="1" max="${max}" value="${firstPrint}"></label>
      <label class="compact">Hasta<input name="last" type="number" required min="1" max="${max}" value="${end}"></label>${formBtn('Exportar PDF / imprimir')}</form>
      <p class="dim">En el diálogo de impresión elegí Guardar como PDF. Usá A4 y escala 100 %. Activá los gráficos de fondo y desactivá los encabezados y pies del navegador.</p></section></div>
    <div class="sheets">${renderSheets(g, firstPrint, end, state.printDesign, portraitSource(state.printDesign.portrait))}</div>`;
}

async function resizePortrait(file) {
  if (!file.size || file.size > 25 * 1024 * 1024 || file.type === 'image/svg+xml') {
    throw new Error('Elegí una foto JPG, PNG o WebP de hasta 25 MB.');
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.72, 0.6]) {
      const result = canvas.toDataURL('image/jpeg', quality);
      if (result.startsWith(PORTRAIT_PREFIX) && result.length <= MAX_PORTRAIT_LENGTH) return result;
    }
  } catch { /* La foto puede estar dañada o usar un formato que el navegador no admite. */ }
  finally { URL.revokeObjectURL(url); }
  throw new Error('No pude abrir esta foto. Probá con un archivo JPG, PNG o WebP.');
}

async function changePortrait(input) {
  const file = input.files[0];
  if (!file) return;
  const request = ++portraitRequest;
  input.value = '';
  let portrait;
  try { portrait = await resizePortrait(file); }
  catch (error) { if (request === portraitRequest) throw error; else return; }
  if (request !== portraitRequest) return;
  commit(next => { Object.assign(next.printDesign, { portrait, position: 'center', useBirthdayPhoto: false }); });
  if (view === 'cartones') render();
  notice('Foto guardada para los cartones.');
}

function setBirthdayPhoto(useBirthdayPhoto) {
  portraitRequest++;
  commit(next => { Object.assign(next.printDesign, { portrait: null, position: 'center', useBirthdayPhoto }); });
  portraitSource(null);
  render();
  $('#print-photo')?.focus({ preventScroll: true });
}

function songEditor() {
  if (editId === null) return '';
  const song = findSong(editId);
  const linked = currentMedia(song?.media);
  return `<section class="panel" id="song-editor"><div class="panel-head"><h2>${song ? 'Editar canción' : 'Nueva canción'}</h2>${btn('Cerrar', 'cancel-edit')}</div>
    <form data-form="song"><div class="form-grid">
      <label>Título<input name="title" maxlength="120" required value="${esc(song?.title)}"></label>
      <label>Artista impreso<input name="artist" maxlength="140" required value="${esc(song?.artist)}"></label>
      <label class="wide">Artistas individuales<input name="artists" required maxlength="500" value="${esc(song?.artists.join('; '))}"><small>Separalos con punto y coma. Usá el mismo nombre en todas sus colaboraciones. Escribí el nombre completo de cada banda.</small></label>
      <label>Año de la versión<input name="year" type="number" min="1990" max="2026" required value="${song?.year ?? ''}"></label>
      <label>Género<select name="genre">${GENRES.map(genre => option(genre, genre, song?.genre)).join('')}</select></label>
      <label>Segundo de inicio<input name="start" type="number" min="0" max="1800" required value="${song?.start ?? 10}"></label>
      <label>Duración estimada (s)<input name="duration" type="number" min="1" max="600" value="${song?.duration ?? ''}" placeholder="Solo para estimar: ${state.duration} s"></label>
      <label class="wide">URL o ID de YouTube<input name="media" value="${linked ? videoUrl(linked.id) : ''}" autocomplete="off" spellcheck="false"></label>
      <label class="check wide"><input name="enabled" type="checkbox" ${song?.enabled !== false ? 'checked' : ''}> Usar en futuros cartones</label>
    </div><div class="tools">${formBtn('Guardar canción')}${song ? btn('Eliminar canción', 'remove-song', 'danger') : ''}</div></form>
  </section>`;
}

function searchResults() {
  if (!lookup) return '';
  return `<section class="panel" id="lookup"><div class="panel-head"><h2>Resultados de YouTube</h2>${btn('Cerrar', 'close-lookup')}</div>
    <p>${esc(songLabel(findSong(lookup.id)))}</p><p role="status">${esc(lookup.message)}</p>
    ${lookup.items?.length ? `<ul class="results">${lookup.items.map(item => `<li><span><a href="${videoUrl(item.id)}" target="_blank" rel="noopener">${esc(item.title)}</a><br><small>${esc(item.channel)}</small></span>${btn('Guardar enlace', 'choose-video', 'outline', `data-id="${item.id}"`)}</li>`).join('')}</ul>` : ''}</section>`;
}

function library() {
  const f = normalize(filter);
  const list = state.library.filter(song => !f || normalize(`${song.title} ${song.artist} ${song.genre} ${song.year}`).includes(f));
  const linked = state.library.filter(hasMedia).length;
  return `<section class="hero"><div class="panel-head"><h1>Biblioteca musical</h1>${btn('Nueva canción', 'new-song', 'primary')}</div>
    <p>${state.library.length} canciones · ${linked} con enlace · ${state.library.length - linked} pendientes</p></section>
    <section class="panel"><form data-form="filter" class="fields"><label class="grow">Filtrar por título, artista, género o año<input name="filter" value="${esc(filter)}" type="search"></label>${formBtn('Filtrar', 'outline')}</form>
    <div class="tools">${btn(libraryTask ? 'Detener búsqueda' : 'Buscar enlaces faltantes', 'bulk', 'outline')}${btn('Ajustar clave de búsqueda', 'setup')}</div></section>
    ${songEditor()}${searchResults()}
    <section class="panel table-wrap"><table><caption class="dim">${list.length} canciones en la vista</caption><thead><tr><th scope="col">Canción y artista</th><th scope="col">Año y género</th><th scope="col">YouTube</th><th scope="col">Acciones</th></tr></thead>
    <tbody>${list.map(song => {
      const linkedMedia = currentMedia(song.media);
      const attrs = `data-song="${esc(song.id)}"`;
      return `<tr><td><b>${esc(song.title)}</b><small>${esc(song.artist)}${song.enabled ? '' : ' · Desactivada'}</small></td><td>${song.year}<small>${esc(song.genre)}</small></td>
      <td>${linkedMedia ? `<a href="${videoUrl(linkedMedia.id)}" target="_blank" rel="noopener">Enlace guardado</a>` : '<span class="dim">Pendiente</span>'}</td><td>
      ${btn('Editar', 'edit-song', 'outline', attrs)}${btn('Buscar', 'search-song', 'outline', attrs)}${linkedMedia ? btn('Probar', 'audition', 'outline', attrs) : ''}</td></tr>`;
    }).join('')}</tbody></table>${list.length ? '' : '<p>El filtro no encontró canciones.</p>'}</section>`;
}

function settings() {
  const real = state.live;
  const key = getKey();
  return `<section class="hero"><h1>Ajustes</h1></section><div class="columns">
  <section class="panel"><h2>Preparar un lote de cartones</h2><form data-form="setup">
    <label>Nombre del evento<input name="name" required maxlength="70" value="${esc(real?.name || 'Bingo Musical · Cumple de 30')}"></label>
    <div class="fields"><label class="compact">Cartones por partida<input name="count" type="number" min="2" max="500" required value="${real?.plans[0].cards.length ?? 10}"></label>
    <label class="compact">Partidas<input name="roundCount" type="number" min="1" max="3" required value="${real?.rounds.length ?? 2}"></label></div>
    <label class="check"><input name="distinct" type="checkbox" ${real?.distinct !== false ? 'checked' : ''}> Tres ganadores distintos</label>
    <label class="check"><input name="separate" type="checkbox" ${real?.separate !== false ? 'checked' : ''}> Bolsas de canciones separadas por partida</label>
    <label class="check"><input name="linked" type="checkbox" checked> Usar solo canciones con enlace</label>
    <p class="dim">El lote fija la numeración y las canciones de cada cartón. Repartí un cartón por persona y usá el código de lote en la validación.</p>
    <div class="tools">${formBtn('Generar partida real')}${btn('Generar ensayo', 'new-rehearsal')}</div>
  </form></section>
  <section class="panel" id="youtube-settings"><h2>YouTube</h2>
  <form data-form="key"><label>Clave de YouTube Data API v3<input name="key" type="password" placeholder="${key ? 'Clave configurada en esta sesión' : 'Pegar clave restringida a este sitio'}" maxlength="160" autocomplete="off" spellcheck="false"></label>
    <div class="tools action-margin">${formBtn('Guardar clave', 'outline')}${key ? btn('Quitar clave', 'clear-key') : ''}</div></form>
  <p class="dim">Los enlaces guardados se reproducen sin clave. Para buscar, habilitá YouTube Data API v3 y restringí la clave al dominio del juego. Se conserva en esta pestaña.</p>
  <form data-form="duration" class="fields"><label class="compact">Duración estimada por canción (s)<input name="duration" type="number" min="1" max="600" required value="${state.duration}"></label>${formBtn('Guardar duración', 'outline')}</form>
  <p><a href="./piloto.html" target="bingo-pilot" rel="noopener">Piloto de cinco canciones</a> · <a href="./privacidad.html">Privacidad</a></p></section>
  <section class="panel"><h2>Ensayo</h2><p>Practicá con los mismos cartones o generá un lote de ensayo. Los resultados del ensayo quedan separados de la partida real.</p>
  <div class="tools">${btn(state.mode === 'rehearsal' ? 'Volver a la partida real' : state.rehearsal ? 'Continuar ensayo' : 'Ensayar con el lote real', 'mode', 'outline', !state.live && !state.rehearsal ? 'disabled' : '')}</div>
  ${game() ? `<div class="tools action-margin">${btn('Estimar duración', 'estimate')}${btn('Reiniciar partida actual', 'reset-round', 'danger')}${game().rounds.length > 1 ? btn('Reiniciar todas las partidas', 'reset-game', 'danger') : ''}</div>${simulation ? `<p>${esc(simulation)}</p>` : ''}` : ''}</section>
  <section class="panel"><h2>Guardado y recuperación</h2><p>Descargá el respaldo para guardar una copia de la biblioteca, los cartones y el avance.</p>
  <div class="tools">${btn('Descargar respaldo JSON', 'backup')}</div><form data-form="restore" class="fields"><label class="grow">Archivo de respaldo<input name="file" type="file" accept="application/json,.json" required></label>${formBtn('Restaurar', 'outline')}</form></section>
  </div>`;
}

const views = { control, validar: validation, cartones: cards, biblioteca: library, ajustes: settings };

function render() {
  document.body.dataset.view = view;
  document.querySelectorAll('[data-view]').forEach(item => {
    if (item.tagName !== 'BUTTON') return;
    if (item.dataset.view === view) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });
  $('#view').innerHTML = views[view]();
  updateMusic();
  broadcast();
}

async function searchSong(id) {
  const song = findSong(id);
  if (!song) return;
  if (!getKey()) throw new Error('Cargá la clave de YouTube en Ajustes para buscar o editá la canción para pegar un enlace.');
  const token = ++lookupToken;
  lookup = { id, message: 'Buscando por título y artista…' };
  render();
  $('#lookup')?.scrollIntoView({ block: 'nearest' });
  try {
    const items = await findVideos(song, getKey());
    if (token !== lookupToken) return;
    lookup = { id, items, message: items.length ? 'Elegí el video que corresponde a la canción.' : 'No aparecieron videos aptos para integrar en Argentina.' };
  } catch (error) {
    if (token !== lookupToken) return;
    lookup = { id, message: error.message };
  }
  if (view === 'biblioteca') render();
}

async function bulkSearch() {
  if (libraryTask) { libraryTask = false; render(); return; }
  const key = getKey();
  if (!key) throw new Error('Cargá la clave de YouTube en Ajustes para buscar los enlaces faltantes.');
  const pending = state.library.filter(song => song.enabled && !hasMedia(song));
  if (!pending.length) { notice('Todas las canciones activas tienen enlace.'); return; }
  if (pending.every(song => attempted.has(song.id))) attempted.clear();
  const list = pending.filter(song => !attempted.has(song.id)).slice(0, 90);
  const job = {};
  libraryTask = job;
  let count = 0, visited = 0;
  render();
  try {
    for (const song of list) {
      if (libraryTask !== job) break;
      notice(`Buscando ${++visited} de ${list.length} · ${song.title}`);
      const matches = await findVideos(song, key);
      if (libraryTask !== job) break;
      attempted.add(song.id);
      const candidate = matches.find(item => item.confident);
      const latest = findSong(song.id);
      if (!candidate || !latest || hasMedia(latest) || songKey(latest) !== songKey(song)) continue;
      commit(next => { next.library.find(item => item.id === song.id).media = { id: candidate.id, kind: 'api', checked: Date.now() }; });
      count++;
    }
  } catch (error) {
    notice(`${count} enlaces guardados. ${error.message}`, true);
    return;
  } finally {
    if (libraryTask === job) libraryTask = false;
    if (view === 'biblioteca') render();
  }
  if (!libraryTask) notice(`${count} enlaces guardados en ${visited} búsquedas. Revisá los pendientes y probá los videos desde la biblioteca.`);
}

function generate(form, rehearsal) {
  if (!form.reportValidity()) return;
  const data = new FormData(form);
  if (!rehearsal && state.live && !window.confirm('¿Reemplazar la partida real y los cartones impresos? Podés guardar un respaldo en Ajustes.')) return;
  const library = data.has('linked') ? state.library.filter(hasMedia) : state.library;
  const nextGame = createGame(library, {
    name: data.get('name'), count: +data.get('count'), roundCount: +data.get('roundCount'), separate: data.has('separate'), distinct: data.has('distinct'),
  }, random);
  commit(next => {
    next.mode = rehearsal ? 'rehearsal' : 'live';
    next[next.mode] = nextGame;
  });
  resetSession();
  setView('control');
  notice(`Lote ${nextGame.code} preparado. Imprimí los cartones desde Cartones PDF.`);
}

function resetSession() {
  clearClip();
  checkedCard = 0;
  firstPrint = 1;
  lastPrint = Infinity;
  tvEvent = '';
  simulation = '';
  lookup = null;
  lookupToken++;
  editId = null;
}

function skipPending() {
  const id = round()?.pending;
  if (!id) return;
  commit(next => {
    const r = next[next.mode].rounds[game().active];
    r.pending = null;
    r.skipped.push(id);
  });
  clearClip();
  render();
  notice('Canción omitida. Podés reincorporarla desde las opciones del sorteo.');
}

function spin(slot) {
  const g = game();
  const index = g.active;
  const winner = g.rounds[index].winners[slot];
  if (!winner || winner.prize !== null || wheelOpen) return;
  const type = winner.kind;
  const used = new Set(g.rounds.flatMap(r => r.winners.filter(w => w.kind === type).map(w => w.prize)));
  const total = g.rounds.length * (type === 'line' ? 2 : 1);
  const remaining = Array.from({ length: total }, (_, i) => i + 1).filter(n => !used.has(n));
  if (!remaining.length) return;
  player.pause();
  wheelOpen = true;
  updateMusic();
  tvEvent = `Ruleta · Cartón ${pad(winner.card)}`;
  broadcast();
  openWheel(pad(winner.card), type, remaining, prize => {
    commit(next => { next[next.mode].rounds[index].winners[slot].prize = prize; });
    tvEvent = `¡Premio ${prize} para el cartón ${pad(winner.card)}!`;
    render();
  }, () => { wheelOpen = false; tvEvent = ''; updateMusic(); broadcast(); });
}

function editSong(id) {
  editId = id;
  view = 'biblioteca';
  player.pause();
  render();
  $('#song-editor')?.scrollIntoView({ block: 'start' });
  $('#song-editor input').focus({ preventScroll: true });
}

function saveSong(form) {
  const data = new FormData(form);
  const rawLink = data.get('media').trim();
  const id = videoId(rawLink);
  if (rawLink && !id) throw new Error('El enlace o identificador no corresponde a un video de YouTube.');
  const old = findSong(editId);
  const known = currentMedia(old?.media);
  const song = {
    id: old?.id ?? crypto.randomUUID(), title: data.get('title').trim(), artist: data.get('artist').trim(),
    artists: data.get('artists').split(';').map(artist => artist.trim()).filter(Boolean), year: +data.get('year'), genre: data.get('genre'),
    enabled: data.has('enabled'), start: +data.get('start'), duration: data.get('duration') ? +data.get('duration') : null,
    media: id ? known?.id === id ? known : { id, kind: 'manual' } : null,
  };
  if (!validSong(song)) throw new Error('Revisá el año de edición, el título, el género y que los artistas individuales sean distintos.');
  if (state.library.some(item => item.id !== song.id && songKey(item) === songKey(song))) throw new Error('Esa canción de ese artista ya existe.');
  if (!old && state.library.length >= 1000) throw new Error('La biblioteca admite hasta 1.000 canciones.');
  commit(next => {
    const index = next.library.findIndex(item => item.id === song.id);
    if (index === -1) next.library.push(song);
    else next.library[index] = song;
  });
  if (clip?.song === song.id) clearClip();
  editId = null;
  render();
  notice('Canción guardada. El texto de los cartones existentes queda fijado en su lote.');
}

function exportBackup() {
  const json = JSON.stringify({ ...state, library: sanitizeLibrary(state.library) }, null, 2);
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `Bingo-Musical-${state.live?.code ?? 'biblioteca'}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function restoreBackup(form) {
  const file = new FormData(form).get('file');
  if (!file.size || file.size > 4_300_000) throw new Error('Elegí un respaldo JSON de Bingo Musical de hasta 4,3 MB.');
  const data = decode(await file.text());
  if (!window.confirm('¿Restaurar este respaldo y reemplazar la biblioteca y las partidas visibles?')) return;
  libraryTask = false;
  portraitRequest++;
  commit(next => Object.assign(next, data));
  resetSession();
  setView('control');
  notice('Respaldo restaurado.');
}

const actions = {
  setup: () => setView('ajustes'),
  fullscreen: () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (!document.documentElement.requestFullscreen) throw new Error('Este navegador no permite pantalla completa desde la página.');
    return document.documentElement.requestFullscreen();
  },
  round: button => {
    const index = +button.dataset.round;
    if (game().active === index) return;
    commit(next => { next[next.mode].active = index; });
    clearClip(); tvEvent = ''; checkedCard = 0; simulation = ''; render();
  },
  draw: () => {
    if (!round().pending) {
      commit(next => drawNext(next[next.mode], random));
      tvReveal = false;
    }
    if (!round().pending) return;
    tvEvent = '';
    render();
    prepareSong(round().pending);
  },
  skip: skipPending,
  'return-skipped': () => { commit(next => redoSkipped(next[next.mode].rounds[game().active])); render(); },
  'simulate-draw': () => {
    if (state.mode !== 'rehearsal' || round().winners.length >= 3) return;
    clearClip();
    commit(next => {
      const g = next.rehearsal;
      const chosen = drawNext(g, random);
      if (chosen) recordDraw(g.rounds[g.active], chosen, 'ensayo');
    });
    render();
  },
  play: () => player.play(),
  'unlock-autoplay': () => {
    autoplayUnlocked = true;
    player.play();
    notice('Audio automático activado para esta pestaña.');
    reportMedia(mediaState, $('#music-status').textContent, clip);
  },
  pause: () => player.pause(),
  repeat: () => player.repeat(),
  advance: () => player.advance(5),
  retry: () => { if (clip) prepareSong(clip.song, clip.game === null); },
  external: () => { if (pendingClip() && externalOpened && window.confirm('¿La canción ya se escuchó afuera de la aplicación?')) { player.pause(); record('externo'); } },
  reveal: () => { tvReveal = !tvReveal; render(); },
  history: button => { tvReveal = false; prepareSong(button.dataset.song); },
  undo: () => {
    if (!round().drawn.length || !window.confirm('¿Deshacer la última canción y los premios registrados en ese turno?')) return;
    commit(next => undoDraw(next[next.mode].rounds[game().active]));
    clearClip(); tvEvent = ''; render();
  },
  validate: () => { checkedCard = 0; setView('validar'); $('[name=number]')?.focus(); },
  'validate-id': button => { checkedCard = +button.dataset.card; setView('validar'); $('[name=player]')?.focus(); },
  wheel: button => spin(+button.dataset.slot),
  'remove-winner': button => {
    const slot = +button.dataset.slot;
    if (!round().winners[slot] || !window.confirm('¿Quitar este ganador y los premios registrados después? Los números asignados vuelven a la ruleta.')) return;
    commit(next => { next[next.mode].rounds[game().active].winners.splice(slot); });
    tvEvent = ''; render();
  },
  'print-range': button => { firstPrint = +button.dataset.first; lastPrint = +button.dataset.last; render(); },
  'print-theme': button => {
    const theme = button.dataset.theme;
    if (!Object.hasOwn(PRINT_THEMES, theme) || theme === state.printDesign.theme) return;
    commit(next => { next.printDesign.theme = theme; });
    render();
    $(`[data-theme="${theme}"]`)?.focus({ preventScroll: true });
  },
  'remove-portrait': () => setBirthdayPhoto(false),
  'restore-portrait': () => setBirthdayPhoto(true),
  'new-song': () => editSong(''),
  'edit-song': button => editSong(button.dataset.song),
  'edit-pending': () => editSong(round().pending),
  'cancel-edit': () => { editId = null; render(); },
  'remove-song': () => {
    if ([state.live, state.rehearsal].some(g => g && Object.hasOwn(g.songs, editId))) throw new Error('Este tema está en un lote vigente. Podés desactivarlo para futuros cartones.');
    if (!window.confirm('¿Eliminar esta canción de la biblioteca?')) return;
    commit(next => { next.library = next.library.filter(song => song.id !== editId); }); editId = null; render();
  },
  audition: button => { setView('control'); prepareSong(button.dataset.song, true); render(); $('#music').scrollIntoView({ block: 'nearest' }); },
  'search-song': button => searchSong(button.dataset.song),
  'close-lookup': () => { lookup = null; lookupToken++; render(); },
  'choose-video': button => {
    if (!lookup?.items.some(item => item.id === button.dataset.id) || !findSong(lookup.id)) return;
    const found = lookup.id;
    commit(next => { next.library.find(song => song.id === found).media = { id: button.dataset.id, kind: 'api', checked: Date.now() }; });
    if (clip?.song === found) clearClip();
    lookup = null; render(); notice('Enlace de YouTube guardado.');
  },
  bulk: bulkSearch,
  'clear-key': () => { sessionStorage.removeItem(keyStorage); libraryTask = false; render(); notice('Clave quitada de esta pestaña.'); },
  'new-rehearsal': button => {
    if (state.rehearsal && !window.confirm('¿Reemplazar el ensayo guardado?')) return;
    generate(button.closest('form'), true);
  },
  mode: () => {
    commit(next => {
      if (next.mode === 'rehearsal') next.mode = 'live';
      else { next.rehearsal ??= rehearsalFrom(next.live); next.mode = 'rehearsal'; }
    });
    resetSession(); setView('control');
  },
  estimate: () => {
    const result = simulate(game(), 125, random);
    const duration = plan().pool.reduce((sum, id) => sum + (findSong(id)?.duration ?? state.duration), 0) / plan().pool.length;
    simulation = `Promedio de 125 simulaciones · Primera línea ${Math.round(result[0] * duration / 60)} min · Segunda línea ${Math.round(result[1] * duration / 60)} min · Bingo ${Math.round(result[2] * duration / 60)} min.`;
    render();
  },
  'reset-round': () => {
    if (!window.confirm('¿Borrar el progreso de la partida actual? Los cartones siguen siendo válidos.')) return;
    commit(next => { next[next.mode].rounds[game().active] = freshRound(); });
    resetSession(); render();
  },
  'reset-game': () => {
    if (!window.confirm('¿Borrar las canciones reproducidas y los premios de todas las partidas de este lote?')) return;
    commit(next => { next[next.mode].rounds = game().plans.map(freshRound); next[next.mode].active = 0; });
    resetSession(); render();
  },
  backup: exportBackup,
};

const forms = {
  setup: form => generate(form, false),
  key: form => {
    const key = new FormData(form).get('key').trim();
    if (!key || !/^[\w-]{16,160}$/.test(key)) throw new Error('Pegá la clave de API completa.');
    sessionStorage.setItem(keyStorage, key);
    render(); notice('Clave guardada en esta pestaña. Probala desde Biblioteca.');
  },
  duration: form => {
    commit(next => { next.duration = +new FormData(form).get('duration'); });
    if (clip) clearClip();
    render(); notice('Duración general guardada.');
  },
  restore: restoreBackup,
  song: saveSong,
  filter: form => { filter = new FormData(form).get('filter'); render(); },
  print: async form => {
    const data = new FormData(form), first = +data.get('first'), last = +data.get('last');
    if (last < first) throw new Error('El último cartón debe ser mayor o igual al primero.');
    firstPrint = first; lastPrint = last; render();
    const image = $('.paper-portrait');
    if (image) {
      try { await image.decode(); }
      catch { throw new Error('No pude preparar la foto para imprimir. Volvé a cargarla o quitála del diseño.'); }
    }
    window.print();
  },
  validate: form => { checkedCard = +new FormData(form).get('number'); render(); $('[name=player]')?.focus(); },
  claim: form => {
    const name = new FormData(form).get('player');
    const slot = round().winners.length;
    commit(next => {
      const active = next[next.mode];
      const winner = claimPrize(active, checkedCard, name);
      if (winner.kind === 'bingo') active.rounds[active.active].pending = null;
    });
    if (slot === 2) clearClip();
    checkedCard = 0; setView('control'); spin(slot);
  },
};

async function run(handler, element) {
  if (!handler || wheelOpen) return;
  notice();
  try { await handler(element); } catch (error) { notice(error.message, true); }
}

document.addEventListener('click', event => {
  const tab = event.target.closest('button[data-view]');
  if (tab && !wheelOpen) { setView(tab.dataset.view); return; }
  const button = event.target.closest('[data-action]');
  if (button && !button.disabled) run(actions[button.dataset.action], button);
  if (event.target.closest('#music-source') && pendingClip()) {
    externalOpened = true;
    $('#external').hidden = false;
  }
});

document.addEventListener('submit', event => {
  const form = event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  run(forms[form.dataset.form], form);
});

document.addEventListener('change', event => {
  const input = event.target;
  if (input.id === 'print-photo') run(changePortrait, input);
  if (input.id === 'print-position') run(select => {
    const position = select.value;
    if (!Object.hasOwn(PORTRAIT_POSITIONS, position)) return;
    commit(next => { next.printDesign.position = position; });
    for (const image of document.querySelectorAll('.print-photo-preview, .paper-portrait')) image.dataset.position = position;
  }, input);
});

async function keepAwake() {
  if (document.hidden || hostWakeLock || !navigator.wakeLock) return;
  try {
    hostWakeLock = await navigator.wakeLock.request('screen');
    hostWakeLock.addEventListener('release', () => { hostWakeLock = null; });
  } catch { /* Sigue funcionando aunque el navegador no permita bloquear la suspensión. */ }
}
document.addEventListener('click', keepAwake);
document.addEventListener('visibilitychange', () => { if (document.hidden) player.pause(); else keepAwake(); });
window.addEventListener('storage', event => {
  if (event.key === STORAGE && event.newValue !== saved) {
    staleTab = true;
    player.pause();
    showSave('Recargá para recuperar el estado actual', true);
  }
});

render();
showSave(initial.message || 'Guardado local', Boolean(initial.unavailable));
