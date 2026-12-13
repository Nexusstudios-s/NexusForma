/** Diálogos compartidos para Biblioteca histórica (Firestore) y personal (Python).
 *  No realizan operaciones: la eliminación la ejecuta el módulo propietario solo tras confirmar.
 */
let previewDialog = null;
let confirmDialog = null;

function baseDialog(className, titleId) {
  const dialog = document.createElement('dialog');
  dialog.className = `nx-lib-modal ${className}`;
  dialog.setAttribute('aria-labelledby', titleId);
  const shell = document.createElement('section');
  shell.className = 'nx-lib-modal-shell';
  const head = document.createElement('header');
  head.className = 'nx-lib-modal-head';
  const heading = document.createElement('div');
  const eyebrow = document.createElement('span');
  eyebrow.className = 'nx-lib-modal-eyebrow';
  eyebrow.textContent = 'NEXUS FORMA  ·  BIBLIOTECA';
  const title = document.createElement('h2');
  title.id = titleId;
  heading.append(eyebrow, title);
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'nx-lib-modal-x';
  close.setAttribute('aria-label', 'Cerrar ventana');
  close.textContent = '×';
  close.addEventListener('click', () => dialog.close());
  head.append(heading, close);
  shell.append(head);
  dialog.append(shell);
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  document.body.append(dialog);
  return {dialog, shell, title};
}

function getPreviewDialog() {
  if (!previewDialog) {
    const parts = baseDialog('nx-lib-preview-modal', 'nxLibPreviewTitle');
    const stage = document.createElement('div');
    stage.className = 'nx-lib-preview-stage';
    const footer = document.createElement('footer');
    footer.className = 'nx-lib-modal-footer';
    const caption = document.createElement('p');
    caption.className = 'nx-lib-modal-caption';
    caption.textContent = 'Vista ampliada · contenido de tu biblioteca';
    const dismiss = document.createElement('button');
    dismiss.className = 'nx-lib-secondary';
    dismiss.type = 'button';
    dismiss.textContent = 'Cerrar vista';
    dismiss.addEventListener('click', () => parts.dialog.close());
    footer.append(caption, dismiss);
    parts.shell.append(stage, footer);
    parts.dialog.addEventListener('close', () => {
      // Detener vídeos/iframes al cerrar y liberar las referencias de la vista.
      if (!parts.dialog.open) stage.replaceChildren();
    });
    previewDialog = {...parts, stage};
  }
  return previewDialog;
}

export function showLibraryPreview({title = 'Archivo de Nexus', kind = 'image', src = '', render = null} = {}) {
  const {dialog, stage, title: heading} = getPreviewDialog();
  if (dialog.open) dialog.close();
  heading.textContent = String(title || 'Archivo de Nexus').slice(0, 220);
  stage.replaceChildren();
  if (typeof render === 'function') {
    render(stage);
  } else if (typeof src === 'string' && src) {
    const media = document.createElement(kind === 'video' ? 'video' : 'img');
    media.src = src;
    if (kind === 'video') {
      media.controls = true;
      media.playsInline = true;
      media.preload = 'metadata';
    } else {
      media.alt = title;
      media.decoding = 'async';
    }
    stage.append(media);
  } else {
    stage.textContent = 'Este archivo no tiene una vista previa disponible.';
  }
  dialog.showModal();
}

function getConfirmDialog() {
  if (!confirmDialog) {
    const parts = baseDialog('nx-lib-delete-modal', 'nxLibDeleteTitle');
    const content = document.createElement('div');
    content.className = 'nx-lib-delete-content';
    const symbol = document.createElement('span');
    symbol.className = 'nx-lib-delete-symbol';
    symbol.setAttribute('aria-hidden', 'true');
    symbol.textContent = '⌫';
    const question = document.createElement('p');
    question.className = 'nx-lib-delete-question';
    const note = document.createElement('p');
    note.className = 'nx-lib-delete-note';
    note.textContent = 'Esta acción no se puede deshacer. Tus demás fotos y vídeos permanecerán intactos.';
    const footer = document.createElement('footer');
    footer.className = 'nx-lib-delete-actions';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'nx-lib-secondary';
    cancel.textContent = 'Conservar archivo';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'nx-lib-danger';
    remove.textContent = 'Sí, eliminar';
    content.append(symbol, question, note);
    footer.append(cancel, remove);
    parts.shell.append(content, footer);
    confirmDialog = {...parts, question, cancel, remove};
  }
  return confirmDialog;
}

export function confirmLibraryDelete({title = 'este archivo'} = {}) {
  const state = getConfirmDialog();
  if (state.dialog.open) return Promise.resolve(false);
  state.title.textContent = '¿Eliminar de tu biblioteca?';
  state.question.textContent = `Se eliminará “${String(title).slice(0, 180)}” de tu biblioteca.`;
  return new Promise(resolve => {
    let accepted = false;
    const accept = () => { accepted = true; state.dialog.close(); };
    const cancel = () => state.dialog.close();
    const end = () => {
      state.cancel.removeEventListener('click', cancel);
      state.remove.removeEventListener('click', accept);
      state.dialog.removeEventListener('close', end);
      resolve(accepted);
    };
    state.cancel.addEventListener('click', cancel);
    state.remove.addEventListener('click', accept);
    state.dialog.addEventListener('close', end);
    state.dialog.showModal();
    state.cancel.focus();
  });
}
