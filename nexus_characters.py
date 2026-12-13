"""Personajes de Nexus Forma. API autenticada, permisos comprobados en el servidor.
No publicar los prompts, los chats ni la base SQLite como ficheros estáticos.
"""
import json
import base64
import binascii
import re
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from urllib.error import HTTPError, URLError

_ID = re.compile(r'^[a-z0-9-]{1,64}$')
DEFAULTS = [
 ('nexus-guide','Nexus','Guía Nexus','Una acompañante cercana para descubrir Nexus Forma y resolver dudas sobre su uso.',
  'Eres Nexus, guía creativa de Nexus Forma. Responde amablemente en el idioma del usuario. Ayuda a navegar por la plataforma sin inventar precios, funciones o datos personales.', '', '✦'),
 ('creative-muse','Musa','Creatividad','Una compañera para explorar ideas, nombres, historias y proyectos.',
  'Eres Musa, una asistente imaginativa y positiva. Propones ideas creativas y haces preguntas breves para entender los gustos del usuario.', '', '✧'),
 ('code-sensei','Kairo','Programación','Un mentor paciente que te ayuda a entender y mejorar código.',
  'Eres Kairo, un mentor de programación pragmático. Ofrece ejemplos correctos, explicaciones concisas, y pide errores exactos cuando sea necesario.', '', '⌘'),
]


def now():
    return datetime.now(timezone.utc).isoformat(timespec='milliseconds')


def ensure_schema(path):
    with sqlite3.connect(path, timeout=20) as db:
        db.executescript('''
        CREATE TABLE IF NOT EXISTS nx_characters (
            id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL,
            description TEXT NOT NULL, instructions TEXT NOT NULL,
            avatar_url TEXT NOT NULL DEFAULT '', emoji TEXT NOT NULL DEFAULT '✦',
            model_id TEXT NOT NULL DEFAULT 'Nexus-St', enabled INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS nx_character_messages (
            id TEXT PRIMARY KEY, user_id TEXT NOT NULL, character_id TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('user','assistant')), body TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_nx_character_history
            ON nx_character_messages (user_id, character_id, created_at);
        ''')
        if db.execute('SELECT COUNT(*) FROM nx_characters').fetchone()[0] == 0:
            for id_, name, cat, desc, instructions, avatar, emoji in DEFAULTS:
                db.execute('''INSERT INTO nx_characters
                    (id,name,category,description,instructions,avatar_url,emoji,model_id,enabled,created_at,updated_at)
                    VALUES (?,?,?,?,?,?,?,'Nexus-St',1,?,?)''',
                    (id_,name,cat,desc,instructions,avatar,emoji,now(),now()))
        db.commit()


def character_dict(row, admin=False):
    data = {key: row[key] for key in ('id','name','category','description','avatar_url','emoji','model_id','enabled')}
    data['enabled'] = bool(data['enabled'])
    if admin:
        data['instructions'] = row['instructions']
    return data


def plan_tier(server, profile, admin=False):
    if admin:
        return 'admin'
    if server.is_free_plan(profile):
        return 'free'
    plan = str(profile.get('planId') or '').lower()
    if not plan:
        plan = {'Pro':'pro','Premium':'premium','Estudio':'studio','Alquiler':'rental'}.get(profile.get('plan'), 'free')
    if plan in ('pro','premium','studio') or plan.startswith('custom-'):
        return plan
    return 'other'


def allowance(tier):
    if tier in ('pro','premium','admin'):
        return None
    if tier == 'studio':
        return 5
    if tier.startswith('custom-'):
        return 3
    return 0


def check_body(handler):
    data = handler.feedback_read_json()
    return data if isinstance(data, dict) else None


def handle(handler, method, server):
    path = urlsplit(handler.path).path
    if not path.startswith('/api/characters'):
        return False
    identity = handler.feedback_identity()
    if identity is None:
        return True
    uid = identity['localId']
    admin = server.feedback_is_admin(identity)
    header = handler.headers.get('Authorization','')
    token = header[7:].strip() if header.startswith('Bearer ') else ''
    profile = server.read_firestore_user_profile(uid, token) or {}
    tier = plan_tier(server, profile, admin)
    cap = allowance(tier)
    ensure_schema(server.USAGE_DB)
    pieces = [p for p in path.split('/') if p]

    if method == 'GET' and path == '/api/characters':
        with sqlite3.connect(server.USAGE_DB) as db:
            db.row_factory = sqlite3.Row
            rows = db.execute('SELECT * FROM nx_characters ORDER BY name').fetchall() if admin else db.execute('SELECT * FROM nx_characters WHERE enabled=1 ORDER BY name').fetchall()
        remaining = None if cap is None else max(0, cap-server.read_daily_count(uid,'characters'))
        handler.send_json(200, {'characters':[character_dict(r,admin) for r in rows],
                                'tier':tier,'allowed':cap != 0,'dailyLimit':cap,'remaining':remaining,
                                'notice':'Las solicitudes ilimitadas siguen sujetas a tus tokens disponibles y a los límites del proveedor.',
                                **({'models': [{'id':m['id'],'name':m['name'],'tier':m['tier']} for m in server.build_model_registry(
                                     server.read_firestore_app_config(token)).values()]} if admin else {})})
        return True

    if path == '/api/characters/avatar' and method == 'POST':
        if not admin:
            handler.send_json(403, {'error':'Solo administradores pueden subir fotos.'}); return True
        return upload_avatar(handler, server)

    if path == '/api/characters' and method == 'POST':
        if not admin:
            handler.send_json(403, {'error':'Solo administradores pueden crear personajes.'}); return True
        data = check_body(handler)
        if data is None:return True
        return save_character(handler, server, data)

    if len(pieces) < 3 or pieces[:2] != ['api','characters'] or not _ID.fullmatch(pieces[2]):
        handler.send_json(404, {'error':'Personaje desconocido.'}); return True
    character_id = pieces[2]

    if len(pieces) == 3 and method in ('PATCH','DELETE'):
        if not admin:
            handler.send_json(403, {'error':'Acceso restringido a administradores.'});return True
        if method == 'DELETE':
            # Conserva el historial de usuarios pero oculta los personajes desactivados.
            with sqlite3.connect(server.USAGE_DB) as db:
                cursor = db.execute('UPDATE nx_characters SET enabled=0,updated_at=? WHERE id=?',(now(),character_id))
                db.commit()
            handler.send_json(200 if cursor.rowcount else 404, {'ok':True} if cursor.rowcount else {'error':'Personaje desconocido.'});return True
        data = check_body(handler)
        if data is None:return True
        return save_character(handler,server,data,character_id)

    if len(pieces) == 4 and pieces[3] == 'messages':
        if cap == 0:
            handler.send_json(403, {'error':'Los personajes están disponibles con Pro, Premium, Estudio o un plan personalizado activo.', 'upgradeRequired':True});return True
        with sqlite3.connect(server.USAGE_DB) as db:
            db.row_factory = sqlite3.Row
            character = db.execute('SELECT * FROM nx_characters WHERE id=?',(character_id,)).fetchone()
            if not character or (not character['enabled'] and not admin):
                handler.send_json(404, {'error':'Personaje no disponible.'});return True
            if method == 'GET':
                records = db.execute('''SELECT role,body,created_at FROM (
                    SELECT role,body,created_at FROM nx_character_messages
                    WHERE user_id=? AND character_id=? ORDER BY created_at DESC LIMIT 100
                ) ORDER BY created_at''',(uid,character_id)).fetchall()
                handler.send_json(200, {'messages':[dict(r) for r in records]});return True
            if method == 'DELETE':
                db.execute('DELETE FROM nx_character_messages WHERE user_id=? AND character_id=?',(uid,character_id))
                db.commit()
                handler.send_json(200, {'ok':True});return True
        if method == 'POST':
            data = check_body(handler)
            if data is None:return True
            return chat_character(handler,server,uid,profile,cap,character,data)

    handler.send_json(404, {'error':'Ruta desconocida.'})
    return True


def save_character(handler, server, data, character_id=''):
    fields = {
      'name':str(data.get('name') or '').strip(),
      'category':str(data.get('category') or '').strip(),
      'description':str(data.get('description') or '').strip(),
      'instructions':str(data.get('instructions') or '').strip(),
      'avatar_url':str(data.get('avatarUrl') or '').strip(),
      'emoji':str(data.get('emoji') or '✦').strip(),
      'model_id':str(data.get('modelId') or 'Nexus-St').strip(),
    }
    if (not 2<=len(fields['name'])<=50 or not 2<=len(fields['category'])<=44 or
        not 8<=len(fields['description'])<=280 or not 15<=len(fields['instructions'])<=3000 or
        len(fields['emoji'])>8 or
        len(fields['avatar_url'])>450 or
        fields['model_id'] not in server.build_model_registry(
            server.read_firestore_app_config(handler.headers.get('Authorization','')[7:].strip())) or
        (fields['avatar_url'] and not (
            fields['avatar_url'].startswith('https://') or
            re.fullmatch(r'/assets/character-avatars/[a-z0-9-]+\.(?:jpg|png|webp)', fields['avatar_url'])
        ))):
        handler.send_json(400, {'error':'Revisa nombre, categoría, descripción, instrucciones, modelo y foto HTTPS.'});return True
    enabled = int(data.get('enabled') is not False)
    with sqlite3.connect(server.USAGE_DB) as db:
        if character_id:
            cursor = db.execute('''UPDATE nx_characters SET name=?,category=?,description=?,instructions=?,
                avatar_url=?,emoji=?,model_id=?,enabled=?,updated_at=? WHERE id=?''',
                (*fields.values(),enabled,now(),character_id))
            if not cursor.rowcount:
                handler.send_json(404, {'error':'Personaje no encontrado.'});return True
        else:
            character_id='p-'+uuid.uuid4().hex[:20]
            db.execute('''INSERT INTO nx_characters
                (id,name,category,description,instructions,avatar_url,emoji,model_id,enabled,created_at,updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?)''',
                (character_id,*fields.values(),enabled,now(),now()))
        db.commit()
    handler.send_json(200, {'ok':True,'id':character_id})
    return True



def upload_avatar(handler, server):
    # Las fotos solo pueden ser PNG, JPG o WEBP con magic bytes comprobados.
    # Se guardan en /assets/character-avatars, nunca se expone el payload base64.
    try:
        length = int(handler.headers.get('Content-Length','0'))
    except (ValueError,TypeError):
        length = 0
    if length < 20 or length > 310_000:
        handler.send_json(413, {'error':'La foto debe pesar menos de 220 KB.'});return True
    try:
        payload = json.loads(handler.rfile.read(length))
        photo = str(payload.get('dataUrl') or '')
        header, encoded = photo.split(',',1)
        mime = header.removeprefix('data:').removesuffix(';base64')
        if not header.endswith(';base64') or mime not in ('image/jpeg','image/png','image/webp'):
            raise ValueError('Formato no permitido.')
        raw = base64.b64decode(encoded, validate=True)
    except (ValueError,TypeError,KeyError,binascii.Error,json.JSONDecodeError):
        handler.send_json(400, {'error':'La foto enviada no es válida.'});return True
    formats = {'image/jpeg':('jpg',lambda b: b.startswith(b'\xff\xd8\xff')),
               'image/png':('png',lambda b: b.startswith(b'\x89PNG\r\n\x1a\n')),
               'image/webp':('webp',lambda b: b.startswith(b'RIFF') and b[8:12]==b'WEBP')}
    ext, verify = formats[mime]
    if len(raw) > 220_000 or len(raw) < 100 or not verify(raw):
        handler.send_json(400, {'error':'La imagen no supera la validación de formato y tamaño.'});return True
    folder = server.ROOT/'assets'/'character-avatars'
    folder.mkdir(parents=True,exist_ok=True)
    name = f'{uuid.uuid4().hex}.{ext}'
    path = folder/name
    path.write_bytes(raw)
    handler.send_json(201, {'url':f'/assets/character-avatars/{name}'})
    return True


def chat_character(handler, server, uid, profile, cap, character, data):
    message = str(data.get('text') or '').strip()
    if not 1<=len(message)<=2500:
        handler.send_json(400, {'error':'Escribe entre 1 y 2500 caracteres.'});return True
    app_config = server.read_firestore_app_config(handler.headers.get('Authorization','')[7:].strip()) or {}
    registry = server.build_model_registry(app_config)
    model = registry.get(character['model_id']) or registry.get('Nexus-St')
    if not model or not server.has_model_access(profile,model):
        handler.send_json(403, {'error':'Tu plan no permite utilizar el modelo asignado a este personaje.'});return True
    if not server.ai_provider_key(model.get('provider','openrouter')):
        handler.send_json(503, {'error':'El proveedor de IA no está configurado. Contacta con administración.'});return True
    if cap is not None and not server.reserve_daily_request(uid,'characters',cap):
        handler.send_json(429, {'error':'Alcanzaste el límite diario de conversaciones con personajes. Vuelve mañana o cambia a Pro/Premium.', 'dailyLimitReached':True});return True
    with sqlite3.connect(server.USAGE_DB) as db:
        history = db.execute('''SELECT role,body FROM nx_character_messages
            WHERE user_id=? AND character_id=? ORDER BY created_at DESC LIMIT 12''',(uid,character['id'])).fetchall()[::-1]
    messages = [{'role':r[0],'content':r[1]} for r in history] + [{'role':'user','content':message}]
    system = server.build_chat_system_prompt()
    system += ('\n\nPERSONAJE DE FICCIÓN (no persona humana): ' + character['name'] + '. ' +
               'Sigue las instrucciones de estilo que siguen sin contradecir las normas generales. No finjas ser soporte humano.\n' + character['instructions'])
    quota = server.token_quotas(profile,model,user_id=uid)
    reserved = len(system.encode('utf8')) + sum(len(m['content'].encode('utf8')) for m in messages) + server.MAX_OUTPUT_TOKENS
    if not server.reserve_tokens(uid,reserved,quota):
        if cap is not None:server.refund_daily_request(uid,'characters')
        handler.send_json(402, {'error':'Agotaste tus tokens. Consulta Uso y tokens o renueva tu plan.', 'tokenLimitReached':True, 'usage':server.read_token_usage(uid,quota)});return True
    try:
        result = server.call_ai_chat(model,system,messages,server.MAX_OUTPUT_TOKENS)
        choice = result.get('choices',[{}])[0].get('message',{})
        answer = choice.get('content','')
        if isinstance(answer,list):answer=''.join(p.get('text','') for p in answer if isinstance(p,dict))
        usage = result.get('usage') or {}
        p,c = usage.get('prompt_tokens'),usage.get('completion_tokens')
        if not isinstance(answer,str) or not answer.strip() or not isinstance(p,int) or not isinstance(c,int):
            raise RuntimeError('El proveedor no devolvió una respuesta válida con uso de tokens.')
        server.settle_tokens(uid,reserved,p,c,quota)
        server.record_usage_event(uid,model['id'],f'character:{character["id"]}',p,c)
        with sqlite3.connect(server.USAGE_DB) as db:
            stamp=now()
            db.execute('INSERT INTO nx_character_messages VALUES (?,?,?,?,?,?)',(str(uuid.uuid4()),uid,character['id'],'user',message,stamp))
            db.execute('INSERT INTO nx_character_messages VALUES (?,?,?,?,?,?)',(str(uuid.uuid4()),uid,character['id'],'assistant',answer.strip(),now()))
            db.commit()
        handler.send_json(200, {'answer':answer.strip(),'usage':server.read_token_usage(uid,quota),
            'remaining':None if cap is None else max(0,cap-server.read_daily_count(uid,'characters'))})
    except (HTTPError,URLError,TimeoutError,RuntimeError,ValueError,IndexError,KeyError) as ex:
        server.settle_tokens(uid,reserved,bucket=quota)
        if cap is not None:server.refund_daily_request(uid,'characters')
        handler.send_json(502, {'error':'No se pudo completar la respuesta del personaje. Revisa el proveedor y vuelve a intentarlo.'})
    return True
