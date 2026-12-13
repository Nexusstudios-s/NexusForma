import {auth, authReady} from './firebase.js';
import {onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
const $ = s => document.querySelector(s);
const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const allowedExt = /\.(?:html?|css|m?js|json|txt|xml|svg|png|jpe?g|gif|webp|ico|woff2?|ttf|otf|map|avif|zip)$/i;
let sites=[], selected=[], busy=false, pagesConfig=null, catalog=null;
let panelAuthorized=false;
function global(message, type=''){$('#globalNotice').textContent=message;$('#globalNotice').className='notice '+type;}
function feedback(message,type=''){$('#deployStatus').textContent=message;$('#deployStatus').className='message '+type;}
function busyState(next){busy=next;$('#uploadBtn').disabled=next||!selected.length||!$('#projectSelect').value;$('#deployBtn').disabled=next||!$('#projectSelect').value||!pagesConfig?.configured;$('#makeDemo').disabled=next;$('#refresh').disabled=next;}
async function api(path, opts={}){
  const user=auth.currentUser;
  if(!user) throw Error('Debes iniciar sesión en Nexus Forma para utilizar el panel.');
  const token=await user.getIdToken();
  const res=await fetch('/api/cloud/'+path,{
    method:opts.method||'GET',cache:'no-store',credentials:'same-origin',
    headers:{Authorization:'Bearer '+token,...(opts.body?{'Content-Type':'application/json'}:{}),...(opts.headers||{})},
    body:opts.binary || (opts.body?JSON.stringify(opts.body):undefined)
  });
  const contentType=res.headers.get('content-type')||'sin Content-Type';
  const raw=await res.text();
  let json;
  try { json=JSON.parse(raw); }
  catch {
    let hint='Revisa la ruta /api/cloud/ en el proxy y confirma que Python haya iniciado.';
    if(res.status===502||res.status===503||res.status===504) hint='El proxy no pudo contactar al backend Python. Revisa la consola Pterodactyl.';
    else if(res.status===404) hint='La ruta no existe en el servidor publicado, o el proxy la envía a una web estática.';
    else if(res.status===200) hint='Una página HTML fue devuelta en lugar de JSON. Revisa las reglas try_files /api/ del proxy.';
    else if(res.status===403) hint='Cloudflare o el proxy podría estar bloqueando la solicitud.';
    throw Error(`API /api/cloud/${path}: HTTP ${res.status}, ${contentType}. ${hint}`);
  }
  if(!res.ok) throw Error(`API /api/cloud/${path}: HTTP ${res.status}. ${json.error||'Error del backend.'}`);
  if(json===null||typeof json!=='object'||Array.isArray(json)) throw Error(`API /api/cloud/${path}: el servidor no devolvió un objeto JSON válido.`);
  return json;
}
function gatePanel(locked, message=''){
  document.body.classList.remove('nx-cloud-checking');
  document.body.classList.toggle('nx-cloud-locked',locked);
  const gate=$('#nxCloudGate');
  gate.hidden=!locked;
  if(locked){
    $('#nxCloudGateTitle').textContent='Acceso restringido a Nexus Cloud';
    $('#nxCloudGateText').textContent=message;
  }
}
$('#nxCloudGateRetry')?.addEventListener('click',load);
function formatDate(raw){try{return new Date(raw).toLocaleDateString('es-CO',{year:'numeric',month:'short',day:'numeric'})}catch{return '—'}}
function selectProject(id){$('#projectSelect').value=id;$('#publicar').scrollIntoView({behavior:'smooth',block:'start'});busyState(false)}
function render(){
  if (!panelAuthorized) return;
  sites=(catalog?.projects||[]).filter(p=>p.category==='web');
  $('#statSites').textContent=sites.length;
  $('#statLive').textContent=sites.filter(p=>p.cf_pages_url).length;
  $('#makeDemo').hidden=!catalog?.isAdmin;
  const prev=$('#projectSelect').value;
  $('#projectSelect').innerHTML='<option value="">Selecciona una web aprobada…</option>'+sites.map(p=>`<option value="${h(p.id)}">${h(p.name)} · ${h(p.slug)}</option>`).join('');
  if(sites.some(p=>p.id===prev)) $('#projectSelect').value=prev;
  $('#siteGrid').innerHTML=sites.length?sites.map(p=>{
    const live=Boolean(p.cf_pages_url), expired=new Date(p.paid_until)<new Date();
    const status=p.status==='deploying'?'Publicando…':live?'Publicada':p.status==='deploy_failed'?'Reintentar':'Sin publicar';
    const link=live?`<a class="url-link" href="${h(p.cf_pages_url)}" target="_blank" rel="noopener noreferrer">${h(p.cf_pages_url)} ↗</a>`:'<p>Sube los archivos y publica para crear tu URL.</p>';
    const custom=p.domain?`<p>🌐 Subdominio solicitado: <code>${h(p.domain)}</code> (verifica DNS/SSL)</p>`:'';
    const domainButton=live&&catalog.isAdmin&&pagesConfig?.customDomainAvailable&&!p.domain?`<button class="btn ghost" type="button" data-domain="${h(p.id)}">+ Subdominio</button>`:'';
    return `<article class="site-card"><div class="site-head"><span class="site-symbol">◫</span><span class="tag ${live?'published':''}">${h(status)}</span></div><h3>${h(p.name)}</h3><p>ID: ${h(p.slug)}</p>${link}${custom}<p class="expires">${expired?'Vencido':'Vigente hasta'} ${formatDate(p.paid_until)}</p>${p.cf_last_error?`<p style="color:#f7b2b2">${h(p.cf_last_error)}</p>`:''}<div class="site-actions"><button class="btn secondary" type="button" data-project="${h(p.id)}">Gestionar ↗</button>${domainButton}</div></article>`;
  }).join(''):`<div class="empty-state">Todavía no tienes sitios web aprobados. Desde <strong>Nexus Forma → Nexus Cloud</strong> elige un plan Web y envía tu comprobante; cuando se apruebe aparecerá aquí. ${catalog?.isAdmin?'También puedes crear una demo de administrador para probar la conexión.':''}</div>`;
  document.querySelectorAll('[data-project]').forEach(b=>b.addEventListener('click',()=>selectProject(b.dataset.project)));
  document.querySelectorAll('[data-domain]').forEach(b=>b.addEventListener('click',()=>assignDomain(b.dataset.domain)));
  busyState(false);
}
async function load(){
  try{
    [pagesConfig,catalog]=await Promise.all([api('pages/config'),api('catalog')]);
    panelAuthorized = Boolean(catalog.access || catalog.isAdmin);
    gatePanel(!panelAuthorized, catalog.accessTier === 'other'
      ? 'Tu plan actual no incluye Nexus Cloud. Solo Premium tiene entrada directa; el plan Gratis necesita comprobante aprobado.'
      : 'Necesitas Premium o tener un comprobante de Nexus Cloud aprobado desde tu cuenta Gratis. Puedes solicitarlo en Nexus Forma.');
    if (!panelAuthorized) return;
    render();
    const active=pagesConfig.configured;
    $('#cloudHealth').className='health '+(active?'ok':'bad');
    $('#cloudHealth').innerHTML='<i></i>'+(active?'Cloudflare configurado':'Cloudflare pendiente');
    global(active?'Conexión con backend lista. Selecciona tu web para comenzar.':'Tu cuenta está conectada, pero el administrador aún debe activar Cloudflare Pages en .env.',active?'ok':'');
  }catch(error){gatePanel(true,'No pudimos verificar tus permisos: '+error.message);global(error.message,'error');$('#cloudHealth').className='health bad';$('#cloudHealth').textContent='API no disponible';}
}
function fileSelection(files){
  selected=[...files];
  if(selected.length>40){selected=[];feedback('Selecciona máximo 40 archivos por carga. Para una web completa usa un ZIP.','error');return}
  const size=selected.reduce((n,file)=>n+file.size,0);
  if(size>8*1024*1024){selected=[];feedback('Máximo 8 MB por carga.','error');return}
  if(selected.some(file=>!allowedExt.test(file.name))){selected=[];feedback('Hay archivos no admitidos. Solo páginas estáticas (sin PHP ni archivos ejecutables).','error');return}
  if(selected.some(file=>file.name.toLowerCase().endsWith('.zip'))&&(selected.length!==1||!selected[0].name.toLowerCase().endsWith('.zip'))){selected=[];feedback('Sube un único ZIP o selecciona archivos sueltos, pero no ambos a la vez.','error');return}
  $('#selectedFiles').textContent=selected.length?selected.map(f=>f.name).slice(0,8).join(' · ')+(selected.length>8?` · y ${selected.length-8} más`:'')+` — ${(size/(1024*1024)).toFixed(2)} MB`:'Aún no has seleccionado archivos.';
  feedback(selected.length?'Archivos seleccionados. Pulsa «Guardar archivos».':'');
  busyState(false);
}
function base64(file){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(Error('No se pudo leer '+file.name));r.readAsDataURL(file)})}
async function upload(){
  const id=$('#projectSelect').value;
  if(!id||!selected.length)return feedback('Selecciona un proyecto y los archivos.','error');
  busyState(true);feedback('Subiendo archivos privados a Nexus Forma…');
  try{
    let result;
    if(selected.length===1 && /\.zip$/i.test(selected[0].name)){
      result=await api('upload',{method:'POST',binary:await selected[0].arrayBuffer(),headers:{'Content-Type':'application/zip','X-Cloud-Project':id}});
    }else{
      const files=[];
      for(const file of selected)files.push({name:file.webkitRelativePath||file.name,base64:await base64(file)});
      result=await api('upload-files',{method:'POST',body:{projectId:id,files}});
    }
    feedback(result.message+' Ahora puedes publicar en Cloudflare Pages.','ok');
    await load();
  }catch(error){feedback(error.message,'error')}
  finally{busyState(false)}
}
async function deploy(){
  const id=$('#projectSelect').value;
  if(!id)return feedback('Selecciona primero un proyecto.','error');
  if(!confirm('¿Publicar los archivos guardados de este proyecto en Cloudflare Pages?'))return;
  busyState(true);feedback('Cloudflare está preparando el despliegue…');
  try{
    const result=await api('pages/deploy',{method:'POST',body:{projectId:id}});
    feedback(result.message+' '+result.url,'ok');
    await load();
    $('#projectSelect').value=id;
  }catch(error){feedback(error.message,'error');await load();$('#projectSelect').value=id}
  finally{busyState(false)}
}
async function assignDomain(id){
  if(!confirm('¿Solicitar subdominio para esta web? Se necesita DNS y SSL validados en Cloudflare.'))return;
  busyState(true);
  try{const result=await api('admin/pages/domain',{method:'POST',body:{projectId:id}});await load();global(result.message+' '+result.domain,'ok')}
  catch(error){global(error.message,'error')}
  finally{busyState(false)}
}
async function createDemo(){
  if(!confirm('Crear proyecto de prueba privado para administrador con duración de 7 días?'))return;
  busyState(true);
  try{const result=await api('admin/pages/demo',{method:'POST',body:{}});await load();$('#projectSelect').value=result.projectId;feedback('Proyecto demo creado. Sube una carpeta con index.html y publica.','ok');$('#publicar').scrollIntoView({behavior:'smooth'})}
  catch(error){feedback(error.message,'error')}
  finally{busyState(false)}
}
$('#refresh').addEventListener('click',load);
$('#makeDemo').addEventListener('click',createDemo);
$('#chooseFiles').addEventListener('click',()=>$('#filesInput').click());
$('#chooseZip').addEventListener('click',()=>$('#zipInput').click());
$('#filesInput').addEventListener('change',e=>fileSelection(e.target.files));
$('#zipInput').addEventListener('change',e=>fileSelection(e.target.files));
$('#projectSelect').addEventListener('change',()=>busyState(false));
$('#uploadBtn').addEventListener('click',upload);
$('#deployBtn').addEventListener('click',deploy);
for(const event of ['dragenter','dragover']) $('#dropArea').addEventListener(event,e=>{e.preventDefault();$('#dropArea').classList.add('drag')});
for(const event of ['dragleave','drop']) $('#dropArea').addEventListener(event,e=>{e.preventDefault();$('#dropArea').classList.remove('drag')});
$('#dropArea').addEventListener('drop',e=>fileSelection(e.dataTransfer.files));
$('#dropArea').addEventListener('keydown',e=>{if(e.target===$('#dropArea')&&['Enter',' '].includes(e.key)){e.preventDefault();$('#filesInput').click()}});
$('#dropArea').addEventListener('click',e=>{if(!e.target.closest('button'))$('#filesInput').click()});
authReady.then(()=>onAuthStateChanged(auth,user=>{
  if(user){load()}else{gatePanel(true,'Inicia sesión en Nexus Forma. Premium tiene acceso directo y Gratis puede solicitar autorización con comprobante.');global('Inicia sesión para gestionar tus páginas.','error');}
})).catch(()=>gatePanel(true,'No se pudo iniciar Firebase. Recarga Nexus Forma e inicia sesión antes de acceder al panel.'));
