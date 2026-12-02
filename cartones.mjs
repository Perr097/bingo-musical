export const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
export const pad = number => String(number).padStart(3, '0');

export const PRINT_THEMES = {
  morado: 'Morado noche',
  turquesa: 'Turquesa y fucsia',
  lila: 'Lila y lima',
  coral: 'Coral y azul',
};
export const PORTRAIT_POSITIONS = {
  center: 'Centro', top: 'Arriba', bottom: 'Abajo', left: 'Izquierda', right: 'Derecha',
};
export const PORTRAIT_PREFIX = 'data:image/jpeg;base64,';
export const MAX_PORTRAIT_LENGTH = 180_000;
export const BIRTHDAY_PHOTO_URL = new URL('./assets/foto-cumple.png', import.meta.url).href;

export function printDesign(value) {
  const portrait = value?.portrait;
  const validPortrait = typeof portrait === 'string' && portrait.length <= MAX_PORTRAIT_LENGTH
    && (portrait.length - PORTRAIT_PREFIX.length) % 4 === 0 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(portrait);
  return {
    theme: typeof value?.theme === 'string' && Object.hasOwn(PRINT_THEMES, value.theme) ? value.theme : 'morado',
    position: typeof value?.position === 'string' && Object.hasOwn(PORTRAIT_POSITIONS, value.position) ? value.position : 'center',
    portrait: validPortrait ? portrait : null,
    useBirthdayPhoto: value?.useBirthdayPhoto !== false,
  };
}

export function renderSheets(game, first, last, design, portraitSrc = '') {
  const cards = game.plans.flatMap((plan, round) => plan.cards.map(card => ({ ...card, round: round + 1 })))
    .filter(card => card.number >= first && card.number <= last);
  const { theme, position, portrait, useBirthdayPhoto } = printDesign(design);
  const photo = portraitSrc || (useBirthdayPhoto && !portrait ? BIRTHDAY_PHOTO_URL : '');
  const pages = [];
  for (let i = 0; i < cards.length; i += 2) {
    pages.push(`<div class="sheet" data-palette="${theme}">${printCard(game, cards[i], photo, position)}${cards[i + 1] ? `<div class="cut" aria-hidden="true"></div>${printCard(game, cards[i + 1], photo, position)}` : ''}</div>`);
  }
  return pages.join('');
}

function printCard(game, card, portraitSrc, position) {
  const cells = card.cells.map(id => {
    const song = game.songs[id];
    const dense = song.title.length > 55 || song.artist.length > 55;
    return `<div class="paper-cell"${dense ? ' data-dense' : ''}><strong>${esc(song.title)}</strong><span>${esc(song.artist)}</span></div>`;
  }).join('');
  const image = portraitSrc
    ? `<img class="paper-portrait" src="${esc(portraitSrc)}" data-position="${position}" alt="">`
    : '<span class="paper-record" aria-hidden="true"></span>';
  const photoClass = portraitSrc === BIRTHDAY_PHOTO_URL ? ' paper-birthday-photo' : '';
  return `<article class="paper-card" aria-label="Cartón ${pad(card.number)}">
    <div class="paper-side">
      <div class="paper-id"><span>Cartón</span><strong>${pad(card.number)}</strong></div>
      <div class="paper-picture${photoClass}">${image}</div>
      <div class="paper-lot"><strong>Partida ${card.round}</strong><span>Código ${esc(game.code)}</span></div>
    </div>
    <div class="paper-main">
      <div class="paper-head"><div><b>BINGO <em>MUSICAL</em></b><span>${esc(game.name)}</span></div><i aria-hidden="true"></i></div>
      <div class="paper-grid">${cells}</div>
      <div class="paper-foot">Línea en fila, columna o diagonal · Bingo con 25 canciones</div>
    </div>
  </article>`;
}
