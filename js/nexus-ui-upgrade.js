/* Nexus Forma · modelos de imagen + sonido voluntario. Ninguna API key se expone aquí. */
import {onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import {auth,authReady} from './firebase.js';
const $ = selector => document.querySelector(selector);
let currentModels=[];
let audioSettings={enabled:false,url:''};
let clicksEnabled=localStorage.getItem('nx-click-sound-enabled')==='1';
let player=null;
let lastPlayed=0;
let currentUser=null;

async function api(url,method='GET',payload){
  if(!auth.currentUser) throw new Error('Inicia sesión para acceder a esta configuración.');
  const token=await auth.currentUser.getIdToken();
  const response=await fetch(url,{method,cache:'no-store',headers:{Authorization:`Bearer ${token}`,...(payload!==undefined?{'Content-Type':'application/json'}:{})},
    ...(payload!==undefined?{body:JSON.stringify(payload)}:{})});
  const content=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(content.error||`Error de conexión (${response.status}).`);
  return content;
}
function message(selector,text,error=false){const element=$(selector);if(!element)return;element.textContent=text;element.classList.toggle('error',error);}
function soundKind(url){
  try{
    const u=new URL(url);
    if(u.protocol!=='https:')return 'invalid';
    if(['youtube.com','www.youtube.com','youtu.be','www.youtube-nocookie.com'].includes(u.hostname))return 'youtube';
    if(/\.(mp3|ogg|wav|m4a)$/i.test(u.pathname))return 'audio';
  }catch{}
  return 'invalid';
}
function youtubeID(url){
  try{
    const u=new URL(url);let id='';
    if(u.hostname==='youtu.be')id=u.pathname.slice(1).split('/')[0];
    else if(['youtube.com','www.youtube.com','www.youtube-nocookie.com'].includes(u.hostname)){
      if(u.pathname==='/watch')id=u.searchParams.get('v')||'';
      else if(u.pathname.startsWith('/embed/')||u.pathname.startsWith('/shorts/'))id=u.pathname.split('/')[2]||'';
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id)?id:'';
  }catch{return '';}
}
function updateSoundToggle(){
  const button=$('#nxSoundAccountToggle');const label=$('#nxSoundAccountText');
  if(!button||!label)return;
  button.hidden=!audioSettings.enabled || !audioSettings.url;
  button.disabled=soundKind(audioSettings.url)!=='audio';
  const on=button.disabled?false:clicksEnabled;
  button.setAttribute('aria-pressed',String(on));
  label.textContent=button.disabled?'♫ YouTube: solo vista previa':`Sonidos al pulsar · ${on?'Activados':'Desactivados'}`;
}
async function loadSound(){
  if(!auth.currentUser)return;
  try{audioSettings=await api('/api/ui-click-sound');updateSoundToggle();}
  catch{audioSettings={enabled:false,url:''};updateSoundToggle();}
}
$('#nxSoundAccountToggle')?.addEventListener('click',()=>{
  if(!audioSettings.enabled || soundKind(audioSettings.url)!=='audio')return;
  clicksEnabled=!clicksEnabled;
  localStorage.setItem('nx-click-sound-enabled', clicksEnabled?'1':'0');
  updateSoundToggle();
});
document.addEventListener('click',event=>{
  if(!clicksEnabled||!audioSettings.enabled||soundKind(audioSettings.url)!=='audio')return;
  const target=event.target instanceof Element?event.target.closest('button'):null;
  if(!target || target.disabled || target.id==='nxSoundPreview')return;
  const now=Date.now();if(now-lastPlayed<90)return;lastPlayed=now;
  try{
    if(player){player.pause();player.currentTime=0;}
    else {player=new Audio();player.preload='none';player.volume=.12;}
    if(player.src!==audioSettings.url)player.src=audioSettings.url;
    void player.play().catch(()=>{});
  }catch{}
},false);
let imagePickerUserSelected = false;
function modelPicker(data){
  const select=$('#nxImageModel');const help=$('#nxImageModelHelp');if(!select)return;
  const old=select.value;select.replaceChildren();
  const ms=data.models||[];
  if(!ms.length){const opt=new Option('No hay modelos habilitados','');opt.disabled=true;select.add(opt);select.disabled=true;help.textContent='Pide a administración que habilite un modelo.';return;}
  for(const m of ms){
    const suffix=!m.available?' · Falta API':!m.allowed?' · Requiere plan':'';
    const opt=new Option(`${m.name}${suffix}`,m.id);
    opt.disabled=!m.available||!m.allowed;
    opt.dataset.desc=m.description||'Modelo configurado por Nexus Studios';
    select.add(opt);
  }
  const first=ms.find(m=>m.allowed && m.available);
  select.disabled=!first;
  const preferred=ms.find(m=>m.id===data.defaultModelId && m.allowed && m.available);
  const kept=imagePickerUserSelected?ms.find(m=>m.id===old&&m.allowed&&m.available):null;
  select.value=(kept||preferred||first)?.id||'';
  updateImageHelp();
}
function updateImageHelp(){
  const s=$('#nxImageModel');if(!s)return;
  const selected=s.selectedOptions[0];
  $('#nxImageModelHelp').textContent=selected?.dataset.desc||'Este modelo no está disponible para tu plan, Mejora a Premium o Pro.';
}
$('#nxImageModel')?.addEventListener('change',()=>{imagePickerUserSelected=true;updateImageHelp();});
async function loadModels(){
  if(!auth.currentUser)return;
  try{modelPicker(await api('/api/images/models'));}
  catch(error){$('#nxImageModelHelp').textContent=error.message;}
}
// Reutiliza navegación actual. No se modifica ni sustituye app.js para este panel.
document.querySelectorAll('[data-view="create"],[data-home-view="create"]').forEach(el=>el.addEventListener('click',loadModels));

const textInput=(type,value,placeholder='')=>{const el=document.createElement('input');el.type=type;el.value=value??'';el.placeholder=placeholder;return el;};
function field(label,input){const wrapper=document.createElement('label');const title=document.createElement('span');title.textContent=label;wrapper.append(title,input);return wrapper;}
function choice(name,opts,value){const select=document.createElement('select');for(const [v,label] of opts){const option=new Option(label,v);select.add(option);}select.value=value;return field(name,select);}
function makeRow(m){
  const row=document.createElement('article');row.className='nx-image-admin-row';
  const head=document.createElement('div');head.className='nx-image-admin-row-header';
  const title=document.createElement('strong');title.textContent=m.name||'Nuevo modelo';
  const remove=document.createElement('button');remove.type='button';remove.textContent='Eliminar';remove.addEventListener('click',()=>{row.remove();syncDefaultModelOptions();});
  head.append(title,remove);
  const grid=document.createElement('div');grid.className='nx-image-admin-grid';
  const id=textInput('text',m.id,'ej. imagen-pro');id.maxLength=48;
  const name=textInput('text',m.name,'Nombre público');name.maxLength=70;
  const model=textInput('text',m.model,'ID del modelo en el proveedor');model.maxLength=130;
  const desc=textInput('text',m.description||'','Descripción visible');desc.maxLength=180;
  const provider=choice('Proveedor',[['legacy','Nexus clásico (Pollinations)'],['pollinations','Pollinations · API'],['openrouter','OpenRouter · API'],['openai','OpenAI · GPT Image (API)'],['openai-responses','OpenAI · GPT-6 Luna + imágenes'],['huggingface','Hugging Face · Inference Providers']],m.provider);
  const plan=choice('Acceso',[['all','Todos los planes'],['paid','Planes activos (no Gratis)'],['pro-premium','Solo Pro y Premium']],m.plan);
  grid.append(field('ID interno',id),field('Nombre visible',name),provider,field('ID del modelo (slug)',model),plan,field('Descripción',desc));
  const on=document.createElement('label');on.className='nx-image-admin-check';
  const enabled=document.createElement('input');enabled.type='checkbox';enabled.checked=Boolean(m.enabled);
  const enableText=document.createElement('span');enableText.textContent='Mostrar este modelo a los usuarios';on.append(enabled,enableText);
  const state=document.createElement('p');state.textContent=m.available?'Conexión configurada o generador clásico':'Falta la clave del proveedor en .env';
  row.append(head,grid,on,state);
  row.extract=()=>({id:id.value.trim(),name:name.value.trim(),provider:provider.querySelector('select').value,model:model.value.trim(),
    plan:plan.querySelector('select').value,description:desc.value.trim(),enabled:enabled.checked});
  name.addEventListener('input',()=>{title.textContent=name.value||'Nuevo modelo';});
  return row;
}
async function loadAdminModels(){
  const root=$('#nxImageAdminRows');if(!root)return;
  try{
    const data=await api('/api/admin/image-models');currentModels=data.models||[];
    root.replaceChildren(...currentModels.map(makeRow));
    syncDefaultModelOptions(data.defaultModelId);
    message('#nxImageAdminStatus',`${currentModels.length} modelos cargados.`,false);
  }catch(err){message('#nxImageAdminStatus',err.message,true);}
}
function syncDefaultModelOptions(chosen) {
  const control=$('#nxDefaultImageModel');if(!control)return;
  const previous=chosen || control.value || 'nexus-default';
  const rows=[...document.querySelectorAll('#nxImageAdminRows .nx-image-admin-row')].map(row=>row.extract()).filter(m=>m.enabled);
  control.replaceChildren();
  rows.forEach(m=>control.add(new Option(m.name || m.id,m.id)));
  control.value=rows.some(m=>m.id===previous)?previous:(rows.find(m=>m.id==='nexus-default')?.id||rows[0]?.id||'');
}
$('#nxImageAdminRows')?.addEventListener('change',event=>{
  if(event.target.matches('input,select'))syncDefaultModelOptions();
});
$('#nxImageAdminAdd')?.addEventListener('click',()=>{
  const ids=new Set([...document.querySelectorAll('#nxImageAdminRows .nx-image-admin-row')].map(r=>r.extract().id));
  let i=1;while(ids.has(`nuevo-modelo-${i}`))i++;
  $('#nxImageAdminRows').append(makeRow({id:`nuevo-modelo-${i}`,name:'Nuevo modelo',model:'',provider:'pollinations',plan:'paid',enabled:false,description:''}));
  syncDefaultModelOptions();
});
function addPresetModel(preset){
  const root=$('#nxImageAdminRows');if(!root)return;
  const ids=new Set([...root.querySelectorAll('.nx-image-admin-row')].map(r=>r.extract().id));
  if(ids.has(preset.id)){message('#nxImageAdminStatus','Este modelo ya existe; edítalo desde su tarjeta.',true);return;}
  root.append(makeRow({...preset,plan:'paid',enabled:false,available:false}));
  syncDefaultModelOptions();
  message('#nxImageAdminStatus','Modelo de ejemplo añadido desactivado. Revisa permisos y clave antes de habilitarlo.');
}
$('#nxImagePresetGPT')?.addEventListener('click',()=>addPresetModel({id:'nexus-gpt-image',name:'Nexus GPT Image',provider:'openai',model:'gpt-image-2.5-flare',description:'Generación de imágenes con API oficial.'}));
$('#nxImagePresetLuna')?.addEventListener('click',()=>addPresetModel({id:'nexus-luna-image',name:'Nexus Luna Image',provider:'openai-responses',model:'gpt-6-luna',description:'herramienta de imagen.'}));
$('#nxImagePresetHF')?.addEventListener('click',()=>addPresetModel({id:'nexus-hf-image',name:'Nexus Hugging Face',provider:'huggingface',model:'Qwen/Qwen-Image',description:'Modelo sujeto a disponibilidad y cuota de Inference Providers.'}));
$('#nxImageAdminSave')?.addEventListener('click',async()=>{
  const button=$('#nxImageAdminSave');button.disabled=true;
  try{
    const models=[...document.querySelectorAll('#nxImageAdminRows .nx-image-admin-row')].map(r=>r.extract());
    const defaultModelId=$('#nxDefaultImageModel')?.value || 'nexus-default';
    await api('/api/admin/image-models','POST',{models,defaultModelId});
    message('#nxImageAdminStatus','¡Catálogo guardado! Actualiza el selector de Crear imagen.');
    await loadAdminModels();await loadModels();
  }catch(error){message('#nxImageAdminStatus',error.message,true);}
  finally{button.disabled=false;}
});
async function loadAdminSound(){
  try{
    const data=await api('/api/admin/ui-click-sound');
    $('#nxSoundAdminEnabled').checked=Boolean(data.enabled);
    $('#nxSoundAdminUrl').value=data.url||'';
  }catch(err){message('#nxSoundAdminStatus',err.message,true);}
}
$('#nxSoundAdminSave')?.addEventListener('click',async()=>{
  const button=$('#nxSoundAdminSave');button.disabled=true;
  try{
    audioSettings=await api('/api/admin/ui-click-sound','POST',{enabled:$('#nxSoundAdminEnabled').checked,url:$('#nxSoundAdminUrl').value.trim()});
    message('#nxSoundAdminStatus','Sonido guardado. Los usuarios pueden activarlo en su perfil.');updateSoundToggle();
  }catch(error){message('#nxSoundAdminStatus',error.message,true);}
  finally{button.disabled=false;}
});
$('#nxSoundPreview')?.addEventListener('click',()=>{
  const url=$('#nxSoundAdminUrl').value.trim();const host=$('#nxSoundYoutubePreview');
  host.replaceChildren();host.hidden=true;
  if(soundKind(url)==='youtube'){
    const id=youtubeID(url);if(!id)return message('#nxSoundAdminStatus','Enlace de YouTube incorrecto.',true);
    const frame=document.createElement('iframe');frame.src=`https://www.youtube-nocookie.com/embed/${id}?autoplay=0`;
    frame.title='Vista previa de YouTube';frame.allow='encrypted-media; picture-in-picture';frame.referrerPolicy='strict-origin-when-cross-origin';
    host.append(frame);host.hidden=false;
    message('#nxSoundAdminStatus','Pulsa reproducir en el reproductor visible. No se usará como sonido de clic.');
  }else if(soundKind(url)==='audio'){
    const test=new Audio(url);test.volume=.15;
    void test.play().then(()=>message('#nxSoundAdminStatus','Reproduciendo prueba de audio.')).catch(()=>message('#nxSoundAdminStatus','El navegador o el servidor del archivo impidió la reproducción.',true));
  }else message('#nxSoundAdminStatus','Escribe un enlace HTTPS directo a MP3/OGG/WAV/M4A o un enlace de YouTube.',true);
});
document.querySelector('[data-admin-tab="image-models"]')?.addEventListener('click',loadAdminModels);
document.querySelector('[data-admin-tab="sounds"]')?.addEventListener('click',loadAdminSound);
onAuthStateChanged(auth,user=>{
  currentUser=user;
  if(user){void loadModels();void loadSound();}
  else{audioSettings={enabled:false,url:''};updateSoundToggle();}
});
