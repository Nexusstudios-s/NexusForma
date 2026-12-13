"""Configuración del catálogo de imágenes y sonido de clics de Nexus Forma.
Sin secretos en HTML/Firestore. Settings persistidos en la misma SQLite existente.
"""
import base64
import binascii
import json
import io
import hashlib
import os
import re
import sqlite3
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import Request, urlopen

MODEL_ID = re.compile(r'^[a-z0-9][a-z0-9_-]{0,47}$')
REMOTE_MODEL = re.compile(r'^[a-zA-Z0-9._:/-]{1,130}$')
MAX_IMAGE = 12 * 1024 * 1024
DEFAULT_MODELS = [
    {'id':'nexus-default', 'name':'Nexus Image · clásico', 'provider':'legacy', 'model':'', 'plan':'all', 'enabled':True,
     'description':'Modelo clásico por defecto. La API de Pollinations puede exigir saldo o rechazar solicitudes.'},
]
DEFAULT_SOUND = {'enabled': False, 'url': ''}


def dbopen(server):
    db = sqlite3.connect(server.USAGE_DB, timeout=20)
    db.execute('''CREATE TABLE IF NOT EXISTS nx_media_settings (
        setting TEXT PRIMARY KEY, payload TEXT NOT NULL)''')
    return db


def get_setting(server, name, fallback):
    with dbopen(server) as db:
        row = db.execute('SELECT payload FROM nx_media_settings WHERE setting=?', (name,)).fetchone()
    if not row: return fallback
    try: return json.loads(row[0])
    except (ValueError,TypeError): return fallback


def put_setting(server,name,payload):
    with dbopen(server) as db:
        db.execute('INSERT INTO nx_media_settings(setting,payload) VALUES (?,?) ON CONFLICT(setting) DO UPDATE SET payload=excluded.payload',
                   (name,json.dumps(payload,ensure_ascii=False)))
        db.commit()


def models(server):
    result = get_setting(server,'image_models', DEFAULT_MODELS)
    return result if isinstance(result,list) else DEFAULT_MODELS


def key_for(provider, server=None):
    # OpenAI y OpenRouter admiten también la clave cifrada del panel admin.
    if server is not None and provider in ('openai', 'openai-responses', 'openrouter'):
        getter = getattr(server, 'ai_provider_key', None)
        if callable(getter):
            return getter('openai' if provider == 'openai-responses' else provider)
    key_name = {'pollinations':'POLLINATIONS_API_KEY',
                'openrouter':'OPENROUTER_API_KEY',
                'openai':'OPENAI_API_KEY',
                'openai-responses':'OPENAI_API_KEY',
                'huggingface':'HF_TOKEN'}.get(provider)
    return os.environ.get(key_name, '').strip() if key_name else ''


def available(m, server=None):
    # El modo legado usa Pollinations: que aparezca disponible no garantiza saldo ni disponibilidad.
    return m['provider']=='legacy' or bool(key_for(m['provider'], server))


def get_default_id(server):
    value = get_setting(server, 'image_default_model', 'nexus-default')
    current = [m for m in models(server) if m.get('enabled')]
    if isinstance(value, str) and any(m.get('id') == value for m in current):
        return value
    return next((m['id'] for m in current if m.get('id') == 'nexus-default'),
                current[0]['id'] if current else '')


def authenticated(handler,server,admin=False):
    identity=handler.feedback_identity()
    if identity is None:return None
    if admin and not server.feedback_is_admin(identity):
        handler.send_json(403,{'error':'Solo un administrador puede cambiar esta configuración.'});return None
    return identity


def validate_sound(body):
    if not isinstance(body,dict) or set(body)!={'enabled','url'} or type(body['enabled']) is not bool:
        raise ValueError('Configuración de sonido incorrecta.')
    url=body['url'].strip() if isinstance(body['url'],str) else ''
    if len(url)>500:raise ValueError('URL demasiado larga.')
    if url:
        parsed=urlsplit(url)
        if parsed.scheme!='https' or not parsed.netloc or parsed.username or parsed.password:
            raise ValueError('Usa una URL HTTPS pública válida.')
        if not (re.search(r'\.(?:mp3|ogg|wav|m4a)(?:$|[?#])',url,re.I) or
           parsed.hostname in ('youtube.com','www.youtube.com','youtu.be','www.youtube-nocookie.com')):
            raise ValueError('Admite un archivo de audio directo HTTPS o un enlace de YouTube para vista previa.')
    if body['enabled'] and not url:raise ValueError('Introduce una URL antes de activar el sonido.')
    return {'enabled':body['enabled'],'url':url}


def validate_models(body):
    if not isinstance(body,dict) or not isinstance(body.get('models'),list) or len(body['models'])>20:
        raise ValueError('Debes configurar entre 1 y 20 modelos de imagen.')
    items=[];ids=set()
    for m in body['models']:
        if not isinstance(m,dict):raise ValueError('Modelo no válido.')
        item={k:m.get(k) for k in ('id','name','provider','model','plan','enabled','description')}
        if not isinstance(item['id'],str) or not MODEL_ID.fullmatch(item['id']) or item['id'] in ids:
            raise ValueError('ID de modelo repetido o inválido.')
        ids.add(item['id'])
        if item['provider'] not in ('legacy','pollinations','openrouter','openai','openai-responses','huggingface'):
            raise ValueError('Proveedor no permitido.')
        if item['plan'] not in ('all','paid','pro-premium') or type(item['enabled']) is not bool:
            raise ValueError('Permisos del modelo no válidos.')
        for name,limit in [('name',70),('description',180)]:
            if not isinstance(item[name],str) or len(item[name].strip())>limit or (name=='name' and not item[name].strip()):
                raise ValueError('Nombre o descripción no válidos.')
            item[name]=item[name].strip()
        if not isinstance(item['model'],str) or (item['provider']!='legacy' and not REMOTE_MODEL.fullmatch(item['model'])):
            raise ValueError('Introduce un ID real del catálogo del proveedor.')
        if item['provider']=='openai' and not re.fullmatch(r'(?:gpt-image-[0-9][A-Za-z0-9._-]*|chatgpt-image-latest)', item['model']):
            raise ValueError('Para OpenAI usa un modelo GPT Image compatible, por ejemplo gpt-image-2.5-flare.')
        if item['provider']=='openai-responses' and item['model'] not in ('gpt-6-luna','gpt-5.6-luna','gpt-6-sol'):
            raise ValueError('Elige un modelo principal documentado para OpenAI Responses (por ejemplo gpt-6-luna).')
        if item['provider']=='huggingface' and '/' not in item['model']:
            raise ValueError('Hugging Face requiere un ID de repositorio real como Qwen/Qwen-Image.')
        if item['provider']=='legacy' and item['id']!='nexus-default':
            raise ValueError('El proveedor anterior solo admite el modelo Nexus clásico.')
        items.append(item)
    if not any(x['enabled'] for x in items):raise ValueError('Activa al menos un modelo.')
    return items


def allowed(m, profile, server, admin=False):
    if admin:return True
    if m['plan']=='all':return True
    if server.is_free_plan(profile):return False
    if m['plan']=='paid':return True
    p=str(profile.get('planId') or profile.get('plan') or '').lower()
    return p in ('pro','premium')


def handle(handler, method, server):
    path=urlsplit(handler.path).path
    if path not in ('/api/images/models','/api/admin/image-models','/api/ui-click-sound','/api/admin/ui-click-sound'):
        return False
    admin_route=path.startswith('/api/admin/')
    identity=authenticated(handler,server,admin_route)
    if identity is None:return True
    if method=='GET':
        if path.endswith('image-models'):
            handler.send_json(200,{'models':[{**m,'available':available(m,server)} for m in models(server)], 'defaultModelId':get_default_id(server)})
        elif path=='/api/images/models':
            token=handler.headers.get('Authorization','')[7:].strip()
            profile=server.read_firestore_user_profile(identity['localId'],token) or {}
            handler.send_json(200,{'defaultModelId':get_default_id(server), 'models':[
                {'id':m['id'],'name':m['name'],'provider':m['provider'],'description':m.get('description',''),
                 'available':available(m,server),'allowed':allowed(m,profile,server,server.feedback_is_admin(identity)),
                 'plan':m['plan']} for m in models(server) if m['enabled']
            ]})
        else:
            handler.send_json(200,get_setting(server,'click_sound',DEFAULT_SOUND))
        return True
    if method!='POST' or not admin_route:
        handler.send_json(405,{'error':'Método no permitido.'});return True
    payload=handler.feedback_read_json()
    if payload is None:return True
    try:
        if path.endswith('image-models'):
            result=validate_models(payload)
            selected = payload.get('defaultModelId', get_default_id(server))
            if not isinstance(selected, str) or not any(m['id'] == selected and m['enabled'] for m in result):
                raise ValueError('Selecciona como predeterminado un modelo que esté habilitado.')
            put_setting(server,'image_models',result)
            put_setting(server,'image_default_model',selected)
            handler.send_json(200,{'ok':True,'defaultModelId':selected,'models':[{**m,'available':available(m,server)} for m in result]})
        else:
            result=validate_sound(payload)
            put_setting(server,'click_sound',result)
            handler.send_json(200,{'ok':True,**result})
    except ValueError as ex:
        handler.send_json(400,{'error':str(ex)})
    return True


def generate_custom(handler,server,payload,identity,profile):
    """Solo para modelos no legacy; legacy permanece en do_generate_image antiguo."""
    requested=payload.get('modelId')
    m=next((m for m in models(server) if m['id']==requested and m['enabled']),None)
    if m is None:
        handler.send_json(404,{'error':'Modelo de imagen no disponible.'});return True
    if not allowed(m,profile,server,server.feedback_is_admin(identity)):
        handler.send_json(403,{'error':'Tu plan no incluye este modelo de imágenes.'});return True
    key=key_for(m['provider'],server)
    if not key:
        handler.send_json(503,{'error':f'El proveedor {m["provider"]} requiere configurar su clave API en el archivo .env del servidor.'});return True
    prompt=payload.get('prompt')
    width,height,seed=payload.get('width'),payload.get('height'),payload.get('seed')
    if not isinstance(prompt,str) or not prompt.strip() or len(prompt)>2400 or (width,height) not in ((768,768),(768,576),(576,768)) or not isinstance(seed,int) or isinstance(seed,bool) or not 0<=seed<1_000_000:
        handler.send_json(400,{'error':'Descripción, formato o semilla no válidos.'});return True
    genid=None;remaining=None;retry=0
    if server.is_free_plan(profile):
        genid,remaining,retry=server.reserve_free_image_generation(identity['localId'])
        if genid is None:
            handler.send_json(429,{'error':'Alcanzaste el límite diario de imágenes del plan Gratis.','retryAfterSeconds':retry});return True
    try:
        if m['provider']=='pollinations':
            url=('https://gen.pollinations.ai/image/'+quote(prompt.strip(),safe='')+'?'+urlencode({'model':m['model'],'width':width,'height':height,'seed':seed,'safe':'true'}))
            req=Request(url,headers={'Authorization':'Bearer '+key,'Accept':'image/*','User-Agent':'NexusForma/2.0'})
            with urlopen(req,timeout=90) as response:
                ctype=response.headers.get('Content-Type','').split(';')[0].lower()
                data=response.read(MAX_IMAGE+1)
        elif m['provider']=='openrouter':
            body=json.dumps({'model':m['model'],'prompt':prompt.strip(),'n':1,'aspect_ratio':'4:3' if width>height else '3:4' if height>width else '1:1'}).encode('utf-8')
            req=Request('https://openrouter.ai/api/v1/images',data=body,headers={'Authorization':'Bearer '+key,'Content-Type':'application/json','Accept':'application/json','User-Agent':'NexusForma/2.0'})
            with urlopen(req,timeout=90) as response:
                raw=response.read(MAX_IMAGE*2)
            ans=json.loads(raw)
            record=(ans.get('data') or [{}])[0]
            b64=record.get('b64_json','')
            if not b64 or not isinstance(b64,str):raise ValueError('El modelo no entregó una imagen en base64.')
            data=base64.b64decode(b64,validate=True)
            ctype=record.get('media_type','image/png')
        elif m['provider']=='openai':
            # La API de chat de OpenAI no equivale a la API de imágenes.
            size = '1024x1024' if width==height else '1536x1024' if width>height else '1024x1536'
            body = json.dumps({'model':m['model'],'prompt':prompt.strip(),'size':size,
                               'n':1,'output_format':'png'}).encode('utf-8')
            req = Request('https://api.openai.com/v1/images/generations', data=body,
                          headers={'Authorization':'Bearer '+key,'Content-Type':'application/json',
                                   'Accept':'application/json','User-Agent':'NexusForma/2.0'})
            with urlopen(req,timeout=120) as response:
                raw = response.read(MAX_IMAGE*2)
            ans = json.loads(raw)
            record = (ans.get('data') or [{}])[0]
            b64 = record.get('b64_json','')
            if not isinstance(b64,str) or not b64:
                raise ValueError('El proveedor de OpenAI no entregó una imagen codificada.')
            data = base64.b64decode(b64,validate=True)
            ctype = 'image/png'
        elif m['provider']=='openai-responses':
            # Modelo conversacional GPT-6 Luna con herramienta OpenAI de imágenes.
            # No equivale a generar gratis ni admite cualquier modelo de chat.
            size = '1024x1024' if width==height else '1536x1024' if width>height else '1024x1536'
            identity_hash = hashlib.sha256(str(identity['localId']).encode('utf-8')).hexdigest()
            body = json.dumps({
                'model':m['model'],
                'input':'Genera una imagen original basada en esta descripción: '+prompt.strip(),
                'tools':[{'type':'image_generation','model':'gpt-image-2.5-flare',
                          'size':size,'quality':'medium','action':'generate'}],
                'tool_choice':{'type':'image_generation'},
                'safety_identifier':identity_hash,
            }).encode('utf-8')
            req = Request('https://api.openai.com/v1/responses',data=body,
                          headers={'Authorization':'Bearer '+key,'Content-Type':'application/json',
                                   'Accept':'application/json','User-Agent':'NexusForma/2.0'})
            with urlopen(req,timeout=150) as response:
                raw=response.read(MAX_IMAGE*2)
            ans=json.loads(raw)
            match=next((i for i in ans.get('output',[]) if i.get('type')=='image_generation_call' and i.get('result')),None)
            if not match:
                raise ValueError('OpenAI Responses no devolvió la imagen solicitada.')
            data=base64.b64decode(match['result'],validate=True)
            ctype='image/png'
        elif m['provider']=='huggingface':
            # Solo modelos REALMENTE desplegados en Inference Providers; Janus-Pro-7B no lo está.
            try:
                from huggingface_hub import InferenceClient
            except ImportError as exc:
                raise ValueError('Instala huggingface_hub y Pillow en tu servidor para generar con Hugging Face.') from exc
            image = InferenceClient(api_key=key).text_to_image(prompt.strip(),model=m['model'],
                                                                width=width,height=height,seed=seed)
            output = io.BytesIO()
            image.save(output,format='PNG')
            data=output.getvalue()
            ctype='image/png'
        else:
            raise ValueError('Proveedor no soportado.')
        if ctype not in ('image/jpeg','image/png','image/webp') or not data or len(data)>MAX_IMAGE:
            raise ValueError('El proveedor devolvió una imagen no válida.')
    except HTTPError as error:
        if genid:server.release_free_image_generation(genid)
        status=503 if error.code in (402,403,429,500,502,503,504) else 502
        explanation = ('Saldo o presupuesto insuficiente en el proveedor de imágenes. '
                       'Revisa la facturación y los límites de gasto; no se arregla esperando 40 segundos.') if error.code == 402 else (
                       'El proveedor rechazó las credenciales o el acceso al modelo.' if error.code in (401,403) else (
                       'Demasiadas solicitudes al proveedor. Intenta más tarde.' if error.code == 429 else
                       'El proveedor de imágenes no respondió correctamente. Verifica el modelo y el servicio.'))
        handler.send_json(status,{'error':explanation,'providerStatus':error.code});return True
    except ValueError as error:
        if genid:server.release_free_image_generation(genid)
        message = str(error)[:180]
        handler.send_json(503,{'error':message if message.startswith('Instala ') else 'No se recibió una imagen válida. Verifica el modelo y la disponibilidad del proveedor.'});return True
    except Exception as error:
        if genid:server.release_free_image_generation(genid)
        handler.send_json(502,{'error':'No se recibió una imagen válida. Verifica el modelo y la conexión con el proveedor.'});return True
    handler.send_response(200)
    handler.send_header('Content-Type',ctype)
    handler.send_header('Content-Length',str(len(data)))
    handler.send_header('Cache-Control','no-store')
    handler.send_header('X-Content-Type-Options','nosniff')
    if remaining is not None:
        handler.send_header('X-Image-Quota-Remaining',str(remaining))
        handler.send_header('X-Image-Retry-After',str(retry))
    handler.end_headers()
    try:handler.wfile.write(data)
    except (BrokenPipeError,ConnectionResetError):pass
    return True
