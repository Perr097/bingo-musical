export const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
export const pad = number => String(number).padStart(3, '0');

export function renderSheets(game, first, last) {
  const cards = game.plans.flatMap((plan, round) => plan.cards.map(card => ({ ...card, round: round + 1 })))
    .filter(card => card.number >= first && card.number <= last);
  const pages = [];
  for (let i = 0; i < cards.length; i += 2) {
    pages.push(`<div class="sheet">${printCard(game, cards[i])}${cards[i + 1] ? `<div class="cut"></div>${printCard(game, cards[i + 1])}` : ''}</div>`);
  }
  return pages.join('');
}

function printCard(game, card) {
  const cells = card.cells.map(id => {
    const song = game.songs[id];
    return `<div class="paper-cell"><strong>${esc(song.title)}</strong><span${song.artist.length > 55 ? ' class="long-credit"' : ''}>${esc(song.artist)}</span></div>`;
  }).join('');
  return `<article class="paper-card" aria-label="Cartón ${pad(card.number)}">
    <div class="paper-head"><div><b>BINGO MUSICAL</b><span>${esc(game.name)}</span></div><strong>CARTÓN ${pad(card.number)}</strong></div>
    <div class="paper-grid">${cells}</div>
    <div class="paper-foot"><span>Partida ${card.round} · Código ${esc(game.code)}</span><span>Línea en fila, columna o diagonal · Bingo con 25 canciones</span></div>
  </article>`;
}
