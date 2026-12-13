"""Nexus Cloud: planes y proyectos privados. Los sitios estáticos se pueden publicar
en Cloudflare Pages; PHP, bots y Minecraft no se ejecutan en este servidor.
"""
import base64
import binascii
import io
import ipaddress
import json
import os
import re
import sqlite3
import uuid
import zipfile
import nexus_cloud_pages
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

DEFAULTS = [
 ('access-month','access','Nexus Cloud · Mensual',50,30,'Acceso independiente a Nexus Cloud'),
 ('access-year','access','Nexus Cloud · Anual',120,365,'Acceso independiente a Nexus Cloud'),
 ('access-two-years','access','Nexus Cloud · 2 años',500,730,'Acceso independiente a Nexus Cloud'),
 ('web-month','web','Página web · 1 mes',2,30,'HTML, CSS y JS · Cloudflare Pages'),
 ('web-quarter','web','Página web · 3 meses',10,90,'HTML, CSS y JS · Cloudflare Pages'),
 ('web-year','web','Página web · 1 año',25,365,'HTML, CSS y JS · Cloudflare Pages'),
 ('bot-month','bot','Bot Discord · 1 mes',5,30,'Python o Java · ejecución aislada'),
 ('bot-quarter','bot','Bot Discord · 3 meses',15,90,'Python o Java · ejecución aislada'),
 ('bot-year','bot','Bot Discord · 1 año',35,365,'Python o Java · ejecución aislada'),
 ('minecraft-month','minecraft','Minecraft · 1 mes',10,30,'Servidor Minecraft sin plugins'),
 ('minecraft-quarter','minecraft','Minecraft · 3 meses',25,90,'Servidor Minecraft sin plugins'),
 ('minecraft-year','minecraft','Minecraft · 1 año',60,365,'Servidor Minecraft sin plugins'),
]
SLUG = re.compile(r'^[a-z][a-z0-9-]{2,39}$')
RESERVED = {'www','mail','api','admin','panel','cloud','cdn','auth','dev','static','files','app','ftp','status','support','help','blog','login'}
HOST = re.compile(r'^[a-zA-Z0-9][a-zA-Z0-9.-]{1,252}$')
MAX_UPLOAD = 8 * 1024 * 1024
MAX_RECEIPT = 650 * 1024
EXTS = {'web':{'.html','.htm','.css','.js','.mjs','.php','.json','.png','.jpg','.jpeg','.webp','.gif','.ico','.svg','.txt','.xml','.woff2','.woff','.ttf','.otf','.webmanifest','.pdf','.avif','.map'},
        'bot':{'.py','.java','.jar','.json','.txt','.yml','.yaml','.properties','.xml','.sh','.md'},
        'minecraft':{'.zip','.jar','.json','.yml','.yaml','.properties','.txt','.dat','.mcworld','.mca'}}

def now():
    return datetime.now(timezone.utc)

def iso(dt):
    return dt.isoformat(timespec='seconds')

@contextmanager
def open_db(server):
    db=sqlite3.connect(server.USAGE_DB,timeout=20)
    db.row_factory=sqlite3.Row
    try:
        with db:
            yield db
    finally:
        db.close()

def schema(server):
    with open_db(server) as db:
        db.executescript('''
        CREATE TABLE IF NOT EXISTS nx_cloud_plans (
          id TEXT PRIMARY KEY, category TEXT NOT NULL, title TEXT NOT NULL,
          price REAL NOT NULL, days INTEGER NOT NULL, description TEXT NOT NULL,
          media_url TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1);
        CREATE TABLE IF NOT EXISTS nx_cloud_orders (
          id TEXT PRIMARY KEY, user_id TEXT NOT NULL, email TEXT NOT NULL,
          plan_id TEXT NOT NULL, project_name TEXT NOT NULL DEFAULT '', slug TEXT NOT NULL DEFAULT '',
          proof TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
          amount REAL NOT NULL, plan_days INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, reviewed_at TEXT NOT NULL DEFAULT '',
          review_note TEXT NOT NULL DEFAULT '');
        CREATE INDEX IF NOT EXISTS nx_cloud_orders_user ON nx_cloud_orders(user_id,created_at);
        CREATE TABLE IF NOT EXISTS nx_cloud_access (
          user_id TEXT PRIMARY KEY, expires_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS nx_cloud_projects (
          id TEXT PRIMARY KEY,user_id TEXT NOT NULL, name TEXT NOT NULL,slug TEXT NOT NULL,
          category TEXT NOT NULL,paid_until TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'awaiting_provision',
          hostname TEXT NOT NULL DEFAULT '',port INTEGER NOT NULL DEFAULT 0,
          domain TEXT NOT NULL DEFAULT '', panel_url TEXT NOT NULL DEFAULT '',
          archive_file TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS nx_cloud_project_owner ON nx_cloud_projects(user_id,created_at);
        CREATE UNIQUE INDEX IF NOT EXISTS nx_cloud_project_domain ON nx_cloud_projects(domain) WHERE domain<>'';
        CREATE TABLE IF NOT EXISTS nx_cloud_notifications (
          id TEXT PRIMARY KEY, user_id TEXT NOT NULL, message TEXT NOT NULL,
          created_at TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0);
        ''')
        cols={row[1] for row in db.execute('PRAGMA table_info(nx_cloud_orders)')}
        if 'plan_days' not in cols: db.execute('ALTER TABLE nx_cloud_orders ADD COLUMN plan_days INTEGER NOT NULL DEFAULT 0')
        for slug,cat,title,price,days,desc in DEFAULTS:
            db.execute('INSERT OR IGNORE INTO nx_cloud_plans(id,category,title,price,days,description) VALUES (?,?,?,?,?,?)', (slug,cat,title,price,days,desc))
        # Migración de descripciones antiguas sin tocar textos personalizados.
        db.execute("UPDATE nx_cloud_plans SET description='HTML, CSS y JS · Cloudflare Pages' WHERE category='web' AND description='HTML, CSS, JS y PHP · hosting aislado'")
        nexus_cloud_pages.init_schema(db)

def send(handler,status,data):
    handler.send_json(status,data)
    return True

def body(handler,max_size=1_000_000):
    try: size=int(handler.headers.get('Content-Length','0'))
    except (ValueError,TypeError): size=0
    if size<=0 or size>max_size:
        return None
    try:
        data=json.loads(handler.rfile.read(size))
        return data if isinstance(data,dict) else None
    except (ValueError,UnicodeError): return None

def access_tier(profile, server):
    """No permitir operaciones Cloud cuando no se puede verificar el plan."""
    if not isinstance(profile, dict):
        return 'unknown'
    plan = str(profile.get('planId') or profile.get('plan') or '').strip().lower()
    if plan in ('pro', 'studio', 'estudio', 'alquiler', 'rental') or plan.startswith('custom-'):
        return 'other'
    if plan == 'premium' and not server.is_free_plan(profile):
        return 'premium'
    # Premium vencido se considera Gratis solo tras aprobación Cloud independiente.
    if plan in ('free', 'gratis', 'gratuito') or (plan == 'premium' and server.is_free_plan(profile)):
        return 'free'
    return 'unknown'


def can_access(profile, db, uid, server):
    """Solo Premium vigente o Gratis con autorización Cloud vigente y aprobada."""
    tier = access_tier(profile, server)
    if tier == 'premium':
        return True
    if tier != 'free':
        return False
    row = db.execute('SELECT expires_at FROM nx_cloud_access WHERE user_id=?', (uid,)).fetchone()
    if not row:
        return False
    try:
        return datetime.fromisoformat(row['expires_at']) > now()
    except (ValueError, TypeError):
        return False


def grant_free_access(db, uid, until, message=None):
    """Extiende el derecho de una cuenta Gratis, nunca altera su plan Firebase."""
    row = db.execute('SELECT expires_at FROM nx_cloud_access WHERE user_id=?', (uid,)).fetchone()
    current = None
    if row:
        try: current = datetime.fromisoformat(row['expires_at'])
        except (ValueError, TypeError): pass
    expiry = max(until, current) if current else until
    db.execute('INSERT INTO nx_cloud_access(user_id,expires_at) VALUES(?,?) '
               'ON CONFLICT(user_id) DO UPDATE SET expires_at=excluded.expires_at',
               (uid, iso(expiry)))
    if message:
        notice(db, uid, message)


def hosting_ready(category=''):
    # Nunca habilita bots/Minecraft sin capacidad aislada realmente operativa.
    if os.environ.get('NEXUS_CLOUD_HOSTING_READY','').strip()=='1':
        return True
    if category in ('web', 'access'):
        return nexus_cloud_pages.web_sales_ready()
    return False


def plan_dict(row):
    return {key:row[key] for key in ('id','category','title','price','days','description','media_url','enabled')}

def proj_dict(row):
    return {k:row[k] for k in ('id','name','slug','category','paid_until','status','hostname','port','domain','panel_url','created_at','cf_pages_url','cf_deployed_at','cf_last_error')} | {'hasUpload':bool(row['archive_file'])}

def notice(db,uid,msg):
    db.execute('INSERT INTO nx_cloud_notifications(id,user_id,message,created_at) VALUES(?,?,?,?)',(uuid.uuid4().hex,uid,msg[:280],iso(now())))

def proof_image(value):
    if not isinstance(value,str) or len(value)>1_000_000:
        raise ValueError('Adjunta una imagen de comprobante JPG, PNG o WebP (máx. 650 KB).')
    match=re.fullmatch(r'data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)',value)
    if not match: raise ValueError('Comprobante inválido. Usa una imagen JPG, PNG o WebP.')
    try: blob=base64.b64decode(match.group(2),validate=True)
    except (ValueError,binascii.Error): raise ValueError('Comprobante base64 inválido.')
    if len(blob)>MAX_RECEIPT: raise ValueError('Comprobante demasiado grande: máximo 650 KB.')
    kind=match.group(1)
    valid=(kind=='png' and blob.startswith(b'\x89PNG\r\n\x1a\n')) or (kind=='jpeg' and blob.startswith(b'\xff\xd8\xff')) or (kind=='webp' and blob.startswith(b'RIFF') and blob[8:12]==b'WEBP')
    if not valid: raise ValueError('Contenido del comprobante no coincide con su formato.')
    return value

def private_dir(server):
    # Fuera de documentos públicos si el operador configura una ruta dedicada.
    p=Path(os.environ.get('NEXUS_CLOUD_PRIVATE_DIR',str(server.ROOT/'.nexus_cloud_private'))).expanduser()
    p.mkdir(mode=0o700,parents=True,exist_ok=True)
    return p

def validate_upload(raw,category):
    """ZIP o archivos enumerados; comprueba tipo, rutas, tamaños y descompresión.
    No extrae, ejecuta, interpreta ni sirve por HTTP los contenidos subidos.
    """
    if len(raw)>MAX_UPLOAD: raise ValueError('Máximo 8 MB por proyecto.')
    try: z=zipfile.ZipFile(io.BytesIO(raw))
    except (zipfile.BadZipFile,ValueError): raise ValueError('Envía un ZIP válido.')
    infos=z.infolist()
    if not infos or len(infos)>200: raise ValueError('El ZIP debe contener entre 1 y 200 archivos.')
    total=0
    for item in infos:
        name=item.filename.replace('\\','/')
        if name.startswith('/') or '..' in name.split('/') or '\x00' in name or len(name)>240:
            raise ValueError('El ZIP contiene rutas no permitidas.')
        if (item.external_attr>>16)&0o170000==0o120000:
            raise ValueError('Los enlaces simbólicos no están permitidos.')
        if item.is_dir(): continue
        ext=Path(name).suffix.lower()
        if ext not in EXTS[category]: raise ValueError(f'Extensión no permitida: {ext or "sin extensión"}.')
        total+=item.file_size
        if item.file_size>MAX_UPLOAD or total>32*1024*1024 or (item.file_size>100_000 and item.file_size/max(item.compress_size,1)>150):
            raise ValueError('ZIP demasiado grande al descomprimir o sospechoso.')
    return True

def save_project_archive(server,db,row,uid,content):
    validate_upload(content,row['category'])
    private=private_dir(server)
    name=f'{uuid.uuid4().hex}.zip'
    target=private/name
    with target.open('xb') as fp:fp.write(content)
    os.chmod(target,0o600)
    old=row['archive_file']
    db.execute('UPDATE nx_cloud_projects SET archive_file=? WHERE id=? AND user_id=?',(name,row['id'],uid))
    notice(db,uid,'Archivos del proyecto recibidos. Solo se desplegarán en un entorno aislado.')
    if old and re.fullmatch(r'[0-9a-f]{32}\.zip',old):
        try:(private/old).unlink(missing_ok=True)
        except OSError:pass


def encoded_files_to_zip(files,category):
    if not isinstance(files,list) or not 1<=len(files)<=40:
        raise ValueError('Adjunta entre 1 y 40 archivos.')
    target=io.BytesIO();total=0
    with zipfile.ZipFile(target,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=4) as archive:
        for item in files:
            if not isinstance(item,dict):raise ValueError('Archivo inválido.')
            name=str(item.get('name',''))
            if (not name or len(name)>180 or chr(92) in name or name.startswith('/')
                or '..' in name.split('/') or Path(name).suffix.lower() not in EXTS[category]):
                raise ValueError(f'Nombre/extensión no permitida: {name[:50]}')
            try:blob=base64.b64decode(item.get('base64',''),validate=True)
            except (ValueError,binascii.Error,TypeError):raise ValueError('Datos de archivo no válidos.')
            total+=len(blob)
            if total>MAX_UPLOAD:raise ValueError('Máximo 8 MB entre todos los archivos.')
            archive.writestr(name,blob)
    result=target.getvalue()
    validate_upload(result,category)
    return result


def handle(handler,method,server):
    path=urlsplit(handler.path).path
    if not path.startswith('/api/cloud/'):
        return False
    identity=handler.feedback_identity()
    if identity is None: return True
    uid=identity['localId']; admin=server.feedback_is_admin(identity)
    authorization=handler.headers.get('Authorization','')
    token=authorization[7:].strip() if authorization.startswith('Bearer ') else ''
    schema(server)
    pages_handled=nexus_cloud_pages.handle_cloudflare(handler,method,server,identity,admin,open_db,schema,body,send,notice)
    if pages_handled: return True
    if method=='GET' and path=='/api/cloud/catalog':
        with open_db(server) as db:
            plans=[plan_dict(p) for p in db.execute('SELECT * FROM nx_cloud_plans ORDER BY CASE category WHEN "access" THEN 0 WHEN "web" THEN 1 WHEN "bot" THEN 2 ELSE 3 END, days') if p['enabled']]
            profile=server.read_firestore_user_profile(uid,token) or {}
            allowed=admin or can_access(profile,db,uid,server)
            projects=[proj_dict(r) for r in db.execute('SELECT * FROM nx_cloud_projects WHERE user_id=? ORDER BY created_at DESC LIMIT 100',(uid,))]
            orders=[{k:r[k] for k in ('id','plan_id','project_name','status','amount','created_at','review_note')} for r in db.execute('SELECT * FROM nx_cloud_orders WHERE user_id=? ORDER BY created_at DESC LIMIT 50',(uid,))]
            access=db.execute('SELECT expires_at FROM nx_cloud_access WHERE user_id=?',(uid,)).fetchone()
        return send(handler,200,{'plans':plans,'access':allowed,'accessTier':access_tier(profile,server),'accessExpiresAt':access['expires_at'] if access else None,'projects':projects if allowed else [],'orders':orders,'provisioning':'cloudflare_pages_static_only', 'hostingReady':hosting_ready(), 'webHostingReady':hosting_ready('web'), 'isAdmin':admin, 'pagesConfigured':nexus_cloud_pages.configured()})
    if method=='GET' and path=='/api/cloud/notifications':
        with open_db(server) as db:
            rows=db.execute('SELECT id,message,created_at,seen FROM nx_cloud_notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 20',(uid,)).fetchall()
        return send(handler,200,{'notifications':[dict(r) for r in rows]})
    if method=='POST' and path=='/api/cloud/notifications/read':
        data=body(handler)
        if data is None: return send(handler,400,{'error':'JSON inválido.'})
        with open_db(server) as db:db.execute('UPDATE nx_cloud_notifications SET seen=1 WHERE id=? AND user_id=?',(str(data.get('id'))[:40],uid))
        return send(handler,200,{'ok':True})
    if method=='POST' and path=='/api/cloud/order':
        data=body(handler,1_200_000)
        if data is None:return send(handler,400,{'error':'Solicitud demasiado grande o inválida.'})
        try: receipt=proof_image(data.get('receipt'))
        except ValueError as error:return send(handler,400,{'error':str(error)})
        with open_db(server) as db:
            db.execute('BEGIN IMMEDIATE')
            plan=db.execute('SELECT * FROM nx_cloud_plans WHERE id=? AND enabled=1',(str(data.get('planId',''))[:64],)).fetchone()
            if plan is None:return send(handler,404,{'error':'Plan no disponible.'})
            if not hosting_ready(plan['category']):
                return send(handler,503,{'error':'Este servicio todavía no puede entregarse. Las ventas siguen pausadas.'})
            profile=server.read_firestore_user_profile(uid,token) or {}
            tier = access_tier(profile, server)
            if not admin and tier not in ('free', 'premium'):
                return send(handler, 403, {'error':'Nexus Cloud solo está disponible para Premium o Gratis con una compra aprobada. Los planes Pro y Estudio no tienen acceso.'})
            if plan['category'] not in ('access','web') and not (admin or can_access(profile,db,uid,server)):
                return send(handler,403,{'error':'Este servicio requiere acceso Cloud aprobado.'})
            project_name=str(data.get('projectName','')).strip()
            slug=str(data.get('slug','')).strip().lower()
            if plan['category']=='access': project_name='';slug=''
            elif not (3<=len(project_name)<=70 and SLUG.fullmatch(slug)):
                return send(handler,400,{'error':'Escribe el nombre del proyecto y un slug de 3 a 40 caracteres (letras minúsculas, números, guiones).'})
            if slug in RESERVED:return send(handler,400,{'error':'Ese identificador está reservado.'})
            existing=db.execute('SELECT 1 FROM nx_cloud_projects WHERE user_id=? AND slug=?',(uid,slug)).fetchone() if slug else None
            if existing:
                prior=db.execute('SELECT category FROM nx_cloud_projects WHERE user_id=? AND slug=?',(uid,slug)).fetchone()
                if prior['category']!=plan['category']:return send(handler,409,{'error':'Este identificador pertenece a otro tipo de hosting.'})
            pending=db.execute('SELECT count(*) FROM nx_cloud_orders WHERE user_id=? AND status="pending"',(uid,)).fetchone()[0]
            if pending>=4:return send(handler,429,{'error':'Ya tienes cuatro comprobantes en revisión.'})
            oid=uuid.uuid4().hex
            db.execute('INSERT INTO nx_cloud_orders(id,user_id,email,plan_id,project_name,slug,proof,amount,plan_days,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',(oid,uid,str(identity.get('email',''))[:255],plan['id'],project_name,slug,receipt,plan['price'],plan['days'],iso(now())))
        return send(handler,201,{'ok':True,'id':oid,'status':'pending','amount':plan['price'],'currency':'USD','message':'Comprobante enviado. El pago se revisa manualmente; todavía no está activado.'})
    if method=='POST' and path in ('/api/cloud/upload','/api/cloud/upload-files'):
        if not admin:
            profile = server.read_firestore_user_profile(uid, token) or {}
            with open_db(server) as access_db:
                if not can_access(profile, access_db, uid, server):
                    return send(handler, 403, {'error':'Panel privado: requiere Premium vigente o cuenta Gratis con comprobante aprobado.'})
        project_id=(str(handler.headers.get('X-Cloud-Project','')) if path.endswith('/upload') else '')
        if path.endswith('/upload'):
            try:size=int(handler.headers.get('Content-Length','0'))
            except (ValueError,TypeError):size=0
            if not 1<=size<=MAX_UPLOAD:return send(handler,413,{'error':'ZIP máximo 8 MB.'})
            content=handler.rfile.read(size)
        else:
            data=body(handler,12_000_000)
            if data is None:return send(handler,400,{'error':'JSON inválido o demasiado grande.'})
            project_id=str(data.get('projectId',''))
        if not re.fullmatch(r'[0-9a-f]{32}',project_id):return send(handler,400,{'error':'Proyecto inválido.'})
        with open_db(server) as db:
            row=db.execute('SELECT * FROM nx_cloud_projects WHERE id=? AND user_id=?',(project_id,uid)).fetchone()
            if row is None:return send(handler,404,{'error':'Proyecto no encontrado.'})
            if datetime.fromisoformat(row['paid_until'])<=now():return send(handler,403,{'error':'La suscripción de este proyecto venció.'})
            if row['category'] not in EXTS:return send(handler,400,{'error':'Categoría inválida.'})
            try:
                if path.endswith('upload-files'):
                    content=encoded_files_to_zip(data.get('files'),row['category'])
                save_project_archive(server,db,row,uid,content)
            except ValueError as error:return send(handler,400,{'error':str(error)})
        return send(handler,201,{'ok':True,'message':'Archivos almacenados privadamente. No se han ejecutado ni desplegado.'})
    # ADMINISTRACIÓN
    if path.startswith('/api/cloud/admin/'):
        if not admin:return send(handler,403,{'error':'Solo administradores verificados.'})
        if method=='GET' and re.fullmatch(r'/api/cloud/admin/project-archive/[0-9a-f]{32}',path):
            project_id=path.rsplit('/',1)[-1]
            with open_db(server) as db:
                row=db.execute('SELECT archive_file FROM nx_cloud_projects WHERE id=?',(project_id,)).fetchone()
            if not row or not row['archive_file'] or not re.fullmatch(r'[0-9a-f]{32}\.zip',row['archive_file']):
                return send(handler,404,{'error':'No hay archivos subidos para este proyecto.'})
            target=private_dir(server)/row['archive_file']
            if not target.is_file():return send(handler,404,{'error':'Archivo privado no disponible.'})
            # Solo administradores pueden descargar los archivos para revisarlos en aislamiento.
            data=target.read_bytes()
            handler.send_response(200)
            handler.send_header('Content-Type','application/zip')
            handler.send_header('Content-Disposition','attachment; filename="nexus-cloud-project.zip"')
            handler.send_header('Cache-Control','no-store')
            handler.send_header('X-Content-Type-Options','nosniff')
            handler.send_header('Content-Length',str(len(data)))
            handler.end_headers()
            handler.wfile.write(data)
            return True
        if method=='POST' and path=='/api/cloud/admin/access':
            data = body(handler, 2048)
            if data is None:
                return send(handler,400,{'error':'Datos inválidos.'})
            user_id = str(data.get('userId','')).strip()
            decision = str(data.get('action','grant'))
            if not re.fullmatch(r'[A-Za-z0-9:_-]{1,128}',user_id) or decision not in ('grant','revoke'):
                return send(handler,400,{'error':'Usuario o acción inválidos.'})
            if decision == 'grant':
                # No dar accesos manuales a quienes no presentaron una compra aprobada.
                with open_db(server) as db:
                    has_receipt = db.execute('SELECT 1 FROM nx_cloud_orders WHERE user_id=? AND status="approved" LIMIT 1',
                                             (user_id,)).fetchone()
                if not has_receipt:
                    return send(handler,409,{'error':'Aprueba primero un comprobante de este usuario; después podrás extender su acceso.'})
                try: days = int(data.get('days', 30))
                except (TypeError, ValueError): days = 0
                if not 1 <= days <= 730:
                    return send(handler,400,{'error':'Selecciona entre 1 y 730 días.'})
            with open_db(server) as db:
                if decision == 'revoke':
                    db.execute('DELETE FROM nx_cloud_access WHERE user_id=?',(user_id,))
                    notice(db,user_id,'Tu acceso individual a Nexus Cloud fue revocado por administración.')
                else:
                    grant_free_access(db,user_id,now()+timedelta(days=days),
                        'Administración aprobó tu acceso a Nexus Cloud. Entra al panel de páginas web.')
            return send(handler,200,{'ok':True,'message':'Acceso individual actualizado. Solo cuentas Gratis pueden utilizar la concesión.'})
        if method=='GET' and path=='/api/cloud/admin/overview':
            with open_db(server) as db:
                plans=[plan_dict(r) for r in db.execute('SELECT * FROM nx_cloud_plans ORDER BY category, days')]
                orders=[{k:r[k] for k in ('id','user_id','email','plan_id','project_name','slug','proof','status','amount','created_at','review_note')} for r in db.execute('SELECT * FROM nx_cloud_orders WHERE status="pending" ORDER BY created_at DESC LIMIT 35')]
                projects=[dict(r) for r in db.execute('SELECT id,user_id,name,slug,category,paid_until,status,hostname,port,domain,panel_url,created_at FROM nx_cloud_projects ORDER BY created_at DESC LIMIT 100')]
                access_list=[dict(r) for r in db.execute('SELECT user_id,expires_at FROM nx_cloud_access ORDER BY expires_at DESC LIMIT 100')]
            return send(handler,200,{'plans':plans,'orders':orders,'projects':projects,'accessList':access_list})
        if method=='POST' and path=='/api/cloud/admin/plan':
            data=body(handler)
            if data is None:return send(handler,400,{'error':'JSON inválido.'})
            pid=str(data.get('id',''))
            with open_db(server) as db:
                plan=db.execute('SELECT * FROM nx_cloud_plans WHERE id=?',(pid,)).fetchone()
                if plan is None:return send(handler,404,{'error':'Plan desconocido.'})
                title=str(data.get('title','')).strip();desc=str(data.get('description','')).strip()
                media=str(data.get('mediaUrl','')).strip()
                try:price=float(data.get('price'));days=int(data.get('days'))
                except (ValueError,TypeError):return send(handler,400,{'error':'Precio o duración inválidos.'})
                if not (0<price<=50000 and 1<=days<=1095 and 3<=len(title)<=80 and len(desc)<=240):return send(handler,400,{'error':'Datos del plan fuera de rango.'})
                if media:
                    parts=urlsplit(media)
                    if parts.scheme!='https' or not parts.hostname or parts.username or parts.password or len(media)>800 or not re.search(r'\.(?:gif|webp|png|jpg|jpeg|mp4|webm)(?:[?#]|$)',media,re.I):
                        return send(handler,400,{'error':'La portada debe ser una URL HTTPS directa de imagen, GIF o vídeo MP4/WebM.'})
                db.execute('UPDATE nx_cloud_plans SET title=?,description=?,price=?,days=?,media_url=?,enabled=? WHERE id=?',(title,desc,price,days,media,int(data.get('enabled') is True),pid))
            return send(handler,200,{'ok':True})
        if method=='POST' and path=='/api/cloud/admin/review':
            data=body(handler)
            if data is None:return send(handler,400,{'error':'JSON inválido.'})
            oid=str(data.get('id',''));decision=str(data.get('decision',''))
            if not re.fullmatch(r'[0-9a-f]{32}',oid) or decision not in ('approved','rejected'):
                return send(handler,400,{'error':'Revisión inválida.'})
            with open_db(server) as db:
                db.execute('BEGIN IMMEDIATE')
                order=db.execute('SELECT * FROM nx_cloud_orders WHERE id=? AND status="pending"',(oid,)).fetchone()
                if order is None:return send(handler,409,{'error':'La solicitud ya se revisó o no existe.'})
                plan=db.execute('SELECT * FROM nx_cloud_plans WHERE id=?',(order['plan_id'],)).fetchone()
                if plan is None:return send(handler,409,{'error':'Plan eliminado.'})
                note=str(data.get('note','')).strip()[:240]
                plan_days=int(order['plan_days'] or plan['days'])
                if decision=='approved':
                    if plan['category']=='access':
                        row=db.execute('SELECT expires_at FROM nx_cloud_access WHERE user_id=?',(order['user_id'],)).fetchone()
                        start=max(now(),datetime.fromisoformat(row['expires_at'])) if row else now()
                        grant_free_access(db,order['user_id'],start+timedelta(days=plan_days))
                        msg='Tu membresía Nexus Cloud fue aprobada y ya puedes acceder al catálogo de hosting.'
                    else:
                        prior=db.execute('SELECT id,paid_until FROM nx_cloud_projects WHERE user_id=? AND slug=?',(order['user_id'],order['slug'])).fetchone()
                        if prior:
                            dt=max(now(),datetime.fromisoformat(prior['paid_until']))+timedelta(days=plan_days)
                            db.execute('UPDATE nx_cloud_projects SET paid_until=? WHERE id=?',(iso(dt),prior['id']))
                        else:
                            db.execute('INSERT INTO nx_cloud_projects(id,user_id,name,slug,category,paid_until,created_at) VALUES(?,?,?,?,?,?,?)',(uuid.uuid4().hex,order['user_id'],order['project_name'],order['slug'],plan['category'],iso(now()+timedelta(days=plan_days)),iso(now())))
                        # Comprobante WEB aprobado: otorga a Gratis entrada hasta el vencimiento de esa web.
                        # El usuario sigue necesitando su propia suscripción para publicar ese proyecto.
                        if plan['category'] == 'web':
                            paid = db.execute('SELECT paid_until FROM nx_cloud_projects WHERE user_id=? AND slug=?',
                                              (order['user_id'],order['slug'])).fetchone()
                            if paid:
                                grant_free_access(db,order['user_id'],datetime.fromisoformat(paid['paid_until']))
                        msg=(f'Pago aprobado para {order["project_name"]}. Abre NexusCloud.html para subir y publicar tu web.' if plan['category']=='web' else f'Pago aprobado para {order["project_name"]}. Proyecto creado, pendiente de hosting aislado.')
                else: msg=f'Tu pago de {plan["title"]} no fue aprobado. {note}'
                db.execute('UPDATE nx_cloud_orders SET status=?,reviewed_at=?,review_note=? WHERE id=?',(decision,iso(now()),note,oid))
                notice(db,order['user_id'],msg)
            return send(handler,200,{'ok':True,'message':'Revisión guardada y notificación creada.'})
        if method=='POST' and path=='/api/cloud/admin/connection':
            data=body(handler)
            if data is None:return send(handler,400,{'error':'JSON inválido.'})
            project_id=str(data.get('id',''))
            hostname=str(data.get('hostname','')).strip();port=data.get('port',0)
            panel=str(data.get('panelUrl','')).strip();domain=str(data.get('domain','')).strip()
            try:port=int(port)
            except (ValueError,TypeError):port=0
            if not re.fullmatch(r'[0-9a-f]{32}',project_id) or not HOST.fullmatch(hostname) or not 1<=port<=65535:
                return send(handler,400,{'error':'Registra la IP/host y el puerto real asignado por el panel de hosting.'})
            if panel and (urlsplit(panel).scheme!='https' or not urlsplit(panel).hostname or len(panel)>600):return send(handler,400,{'error':'URL de panel HTTPS no válida.'})
            if domain and (domain!=str(data.get('domain','')).strip().lower() or not re.fullmatch(r'[a-z][a-z0-9-]{2,39}\.nexusforms\.lat',domain) or domain.split('.')[0] in RESERVED):return send(handler,400,{'error':'Utiliza un subdominio de primer nivel válido, por ejemplo proyecto.nexusforms.lat, solo si DNS y SSL ya están configurados.'})
            with open_db(server) as db:
                row=db.execute('SELECT user_id FROM nx_cloud_projects WHERE id=?',(project_id,)).fetchone()
                if not row:return send(handler,404,{'error':'Proyecto no existe.'})
                try:
                    db.execute('UPDATE nx_cloud_projects SET hostname=?,port=?,domain=?,panel_url=?,status="connection_assigned" WHERE id=?',(hostname,port,domain,panel,project_id))
                except sqlite3.IntegrityError:
                    return send(handler,409,{'error':'Este subdominio ya está asignado a otro proyecto.'})
                notice(db,row['user_id'],'El administrador registró datos de conexión para tu servidor. Verifica su disponibilidad antes de usarlo.')
            return send(handler,200,{'ok':True,'message':'Datos guardados. Esto no crea el servidor ni comprueba que esté funcionando.'})
    return send(handler,404,{'error':'Ruta Nexus Cloud desconocida.'})
