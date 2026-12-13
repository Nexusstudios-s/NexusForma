"""Biblioteca privada, fuera de Firebase. Archivos binarios en disco; metadatos en SQLite.
Las rutas /api/library/* requieren Firebase ID token y el plan correspondiente.
No monte la carpeta privada en nginx ni la exponga como archivos estáticos.
"""
import json
import os
import re
import shutil
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit, unquote

MAX_IMAGE = 12 * 1024 * 1024
MAX_VIDEO = 48 * 1024 * 1024
MAX_ACCOUNT = 5 * 1024 * 1024 * 1024
try:
    MAX_GLOBAL = max(256 * 1024 * 1024, int(os.environ.get('NEXUS_LIBRARY_TOTAL_BYTES', str(10 * 1024 * 1024 * 1024))))
except (ValueError, TypeError):
    MAX_GLOBAL = 10 * 1024 * 1024 * 1024
MAX_ITEMS = 500
# Reservar espacio libre para el sitio, SQLite y el propio sistema.
try:
    MIN_FREE_BYTES = max(512 * 1024 * 1024, int(os.environ.get('NEXUS_LIBRARY_MIN_FREE_BYTES', str(2 * 1024 * 1024 * 1024))))
except (ValueError, TypeError):
    MIN_FREE_BYTES = 2 * 1024 * 1024 * 1024
UUID = re.compile(r'^[0-9a-f]{32}$')


def store_dir(server):
    # Carpeta oculta: server.py tiene barrera por componente que empieza por punto.
    # Para almacenamiento persistente se puede configurar NEXUS_PRIVATE_MEDIA_DIR.
    return Path(os.environ.get('NEXUS_PRIVATE_MEDIA_DIR', str(server.ROOT / '.nexus_media_private'))).expanduser()


def init_db(server):
    with sqlite3.connect(server.USAGE_DB, timeout=15) as db:
        db.execute('''CREATE TABLE IF NOT EXISTS nx_library_assets (
            id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL,
            kind TEXT NOT NULL CHECK(kind IN ('image','video')),
            source TEXT NOT NULL CHECK(source IN ('upload','link')),
            mime TEXT NOT NULL DEFAULT '', storage_name TEXT NOT NULL DEFAULT '',
            url TEXT NOT NULL DEFAULT '', size INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL)''')
        db.execute('CREATE INDEX IF NOT EXISTS nx_library_owner ON nx_library_assets (user_id, created_at)')
        db.commit()


def allow(server, identity, handler):
    auth = handler.headers.get('Authorization', '')
    token = auth[7:].strip() if auth.startswith('Bearer ') else ''
    profile = server.read_firestore_user_profile(identity['localId'], token) or {}
    plan = str(profile.get('planId') or profile.get('plan') or '').strip().lower()
    if server.is_free_plan(profile) or plan not in ('pro', 'premium', 'studio', 'estudio'):
        handler.send_json(403, {'error': 'La Biblioteca personal requiere Pro, Premium o Estudio.'})
        return False
    return True


def get_type(prefix, mime, name):
    lower = name.lower()
    if (mime in ('image/jpeg', 'image/png', 'image/webp', 'image/gif')
        and ((mime == 'image/png' and prefix.startswith(b'\x89PNG\r\n\x1a\n'))
          or (mime == 'image/jpeg' and prefix.startswith(b'\xff\xd8\xff'))
          or (mime == 'image/gif' and prefix.startswith((b'GIF87a', b'GIF89a')))
          or (mime == 'image/webp' and prefix.startswith(b'RIFF') and prefix[8:12] == b'WEBP'))):
        return 'image', {'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif'}[mime], MAX_IMAGE
    if mime == 'video/mp4' and prefix[4:8] == b'ftyp':
        return 'video', '.mp4', MAX_VIDEO
    if mime == 'video/webm' and prefix.startswith(b'\x1a\x45\xdf\xa3'):
        return 'video', '.webm', MAX_VIDEO
    raise ValueError('Formato no admitido. Usa JPG, PNG, WebP, GIF, MP4 o WebM.')


def _row(row):
    return {k: row[k] for k in ('id', 'title', 'kind', 'source', 'mime', 'url', 'size', 'created_at')}


def handle(handler, method, server):
    path = urlsplit(handler.path).path
    if not path.startswith('/api/library/'):
        return False
    identity = handler.feedback_identity()
    if identity is None:
        return True
    if not allow(server, identity, handler):
        return True
    uid = identity['localId']
    init_db(server)
    if method == 'GET' and path == '/api/library/items':
        with sqlite3.connect(server.USAGE_DB) as db:
            db.row_factory = sqlite3.Row
            rows = db.execute('SELECT * FROM nx_library_assets WHERE user_id=? ORDER BY created_at DESC LIMIT ?', (uid, MAX_ITEMS)).fetchall()
        handler.send_json(200, {'items': [_row(row) for row in rows], 'fileLimitBytes': MAX_VIDEO, 'totalLimitBytes': MAX_ACCOUNT, 'maxItems': MAX_ITEMS})
        return True
    if method == 'POST' and path == '/api/library/upload':
        return upload(handler, server, uid)
    if method == 'POST' and path == '/api/library/links':
        return save_link(handler, server, uid)
    match = re.fullmatch(r'/api/library/(?:items|files)/([0-9a-f]{32})', path)
    if match:
        media_id = match.group(1)
        if method == 'DELETE' and path.startswith('/api/library/items/'):
            return delete(handler, server, uid, media_id)
        if method == 'GET' and path.startswith('/api/library/files/'):
            return serve_file(handler, server, uid, media_id)
    handler.send_json(404, {'error': 'Ruta desconocida.'})
    return True


def _capacity(server, uid, requested_bytes):
    """Cuota por cuenta + límite conjunto + reserva física del disco."""
    with sqlite3.connect(server.USAGE_DB, timeout=15) as db:
        count, used = db.execute('SELECT COUNT(*), COALESCE(SUM(size),0) FROM nx_library_assets WHERE user_id=?', (uid,)).fetchone()
        global_used = db.execute('SELECT COALESCE(SUM(size),0) FROM nx_library_assets').fetchone()[0]
    if count >= MAX_ITEMS or used + requested_bytes > MAX_ACCOUNT or global_used + requested_bytes > MAX_GLOBAL:
        return False
    if requested_bytes == 0:
        return True
    try:
        folder = store_dir(server)
        disk_root = folder if folder.exists() else folder.parent
        free = shutil.disk_usage(disk_root).free
        return free - requested_bytes >= MIN_FREE_BYTES
    except OSError:
        # No aceptar archivos sin poder comprobar el espacio disponible.
        return False


def upload(handler, server, uid):
    try:
        length = int(handler.headers.get('Content-Length', '0'))
    except (ValueError, TypeError):
        length = 0
    if not 1 <= length <= MAX_VIDEO:
        handler.send_json(413, {'error': 'Archivo demasiado grande. Máximo 48 MB por vídeo y 12 MB por imagen.'})
        return True
    if not _capacity(server, uid, length):
        handler.send_json(413, {'error': 'No hay capacidad suficiente: máximo 5 GB y 500 elementos por cuenta, sujeto al espacio disponible del servidor.'})
        return True
    mime = handler.headers.get('Content-Type', '').split(';')[0].lower().strip()
    title = unquote(handler.headers.get('X-Nexus-Filename', 'Archivo'))[:120]
    title = ''.join(c for c in title if ord(c) >= 32 and c not in '/\\') or 'Archivo'
    # Nunca confíes en la extensión por sí sola: comprobamos la firma binaria.
    prefix = handler.rfile.read(min(length, 16))
    try:
        kind, extension, max_bytes = get_type(prefix, mime, title)
    except ValueError as exc:
        handler.send_json(415, {'error': str(exc)})
        return True
    if length > max_bytes:
        handler.send_json(413, {'error': f'Límite de tamaño del tipo {kind} excedido.'})
        return True
    folder = store_dir(server)
    folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    identifier = uuid.uuid4().hex
    filename = identifier + extension
    tmp = folder / (identifier + '.pending')
    try:
        with open(tmp, 'xb') as f:
            os.chmod(tmp, 0o600)
            f.write(prefix)
            pending = length - len(prefix)
            while pending:
                block = handler.rfile.read(min(pending, 1024 * 1024))
                if not block:
                    raise ValueError('Se interrumpió la subida.')
                f.write(block)
                pending -= len(block)
        tmp.replace(folder / filename)
        with sqlite3.connect(server.USAGE_DB, timeout=15) as db:
            db.execute('''INSERT INTO nx_library_assets
                (id,user_id,title,kind,source,mime,storage_name,url,size,created_at)
                VALUES (?,?,?,?,?,?,?,?,?,?)''',
                (identifier, uid, title, kind, 'upload', mime, filename, '', length,
                 datetime.now(timezone.utc).isoformat()))
            db.commit()
    except (OSError, ValueError, sqlite3.Error) as exc:
        tmp.unlink(missing_ok=True)
        (folder / filename).unlink(missing_ok=True)
        handler.send_json(500, {'error': 'No se pudo almacenar el archivo en el servidor.'})
        return True
    handler.send_json(201, {'ok': True, 'id': identifier, 'kind': kind})
    return True


def save_link(handler, server, uid):
    payload = handler.feedback_read_json()
    if payload is None:
        return True
    url = str(payload.get('url') or '').strip()
    title = str(payload.get('title') or 'Vídeo enlazado').strip()[:120]
    parsed = urlsplit(url)
    if len(url) > 800 or parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password:
        handler.send_json(400, {'error': 'Usa un enlace HTTPS válido.'})
        return True
    host = parsed.hostname.lower()
    direct = bool(re.search(r'\.(?:mp4|webm)$', parsed.path, re.I))
    video_site = host in ('youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com', 'vimeo.com', 'www.vimeo.com')
    if not (direct or video_site):
        handler.send_json(400, {'error': 'Admite enlaces directos MP4/WebM, YouTube o Vimeo.'})
        return True
    if not _capacity(server, uid, 0):
        handler.send_json(413, {'error': 'Biblioteca llena o servidor sin espacio: máximo 500 elementos por cuenta.'}); return True
    identifier = uuid.uuid4().hex
    with sqlite3.connect(server.USAGE_DB, timeout=15) as db:
        db.execute('''INSERT INTO nx_library_assets
          (id,user_id,title,kind,source,mime,storage_name,url,size,created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?)''',
          (identifier, uid, title or 'Vídeo enlazado', 'video', 'link', '', '', url, 0, datetime.now(timezone.utc).isoformat()))
        db.commit()
    handler.send_json(201, {'ok': True, 'id': identifier})
    return True


def _owned(server, uid, identifier):
    with sqlite3.connect(server.USAGE_DB) as db:
        db.row_factory = sqlite3.Row
        return db.execute('SELECT * FROM nx_library_assets WHERE user_id=? AND id=?', (uid, identifier)).fetchone()


def delete(handler, server, uid, identifier):
    row = _owned(server, uid, identifier)
    if not row:
        handler.send_json(404, {'error': 'Archivo no encontrado.'}); return True
    with sqlite3.connect(server.USAGE_DB, timeout=15) as db:
        db.execute('DELETE FROM nx_library_assets WHERE id=? AND user_id=?', (identifier, uid))
        db.commit()
    if row['source'] == 'upload':
        (store_dir(server) / row['storage_name']).unlink(missing_ok=True)
    handler.send_json(200, {'ok': True})
    return True


def serve_file(handler, server, uid, identifier):
    row = _owned(server, uid, identifier)
    if not row or row['source'] != 'upload':
        handler.send_json(404, {'error': 'Archivo no encontrado.'}); return True
    filepath = store_dir(server) / row['storage_name']
    if not filepath.is_file():
        handler.send_json(404, {'error': 'El archivo ya no está disponible.'}); return True
    try:
        length = filepath.stat().st_size
        handler.send_response(200)
        handler.send_header('Content-Type', row['mime'])
        handler.send_header('X-Content-Type-Options', 'nosniff')
        handler.send_header('Content-Disposition', 'inline')
        handler.send_header('Cache-Control', 'private, no-store')
        handler.send_header('Content-Length', str(length))
        handler.end_headers()
        with filepath.open('rb') as f:
            while chunk := f.read(1024 * 1024):
                handler.wfile.write(chunk)
    except (OSError, BrokenPipeError, ConnectionResetError):
        pass
    return True
