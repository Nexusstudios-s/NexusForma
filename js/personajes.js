/* Nexus Forma · Catálogo de personajes y panel admin; llamadas autenticadas, sin secretos en el navegador. */
import {onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import {auth,authReady} from './firebase.js';
const $ = q => document.querySelector(q);
const state = {user:null,characters:[],tier:'free',allowed:false,remaining:0,dailyLimit:0,active:null,
  admin:false,editing:null,upload:null,busy:false};
const avatar=(item,large=false)=>{
  const el=document.createElement('span');el.className=large?'nx-chars-avatar large':'nx-chars-avatar';
  if(item.avatar_url){const img=document.createElement('img');img.src=item.avatar_url;img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';
    img.addEventListener('error',()=>{img.remove();el.textContent=item.emoji||'✦';});el.append(img);}
  else el.textContent=item.emoji||'✦';
  return el;
};
function text(tag,klass,str){const n=document.createElement(tag);if(klass)n.className=klass;n.textContent=str;return n;}
async function call(path,method='GET',body){
  if(!state.user)throw new Error('Inicia sesión para utilizar Personajes.');
  const token=await state.user.getIdToken();
  const res=await fetch(path,{method,cache:'no-store',headers:{'Authorization':`Bearer ${token}`,...(body!==undefined?{'Content-Type':'application/json'}:{})},
    ...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const data=await res.json().catch(()=>({}));
  if(!res.ok){const err=new Error(data.error||'No fue posible conectar.');err.status=res.status;err.data=data;throw err;}
  return data;
}
function status(msg,bad=false){const node=$('#nxCharsStatus');if(node){node.textContent=msg;node.classList.toggle('bad',bad);}}
function formatCap(){const node=$('#nxCharsAllowance');if(!node)return;
  const plan=({free:'Gratis',pro:'Pro',premium:'Premium',studio:'Estudio',admin:'Administrador'})[state.tier]||(state.tier.startsWith('custom-')?'Personalizado':state.tier);
  node.textContent=state.allowed
    ?state.dailyLimit==null?`${plan} · sin límite diario de mensajes · sujeto a tokens`:
      `${plan} · ${state.remaining} de ${state.dailyLimit} mensajes hoy`
    :'Solo Pro, Premium, Estudio y planes personalizados';
}
function render(){
  const host=$('#nxCharsGrid');host.replaceChildren();
  $('#nxCharsCount').textContent=`${state.characters.filter(x=>x.enabled).length} personalidades para explorar`;
  formatCap();
  if(!state.characters.length){host.append(text('p','nx-chars-empty','No hay personajes activos por el momento.'));return;}
  for(const item of state.characters.filter(x=>x.enabled)){
    const card=document.createElement('button');card.type='button';card.className='nx-char-card';
    const figure=text('span','nx-char-figure','');figure.append(avatar(item,true));
    const info=text('span','nx-char-info','');
    info.append(text('span','nx-char-cat',item.category),text('strong','',item.name),text('small','',item.description));
    const action=text('span','nx-char-action',state.allowed?'Conversar →':'Ver personaje ↗');
    card.append(figure,info,action);card.addEventListener('click',()=>open(item));host.append(card);
  }
}
async function load(){
  if(!state.user){$('#nxCharsGrid').replaceChildren(text('p','nx-chars-empty','Inicia sesión para explorar el catálogo.'));return;}
  try{
    const data=await call('/api/characters');
    state.characters=data.characters||[];state.tier=data.tier||'free';state.allowed=Boolean(data.allowed);
    state.dailyLimit=data.dailyLimit;state.remaining=data.remaining;state.admin=state.tier==='admin';state.models=data.models||[];
    render();if(state.admin)renderAdmin();
  }catch(e){$('#nxCharsGrid').replaceChildren(text('p','nx-chars-empty',e.message));}
}
async function open(item){
  if(!state.allowed){status('Personajes requiere un plan Pro, Premium, Estudio o personalizado.',true);
    const n=$('#nxCharsAllowance');n?.scrollIntoView({behavior:'smooth',block:'center'});return;}
  if(state.dailyLimit!=null && state.remaining<=0){status('Alcanzaste el límite diario de personajes. Consulta tu plan.',true);return;}
  state.active=item;
  $('#nxCharsGrid').hidden=true;document.querySelector('.nx-chars-how').hidden=true;
  const stage=$('#nxCharsChat');stage.hidden=false;
  $('#nxCharsChatName').textContent=item.name;
  $('#nxCharsChatAvatar').replaceChildren(avatar(item));
  $('#nxCharsChatMessages').replaceChildren(text('p','nx-chars-empty','Cargando tu conversación…'));
  status('Respuestas generadas por IA; los mensajes consumen tokens de tu plan.');
  stage.scrollIntoView({behavior:'smooth',block:'nearest'});
  try{const data=await call(`/api/characters/${encodeURIComponent(item.id)}/messages`);
    const host=$('#nxCharsChatMessages');host.replaceChildren();
    if(!data.messages.length)host.append(text('p','nx-chars-chat-welcome',`¡Hola! Soy ${item.name}. ${item.description}`));
    for(const msg of data.messages)addBubble(msg.role,msg.body);
  }catch(e){status(e.message,true);}
  $('#nxCharsInput').focus({preventScroll:true});
}
function addBubble(role,body){
  const node=text('article',`nx-char-bubble ${role==='user'?'user':'assistant'}`,body);
  const host=$('#nxCharsChatMessages');host.append(node);host.scrollTop=host.scrollHeight;
  return node;
}
function closeChat(){state.active=null;$('#nxCharsChat').hidden=true;$('#nxCharsGrid').hidden=false;document.querySelector('.nx-chars-how').hidden=false;}
$('#nxCharsBack').addEventListener('click',closeChat);
$('#nxCharsChatForm').addEventListener('submit',async e=>{
  e.preventDefault();if(!state.active||state.busy)return;
  const input=$('#nxCharsInput'),msg=input.value.trim();if(!msg)return;
  const target=state.active.id;state.busy=true;$('#nxCharsSend').disabled=true;input.value='';
  addBubble('user',msg);const pending=addBubble('assistant','✦ Preparando respuesta…');
  try{
    const data=await call(`/api/characters/${encodeURIComponent(target)}/messages`,'POST',{text:msg});
    pending.textContent=data.answer;state.remaining=data.remaining;formatCap();status('Respuesta de IA · los mensajes quedan guardados de forma privada.');
  }catch(error){pending.textContent=error.message;pending.classList.add('error');status(error.message,true);}
  finally{state.busy=false;$('#nxCharsSend').disabled=false;input.focus();}
});
/* Modal propio de Nexus Forma: confirma sin usar window.confirm del navegador. */
const nxCharsDeleteDialog = $('#nxCharsDeleteDialog');
let nxCharsDeleteResolve = null;
let nxCharsDeleteReturnFocus = null;
function nxCharsSettleDelete(confirmed) {
  const resolve = nxCharsDeleteResolve;
  if (!resolve) return;
  nxCharsDeleteResolve = null;
  if (nxCharsDeleteDialog?.open) nxCharsDeleteDialog.close();
  const previousFocus = nxCharsDeleteReturnFocus;
  nxCharsDeleteReturnFocus = null;
  previousFocus?.focus?.({preventScroll:true});
  resolve(Boolean(confirmed));
}
function nxCharsConfirmDelete(character) {
  if (!nxCharsDeleteDialog || nxCharsDeleteDialog.open || nxCharsDeleteResolve) return Promise.resolve(false);
  $('#nxCharsDeleteName').textContent = character?.name || 'Este personaje';
  nxCharsDeleteReturnFocus = document.activeElement;
  return new Promise(resolve => {
    nxCharsDeleteResolve = resolve;
    nxCharsDeleteDialog.showModal();
    $('#nxCharsDeleteCancel').focus({preventScroll:true});
  });
}
$('#nxCharsDeleteClose').addEventListener('click', () => nxCharsSettleDelete(false));
$('#nxCharsDeleteCancel').addEventListener('click', () => nxCharsSettleDelete(false));
$('#nxCharsDeleteAccept').addEventListener('click', () => nxCharsSettleDelete(true));
nxCharsDeleteDialog.addEventListener('cancel', event => {
  event.preventDefault();
  nxCharsSettleDelete(false);
});
nxCharsDeleteDialog.addEventListener('click', event => {
  if (event.target !== nxCharsDeleteDialog) return;
  const rect = nxCharsDeleteDialog.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) nxCharsSettleDelete(false);
});
$('#nxCharsClear').addEventListener('click', async () => {
  if (!state.active || state.busy) return;
  const targetId = state.active.id;
  if (!await nxCharsConfirmDelete(state.active)) return;
  if (state.busy || state.active?.id !== targetId) return;
  state.busy = true;
  const clearButton = $('#nxCharsClear');
  clearButton.disabled = true;
  status('Borrando historial de este personaje…');
  try {
    await call(`/api/characters/${encodeURIComponent(targetId)}/messages`, 'DELETE');
    $('#nxCharsChatMessages').replaceChildren(text('p', 'nx-chars-chat-welcome', 'Chat vacío. ¿De qué quieres conversar?'));
    status('Historial eliminado. Puedes comenzar una nueva conversación.');
  } catch (error) {
    status(error.message, true);
  } finally {
    state.busy = false;
    clearButton.disabled = false;
  }
});

/* Administración: todo se valida también en el servidor, independientemente de ocultar la interfaz. */
function adminMessage(msg,bad=false){const node=$('#nxAdminCharFeedback');node.textContent=msg;node.classList.toggle('bad',bad);}
function renderAdmin(){
  if(!state.admin)return;
  const host=$('#nxAdminCharsList');host.replaceChildren();
  for(const item of state.characters){
    const row=document.createElement('button');row.type='button';row.className='nx-admin-char-row';
    row.append(avatar(item),text('span','',`${item.name} · ${item.enabled?'Visible':'Oculto'}`));
    row.addEventListener('click',()=>selectEdit(item));host.append(row);
  }
  if(!state.characters.length)host.append(text('p','', 'Crea tu primer personaje.'));
  const select=$('#nxAdminCharModel'); const old=select.value;select.replaceChildren();
  (state.models.length?state.models:[{id:'Nexus-St',name:'Nexus-St'}]).forEach(m=>{
    const option=document.createElement('option');option.value=m.id;option.textContent=`${m.name} · ${m.tier||'free'}`;select.append(option);
  });
  if([...select.options].some(x=>x.value===old))select.value=old;
}
function selectEdit(item){
  state.editing=item?.id||null;
  $('#nxAdminCharsFormTitle').textContent=item?`Editar ${item.name}`:'Nuevo personaje';
  $('#nxAdminCharName').value=item?.name||'';
  $('#nxAdminCharCategory').value=item?.category||'';
  $('#nxAdminCharDesc').value=item?.description||'';
  $('#nxAdminCharInstructions').value=item?.instructions||'';
  $('#nxAdminCharEmoji').value=item?.emoji||'✦';
  $('#nxAdminCharAvatar').value=item?.avatar_url||'';
  $('#nxAdminCharModel').value=item?.model_id||'Nexus-St';
  $('#nxAdminCharEnabled').checked=item?.enabled!==false;
  $('#nxAdminCharUpload').value='';
  adminMessage(item?'Editando personaje. Los cambios se aplicarán a nuevas respuestas.':'Escribe los datos del personaje y pulsa Guardar.');
}
$('#nxAdminNewChar').addEventListener('click',()=>selectEdit(null));
document.querySelector('[data-admin-tab="characters"]').addEventListener('click',load);
window.addEventListener('admin-open',()=>{if(state.admin)renderAdmin();});
$('#nxAdminCharSave').addEventListener('click',async e=>{
  e.preventDefault();if(!state.admin)return adminMessage('Esta acción requiere permisos de administrador.',true);
  const save=$('#nxAdminCharSave');save.disabled=true;
  const payload={name:$('#nxAdminCharName').value.trim(),category:$('#nxAdminCharCategory').value.trim(),
    description:$('#nxAdminCharDesc').value.trim(),instructions:$('#nxAdminCharInstructions').value.trim(),
    emoji:$('#nxAdminCharEmoji').value.trim()||'✦',avatarUrl:$('#nxAdminCharAvatar').value.trim(),
    modelId:$('#nxAdminCharModel').value,enabled:$('#nxAdminCharEnabled').checked};
  try{
    const file=$('#nxAdminCharUpload').files?.[0];
    if(file){
      if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>4e6)throw new Error('La imagen debe ser JPG, PNG o WebP de hasta 4 MB.');
      const bitmap=await createImageBitmap(file);const canvas=document.createElement('canvas');
      const scale=Math.min(1,320/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();
      const dataUrl=canvas.toDataURL('image/jpeg',0.72);
      const uploaded=await call('/api/characters/avatar','POST',{dataUrl});payload.avatarUrl=uploaded.url;
    }
    const updated=await call(state.editing?`/api/characters/${state.editing}`:'/api/characters',state.editing?'PATCH':'POST',payload);
    adminMessage('Personaje guardado correctamente.');await load();
    selectEdit(state.characters.find(item=>item.id===updated.id)||null);
  }catch(err){adminMessage(err.message,true);}finally{save.disabled=false;}
});
window.addEventListener('nexus-view-changed',e=>{if(e.detail?.view==='characters')load();});
authReady.then(()=>onAuthStateChanged(auth,u=>{
  state.user=u;state.active=null;state.admin=false;state.characters=[];
  closeChat();if(u){load();}else{$('#nxCharsGrid').replaceChildren(text('p','nx-chars-empty','Inicia sesión para explorar el catálogo.'));}
}));
