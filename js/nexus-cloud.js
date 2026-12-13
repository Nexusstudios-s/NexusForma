/* Nexus Cloud — interfaz y solicitudes de pago. Nunca ejecuta archivos de clientes. */
import {auth, authReady} from './firebase.js';
import {onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
const $=(s,root=document)=>root.querySelector(s);
const $$=(s,root=document)=>[...root.querySelectorAll(s)];
const clean=(value)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let catalog=null,category='web',purchase=null,receiptData='',signedUser=null,loading=false;
const status=(message)=>{$('#nxCloudMessages').textContent=message||'';};
const money=(price)=>`$${Number(price).toLocaleString('en-US',{maximumFractionDigits:2})}`;
const days=(n)=>n>=730?'2 años':n>=360?'1 año':n>=80?'3 meses':n>=29?'1 mes':`${n} días`;
function showError(error,place){(place?$(place):$('#nxCloudPaymentFeedback')).textContent=error?.message||String(error);}
async function request(path,{method='GET',body=null,binary=null,headers={}}={}){
  const user=auth.currentUser;
  if(!user)throw Error('Inicia sesión para utilizar Nexus Cloud.');
  const token=await user.getIdToken();
  const response=await fetch(`/api/cloud/${path}`,{
    method,cache:'no-store',credentials:'same-origin',
    headers:{Authorization:`Bearer ${token}`,...(body?{'Content-Type':'application/json'}:{}),...headers},
    body:binary|| (body?JSON.stringify(body):undefined)
  });
  const mime=response.headers.get('content-type')||'sin Content-Type';
  const raw=await response.text();
  let result;
  try { result=JSON.parse(raw); }
  catch {
    const hint=response.status>=500?'Revisa los errores y módulos Python en Pterodactyl.':
      response.status===200?'Parece que el proxy está devolviendo HTML en vez de la API. Revisa nginx /api/.':
      'Comprueba que la URL /api/cloud/ se envíe al backend Python.';
    throw Error(`API /api/cloud/${path}: HTTP ${response.status}, ${mime}. ${hint}`);
  }
  if(!response.ok)throw Error(result.error||`API /api/cloud/${path}: HTTP ${response.status}`);
  if(result===null||typeof result!=='object'||Array.isArray(result))throw Error(`API /api/cloud/${path}: respuesta JSON inesperada.`);
  return result;
}
function cover(plan){
  if(!plan.media_url)return '';
  const src=clean(plan.media_url);
  if(/\.(mp4|webm)(?:[?#]|$)/i.test(plan.media_url))return `<video class="nx-cloud-media" src="${src}" muted loop playsinline autoplay preload="none" aria-hidden="true"></video>`;
  return `<img class="nx-cloud-media" src="${src}" loading="lazy" alt="">`;
}
function planCard(plan,locked){
  const noun=plan.category==='access'?'MEMBRESÍA':plan.category==='web'?'WEB HOSTING':plan.category==='bot'?'BOT HOSTING':'MINECRAFT';
  return `<article class="nx-cloud-card">${cover(plan)}<div class="nx-cloud-grad"></div><div class="nx-cloud-card-body"><span class="nx-cloud-card-tag">${noun} · ${days(plan.days)}</span><h4>${clean(plan.title)}</h4><p>${clean(plan.description)}</p><div class="nx-cloud-card-bottom"><div class="nx-cloud-price">${money(plan.price)} <small>USD</small></div><button type="button" class="nx-cloud-button nx-cloud-button-main" data-cloud-buy="${clean(plan.id)}" ${locked?'disabled title="Requiere habilitación y acceso autorizado"':''}>${!(plan.category==='web'||plan.category==='access'?catalog.webHostingReady:catalog.hostingReady)?'En preparación':locked?'Acceso requerido':'Elegir plan →'}</button></div></div></article>`;
}
function formatDate(t){try{return new Date(t).toLocaleDateString('es-CO',{year:'numeric',month:'short',day:'numeric'});}catch{return String(t);}}
function render(){
  if(!catalog)return;
  $('#nxCloudAccess').textContent=!catalog.webHostingReady?'⚙ Publicación web en preparación':catalog.access?'✓ Panel de Nexus Cloud habilitado':'◌ Premium o Gratis con compra aprobada';
  const panel=$('#nxCloudPanelLink');if(panel)panel.hidden=!catalog.access&&!catalog.isAdmin;
  $('#nxCloudAccessPlans').innerHTML=(catalog.plans||[]).filter(p=>p.category==='access').map(p=>planCard(p,!catalog.webHostingReady||(catalog.accessTier==='other'&&!catalog.isAdmin))).join('');
  $('#nxCloudServicePlans').innerHTML=(catalog.plans||[]).filter(p=>p.category===category).map(p=>planCard(p,!(p.category==='web'?catalog.webHostingReady:catalog.hostingReady)||(catalog.accessTier==='other'&&!catalog.isAdmin))).join('')||'<p class="nx-cloud-empty">No hay planes activos para esta categoría.</p>';
  $('#nxCloudProjects').innerHTML=(catalog.projects||[]).map(p=>{
    const expiry=new Date(p.paid_until);const valid=expiry>Date.now();
    const connection=p.cf_pages_url?`<p>🌐 <a href="${clean(p.cf_pages_url)}" rel="noopener noreferrer" target="_blank">${clean(p.cf_pages_url)} ↗</a> · HTTPS (puerto 443 compartido)</p>`:(p.hostname&&p.port?`<p>Conexión registrada: <code>${clean(p.hostname)}:${Number(p.port)}</code></p>`:'<p>Sin dirección publicada todavía.</p>');
    const url=p.domain?`<p>Dominio solicitado/configurado: <code>${clean(p.domain)}</code> (verifica DNS y SSL)</p>`:'';
    const panel=p.panel_url&&/^https:\/\//.test(p.panel_url)?`<a target="_blank" rel="noopener noreferrer" href="${clean(p.panel_url)}">Abrir panel del servidor ↗</a>`:'';
    return `<article class="nx-cloud-project"><div class="nx-cloud-project-head"><h4>${clean(p.name)} <small>· ${clean(p.category)}</small></h4><span class="nx-cloud-access">${p.status==='awaiting_provision'?'Esperando asignación':'Conexión registrada'}</span></div><p>Suscripción hasta ${formatDate(p.paid_until)} · ${valid?'Vigente':'Vencida'}</p>${connection}${url}${panel}<div><input type="file" multiple accept=".zip,.html,.htm,.css,.js,.php,.py,.java,.jar,.json,.png,.jpg,.webp,.txt,.yml,.yaml,.properties,.svg,.ico,.xml,.woff2,.mjs,.sh" aria-label="Archivos para ${clean(p.name)}" data-cloud-upload-file="${clean(p.id)}"><button class="nx-cloud-button nx-cloud-button-ghost" data-cloud-upload="${clean(p.id)}" ${!valid?'disabled':''}>Subir archivos o ZIP · 8 MB</button> ${p.hasUpload?'<small>Archivo privado recibido ✓</small>':''}</div>${p.category==='web'&&(catalog.access||catalog.isAdmin)?'<p><a href="/NexusCloud.html" class="nx-cloud-button nx-cloud-button-main">Ir al panel de publicación ↗</a></p>':''}<p>Incluye tus archivos HTML/CSS/JS/PHP, Python/Java o Minecraft dentro del ZIP. No se ejecutan en Nexus Forma; requieren un entorno de hosting aislado.</p></article>`;
  }).join('')||'<p class="nx-cloud-empty">Aún no tienes proyectos aprobados. Selecciona un plan y envía un comprobante.</p>';
  $('#nxCloudOrders').innerHTML=(catalog.orders||[]).map(o=>`<div class="nx-cloud-order"><strong>${clean(o.project_name||o.plan_id)} · ${money(o.amount)} USD</strong><p>${o.status==='pending'?'🕓 Pendiente de revisión':o.status==='approved'?'✓ Pago aprobado':'✕ No aprobado'} · ${formatDate(o.created_at)} ${o.review_note?'· '+clean(o.review_note):''}</p></div>`).join('');
}
async function reload(){if(loading)return;loading=true;$('#nxCloudAccess').textContent='Consultando acceso…';
  try{catalog=await request('catalog');render();status('');}
  catch(e){status(e.message);$('#nxCloudAccess').textContent='Sin conexión';}
  finally{loading=false;}
}
function openCheckout(plan){
  purchase=plan;receiptData='';$('#nxCloudReceipt').value='';$('#nxCloudProjectSlug').dataset.edited='';$('#nxCloudReceiptPreview').replaceChildren();$('#nxCloudPaymentFeedback').textContent='';
  const isAccess=plan.category==='access';$('#nxCloudProjectFields').hidden=isAccess;
  $('#nxCloudProjectName').required=!isAccess;$('#nxCloudProjectSlug').required=!isAccess;
  $('#nxCloudCheckoutTitle').textContent=plan.title;
  $('#nxCloudCheckoutSummary').textContent=`Total a revisar: ${money(plan.price)} USD · ${days(plan.days)}. Se activará únicamente si el administrador confirma el comprobante.`;
  $('#nxCloudCheckout').showModal();
}
async function shrink(file){
  if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024)throw Error('Elige JPG, PNG o WebP de máximo 12 MB.');
  const url=URL.createObjectURL(file);
  try{
    const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=url;});
    const factor=Math.min(1,1100/Math.max(img.width,img.height));
    const cv=document.createElement('canvas');cv.width=Math.max(1,Math.floor(img.width*factor));cv.height=Math.max(1,Math.floor(img.height*factor));
    cv.getContext('2d').drawImage(img,0,0,cv.width,cv.height);
    for(const q of [.76,.6,.46,.3]){const result=cv.toDataURL('image/jpeg',q);if(result.length<850000)return result;}
    throw Error('Comprueba que la imagen no sea demasiado grande.');
  }finally{URL.revokeObjectURL(url);}
}
function setCheckoutBusy(busy){$('#nxCloudCheckoutForm').querySelector('button[type=submit]').disabled=busy;}
async function sendOrder(event){event.preventDefault();if(!purchase)return;
  const feedback=$('#nxCloudPaymentFeedback');feedback.textContent='Preparando solicitud…';setCheckoutBusy(true);
  try{
    const projectName=purchase.category==='access'?'':$('#nxCloudProjectName').value.trim();
    const slug=purchase.category==='access'?'':$('#nxCloudProjectSlug').value.trim().toLowerCase();
    if(purchase.category!=='access'&&!/^[a-z][a-z0-9-]{2,39}$/.test(slug))throw Error('El identificador debe tener 3–40 caracteres: letras minúsculas, números y guiones.');
    const file=$('#nxCloudReceipt').files?.[0];if(!file)throw Error('Debes adjuntar tu comprobante.');
    const receipt=await shrink(file);
    const result=await request('order',{method:'POST',body:{planId:purchase.id,projectName,slug,receipt}});
    feedback.textContent=result.message;
    await reload();
    setTimeout(()=>{if($('#nxCloudCheckout').open)$('#nxCloudCheckout').close();},1300);
  }catch(e){feedback.textContent=e.message;}finally{setCheckoutBusy(false);}
}
async function fileToBase64(file){
  return await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('No se pudo leer '+file.name));reader.readAsDataURL(file);});
}
async function uploadZip(id){
  const input=$(`[data-cloud-upload-file="${id}"]`);const files=[...input.files];
  if(!files.length)return status('Selecciona archivos o un ZIP de tu proyecto.');
  if(files.reduce((n,f)=>n+f.size,0)>8*1024*1024)return status('Máximo 8 MB por carga.');
  status('Guardando archivos en el almacenamiento privado…');
  try{
    let result;
    if(files.length===1&&files[0].name.toLowerCase().endsWith('.zip')){
      result=await request('upload',{method:'POST',binary:await files[0].arrayBuffer(),headers:{'Content-Type':'application/zip','X-Cloud-Project':id}});
    }else{
      const data=[];for(const f of files)data.push({name:f.name,base64:await fileToBase64(f)});
      result=await request('upload-files',{method:'POST',body:{projectId:id,files:data}});
    }
    await reload();status(result.message);
  }catch(e){status(e.message);}
}
async function checkNotices(){
  try{
    const {notifications}=await request('notifications');const fresh=notifications.filter(x=>!x.seen).slice(0,5);
    const panel=$('#notificationPanel');if(!panel)return;
    let root=$('#nxCloudBell');
    if(!root){root=document.createElement('div');root.id='nxCloudBell';root.className='nx-cloud-note';panel.insertBefore(root,$('#notificationList'));}
    root.replaceChildren();
    if(fresh.length){const title=document.createElement('strong');title.textContent='☁ Nexus Cloud · '+fresh.length+' novedad(es)';root.append(title);
      for(const item of fresh){const b=document.createElement('button');b.type='button';b.className='nx-cloud-button nx-cloud-button-ghost';b.textContent=item.message+' · Marcar leído';b.addEventListener('click',async()=>{try{await request('notifications/read',{method:'POST',body:{id:item.id}});await checkNotices();}catch(e){status(e.message);}});root.append(b);}}
    root.hidden=fresh.length===0;
  }catch{}
}
async function loadAdmin(){
  const box=$('#nxCloudAdminStatus');box.textContent='Consultando…';
  try{
    const data=await request('admin/overview');
    box.textContent=`${data.orders.filter(o=>o.status==='pending').length} comprobante(s) pendientes`;
    $('#nxCloudPendingCount').textContent=String(data.orders.filter(o=>o.status==='pending').length);
    $('#nxCloudAdminPlans').innerHTML=data.plans.map(p=>`<div class="nx-cloud-admin-card" data-cloud-admin-plan="${clean(p.id)}"><strong>${clean(p.id)}</strong><label>Nombre<input name="title" maxlength="80" required value="${clean(p.title)}"></label><label>Descripción<input name="description" maxlength="240" value="${clean(p.description)}"></label><div class="nx-cloud-admin-two"><label>USD<input name="price" type="number" min="0.01" max="50000" step="0.01" required value="${Number(p.price)}"></label><label>Días<input name="days" type="number" min="1" max="1095" required value="${Number(p.days)}"></label></div><label>URL portada .gif / .jpg / .png / .mp4 / .webm<input name="mediaUrl" type="url" value="${clean(p.media_url)}" placeholder="https://cdn.ejemplo.com/fondo.gif"></label><label><input name="enabled" type="checkbox" ${p.enabled?'checked':''}> Disponible</label><button type="button" data-cloud-admin-save class="nx-cloud-button nx-cloud-button-main">Guardar plan</button></div>`).join('');
    $('#nxCloudAdminOrders').innerHTML=data.orders.filter(o=>o.status==='pending').map(o=>`<article class="nx-cloud-admin-card"><strong>${clean(o.plan_id)} · ${money(o.amount)} USD</strong><p>Cliente: ${clean(o.email)}<br>UID: <code>${clean(o.user_id)}</code> <button type="button" data-cloud-fill-uid="${clean(o.user_id)}" class="nx-cloud-button nx-cloud-button-ghost">Usar UID</button><br>Proyecto: ${clean(o.project_name||'Membresía Cloud')}<br>Slug: ${clean(o.slug)}<br>Fecha: ${formatDate(o.created_at)}</p><img src="${clean(o.proof)}" alt="Comprobante enviado"><label>Nota al cliente<input data-cloud-review-note="${clean(o.id)}" placeholder="Opcional: motivo o indicaciones"></label><div class="nx-cloud-admin-two"><button class="nx-cloud-button nx-cloud-button-main" data-cloud-review="${clean(o.id)}" data-decision="approved" type="button">Aprobar</button><button class="nx-cloud-button nx-cloud-button-ghost" data-cloud-review="${clean(o.id)}" data-decision="rejected" type="button">Rechazar</button></div></article>`).join('')||'<p class="nx-cloud-empty">No hay pagos pendientes.</p>';
    const accessEl=$('#nxCloudAdminAccessList');
    if(accessEl){accessEl.innerHTML=(data.accessList||[]).map(a=>`<div class="nx-cloud-admin-access-row"><code>${clean(a.user_id)}</code><small>Hasta ${formatDate(a.expires_at)}</small><button type="button" data-cloud-access-revoke="${clean(a.user_id)}">Revocar</button></div>`).join('')||'<p class="nx-cloud-muted">No hay accesos individuales concedidos.</p>';}
    $('#nxCloudAdminProjects').innerHTML=data.projects.map(p=>`<div class="nx-cloud-admin-card" data-cloud-connection="${clean(p.id)}"><strong>${clean(p.name)} · ${clean(p.category)}</strong><p>Cuenta: ${clean(p.user_id)}<br>Hasta: ${formatDate(p.paid_until)}<br>Estado: ${clean(p.status)}</p><button type="button" class="nx-cloud-button nx-cloud-button-ghost" data-cloud-download="${clean(p.id)}">Descargar archivos privados ZIP</button><div class="nx-cloud-admin-two"><label>IP o host real<input name="hostname" placeholder="IP asignada" value="${clean(p.hostname)}"></label><label>Puerto real<input name="port" type="number" min="1" max="65535" value="${Number(p.port)||''}"></label></div><label>URL panel aislado HTTPS<input name="panelUrl" type="url" placeholder="https://panel.ejemplo.com" value="${clean(p.panel_url)}"></label><label>Subdominio configurado (opcional)<input name="domain" placeholder="ejemplo.nexusforms.lat" value="${clean(p.domain)}"></label><button type="button" data-cloud-admin-save class="nx-cloud-button nx-cloud-button-main">Registrar conexión existente</button></div>`).join('')||'<p class="nx-cloud-empty">Sin proyectos aprobados todavía.</p>';
  }catch(e){box.textContent=e.message;}
}
async function adminSubmit(event){
  const form=event.target.closest('[data-cloud-admin-plan],[data-cloud-connection]');if(!form)return;
  event.preventDefault();const info={get(name){const element=form.querySelector(`[name="${name}"]`);return element?.type==='checkbox'?(element.checked?'on':''):element?.value??'';}};
  try{
    if(form.dataset.cloudAdminPlan){const body={id:form.dataset.cloudAdminPlan,title:info.get('title'),description:info.get('description'),price:Number(info.get('price')),days:Number(info.get('days')),mediaUrl:info.get('mediaUrl'),enabled:info.get('enabled')==='on'};await request('admin/plan',{method:'POST',body});}
    else{await request('admin/connection',{method:'POST',body:{id:form.dataset.cloudConnection,hostname:info.get('hostname'),port:info.get('port'),panelUrl:info.get('panelUrl'),domain:info.get('domain')}});}
    await loadAdmin();await reload();
  }catch(e){$('#nxCloudAdminStatus').textContent=e.message;}
}
async function downloadAdminArchive(id){
  try{
    const token=await auth.currentUser.getIdToken();
    const res=await fetch(`/api/cloud/admin/project-archive/${id}`,{headers:{Authorization:`Bearer ${token}`},cache:'no-store'});
    if(!res.ok){const err=await res.json().catch(()=>({}));throw Error(err.error||`HTTP ${res.status}`);}
    const url=URL.createObjectURL(await res.blob());const link=document.createElement('a');link.href=url;link.download=`nexus-cloud-${id.slice(0,8)}.zip`;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
  }catch(e){$('#nxCloudAdminStatus').textContent=e.message;}
}
async function adminReview(button){
  const decision=button.dataset.decision;
  if(!confirm(`¿Confirmas ${decision==='approved'?'la aprobación del pago':'el rechazo del comprobante'}?`))return;
  button.disabled=true;
  try{await request('admin/review',{method:'POST',body:{id:button.dataset.cloudReview,decision,note:$(`[data-cloud-review-note="${button.dataset.cloudReview}"]`)?.value||''}});await loadAdmin();await reload();}
  catch(e){$('#nxCloudAdminStatus').textContent=e.message;button.disabled=false;}
}
function events(){
  $('#nxCloudReload').addEventListener('click',reload);
  $$('.nx-cloud-filter button').forEach(b=>b.addEventListener('click',()=>{category=b.dataset.cloudCategory;$$('.nx-cloud-filter button').forEach(x=>x.classList.toggle('on',x===b));render();}));
  $('#view-cloud').addEventListener('click',event=>{
    const buy=event.target.closest('[data-cloud-buy]');if(buy){const plan=catalog?.plans.find(p=>p.id===buy.dataset.cloudBuy);if(plan)openCheckout(plan);}
    const upload=event.target.closest('[data-cloud-upload]');if(upload)uploadZip(upload.dataset.cloudUpload);
  });
  $('#nxCloudCheckoutForm').addEventListener('submit',sendOrder);
  for(const id of ['nxCloudCancelCheckout','nxCloudCloseCheckout'])$('#'+id).addEventListener('click',()=>$('#nxCloudCheckout').close());
  $('#nxCloudReceipt').addEventListener('change',e=>{const file=e.target.files?.[0];$('#nxCloudReceiptPreview').textContent=file?`✓ ${file.name} · ${(file.size/1024).toFixed(0)} KB`:'';});
  $('#nxCloudGoPaymentMethods').addEventListener('click',()=>{status('Abre Planes para consultar los métodos oficiales de pago antes de adjuntar tu comprobante.');$('#nxCloudCheckout').close();$('.nav button[data-view="plans"]')?.click();$('#paymentMethodsList')?.scrollIntoView({behavior:'smooth',block:'start'});});
  $('#nxCloudProjectName').addEventListener('input',e=>{if(!$('#nxCloudProjectSlug').dataset.edited)$('#nxCloudProjectSlug').value=e.target.value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40);});
  $('#nxCloudProjectSlug').addEventListener('input',e=>{e.target.dataset.edited='1';});
  $('#nxCloudAdminRefresh').addEventListener('click',loadAdmin);
  $('#nxCloudAdminPlans').addEventListener('click',e=>{if(e.target.closest('[data-cloud-admin-save]'))adminSubmit(e);});$('#nxCloudAdminProjects').addEventListener('click',e=>{if(e.target.closest('[data-cloud-admin-save]'))adminSubmit(e);});$('#nxCloudAdminProjects').addEventListener('click',e=>{const b=e.target.closest('[data-cloud-download]');if(b)downloadAdminArchive(b.dataset.cloudDownload);});
  $('#nxCloudAdminOrders').addEventListener('click',event=>{
    const fill=event.target.closest('[data-cloud-fill-uid]');
    if(fill){$('#nxCloudGrantUser').value=fill.dataset.cloudFillUid;$('#nxCloudGrantMessage').textContent='UID seleccionado. Aprueba el comprobante antes de conceder acceso manualmente.';}
  });
  $('#nxCloudAdminOrders').addEventListener('click',event=>{const button=event.target.closest('[data-cloud-review]');if(button)adminReview(button);});
  $('#nxCloudGrantAccess')?.addEventListener('click',async()=>{
    const btn=$('#nxCloudGrantAccess'),uid=$('#nxCloudGrantUser').value.trim(),days=Number($('#nxCloudGrantDays').value);
    if(!/^[A-Za-z0-9:_-]{1,128}$/.test(uid)){$('#nxCloudGrantMessage').textContent='Escribe el UID Firebase exacto del cliente.';return;}
    btn.disabled=true;try{const r=await request('admin/access',{method:'POST',body:{userId:uid,action:'grant',days}});$('#nxCloudGrantMessage').textContent=r.message;await loadAdmin();}
    catch(err){$('#nxCloudGrantMessage').textContent=err.message;}finally{btn.disabled=false;}
  });
  $('#nxCloudAdminAccessList')?.addEventListener('click',async ev=>{
    const btn=ev.target.closest('[data-cloud-access-revoke]');if(!btn)return;
    const uid=btn.dataset.cloudAccessRevoke;
    if(!confirm('¿Revocar el acceso al panel de esta cuenta?'))return;
    btn.disabled=true;try{await request('admin/access',{method:'POST',body:{userId:uid,action:'revoke'}});await loadAdmin();}
    catch(err){$('#nxCloudGrantMessage').textContent=err.message;btn.disabled=false;}
  });
  $$('.nx-cloud-admin, [data-admin-view="cloud"]').forEach(x=>x.addEventListener('click',()=>{}));
  $('button[data-admin-tab="cloud"]')?.addEventListener('click',loadAdmin);
  window.addEventListener('nexus-view-changed',e=>{if(e.detail.view==='cloud'){reload();checkNotices();}});
}
authReady.then(()=>{
  events();onAuthStateChanged(auth,user=>{signedUser=user;if(user){reload();checkNotices();}else{catalog=null;$('#nxCloudAccess').textContent='Inicia sesión';}});
  setInterval(()=>{if(auth.currentUser&&document.visibilityState==='visible')checkNotices();},60000);
});
