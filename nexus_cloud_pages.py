"""Cloudflare Pages Direct Upload para Nexus Cloud.

Solo publica archivos web estáticos de proyectos aprobados. No ejecuta PHP.
Nunca acepta URLs API arbitrarias ni recibe credenciales del navegador.
"""
import base64
import hashlib
import io
import json
import mimetypes
import os
import re
import sqlite3
import uuid
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import PurePosixPath
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

ACCOUNT_ID = re.compile(r'^[0-9a-fA-F]{32}$')
ALLOWED = {'.html', '.htm', '.css', '.js', '.mjs', '.json', '.txt', '.xml', '.svg',
           '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.woff', '.woff2',
           '.ttf', '.otf', '.webmanifest', '.map', '.pdf', '.avif'}
MAX_TOTAL = 32 * 1024 * 1024
MAX_FILES = 150

class CloudflareError(Exception):
    pass


def configured():
    return (os.environ.get('NEXUS_CLOUD_PAGES_ENABLED', '') == '1'
            and bool(ACCOUNT_ID.fullmatch(os.environ.get('CLOUDFLARE_ACCOUNT_ID', '')))
            and bool(os.environ.get('CLOUDFLARE_API_TOKEN', '').strip()))


def web_sales_ready():
    return configured() and os.environ.get('NEXUS_CLOUD_WEB_SALES_READY', '') == '1'


def init_schema(db):
    columns = {r[1] for r in db.execute('PRAGMA table_info(nx_cloud_projects)')}
    for column, datatype in (
        ('cf_pages_project', "TEXT NOT NULL DEFAULT ''"),
        ('cf_pages_url', "TEXT NOT NULL DEFAULT ''"),
        ('cf_deployment_id', "TEXT NOT NULL DEFAULT ''"),
        ('cf_deployed_at', "TEXT NOT NULL DEFAULT ''"),
        ('cf_last_error', "TEXT NOT NULL DEFAULT ''"),
    ):
        if column not in columns:
            db.execute(f'ALTER TABLE nx_cloud_projects ADD COLUMN {column} {datatype}')


def _request(method, path, *, token=None, payload=None, multipart=None):
    if not configured():
        raise CloudflareError('Cloudflare Pages no está configurado en el servidor.')
    bearer = token or os.environ['CLOUDFLARE_API_TOKEN'].strip()
    if not path.startswith('/') or '://' in path or '\\' in path:
        raise CloudflareError('Ruta de Cloudflare inválida.')
    headers = {'Authorization': 'Bearer ' + bearer, 'Accept': 'application/json',
               'User-Agent': 'NexusCloud-Pages/2.0'}
    data = None
    if multipart is not None:
        boundary = 'nexus-cloud-' + uuid.uuid4().hex
        parts = []
        for name, value in multipart.items():
            if not isinstance(value, str):
                raise CloudflareError('Formulario inválido.')
            parts.append((f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n').encode())
        data = b''.join(parts) + (f'--{boundary}--\r\n').encode()
        headers['Content-Type'] = 'multipart/form-data; boundary=' + boundary
    elif payload is not None:
        data = json.dumps(payload, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
        headers['Content-Type'] = 'application/json'
    req = Request('https://api.cloudflare.com/client/v4' + path,
                  method=method, headers=headers, data=data)
    try:
        with urlopen(req, timeout=25) as response:
            raw = response.read(2 * 1024 * 1024)
    except HTTPError as error:
        try:
            detail = json.loads(error.read(16_384).decode('utf-8'))
            reasons = '; '.join(str(item.get('message',''))[:140] for item in detail.get('errors', [])[:2])
        except (ValueError, UnicodeError, AttributeError):
            reasons = ''
        if error.code in (401, 403):
            raise CloudflareError('Cloudflare rechazó el token (HTTP %s): revisa permisos Pages Edit y Account ID.' % error.code)
        raise CloudflareError('Cloudflare respondió HTTP %s. %s' % (error.code, reasons[:250]))
    except (URLError, TimeoutError, OSError):
        raise CloudflareError('No fue posible conectar con Cloudflare. Revisa la red del hosting y vuelve a intentar.')
    try:
        body = json.loads(raw)
    except (ValueError, UnicodeError):
        raise CloudflareError('Cloudflare devolvió una respuesta no válida.')
    if not isinstance(body, dict) or body.get('success') is not True:
        errors = body.get('errors', []) if isinstance(body, dict) else []
        messages = '; '.join(str(x.get('message',''))[:120] for x in errors[:2] if isinstance(x, dict))
        raise CloudflareError(('Cloudflare rechazó la operación: ' + messages)[:300])
    return body.get('result')


def project_name(row):
    # Un ID aleatorio por proyecto evita apoderarse de Workers/Pages preexistentes.
    suffix = hashlib.sha256((row['user_id'] + ':' + row['id']).encode()).hexdigest()[:14]
    return 'nxf-' + suffix + '-' + row['slug'][:26].strip('-')


def static_assets(raw):
    if len(raw) > 8 * 1024 * 1024:
        raise ValueError('El archivo ZIP supera los 8 MB permitidos.')
    files = {}
    total = 0
    try:
        archive = zipfile.ZipFile(io.BytesIO(raw))
    except (zipfile.BadZipFile, ValueError):
        raise ValueError('Debes subir un ZIP válido.')
    with archive:
        for info in archive.infolist():
            name = info.filename.replace('\\', '/')
            parts = PurePosixPath(name).parts
            if info.is_dir():
                continue
            if (not name or len(name) > 230 or name.startswith('/') or
                any(p in ('..', '.', '') for p in parts) or
                any(p.startswith('.') for p in parts) or
                (info.external_attr >> 16) & 0o170000 == 0o120000):
                raise ValueError('ZIP con rutas, ficheros ocultos o enlaces prohibidos.')
            if any(p in ('functions', 'node_modules', '.git') for p in parts):
                raise ValueError('Solo se permiten archivos estáticos, sin funciones de servidor.')
            lower = name.lower()
            ext = PurePosixPath(lower).suffix
            if ext == '.php':
                raise ValueError('PHP no funciona en Cloudflare Pages. Sube solo HTML, CSS y JavaScript.')
            if ext not in ALLOWED or lower in ('_worker.js', '_routes.json', '_headers', '_redirects'):
                raise ValueError('Archivo no permitido para hosting estático: ' + name[:80])
            if lower in files:
                raise ValueError('Hay nombres de archivos duplicados.')
            total += info.file_size
            if info.file_size > 8 * 1024 * 1024 or total > MAX_TOTAL or len(files) >= MAX_FILES:
                raise ValueError('El sitio excede los límites de 150 archivos o 32 MB descomprimidos.')
            if info.file_size > 100_000 and info.file_size / max(info.compress_size, 1) > 150:
                raise ValueError('Archivo ZIP con compresión sospechosa.')
            # Verificar CRC y contenido: no ejecutar nunca el archivo.
            files[lower] = (name, archive.read(info))
    if 'index.html' not in files:
        raise ValueError('Incluye un index.html en la raíz del ZIP.')
    return {real: blob for real, blob in files.values()}


def deploy_to_cloudflare(row, assets, existing_project='', on_create=None):
    account_id = os.environ['CLOUDFLARE_ACCOUNT_ID']
    name = existing_project or project_name(row)
    prefix = '/accounts/' + account_id + '/pages/projects'
    if not existing_project:
        # No se reutilizan proyectos ajenos si su nombre ya existe.
        response = _request('POST', prefix, payload={'name': name, 'production_branch': 'main'})
        name = response.get('name', name)
        if name != project_name(row):
            raise CloudflareError('El nombre del proyecto creado no coincide con el esperado.')
        if on_create:
            on_create(name)
    result_url = 'https://' + name + '.pages.dev'
    jwt_response = _request('GET', prefix + '/' + quote(name) + '/upload-token')
    jwt = (jwt_response or {}).get('jwt', '')
    if not jwt:
        raise CloudflareError('Cloudflare no devolvió autorización para subir archivos.')
    manifest = {}
    hashed = {}
    for filename, blob in assets.items():
        h = hashlib.md5(blob).hexdigest()  # Formato de hash de contenido de Pages.
        manifest[filename] = h
        hashed[h] = (blob, mimetypes.guess_type(filename)[0] or 'application/octet-stream')
    missing = _request('POST', '/pages/assets/check-missing', token=jwt, payload={'hashes': list(hashed)})
    if not isinstance(missing, list):
        raise CloudflareError('Cloudflare no confirmó qué archivos faltan.')
    for start in range(0, len(missing), 20):
        batch = []
        for h in missing[start:start+20]:
            if h not in hashed:
                raise CloudflareError('Cloudflare pidió un hash que no corresponde a los archivos.')
            blob, mime = hashed[h]
            batch.append({'key': h, 'value': base64.b64encode(blob).decode(),
                          'base64': True, 'metadata': {'contentType': mime}})
        _request('POST', '/pages/assets/upload', token=jwt, payload=batch)
    # Registra los hashes para reducir transferencias en futuros despliegues.
    _request('POST', '/pages/assets/upsert-hashes', token=jwt, payload={'hashes':list(hashed)})
    deployment = _request('POST', prefix + '/' + quote(name) + '/deployments',
                          multipart={'branch': 'main', 'manifest': json.dumps(manifest, separators=(',', ':')),
                                     'commit_message': 'Nexus Cloud - sitio estatico'})
    return {'project': name, 'url': result_url,
            'deployment_id': str((deployment or {}).get('id', ''))}


def handle_cloudflare(handler, method, server, identity, admin, dbopen, schema, body, send, notice):
    """Rutas autenticadas; True solo si esta función responde."""
    from urllib.parse import urlsplit
    path = urlsplit(handler.path).path
    if path == '/api/cloud/pages/config' and method == 'GET':
        return send(handler, 200, {'configured': configured(), 'salesReady': web_sales_ready(),
                                   'provider': 'Cloudflare Pages', 'port': 443,
                                   'portDescription': 'HTTPS estándar compartido: no hay IP/puerto dedicado por cliente',
                                   'staticOnly': True,
                                   'customDomainAvailable': os.environ.get('NEXUS_CLOUD_CUSTOM_DOMAINS') == '1'})
    if path == '/api/cloud/admin/pages/demo' and method == 'POST':
        if not admin:
            return send(handler, 403, {'error': 'Solo el administrador puede crear proyectos de prueba.'})
        schema(server)
        with dbopen(server) as db:
            uid = identity['localId']
            count = db.execute("SELECT COUNT(*) FROM nx_cloud_projects WHERE user_id=? AND slug LIKE 'demo-%'", (uid,)).fetchone()[0]
            if count >= 3:
                return send(handler, 429, {'error': 'Límite de tres proyectos de prueba por administrador.'})
            ident = uuid.uuid4().hex
            slug = 'demo-' + ident[:8]
            db.execute('''INSERT INTO nx_cloud_projects(id,user_id,name,slug,category,paid_until,status,created_at)
                      VALUES(?,?,?,?,?,?,?,?)''', (ident, uid, 'Prueba de sitio Cloudflare', slug, 'web',
                     (datetime.now(timezone.utc)+timedelta(days=7)).isoformat(),
                     'awaiting_provision', datetime.now(timezone.utc).isoformat()))
            notice(db, uid, 'Proyecto de prueba creado. Sube archivos estáticos y publica cuando configures Cloudflare Pages.')
        return send(handler, 201, {'ok': True, 'projectId': ident, 'demo': True})
    if path == '/api/cloud/admin/pages/domain' and method == 'POST':
        if not admin:
            return send(handler, 403, {'error': 'Solo el administrador puede asignar subdominios.'})
        if not configured() or os.environ.get('NEXUS_CLOUD_CUSTOM_DOMAINS') != '1':
            return send(handler, 503, {'error': 'Activa NEXUS_CLOUD_CUSTOM_DOMAINS=1 tras verificar tu zona en Cloudflare.'})
        data = body(handler, 2048)
        pid = str((data or {}).get('projectId', ''))
        if not re.fullmatch('[0-9a-f]{32}', pid):
            return send(handler, 400, {'error': 'Proyecto inválido.'})
        schema(server)
        with dbopen(server) as db:
            row = db.execute('SELECT * FROM nx_cloud_projects WHERE id=? AND category="web"', (pid,)).fetchone()
            if not row or not row['cf_pages_project']:
                return send(handler, 404, {'error': 'El proyecto debe estar publicado antes de agregar dominio.'})
            host = row['slug'][:27].strip('-') + '-' + row['id'][:6] + '.nexusforms.lat'
            existing = db.execute('SELECT 1 FROM nx_cloud_projects WHERE domain=? AND id<>?', (host, pid)).fetchone()
            if existing:
                return send(handler, 409, {'error': 'El subdominio ya está asignado.'})
            if row['domain'] == host:
                return send(handler, 200, {'ok': True, 'domain': host, 'status': 'already_requested'})
        try:
            account = os.environ['CLOUDFLARE_ACCOUNT_ID']
            url = '/accounts/' + account + '/pages/projects/' + quote(row['cf_pages_project']) + '/domains'
            result = _request('POST', url, payload={'name': host}) or {}
        except CloudflareError as error:
            return send(handler, 502, {'error': str(error)[:280]})
        with dbopen(server) as db:
            db.execute('UPDATE nx_cloud_projects SET domain=? WHERE id=?', (host, pid))
            notice(db, row['user_id'], 'Se solicitó un subdominio: ' + host + '. Su activación depende de DNS y SSL.')
        return send(handler, 200, {'ok': True, 'domain': host, 'status': result.get('status', 'pending'),
                                   'message': 'Subdominio solicitado. Revisa su validación, DNS y HTTPS en Cloudflare.'})
    if path != '/api/cloud/pages/deploy' or method != 'POST':
        return False
    data = body(handler, 2048)
    if not isinstance(data, dict):
        return send(handler, 400, {'error': 'Petición inválida.'})
    pid = str(data.get('projectId', ''))
    if not re.fullmatch('[0-9a-f]{32}', pid):
        return send(handler, 400, {'error': 'ID de proyecto inválido.'})
    if not configured():
        return send(handler, 503, {'error': 'El administrador todavía no ha configurado Cloudflare Pages.'})
    if not admin and os.environ.get('NEXUS_CLOUD_PAGES_ALLOW_USER_PUBLISH') != '1':
        return send(handler, 403, {'error': 'La publicación de clientes está desactivada hasta terminar las pruebas.'})
    schema(server)
    if not admin:
        import nexus_cloud
        header = handler.headers.get('Authorization', '')
        token = header[7:].strip() if header.startswith('Bearer ') else ''
        profile = server.read_firestore_user_profile(identity['localId'], token) or {}
        with dbopen(server) as check_db:
            if not nexus_cloud.can_access(profile, check_db, identity['localId'], server):
                return send(handler, 403, {'error': 'Solo Premium o Gratis con un comprobante aprobado pueden publicar páginas.'})
    with dbopen(server) as db:
        row = db.execute('SELECT * FROM nx_cloud_projects WHERE id=? AND user_id=?', (pid, identity['localId'])).fetchone()
        if row is None:
            return send(handler, 404, {'error': 'Proyecto no encontrado.'})
        if row['category'] != 'web':
            return send(handler, 400, {'error': 'Cloudflare Pages solo aloja sitios web estáticos.'})
        if datetime.fromisoformat(row['paid_until']) <= datetime.now(timezone.utc):
            return send(handler, 403, {'error': 'La suscripción o prueba ha vencido.'})
        if not row['archive_file']:
            return send(handler, 400, {'error': 'Primero sube un ZIP o archivos de la web.'})
        if row['status'] == 'deploying':
            return send(handler, 409, {'error': 'Ya existe una publicación en curso.'})
        # El origen de los ficheros es una ruta privada construida por el servidor.
        filename = row['archive_file']
        if not re.fullmatch(r'[0-9a-f]{32}\.zip', filename):
            return send(handler, 400, {'error': 'Archivo del proyecto inválido.'})
        private = os.environ.get('NEXUS_CLOUD_PRIVATE_DIR', str(server.ROOT / '.nexus_cloud_private'))
        from pathlib import Path
        local = Path(private).expanduser() / filename
        try:
            raw = local.read_bytes()
            assets = static_assets(raw)
        except (ValueError, OSError, zipfile.BadZipFile) as error:
            return send(handler, 400, {'error': str(error)[:220]})
        db.execute('BEGIN IMMEDIATE')
        updated = db.execute("UPDATE nx_cloud_projects SET status='deploying',cf_last_error='' WHERE id=? AND user_id=? AND status!='deploying'",
                             (pid, identity['localId']))
        if updated.rowcount != 1:
            db.rollback()
            return send(handler, 409, {'error': 'Publicación ya iniciada.'})
        previous = row['cf_pages_project']
    try:
        def record_created(name):
            with dbopen(server) as db:
                db.execute('UPDATE nx_cloud_projects SET cf_pages_project=? WHERE id=? AND user_id=?',
                           (name, pid, identity['localId']))
        published = deploy_to_cloudflare(row, assets, previous, record_created)
    except (CloudflareError, ValueError) as error:
        message = str(error)[:280]
        with dbopen(server) as db:
            db.execute("UPDATE nx_cloud_projects SET status='deploy_failed',cf_last_error=? WHERE id=? AND user_id=?",
                       (message, pid, identity['localId']))
        return send(handler, 502, {'error': message, 'retryable': True})
    with dbopen(server) as db:
        db.execute('''UPDATE nx_cloud_projects SET status='published',hostname=?,port=443,
                   cf_pages_project=?,cf_pages_url=?,cf_deployment_id=?,cf_deployed_at=?,cf_last_error=''
                   WHERE id=? AND user_id=?''', (published['project'] + '.pages.dev',
                      published['project'], published['url'], published['deployment_id'],
                      datetime.now(timezone.utc).isoformat(), pid, identity['localId']))
        notice(db, identity['localId'], 'Tu web se publicó en Cloudflare Pages: '+published['url'])
    return send(handler, 200, {'ok': True, 'url': published['url'], 'port': 443,
                                'message': 'Despliegue enviado a Cloudflare Pages. La URL puede tardar en estar disponible.'})


def cleanup_expired(server):
    """Retira sitios de Pages vencidos; se ejecuta en el backend, nunca en el navegador."""
    if not configured():
        return 0
    import nexus_cloud
    nexus_cloud.schema(server)
    utc = datetime.now(timezone.utc)
    with nexus_cloud.open_db(server) as db:
        expired = db.execute('''SELECT id,user_id,slug,cf_pages_project FROM nx_cloud_projects
                     WHERE category='web' AND cf_pages_project<>'' AND paid_until<=?
                       AND status IN ('published','deploy_failed','expired_cleanup_failed')
                     ORDER BY paid_until LIMIT 30''', (utc.isoformat(),)).fetchall()
    suspended = 0
    for row in expired:
        name = row['cf_pages_project']
        if name != project_name(row):
            # Nunca borrar proyectos ajenos o asignaciones introducidas manualmente.
            continue
        try:
            _request('DELETE', '/accounts/' + os.environ['CLOUDFLARE_ACCOUNT_ID'] +
                     '/pages/projects/' + quote(name))
        except CloudflareError as error:
            with nexus_cloud.open_db(server) as db:
                db.execute("UPDATE nx_cloud_projects SET status='expired_cleanup_failed',cf_last_error=? WHERE id=? AND paid_until<=?",
                           ('No se pudo suspender sitio vencido: '+str(error)[:180], row['id'], datetime.now(timezone.utc).isoformat()))
            continue
        with nexus_cloud.open_db(server) as db:
            still_expired = bool(db.execute('SELECT 1 FROM nx_cloud_projects WHERE id=? AND paid_until<=?',
                                         (row['id'],datetime.now(timezone.utc).isoformat())).fetchone())
            db.execute("""UPDATE nx_cloud_projects SET status=?,cf_pages_project='',
                       cf_pages_url='',cf_deployment_id='',hostname='',port=0,domain='',
                       cf_last_error='' WHERE id=?""",
                       ('expired' if still_expired else 'awaiting_provision',row['id']))
            nexus_cloud.notice(db,row['user_id'],
                ('Tu sitio web venció y se retiró de Cloudflare Pages. El archivo sigue guardado.' if still_expired
                 else 'Tu web debe publicarse de nuevo tras renovar el plan. Abre NexusCloud.html.'))
        suspended += 1
    return suspended
