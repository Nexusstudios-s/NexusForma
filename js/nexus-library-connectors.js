/** Nexus Forma · Biblioteca personal (sin Complementos). */
import {auth, authReady} from './firebase.js';
import {showLibraryPreview, confirmLibraryDelete} from './nexus-library-modals.js';

const $ = selector => document.querySelector(selector);
const filesInput = $('#nxLibraryFiles');
const grid = $('#nxLibraryPersonalGrid');
const status = $('#nxLibraryStatus');
let mediaObjectUrls = [];

async function authorizedFetch(url, options = {}) {
  await authReady;
  const user = auth.currentUser;
  if (!user) throw new Error('Inicia sesión para usar esta función.');
  const headers = {...(options.headers || {}), Authorization: `Bearer ${await user.getIdToken()}`};
  const response = await fetch(url, {...options, headers, credentials:'same-origin'});
  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Solicitud fallida (${response.status}).`);
  }
  return response;
}

function flash(message, error = false) {
  if (!status) return;
  status.textContent = message;
  status.classList.toggle('is-error', Boolean(error));
}

function clearMediaUrls() {
  for (const link of mediaObjectUrls) URL.revokeObjectURL(link);
  mediaObjectUrls = [];
}

async function blobUrl(entry) {
  const response = await authorizedFetch('/api/library/files/' + encodeURIComponent(entry.id));
  const objectUrl = URL.createObjectURL(await response.blob());
  mediaObjectUrls.push(objectUrl);
  return objectUrl;
}

function safeExternalUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch { return null; }
}

function openLinkedVideo(entry) {
  const external = safeExternalUrl(entry.url);
  if (!external) return flash('El enlace ya no es válido.', true);
  const url = new URL(external);
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);
  const youtube = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtu.be', 'www.youtube-nocookie.com', 'youtube-nocookie.com'].includes(host);
  const ytId = youtube ? (host.endsWith('youtu.be') ? parts[0] : url.searchParams.get('v') || (['shorts', 'live', 'embed'].includes(parts[0]) ? parts[1] : null)) : null;
  const vimeo = ['vimeo.com', 'www.vimeo.com'].includes(host);
  const vimeoId = vimeo ? parts.at(-1) : null;
  const ytEmbed = /^[A-Za-z0-9_-]{11}$/.test(ytId || '') ? `https://www.youtube-nocookie.com/embed/${ytId}?rel=0` : null;
  const viEmbed = /^[0-9]{6,14}$/.test(vimeoId || '') ? `https://player.vimeo.com/video/${vimeoId}` : null;
  showLibraryPreview({title: entry.title || 'Vídeo guardado', kind: 'video', render(stage) {
    stage.classList.add('nx-lib-video-stage');
    const wrapper = document.createElement('div');
    wrapper.className = 'nx-lib-external-video';
    const poster = document.createElement('div');
    poster.className = 'nx-lib-video-poster';
    if (ytEmbed) {
      const image = document.createElement('img');
      image.src = `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
      image.alt = '';
      image.loading = 'lazy';
      poster.append(image);
    }
    if (ytEmbed || viEmbed) {
      const play = document.createElement('button');
      play.className = 'nx-lib-play-video';
      play.type = 'button';
      play.textContent = '▶  Reproducir aquí';
      play.addEventListener('click', () => {
        const iframe = document.createElement('iframe');
        iframe.title = 'Reproductor del vídeo enlazado';
        iframe.src = ytEmbed || viEmbed;
        iframe.allow = 'accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen';
        iframe.setAttribute('allowfullscreen', '');
        iframe.referrerPolicy = 'strict-origin-when-cross-origin';
        iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups');
        poster.replaceChildren(iframe);
        play.remove();
      }, {once: true});
      poster.append(play);
    } else if (/\.(mp4|webm)$/i.test(url.pathname)) {
      const video = document.createElement('video');
      video.src = external;
      video.controls = true;
      video.playsInline = true;
      video.preload = 'metadata';
      poster.append(video);
    } else {
      const symbol = document.createElement('span');
      symbol.className = 'nx-lib-video-symbol';
      symbol.textContent = '▶';
      poster.append(symbol);
    }
    const description = document.createElement('p');
    description.className = 'nx-lib-external-note';
    description.textContent = 'Guardado en tu biblioteca como enlace. El vídeo sigue alojado en su plataforma original; algunos autores desactivan la reproducción integrada.';
    const link = document.createElement('a');
    link.className = 'nx-lib-open-external';
    link.href = external;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = ytEmbed ? 'Ver en YouTube ↗' : viEmbed ? 'Ver en Vimeo ↗' : 'Abrir vídeo original ↗';
    wrapper.append(poster, description, link);
    stage.append(wrapper);
  }});
}

function filename(entry) {
  const fromName = String(entry.title || 'archivo').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 90);
  const ext = entry.mime === 'video/webm' ? '.webm'
    : entry.mime === 'video/mp4' ? '.mp4' : entry.mime === 'image/webp' ? '.webp'
    : entry.mime === 'image/png' ? '.png' : entry.mime === 'image/gif' ? '.gif' : '.jpg';
  return /\.[a-z]{2,5}$/i.test(fromName) ? fromName : fromName + ext;
}

async function downloadPrivate(entry) {
  const url = await blobUrl(entry);
  const element = document.createElement('a');
  element.href = url;
  element.download = filename(entry);
  document.body.appendChild(element);
  element.click();
  element.remove();
}

async function openPrivate(entry, target) {
  target.replaceChildren();
  const loading = document.createElement('span');
  loading.textContent = 'Cargando archivo privado…';
  target.append(loading);
  try {
    const source = await blobUrl(entry);
    target.replaceChildren();
    if (entry.kind === 'video') {
      const video = document.createElement('video');
      video.src = source;
      video.controls = true;
      video.playsInline = true;
      video.preload = 'metadata';
      target.append(video);
    } else {
      const img = document.createElement('img');
      img.src = source;
      img.alt = entry.title || 'Foto personal';
      img.loading = 'lazy';
      target.append(img);
    }
  } catch (error) {
    target.textContent = error.message;
  }
}

function renderPersonalFiles(items) {
  if (!grid) return;
  clearMediaUrls();
  grid.replaceChildren();
  if (!items.length) {
    const empty = document.createElement('p');
    empty.className = 'library-empty';
    empty.textContent = 'Aquí aparecerán las fotos y vídeos que subas desde tu equipo o por URL.';
    grid.append(empty);
    return;
  }
  for (const entry of items) {
    const card = document.createElement('article');
    card.className = 'nx-personal-file-card';
    const preview = document.createElement('div');
    preview.className = 'nx-personal-file-preview';
    const placeholder = document.createElement('span');
    placeholder.className = 'nx-personal-file-symbol';
    placeholder.textContent = entry.kind === 'video' ? '▶' : '◈';
    preview.append(placeholder);
    const info = document.createElement('div');
    info.className = 'nx-personal-file-meta';
    const name = document.createElement('strong');
    name.textContent = entry.title || 'Archivo sin nombre';
    const detail = document.createElement('small');
    detail.textContent = `${entry.source === 'link' ? 'Enlace externo' : 'Archivo privado'} · ${entry.kind === 'video' ? 'Vídeo' : 'Imagen'}${entry.size ? ' · ' + (entry.size / 1048576).toFixed(1) + ' MB' : ''}`;
    info.append(name, detail);
    const actions = document.createElement('div');
    actions.className = 'nx-personal-file-controls';
    const open = document.createElement('button');
    open.type = 'button';
    open.textContent = 'Ver';
    open.addEventListener('click', async () => {
      if (entry.source === 'link') {
        openLinkedVideo(entry);
      } else {
        try {
          const src = await blobUrl(entry);
          showLibraryPreview({title: entry.title || 'Archivo privado', kind: entry.kind, src});
        } catch (error) { flash(error.message, true); }
      }
    });
    actions.append(open);
    if (entry.source === 'upload') {
      const download = document.createElement('button');
      download.type = 'button';
      download.textContent = 'Descargar';
      download.addEventListener('click', async () => {
        download.disabled = true;
        try { await downloadPrivate(entry); }
        catch (error) { flash(error.message, true); }
        finally { download.disabled = false; }
      });
      actions.append(download);
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Eliminar';
    remove.className = 'nx-personal-file-delete';
    remove.addEventListener('click', async () => {
      if (!await confirmLibraryDelete({title: entry.title || 'este archivo'})) return;
      remove.disabled = true;
      try {
        await authorizedFetch('/api/library/items/' + encodeURIComponent(entry.id), {method: 'DELETE'});
        flash('Archivo eliminado.');
        await loadPersonalFiles();
      } catch (error) {
        flash(error.message, true);
        remove.disabled = false;
      }
    });
    actions.append(remove);
    card.append(preview, info, actions);
    grid.append(card);
    if (entry.source === 'upload' && entry.kind === 'image') {
      const observer = new IntersectionObserver(([target]) => {
        if (!target.isIntersecting) return;
        observer.disconnect();
        // La carga de miniaturas es asincrónica, pero NO debe abrir el modal.
        // openPrivate muestra la imagen dentro de la tarjeta, no en una ventana.
        void openPrivate(entry, preview);
      }, {rootMargin: '150px'});
      observer.observe(preview);
    }
  }
}

async function loadPersonalFiles() {
  if (!grid) return;
  grid.replaceChildren();
  const placeholder = document.createElement('p');
  placeholder.className = 'library-empty';
  placeholder.textContent = 'Cargando archivos personales…';
  grid.append(placeholder);
  try {
    const response = await authorizedFetch('/api/library/items');
    const data = await response.json();
    renderPersonalFiles(data.items || []);
    const total = Number(data.totalLimitBytes || 0);
    flash(`${(data.items || []).length} elementos · máximo ${total >= 1024**3 ? (total/1024**3).toFixed(0)+' GB' : '5 GB'} por cuenta (según espacio disponible).`);
  } catch (error) {
    grid.replaceChildren();
    flash(error.message, true);
  }
}

filesInput?.addEventListener('change', async () => {
  const items = [...(filesInput.files || [])];
  filesInput.value = '';
  if (!items.length) return;
  filesInput.disabled = true;
  try {
    let done = 0;
    for (const file of items) {
      flash(`Subiendo ${done + 1} de ${items.length}: ${file.name}`);
      if (!['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm'].includes(file.type)) {
        throw new Error(`Formato no admitido: ${file.name}`);
      }
      const maxSize = file.type.startsWith('image/') ? 12 * 1048576 : 48 * 1048576;
      if (file.size > maxSize) throw new Error(`${file.name} supera el límite de tamaño.`);
      await authorizedFetch('/api/library/upload', {
        method: 'POST',
        headers: {'Content-Type': file.type, 'X-Nexus-Filename': encodeURIComponent(file.name)},
        body: file,
      });
      done++;
    }
    await loadPersonalFiles();
    flash(`Se guardaron ${done} archivos en tu servidor.`);
  } catch (error) { flash(error.message, true); }
  finally { filesInput.disabled = false; }
});

$('#nxLibraryLinkForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('#nxLibraryLinkUrl');
  const url = String(input.value || '').trim();
  const submit = $('#nxLibraryLinkForm button[type=submit]');
  if (submit) submit.disabled = true;
  try {
    await authorizedFetch('/api/library/links', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({url, title: /^https:\/\/(?:www\.|m\.|music\.)?youtube\.com|^https:\/\/youtu\.be/i.test(url) ? 'Vídeo guardado de YouTube' : 'Vídeo añadido por enlace'}),
    });
    input.value = '';
    await loadPersonalFiles();
    flash('Enlace de vídeo guardado.');
  } catch (error) { flash(error.message, true); }
  finally { if (submit) submit.disabled = false; }
});


window.addEventListener('nexus-view-changed', event => {
  if (event.detail?.view === 'library') loadPersonalFiles();
  else clearMediaUrls();
});
if ($('#view-library')?.classList.contains('active')) loadPersonalFiles();
