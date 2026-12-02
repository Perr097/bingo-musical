const $ = (selector, element = document) => element.querySelector(selector);
const azar = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

let actx = null;
function audio() {
  try {
    if (!actx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; actx = new AC(); }
    if (actx.state !== 'running') {
      actx.resume();
      const mudo = actx.createBufferSource();
      mudo.buffer = actx.createBuffer(1, 1, 22050);
      mudo.connect(actx.destination);
      mudo.start(0);
    }
  } catch {}
  return actx;
}
// touchend y click son los gestos que el iPad acepta para habilitar sonido.
document.addEventListener('touchend', () => { if (ruleta) audio(); }, { passive: true });
function tono(freq, t0, dur, { tipo = 'square', vol = 0.2, hasta = null } = {}) {
  if (!actx) return;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = tipo;
  o.frequency.setValueAtTime(freq, t0);
  if (hasta) o.frequency.exponentialRampToValueAtTime(hasta, t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(actx.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
const sTick = () => actx && tono(1500, actx.currentTime, 0.035, { vol: 0.12 });
const sTroll = () => actx && tono(160, actx.currentTime, 0.4, { tipo: 'sawtooth', vol: 0.2, hasta: 950 });
function sFanfarria() {
  if (!actx) return;
  const t = actx.currentTime;
  [523, 659, 784].forEach((f, i) => tono(f, t + i * 0.11, 0.16, { tipo: 'triangle', vol: 0.28 }));
  [523, 659, 784, 1047].forEach(f => tono(f, t + 0.36, 1.1, { tipo: 'triangle', vol: 0.15 }));
}

/* ---------- ruleta de premios ---------- */
const NOMBRE_TIPO = { line: 'línea', bingo: 'bingo' };
// [relleno, color del número] de cada premio en la ruleta
const COLORES = [['#E22589', '#fff'], ['#F98935', '#fff'], ['#F6B0CC', '#3B1730'], ['#F5E8B4', '#3B1730'], ['#9E1A63', '#fff'], ['#FBB477', '#3B1730']];
const mod360 = x => ((x % 360) + 360) % 360;
const easeOutQuart = u => 1 - Math.pow(1 - u, 4);
const easeOutCubic = u => 1 - Math.pow(1 - u, 3);
const easeOutBack = u => 1 + 2.70158 * Math.pow(u - 1, 3) + 1.70158 * Math.pow(u - 1, 2);
const lineal = u => u;

// La rueda gira en sentido horario (R crece). El puntero está arriba y apunta al ángulo mod360(-R) de la rueda;
// el segmento i ocupa [i*seg, (i+1)*seg). Devuelve las fases de la animación para terminar en el segmento k.
// modo 'normal': frena y listo. 'adelante': casi se frena antes de k, se arrastra y salta a k.
// 'atras': se pasa de k, parece que frenó en el vecino y vuelve de golpe a k.
function planGiro(R, N, k, modo, vueltas) {
  const seg = 360 / N;
  const hacia = (p, extra) => { const r = R + extra * 360; return r + mod360(-p - r); };
  if (modo === 'normal') return [{ to: hacia(k * seg + seg * (0.2 + azar() * 0.6), vueltas), dur: 5500, ease: easeOutQuart }];
  if (modo === 'adelante') {
    const fake = hacia(((k + 1) % N) * seg + seg * 0.16, vueltas), creep = fake + seg * 0.11;
    return [{ to: fake, dur: 4800, ease: easeOutCubic }, { to: creep, dur: 1100, ease: lineal },
      { to: creep + seg * 0.55, dur: 380, ease: easeOutBack, sonido: sTroll }];
  }
  const fake = hacia(((k - 1 + N) % N) * seg + seg * 0.85, vueltas), creep = fake + seg * 0.03;
  return [{ to: fake, dur: 4800, ease: easeOutCubic }, { to: creep, dur: 900, ease: lineal },
    { to: creep - seg * 0.58, dur: 420, ease: easeOutBack, sonido: sTroll }];
}

let ruleta = null;

function segmentosSVG(libres) {
  const N = libres.length, seg = 360 / N, r = 100;
  const pt = a => { const t = a * Math.PI / 180; return `${(r * Math.sin(t)).toFixed(2)} ${(-r * Math.cos(t)).toFixed(2)}`; };
  return libres.map((n, i) => {
    const a0 = i * seg, a1 = (i + 1) * seg, mid = a0 + seg / 2;
    const [fondo, tinta] = COLORES[(n - 1) % COLORES.length];
    return `<path data-seg="${i}" d="M0 0 L${pt(a0)} A${r} ${r} 0 ${seg > 180 ? 1 : 0} 1 ${pt(a1)} Z" fill="${fondo}" stroke="#3B1730" stroke-width="2"/>
      <text class="r-num" fill="${tinta}" transform="rotate(${mid}) translate(0 -66)">${n}</text>`;
  }).join('');
}

export function openWheel(card, tipo, libres, assign, close) {
  if (ruleta || !libres.length) return;
  const previousFocus = document.activeElement;
  audio();
  ruleta = { assign, close, previousFocus, libres, R: 0, seg: 360 / libres.length, ultimo: 0, girando: false };
  const m = $('.roulette-dialog');
  const cab = '<div class="r-tit" id="roulette-title">Cartón ' + card + ' ganó ' + (tipo === 'line' ? 'una LÍNEA' : 'el BINGO') + '</div>';
  m.hidden = false;
  if (libres.length === 1) {
    m.innerHTML = `<div class="r-box">${cab}<img class="r-memoji" src="assets/memoji.webp" alt=""><div class="r-unico">Queda un solo premio de ${NOMBRE_TIPO[tipo]}</div>
      <div class="r-res show">Premio Nº ${libres[0]}</div><div class="r-btns"><button class="btn big" data-r="cerrar">¡Listo!</button></div></div>`;
    if (asignarPremio(libres[0])) { sFanfarria(); confeti(); }
    $('.r-btns button').focus();
    return;
  }
  m.innerHTML = `<div class="r-box">${cab}
    <div class="r-wheel"><div class="r-ptr"></div>
      <svg viewBox="-106 -106 212 212"><circle r="103" fill="#3B1730"/><g id="r-g">${segmentosSVG(libres)}</g>
        <clipPath id="r-hub-clip"><circle r="25.5"/></clipPath>
        <circle r="27" fill="#F6B0CC"/><image href="assets/memoji.webp" x="-22" y="-23" width="44" height="50" clip-path="url(#r-hub-clip)"/>
        <circle r="27" fill="none" stroke="#3B1730" stroke-width="3"/></svg>
    </div>
    <div class="r-res">Premios de ${NOMBRE_TIPO[tipo]} que quedan: ${libres.join(', ')}</div>
    <div class="r-btns"><button class="btn big" data-r="girar">¡Girar!</button><button class="btn ghost" data-r="cerrar">Más tarde</button></div>
  </div>`;
  $('.r-btns button').focus();
}

function asignarPremio(n) {
  try { ruleta.assign(n); return true; } catch (error) {
    $('.r-res').textContent = error.message;
    return false;
  }
}

function moverRueda(R) {
  ruleta.R = R;
  $('#r-g').setAttribute('transform', `rotate(${R})`);
  const idx = Math.floor(mod360(-R) / ruleta.seg);
  if (idx !== ruleta.ultimo) {
    ruleta.ultimo = idx;
    sTick();
    const ptr = $('.r-ptr');
    if (ptr && ptr.animate) ptr.animate([{ transform: 'translateX(-50%) rotate(-22deg)' }, { transform: 'translateX(-50%) rotate(0)' }], { duration: 140 });
  }
}

// vueltas: un deslizamiento rápido sobre la rueda la hace girar más (el premio sigue siendo al azar).
function girar(vueltas = 5 + Math.floor(azar() * 3)) {
  const r = ruleta;
  if (!r || r.girando || r.terminada || !$('#r-g')) return;
  r.girando = true;
  audio();
  $('.roulette-dialog .r-btns').innerHTML = '';
  $('.roulette-dialog .r-res').textContent = '¡Girando!';
  const N = r.libres.length, k = Math.floor(azar() * N);
  const x = azar(), modo = x < 0.5 ? 'normal' : x < 0.75 ? 'adelante' : 'atras';
  const fases = planGiro(r.R, N, k, modo, vueltas);
  let i = 0, t0 = null, desde = r.R;
  const frame = ts => {
    const f = fases[i];
    if (t0 === null) { t0 = ts; desde = r.R; if (f.sonido) f.sonido(); }
    const u = Math.min(1, (ts - t0) / f.dur);
    moverRueda(desde + (f.to - desde) * f.ease(u));
    if (u >= 1) { i++; t0 = null; if (i >= fases.length) return terminarGiro(); }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function terminarGiro() {
  const r = ruleta, idx = Math.floor(mod360(-r.R) / r.seg), n = r.libres[idx];
  const seg = $(`#r-g path[data-seg="${idx}"]`);
  if (seg) seg.classList.add('win');
  const assigned = asignarPremio(n);
  const res = $('.roulette-dialog .r-res');
  if (assigned) res.textContent = `¡Premio Nº ${n}!`;
  res.classList.add('show');
  $('.roulette-dialog .r-btns').innerHTML = '<button class="btn big" data-r="cerrar">¡Listo!</button>';
  r.girando = false;
  r.terminada = true;
  $('.r-btns button').focus();
  if (assigned) { sFanfarria(); confeti(); }
}

function cerrarRuleta() {
  if (ruleta && ruleta.girando) return;
  const activeWheel = ruleta;
  ruleta = null;
  const m = $('.roulette-dialog');
  m.hidden = true; m.innerHTML = '';
  activeWheel?.close();
  activeWheel?.previousFocus?.focus();
}

function confeti() {
  const m = $('.roulette-dialog');
  for (let i = 0; i < 80; i++) {
    const c = document.createElement('i');
    c.className = 'conf';
    c.style.left = Math.random() * 100 + '%';
    c.style.background = COLORES[i % COLORES.length][0];
    c.style.animationDelay = Math.random() * 0.5 + 's';
    c.style.animationDuration = 1.8 + Math.random() * 1.6 + 's';
    c.style.setProperty('--x', (Math.random() * 240 - 120) + 'px');
    c.style.setProperty('--r', (Math.random() * 1080 - 540) + 'deg');
    m.appendChild(c);
    setTimeout(() => c.remove(), 4200);
  }
}

document.addEventListener('click', e => {
  if (ruleta) audio();
  const b = e.target.closest('[data-r]');
  if (!b) return;
  if (b.dataset.r === 'girar') girar();
  else if (b.dataset.r === 'cerrar') cerrarRuleta();
});

// En el iPad un toque que se mueve un poco deja de contar como "click". Por eso el botón ¡Girar!
// también responde al levantar el dedo, y la rueda gira con un toque o deslizándola.
let gesto = null;
document.addEventListener('pointerdown', e => {
  if (ruleta && e.target.closest('.r-wheel, [data-r="girar"]')) gesto = { x: e.clientX, y: e.clientY, t: performance.now() };
});
document.addEventListener('pointerup', e => {
  if (!gesto) return;
  const dist = Math.hypot(e.clientX - gesto.x, e.clientY - gesto.y), ms = Math.max(1, performance.now() - gesto.t);
  gesto = null;
  if (!e.target.closest('.roulette-dialog')) return;
  girar(clamp(5 + Math.round(dist / ms * 2), 5, 9));
});
document.addEventListener('pointercancel', () => { gesto = null; });


document.addEventListener('keydown', event => {
  if (!ruleta) return;
  if (event.key === 'Escape') cerrarRuleta();
  if (event.key !== 'Tab') return;
  const buttons = [...document.querySelectorAll('.r-btns button')];
  if (!buttons.length) { event.preventDefault(); return; }
  if (event.shiftKey && document.activeElement === buttons[0]) { event.preventDefault(); buttons.at(-1).focus(); }
  else if (!event.shiftKey && document.activeElement === buttons.at(-1)) { event.preventDefault(); buttons[0].focus(); }
});
