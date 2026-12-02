import { artistKeys, normalize } from './juego.mjs';

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
export const videoUrl = id => `https://www.youtube.com/watch?v=${id}`;
const MEDIA_LIFETIME = 29 * 24 * 60 * 60 * 1000;
export function currentMedia(media, now = Date.now()) {
  if (!VIDEO_ID.test(media?.id ?? '')) return null;
  if (media.kind === 'manual') return { id: media.id, kind: 'manual' };
  if (media.kind === 'api' && Number.isFinite(media.checked) && media.checked <= now && now - media.checked < MEDIA_LIFETIME) {
    return { id: media.id, kind: 'api', checked: media.checked };
  }
  return null;
}

export function videoId(value) {
  const raw = String(value ?? '').trim();
  if (VIDEO_ID.test(raw)) return raw;
  try {
    const url = new URL(raw);
    if (!['https:', 'http:'].includes(url.protocol)) return '';
    const [, type, pathId] = url.pathname.split('/');
    const id = url.hostname === 'youtu.be' ? type
      : ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname)
        ? type === 'watch' ? url.searchParams.get('v') : ['embed', 'shorts', 'live'].includes(type) ? pathId : '' : '';
    return VIDEO_ID.test(id ?? '') ? id : '';
  } catch { return ''; }
}

async function youtubeData(endpoint, parameters, key, fetcher) {
  let response;
  try {
    response = await fetcher(`https://www.googleapis.com/youtube/v3/${endpoint}?${new URLSearchParams(parameters)}`, {
      headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(12000),
    });
  } catch { throw new Error('No se pudo llegar a YouTube Data API. Revisá la conexión.'); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const reason = data.error?.errors?.[0]?.reason ?? '';
    if (response.status === 429 || /quota|limit/i.test(reason)) throw new Error('Se agotó la cuota de YouTube. Probá mañana o pegá un enlace.', { cause: 'quota' });
    if ([400, 401, 403].includes(response.status)) throw new Error('YouTube rechazó la consulta. Revisá la clave, que YouTube Data API v3 esté habilitada y que el origen esté autorizado.', { cause: 'key' });
    throw new Error(`YouTube Data API respondió con error (${response.status}).`);
  }
  return data.items ?? [];
}

export async function findVideos(song, key, fetcher = fetch) {
  if (!key) throw new Error('Cargá una clave de YouTube Data API v3 en Ajustes o pegá un enlace de YouTube.');
  const items = await youtubeData('search', {
    part: 'snippet', type: 'video', q: `${song.title} ${song.artist}`, maxResults: '10',
    regionCode: 'AR', relevanceLanguage: 'es', videoEmbeddable: 'true', videoSyndicated: 'true',
    videoCategoryId: '10', fields: 'items(id/videoId)',
  }, key, fetcher);
  const ids = [...new Set(items.map(item => item.id?.videoId).filter(id => VIDEO_ID.test(id ?? '')))];
  if (!ids.length) return [];
  const details = await youtubeData('videos', {
    part: 'snippet,status,contentDetails', id: ids.join(','),
    fields: 'items(id,snippet(title,channelTitle,liveBroadcastContent),status(embeddable,madeForKids),contentDetails(duration,regionRestriction,contentRating/ytRating))',
  }, key, fetcher);
  return details.flatMap(({ id, snippet, status, contentDetails }) => {
    const region = contentDetails?.regionRestriction;
    if (!ids.includes(id) || !status?.embeddable || status.madeForKids !== false || !snippet || snippet.liveBroadcastContent !== 'none'
        || contentDetails?.contentRating?.ytRating === 'ytAgeRestricted' || region?.blocked?.includes('AR') || (region?.allowed && !region.allowed.includes('AR'))) return [];
    const videoTitle = normalize(snippet.title);
    const channel = normalize(snippet.channelTitle);
    const title = normalize(song.title);
    const artists = artistKeys(song.artists);
    const includes = (string, value) => (` ${string} `).includes(` ${value} `);
    const titleMatches = includes(videoTitle, title);
    const channelMatches = artists.some(artist => includes(channel, artist) || channel === `${artist.replaceAll(' ', '')}vevo`);
    const artistInTitle = artists.some(artist => includes(videoTitle, artist));
    const alternate = /\b(karaoke|cover|reaction|sped up|remix|en vivo|live|tutorial|reaccion)\b/.test(videoTitle);
    return [{ id, title: snippet.title, channel: snippet.channelTitle,
      score: Number(titleMatches) * 5 + Number(channelMatches) * 4 + Number(artistInTitle) * 2 - Number(alternate) * 8,
      confident: title.length > 2 && titleMatches && channelMatches && !alternate }];
  }).sort((a, b) => b.score - a.score || ids.indexOf(a.id) - ids.indexOf(b.id));
}

let api;
function iframeAPI() {
  if (globalThis.YT?.Player) return Promise.resolve(YT);
  if (!api) api = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    const fail = () => {
      clearTimeout(timeout);
      script.remove();
      api = undefined;
      reject(new Error('No se pudo cargar la API de YouTube. Revisá la conexión e intentá de nuevo.'));
    };
    const timeout = setTimeout(fail, 15000);
    script.onerror = fail;
    globalThis.onYouTubeIframeAPIReady = () => { clearTimeout(timeout); resolve(YT); };
    document.head.append(script);
  });
  return api;
}

const errors = {
  2: 'El enlace de YouTube es inválido.',
  5: 'YouTube no pudo reproducir este video. Volvé a intentar o elegí otro enlace.',
  100: 'El video se eliminó o es privado.',
  101: 'El titular del video restringió la reproducción integrada.',
  150: 'El titular del video restringió la reproducción integrada.',
  153: 'YouTube no recibió el origen. Abrí el sitio por HTTP/HTTPS y revisá los bloqueos de privacidad.',
};

export class FragmentPlayer {
  constructor(container, notify) {
    this.container = container;
    this.notify = notify;
    this.timer = setInterval(() => this.checkEnd(), 150);
  }

  async prepare(clip) {
    clearTimeout(this.cueTimeout);
    this.clip = clip;
    this.finished = false;
    this.phase = 'loading';
    this.notify('loading', 'Preparando video…', clip);
    if (!this.ready) {
      if (!this.initializing) this.initializing = this.initialize(clip.id).finally(() => { this.initializing = null; });
      await this.initializing;
      if (this.clip !== clip) return;
    }
    this.cueTimeout = setTimeout(() => {
      if (this.clip === clip && this.phase === 'loading') {
        this.phase = 'error';
        this.notify('error', 'YouTube no confirmó el fragmento. Volvé a prepararlo o elegí otro enlace.', clip);
      }
    }, 14000);
    // loadVideoById carga el fragmento y le pide a YouTube que lo reproduzca
    // de inmediato. Si el navegador lo permite, evita una segunda interacción.
    this.player.loadVideoById({ videoId: clip.id, startSeconds: clip.start });
    if (this.player.getPlayerState() === 5) this.changed({ data: 5, target: this.player });
  }

  async initialize(id) {
    if (!['https:', 'http:'].includes(location.protocol)) throw new Error('Abrí la aplicación desde un servidor HTTP o HTTPS.');
    const yt = await iframeAPI();
    const frame = document.createElement('iframe');
    frame.title = 'Reproductor de YouTube';
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.src = `https://www.youtube.com/embed/${id}?${new URLSearchParams({ autoplay: '1', enablejsapi: '1', origin: location.origin, playsinline: '1', rel: '0' })}`;
    this.container.replaceChildren(frame);
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.player?.destroy();
        this.player = null;
        reject(new Error('El reproductor de YouTube no respondió. Revisá la conexión e intentá de nuevo.'));
      }, 15000);
      this.player = new yt.Player(frame, { events: {
        onReady: () => { clearTimeout(timeout); this.ready = true; resolve(); },
        onError: event => {
          if (!this.clip) return;
          const observed = videoId(event.target.getVideoUrl());
          if (observed && observed !== this.clip.id) return;
          clearTimeout(this.cueTimeout);
          this.phase = 'error';
          this.notify('error', errors[event.data] || `Error de YouTube (${event.data}).`, this.clip);
        },
        onAutoplayBlocked: () => this.notify('blocked', 'El navegador bloqueó el inicio. Tocá el botón del reproductor de YouTube.', this.clip),
        onStateChange: event => this.changed(event),
      } });
    });
  }

  changed({ data, target }) {
    const clip = this.clip;
    if (!clip || videoId(target.getVideoUrl()) !== clip.id) return;
    if (data === 5 && this.phase === 'loading') {
      clearTimeout(this.cueTimeout);
      this.phase = 'ready';
      this.notify('ready', 'Intentando iniciar reproducción automática…', clip);
      // El sorteo ya nació de una acción del animador. Intentamos iniciar el
      // fragmento en cuanto YouTube terminó de cargarlo, sin exigir otro clic.
      // Si el navegador aplica su política de autoplay, onAutoplayBlocked deja
      // disponible el botón Reproducir como respaldo.
      target.playVideo();
    } else if (data === 1) {
      clearTimeout(this.cueTimeout);
      const duration = target.getDuration();
      if (duration > 0 && clip.start >= duration) {
        this.phase = 'error';
        target.pauseVideo();
        this.notify('error', 'El inicio del fragmento queda fuera del video.', clip);
        return;
      }
      this.phase = 'playing';
      if (this.finished) {
        this.finished = false;
        target.seekTo(clip.start, true);
      }
      this.notify('playing', 'Reproduciendo', clip);
    } else if (data === 2 && this.phase === 'playing') {
      this.phase = 'paused';
      if (!this.finished) this.notify('paused', 'En pausa', clip);
    } else if (data === 0 && ['playing', 'paused'].includes(this.phase)) {
      this.finished = true;
      this.phase = 'ended';
      this.notify('ended', 'Terminó el fragmento.', clip);
    }
  }

  checkEnd() {
    if (this.phase !== 'playing' || !this.clip) return;
    if (this.player.getCurrentTime() >= this.clip.start + this.clip.duration) {
      this.finished = true;
      this.phase = 'ended';
      this.player.pauseVideo();
      this.notify('ended', 'Terminó el fragmento.', this.clip);
    }
  }

  play() {
    if (!this.ready || !this.clip) return;
    if (this.finished) return this.repeat();
    this.player.playVideo();
  }
  pause() { if (this.ready) this.player.pauseVideo(); }
  repeat() {
    if (!this.ready || !this.clip) return;
    this.finished = false;
    this.player.seekTo(this.clip.start, true);
    this.player.playVideo();
  }
  advance(seconds) {
    if (!this.ready || !this.clip || !['playing', 'paused'].includes(this.phase) || this.finished) return;
    const { start, duration } = this.clip;
    const end = Math.min(this.player.getDuration() || Infinity, start + duration);
    this.player.seekTo(Math.max(start, Math.min(end - 0.2, this.player.getCurrentTime() + seconds)), true);
  }
  clear() {
    clearTimeout(this.cueTimeout);
    this.clip = null;
    this.phase = 'idle';
    if (this.ready) this.player.stopVideo();
  }
}
