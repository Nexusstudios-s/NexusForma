"""Conectores OAuth reales para Nexus Forma: Gmail/Drive y GitHub (solo lectura).
Requieren CLIENT_ID/SECRET, HTTPS, consentimiento del usuario y clave Fernet.
No se conecta ni recolecta información sanitaria: Health se señala como no disponible.
"""
import hashlib
import json
import os
import secrets
import sqlite3
import time
from datetime import datetime, timezone
from urllib.parse import urlencode, urlsplit, parse_qs, quote
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

PROVIDERS = {
    'gmail': {'label': 'Gmail', 'kind': 'google', 'scope': 'https://www.googleapis.com/auth/gmail.metadata'},
    'drive': {'label': 'Google Drive', 'kind': 'google', 'scope': 'https://www.googleapis.com/auth/drive.metadata.readonly'},
    'github': {'label': 'GitHub', 'kind': 'github', 'scope': 'read:user'},
}


def public_base():
    base = os.environ.get('NEXUS_PUBLIC_URL', '').rstrip('/')
    parsed = urlsplit(base)
    return base if parsed.scheme == 'https' and parsed.hostname and not parsed.username and not parsed.password and not parsed.path else ''


def credentials(provider):
    prefix = 'NEXUS_GITHUB' if provider == 'github' else 'NEXUS_GOOGLE'
    return (os.environ.get(prefix + '_CLIENT_ID', '').strip(), os.environ.get(prefix + '_CLIENT_SECRET', '').strip())


def cipher():
    try:
        from cryptography.fernet import Fernet
        key = os.environ.get('NEXUS_CONNECTOR_ENCRYPTION_KEY', '').strip()
        return Fernet(key.encode()) if key else None
    except (ValueError, ImportError):
        return None


def ready(provider):
    client, secret = credentials(provider)
    return bool(public_base() and client and secret and cipher())


def schema(server):
    with sqlite3.connect(server.USAGE_DB, timeout=15) as db:
        db.executescript('''
          CREATE TABLE IF NOT EXISTS nx_oauth_states (
            state_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL,
            provider TEXT NOT NULL, expires_at INTEGER NOT NULL);
          CREATE TABLE IF NOT EXISTS nx_oauth_links (
            user_id TEXT NOT NULL, provider TEXT NOT NULL,
            access_token TEXT NOT NULL, refresh_token TEXT NOT NULL DEFAULT '',
            expires_at INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL,
            PRIMARY KEY(user_id,provider));
        ''')


def connector_flags(server):
    # Deshabilitado por defecto para todos; únicamente el administrador puede activar.
    with sqlite3.connect(server.USAGE_DB, timeout=15) as db:
        db.execute('''CREATE TABLE IF NOT EXISTS nx_connector_flags (
            provider TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 0)''')
        rows = db.execute('SELECT provider,enabled FROM nx_connector_flags').fetchall()
    return {provider: bool(enabled) for provider, enabled in rows if provider in PROVIDERS}


def connector_enabled(server, provider):
    return bool(connector_flags(server).get(provider, False))


def admin_settings(handler, method, server, identity):
    if not server.feedback_is_admin(identity):
        handler.send_json(403, {'error': 'Solo administradores pueden activar complementos.'})
        return True
    if method == 'GET':
        flags = connector_flags(server)
        handler.send_json(200, {'providers': [
            {'id': name, 'name': meta['label'], 'enabled': flags.get(name, False),
             'configured': ready(name)} for name, meta in PROVIDERS.items()]})
        return True
    if method != 'POST':
        handler.send_json(405, {'error': 'Método no permitido.'})
        return True
    data = handler.feedback_read_json()
    if data is None: return True
    selected = data.get('providers') if isinstance(data, dict) else None
    if not isinstance(selected, dict) or set(selected) != set(PROVIDERS) or any(type(value) is not bool for value in selected.values()):
        handler.send_json(400, {'error': 'Elige un estado válido para Gmail, Drive y GitHub.'})
        return True
    missing = [PROVIDERS[key]['label'] for key, enabled in selected.items() if enabled and not ready(key)]
    if missing:
        handler.send_json(409, {'error': 'Configura OAuth y la clave de cifrado antes de activar: ' + ', '.join(missing)})
        return True
    with sqlite3.connect(server.USAGE_DB, timeout=15) as db:
        db.execute('BEGIN IMMEDIATE')
        for name, enabled in selected.items():
            db.execute('''INSERT INTO nx_connector_flags(provider,enabled) VALUES (?,?)
                ON CONFLICT(provider) DO UPDATE SET enabled=excluded.enabled''', (name,int(enabled)))
        db.commit()
    handler.send_json(200, {'ok': True, 'providers': selected})
    return True


def _json_request(url, method='GET', payload=None, headers=None):
    headers = {'Accept': 'application/json', 'User-Agent': 'NexusForma-Connectors/1.0', **(headers or {})}
    data = None
    if payload is not None:
        data = urlencode(payload).encode('utf-8')
        headers['Content-Type'] = 'application/x-www-form-urlencoded'
    req = Request(url, method=method, data=data, headers=headers)
    with urlopen(req, timeout=12) as response:
        raw = response.read(512 * 1024)
    return json.loads(raw)


def callback_url(provider):
    return public_base() + '/api/connectors/callback/' + provider


def _redirect(handler, status='ok', provider=''):
    # Redirect fijo: ningún parámetro de OAuth controla el destino.
    destination = public_base() + '/?nx_connect=' + quote(provider) + '&nx_status=' + quote(status)
    handler.send_response(302)
    handler.send_header('Location', destination)
    handler.send_header('Cache-Control', 'no-store')
    handler.send_header('Content-Length', '0')
    handler.end_headers()


def handle(handler, method, server):
    url = urlsplit(handler.path)
    path = url.path
    if not path.startswith('/api/connectors/'):
        return False
    schema(server)
    if method == 'GET' and path.startswith('/api/connectors/callback/'):
        return callback(handler, server, path.rsplit('/', 1)[-1], parse_qs(url.query))
    identity = handler.feedback_identity()
    if identity is None:
        return True
    uid = identity['localId']
    if path == '/api/connectors/admin-settings':
        return admin_settings(handler, method, server, identity)
    flags = connector_flags(server)
    if method == 'GET' and path == '/api/connectors/status':
        with sqlite3.connect(server.USAGE_DB, timeout=15) as db:
            linked = {row[0] for row in db.execute('SELECT provider FROM nx_oauth_links WHERE user_id=?', (uid,))}
        handler.send_json(200, {'connectors': [
            {'id': id_, 'label': meta['label'], 'ready': bool(flags.get(id_, False) and ready(id_)), 'enabled': flags.get(id_, False),
             'connected': id_ in linked,
             'requiresVerification': id_ in ('gmail', 'drive'), 'access': 'read-only'}
            for id_, meta in PROVIDERS.items()
        ]})
        return True
    if method == 'POST' and path in ('/api/connectors/start', '/api/connectors/disconnect'):
        payload = handler.feedback_read_json()
        if payload is None:
            return True
        provider = str(payload.get('provider', ''))
        if provider not in PROVIDERS:
            handler.send_json(400, {'error': 'Complemento desconocido.'}); return True
        if path.endswith('/disconnect'):
            with sqlite3.connect(server.USAGE_DB, timeout=15) as db:
                db.execute('DELETE FROM nx_oauth_links WHERE user_id=? AND provider=?', (uid, provider))
                db.commit()
            handler.send_json(200, {'ok': True}); return True
        if not flags.get(provider, False):
            handler.send_json(403, {'error': 'Este complemento llegará pronto; aún no está activado por Nexus Studios.'}); return True
        if not ready(provider):
            handler.send_json(503, {'error': 'Configura el cliente OAuth y la clave de cifrado en .env antes de activar este complemento.'}); return True
        state = secrets.token_urlsafe(36)
        digest = hashlib.sha256(state.encode()).hexdigest()
        with sqlite3.connect(server.USAGE_DB, timeout=15) as db:
            db.execute('DELETE FROM nx_oauth_states WHERE expires_at < ?', (int(time.time()),))
            db.execute('INSERT INTO nx_oauth_states VALUES (?,?,?,?)', (digest, uid, provider, int(time.time()) + 600))
            db.commit()
        client = credentials(provider)[0]
        if provider == 'github':
            target = 'https://github.com/login/oauth/authorize?' + urlencode({
                'client_id': client, 'redirect_uri': callback_url(provider),
                'scope': PROVIDERS[provider]['scope'], 'state': state,
            })
        else:
            target = 'https://accounts.google.com/o/oauth2/v2/auth?' + urlencode({
                'client_id': client, 'redirect_uri': callback_url(provider), 'response_type': 'code',
                'scope': PROVIDERS[provider]['scope'], 'state': state,
                'access_type': 'offline', 'prompt': 'consent',
            })
        handler.send_json(200, {'authorizationUrl': target}); return True
    if method == 'GET' and path == '/api/connectors/items':
        provider = parse_qs(url.query).get('provider', [''])[0]
        if provider not in PROVIDERS:
            handler.send_json(400, {'error': 'Complemento inválido.'}); return True
        if not flags.get(provider, False):
            handler.send_json(403, {'error': 'El complemento todavía no está activado.'}); return True
        return list_items(handler, server, uid, provider)
    handler.send_json(404, {'error': 'Ruta desconocida.'})
    return True


def callback(handler, server, provider, params):
    if provider not in PROVIDERS or not public_base():
        handler.send_json(404, {'error': 'Integración desconocida.'}); return True
    if not connector_enabled(server, provider):
        _redirect(handler, 'paused', provider)
        return True
    state = params.get('state', [''])[0]
    if len(state) < 20:
        _redirect(handler, 'invalid_state', provider); return True
    digest = hashlib.sha256(state.encode()).hexdigest()
    with sqlite3.connect(server.USAGE_DB, timeout=15) as db:
        row = db.execute('SELECT user_id,provider,expires_at FROM nx_oauth_states WHERE state_hash=?', (digest,)).fetchone()
        db.execute('DELETE FROM nx_oauth_states WHERE state_hash=?', (digest,))
        db.commit()
    if not row or row[1] != provider or row[2] < int(time.time()):
        _redirect(handler, 'expired', provider); return True
    if params.get('error') or not params.get('code') or not ready(provider):
        _redirect(handler, 'cancelled', provider); return True
    code = params.get('code', [''])[0]
    client, secret = credentials(provider)
    try:
        if provider == 'github':
            tokens = _json_request('https://github.com/login/oauth/access_token', method='POST', payload={
                'client_id': client, 'client_secret': secret, 'code': code, 'redirect_uri': callback_url(provider)})
        else:
            tokens = _json_request('https://oauth2.googleapis.com/token', method='POST', payload={
                'client_id': client, 'client_secret': secret, 'code': code,
                'redirect_uri': callback_url(provider), 'grant_type': 'authorization_code'})
        access = str(tokens.get('access_token') or '')
        refresh = str(tokens.get('refresh_token') or '')
        if not access:
            raise ValueError('Falta un token de acceso válido.')
        expires = int(time.time()) + int(tokens.get('expires_in') or 0) if tokens.get('expires_in') else 0
        encrypt = cipher()
        with sqlite3.connect(server.USAGE_DB, timeout=15) as db:
            db.execute('''INSERT INTO nx_oauth_links (user_id,provider,access_token,refresh_token,expires_at,created_at)
                VALUES (?,?,?,?,?,?) ON CONFLICT(user_id,provider) DO UPDATE SET
                access_token=excluded.access_token,refresh_token=excluded.refresh_token,
                expires_at=excluded.expires_at,created_at=excluded.created_at''',
                (row[0], provider, encrypt.encrypt(access.encode()).decode(),
                 encrypt.encrypt(refresh.encode()).decode() if refresh else '', expires, int(time.time())))
            db.commit()
        _redirect(handler, 'connected', provider)
    except (HTTPError, URLError, ValueError, KeyError, TypeError, sqlite3.Error, TimeoutError):
        _redirect(handler, 'failed', provider)
    return True


def access_token(server, uid, provider):
    with sqlite3.connect(server.USAGE_DB, timeout=15) as db:
        row = db.execute('SELECT access_token,refresh_token,expires_at FROM nx_oauth_links WHERE user_id=? AND provider=?', (uid, provider)).fetchone()
    if not row or not cipher():
        raise ValueError('Conecta la cuenta desde Complementos.')
    decrypt = cipher()
    try:
        access = decrypt.decrypt(row[0].encode()).decode()
        refresh = decrypt.decrypt(row[1].encode()).decode() if row[1] else ''
    except Exception:
        raise ValueError('Las credenciales guardadas no se pueden descifrar. Reconecta tu cuenta.')
    if row[2] and row[2] - int(time.time()) < 60:
        if provider == 'github' or not refresh:
            raise ValueError('La autorización expiró. Desconecta y conecta de nuevo la cuenta.')
        client, secret = credentials(provider)
        data = _json_request('https://oauth2.googleapis.com/token', 'POST', {
            'client_id': client, 'client_secret': secret, 'refresh_token': refresh, 'grant_type': 'refresh_token'})
        access = data['access_token']
        expires = int(time.time()) + int(data.get('expires_in', 3600))
        with sqlite3.connect(server.USAGE_DB, timeout=15) as db:
            db.execute('UPDATE nx_oauth_links SET access_token=?,expires_at=? WHERE user_id=? AND provider=?',
                       (decrypt.encrypt(access.encode()).decode(), expires, uid, provider))
            db.commit()
    return access


def list_items(handler, server, uid, provider):
    try:
        token = access_token(server, uid, provider)
        if provider == 'github':
            headers = {'Authorization': 'Bearer ' + token, 'Accept': 'application/vnd.github+json'}
            repos = _json_request('https://api.github.com/user/repos?visibility=public&affiliation=owner&per_page=12&sort=updated', headers=headers)
            issues = _json_request('https://api.github.com/issues?filter=assigned&state=open&per_page=8', headers=headers)
            output = [{'title': str(r.get('full_name',''))[:120], 'subtitle': 'Repositorio público',
                       'url': r.get('html_url','')} for r in repos if isinstance(r,dict)]
            output += [{'title': str(i.get('title',''))[:120], 'subtitle': 'PR asignado' if 'pull_request' in i else 'Issue asignado',
                        'url': i.get('html_url','')} for i in issues if isinstance(i,dict)]
        elif provider == 'drive':
            response = _json_request('https://www.googleapis.com/drive/v3/files?' + urlencode({
                'fields':'nextPageToken,files(id,name,mimeType,webViewLink,modifiedTime)', 'page_size':'20',
                'q':'trashed = false', 'orderBy':'modifiedTime desc'}), headers={'Authorization': 'Bearer ' + token})
            output = [{'title': str(f.get('name',''))[:140], 'subtitle': str(f.get('mimeType','')).split('.')[-1][:55],
                       'url': f.get('webViewLink') or ('https://drive.google.com/file/d/' + quote(str(f.get('id',''))) + '/view')}
                      for f in response.get('files', []) if isinstance(f,dict)]
        else:
            headers = {'Authorization': 'Bearer ' + token}
            listing = _json_request('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=10', headers=headers)
            output = []
            for item in listing.get('messages', [])[:10]:
                message_id = item.get('id','')
                result = _json_request('https://gmail.googleapis.com/gmail/v1/users/me/messages/' + quote(message_id) + '?format=metadata&metadataHeaders=Subject&metadataHeaders=From', headers=headers)
                headers_values = {h['name'].lower():h['value'] for h in result.get('payload',{}).get('headers', []) if 'name' in h}
                output.append({'title': headers_values.get('subject', '(Sin asunto)')[:140],
                               'subtitle': headers_values.get('from','')[:140],
                               'url': 'https://mail.google.com/mail/u/0/#all/' + quote(message_id)})
        # Nunca devolver tokens al navegador, ni URLs que no sean HTTPS.
        safe = [item for item in output if isinstance(item.get('url'),str) and item['url'].startswith('https://')]
        handler.send_json(200, {'items': safe[:24], 'readOnly': True})
    except (HTTPError, URLError, TimeoutError, ValueError, TypeError, KeyError, IndexError) as exc:
        status = getattr(exc, 'code', 502)
        if not isinstance(status,int) or status < 400 or status >= 600:
            status = 502
        handler.send_json(status, {'error': 'No se pudo consultar el servicio conectado. Revisa permisos o reconecta la cuenta.'})
    return True
