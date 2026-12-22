import { selectionBytes } from './selection.js';

const api=globalThis.FrameLabsV3, $=id=>document.getElementById(id);
const root=document.createElement('dialog');
root.id='v3-selection';root.className='v3-selection';root.hidden=true;
root.setAttribute('aria-label','Semak pilihan foto');
root.innerHTML=`
  <div class="v3-picker-top"><button type="button" id="v3-back" aria-label="Kembali">‹</button>
    <strong id="v3-heading">Foto</strong><button type="button" id="v3-cancel">Batal</button></div>
  <p class="v3-picker-note">Semak dan susun sebelum edit.</p>
  <div class="v3-picker-actions"><button type="button" id="v3-add-photos">Tambah</button><span>JPG · HEIF · RAW</span></div>
  <p id="v3-review-status" role="status" class="v3-review-status" hidden></p>
  <div id="v3-selection-grid" class="v3-selection-grid" role="group" aria-label="Foto terpilih"></div>
  <div id="v3-selection-tray" class="v3-selection-tray" aria-label="Susunan foto"></div>
  <div class="v3-picker-footer"><button type="button" id="v3-peek">Pratonton</button>
    <span id="v3-size"></span><button type="button" id="v3-finish">Selesai</button></div>
  <div id="v3-peek-screen" class="v3-peek-screen" hidden><button type="button" id="v3-peek-back">‹ Kembali</button>
    <canvas id="v3-peek-canvas" aria-label="Pratonton imej terpilih"></canvas><p id="v3-peek-name"></p></div>`;
document.body.append(root);
// No frame gallery: the toolbar chips are the only frame switcher.
const counter=document.querySelector('.studio-counter');
const scopeRow=document.createElement('div');scopeRow.className='v3-scope';
scopeRow.innerHTML='<div role="group" aria-label="Skop suntingan"><button type="button" id="v3-global" class="active">Semua foto</button><button type="button" id="v3-individual">Foto ini</button></div><button type="button" id="v3-clear-override">Reset foto ini</button>';
document.querySelector('.inspector-title').after(scopeRow);
const exportAll=document.createElement('button');exportAll.type='button';exportAll.id='v3-export-all';exportAll.className='button primary full-width';exportAll.textContent='Eksport ZIP';
document.querySelector('.export-section').append(exportAll);
const exportReport=document.createElement('div');exportReport.className='v3-export-progress';exportReport.innerHTML='<p id="v3-export-report"></p>';
document.querySelector('.export-section').append(exportReport);
const exportControls=document.createElement('div');exportControls.className='v3-export-controls';exportControls.append($('batch-progress'),$('batch-cancel'),$('batch-result'));
document.querySelector('.export-section').append(exportControls);
let open=false,lastCommitted=[],lastSelection=0,selectedId=null,navigating=false,peek=false;
let returnFocus=null,activeAtReview=null,reviewVersion=0,peekVersion=0,finishing=false;

const available=()=>api.items;
function setReviewStatus(text){
  const status=$('v3-review-status');
  status.textContent=text;
  status.hidden=!text;
}
function show(){
  if(api.busy||open)return;
  returnFocus=document.activeElement;
  activeAtReview=api.activeId;
  reviewVersion++;
  finishing=false;
  open=true;
  root.hidden=false;
  document.body.classList.add('v3-picking');
  setReviewStatus('');
  render();
  root.showModal();
  $('v3-back').focus();
}
function hide(){
  reviewVersion++;
  closePeek(false);
  open=false;
  root.close();
  root.hidden=true;
  document.body.classList.remove('v3-picking');
  globalThis.syncStudioSurfaces?.();
  const target=returnFocus?.matches('button:not(:disabled), a[href]')?returnFocus:$('upload-top');
  target.focus();
}
function closePeek(restoreFocus=true){
  peek=false;
  peekVersion++;
  const screen=$('v3-peek-screen');
  screen.hidden=true;
  for(const section of root.children)if(section!==screen)section.inert=false;
  if(restoreFocus)$('v3-peek').focus();
}
function drawThumb(target,item){
 target.replaceChildren();
 if(item.previewImage){
  const c=document.createElement('canvas');c.width=140;c.height=100;
  const img=item.previewImage,ctx=c.getContext('2d');
  const scale=Math.min(c.width/img.width,c.height/img.height);
  ctx.drawImage(img,(c.width-img.width*scale)/2,(c.height-img.height*scale)/2,img.width*scale,img.height*scale);
  target.append(c);
 }else{
  const pending=document.createElement('span');pending.textContent=item.previewError?'Gagal dibuka':'Memuatkan…';
  target.append(pending);
 }
}
function choose(id){
 selectedId=id;
 for(const node of root.querySelectorAll('.v3-pick-image,.v3-tray-item')){
  const selected=node.dataset.photoId===id;
  node.setAttribute('aria-pressed',String(selected));
  if(node.classList.contains('v3-tray-item'))node.classList.toggle('selected',selected);
 }
}
function refreshLoadedThumbnail(id){
 if(!open)return;
 const item=available().find(photo=>photo.id===id);
 if(!item)return;
 for(const node of root.querySelectorAll('.v3-pick-image,.v3-tray-item')){
  if(node.dataset.photoId!==id)continue;
  const badge=node.querySelector(node.classList.contains('v3-tray-item')?'b':'.v3-order');
  drawThumb(node,item);
  if(badge)node.append(badge);
  if(item.previewError)node.title=item.previewError;
 }
}
function render(){
 const priorFocus=document.activeElement;
 const focusAction=priorFocus?.dataset.reviewAction;
 const focusCard=priorFocus?.closest('.v3-selection-item');
 const focusIndex=focusCard?[...focusCard.parentElement.children].indexOf(focusCard):0;
 const items=available();if(!items.some(x=>x.id===selectedId))selectedId=items[0]?.id||null;
 scopeRow.hidden=items.length<2;
 $('v3-size').textContent=`${(selectionBytes(items)/1048576).toFixed(1)} MB · ${items.length}/30`;
 $('v3-finish').disabled=!items.length||api.busy||finishing;
 $('v3-peek').disabled=!items.length;
 const grid=$('v3-selection-grid'),tray=$('v3-selection-tray');grid.replaceChildren();tray.replaceChildren();
 items.forEach((item,index)=>{
  const card=document.createElement('article');card.className='v3-selection-item';card.dataset.photoId=item.id;
  const b=document.createElement('button');b.type='button';b.className='v3-pick-image';
  b.dataset.photoId=item.id;b.dataset.reviewAction='pick';
  if(item.previewError)b.title=item.previewError;
  b.setAttribute('aria-label',`Pilih foto ${index+1}: ${item.file.name}`);
  b.setAttribute('aria-pressed',String(item.id===selectedId));
  drawThumb(b,item);
  const number=document.createElement('span');number.className='v3-order';number.textContent=String(index+1);b.append(number);
  b.onclick=()=>choose(item.id);
  const tools=document.createElement('div');tools.className='v3-order-tools';
  for(const [label,dir] of [['←',-1],['→',1]]){
   const action=document.createElement('button');action.type='button';action.textContent=label;
   action.dataset.reviewAction=dir<0?'earlier':'later';
   action.setAttribute('aria-label',dir<0?'Alih satu tempat ke kiri':'Alih satu tempat ke kanan');
   action.disabled=index+dir<0||index+dir>=items.length;
   action.onclick=()=>api.reorder(item.id,dir);tools.append(action);
  }
  const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.setAttribute('aria-label','Buang '+item.file.name);
  remove.dataset.reviewAction='remove';
  remove.onclick=()=>api.remove(item.id);tools.append(remove);
  const filename=document.createElement('p');filename.textContent=item.file.name;filename.title=item.file.name;
  card.append(b,filename,tools);grid.append(card);
  const small=document.createElement('button');small.className='v3-tray-item';small.type='button';small.dataset.photoId=item.id;
  small.setAttribute('aria-label','Lihat pilihan '+(index+1));small.setAttribute('aria-pressed',String(selectedId===item.id));
  small.classList.toggle('selected',selectedId===item.id);drawThumb(small,item);
  const badge=document.createElement('b');badge.textContent=String(index+1);small.append(badge);
  small.onclick=()=>choose(item.id);tray.append(small);
 });
 if(focusAction&&focusCard&&!peek){
  const card=[...grid.children].find(el=>el.dataset.photoId===focusCard.dataset.photoId)
    ||grid.children[Math.min(focusIndex,grid.children.length-1)];
  const next=[...(card?.querySelectorAll('[data-review-action]')||[])]
    .find(el=>el.dataset.reviewAction===focusAction&&!el.disabled);
  (next||card?.querySelector('.v3-pick-image')||$('v3-add-photos')).focus();
 }
 if(counter&&items.length)counter.textContent=`${Math.max(1,api.activeIndex+1)}/${items.length}`;
 $('v3-export-all').hidden=items.length<2;
}
async function previewSelected(){
  const item=available().find(i=>i.id===selectedId);
  if(!item)return;
  const request=++peekVersion;
  peek=true;
  const screen=$('v3-peek-screen'),canvas=$('v3-peek-canvas');
  canvas.hidden=true;
  screen.hidden=false;
  for(const section of root.children)if(section!==screen)section.inert=true;
  $('v3-peek-back').focus();
  $('v3-peek-name').textContent='Memuatkan '+item.file.name;
  try{
    await api.ensure(item.id);
    if(request!==peekVersion)return;
    const source=item.previewImage;
    if(!source)throw Error(item.previewError||'Pratonton tidak tersedia');
    canvas.width=source.width;
    canvas.height=source.height;
    canvas.getContext('2d').drawImage(source,0,0);
    canvas.hidden=false;
    $('v3-peek-name').textContent=item.file.name;
  }catch(e){
    if(request===peekVersion)$('v3-peek-name').textContent=String(e.message||e);
  }
}
async function finish(){
  const items=available();
  if(!items.length||api.busy||finishing)return;
  const request=reviewVersion;
  finishing=true;
  setReviewStatus('');
  $('v3-finish').disabled=true;
  const active=items.find(item=>item.id===api.activeId);
  const opened=active||await api.focus(items[0].id,1);
  if(request!==reviewVersion)return;
  finishing=false;
  if(!opened){
    setReviewStatus('Tiada foto dalam pilihan ini dapat dibuka. Tambah foto lain atau buang fail yang gagal.');
    render();
    $('v3-add-photos').focus();
    return;
  }
  lastCommitted=[...available()];
  selectedId=api.activeId;
  hide();
  render();
}
function cancel(){
  if(!open)return;
  api.cancelFocus();
  api.restore(lastCommitted);
  if(activeAtReview&&api.activeId!==activeAtReview)api.focus(activeAtReview);
  hide();
  render();
}
$('v3-add-photos').onclick=()=>$('photo-input').click();
$('v3-peek').onclick=previewSelected;
$('v3-peek-back').onclick=()=>closePeek();
$('v3-back').onclick=cancel;
$('v3-cancel').onclick=cancel;
$('v3-finish').onclick=finish;
root.addEventListener('cancel',event=>{
  event.preventDefault();
  if(peek)closePeek();
  else cancel();
});
$('dock-batch').addEventListener('click',()=>{
  if(available().length>1)show();
  else $('batch-input').click();
});
$('v3-global').onclick=()=>api.setScope('global');
$('v3-individual').onclick=()=>api.setScope('individual');
$('v3-clear-override').onclick=()=>api.resetCurrent();
exportAll.onclick=()=>{api.exportAll();};
function refreshScope(){
 const scoped=api.scope==='individual';
 $('v3-global').classList.toggle('active',!scoped);
 $('v3-individual').classList.toggle('active',scoped);
 $('v3-global').setAttribute('aria-pressed',String(!scoped));
 $('v3-individual').setAttribute('aria-pressed',String(scoped));
 $('v3-clear-override').hidden=!scoped;
}
function syncExport(){
 const txt=$('batch-status').textContent;
 $('v3-export-report').textContent=txt;
 const progress=$('batch-progress');progress.hidden=progress.max<=0;
}
document.addEventListener('framelabs:selection',event=>{
 const size=available().length;
 if(size>lastSelection)selectedId=available()[lastSelection]?.id||selectedId;
 lastSelection=size;
 if(!open&&size>1)show();
 else render();
 if(open&&event.detail?.rejected?.length)setReviewStatus(event.detail.rejected.slice(0,2).join(' '));
});
document.addEventListener('framelabs:preview-ready',e=>refreshLoadedThumbnail(e.detail.id));
document.addEventListener('framelabs:focus',()=>{
 if(open)render();
 else if(available().length===1&&api.activeId)lastCommitted=[...available()];
 refreshScope();
 if(counter&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
  counter.classList.remove('v34-count-change');
  void counter.offsetWidth;
  counter.classList.add('v34-count-change');
 }
});
document.addEventListener('framelabs:scope',refreshScope);
document.addEventListener('framelabs:busy',syncExport);
document.addEventListener('framelabs:export-complete',syncExport);
new MutationObserver(syncExport).observe($('batch-status'),{childList:true,subtree:true});
const selectedInput=$('photo-input');selectedInput.multiple=true;
$('batch-input').multiple=true;
document.querySelectorAll('[data-template]').forEach(el=>{
 el.addEventListener('click',()=>{
  if(!available().length)selectedInput.click();
 });
});
document.addEventListener('keydown',e=>{
 if(open||document.querySelector('dialog[open]'))return;
 if(document.body.classList.contains('sheet-open')||document.body.classList.contains('gallery-open'))return;
  if(['INPUT','SELECT','TEXTAREA','SUMMARY'].includes(document.activeElement?.tagName))return;
 if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();navigate(e.key==='ArrowRight'?1:-1);}
});
async function navigate(dir){
 if(navigating||api.busy||available().length<2||open||document.body.classList.contains('gallery-open')||document.body.classList.contains('sheet-open'))return;
 const next=api.activeIndex+dir;if(next<0||next>=available().length)return;
 navigating=true;
 try{
  if(!await api.step(dir))return;
  const wrap=document.querySelector('.canvas-wrap');
  wrap.classList.remove('v3-enter-forward','v3-enter-back');
  void wrap.offsetWidth;
  wrap.classList.add(dir>0?'v3-enter-forward':'v3-enter-back');
  render();
 }finally{navigating=false;}
}
window.addEventListener('beforeunload',e=>{
 if(!available().length)return;
 e.preventDefault();e.returnValue='';
});
refreshScope();render();syncExport();
