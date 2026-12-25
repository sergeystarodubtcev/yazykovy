import {endpoint,request,authorization} from './transport.mjs';
import {cleanRich,richTags,safeLink,photoId} from './family.mjs';
const escape=s=>String(s??'').replace(/[<>&"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[k]);
export const photoUrl=id=>photoId(id)?endpoint+'photo/'+id:'';
export function renderRich(value=[],privateMode=false){
 function html(items){
  return items.map(x=>{
   if(typeof x==='string')return escape(x);
   if(x.t==='img'){
    const c=escape(x.caption);
    return '<figure class="rich-photo rich-'+x.align+'" contenteditable="false"><img loading="lazy" data-photo="'+x.id+'" alt="'+c+'"'+(privateMode?'':' src="'+photoUrl(x.id)+'"')+'>'+(c?'<figcaption>'+c+'</figcaption>':'')+'</figure>';
   }
   if(x.t==='br'||x.t==='hr')return '<'+x.t+'>';
   const cls=x.align?' class="rich-'+x.align+'"':'';
   const link=x.t==='a'?' href="'+escape(x.href)+'"'+(x.href.startsWith('#')?'':' rel="noreferrer noopener" target="_blank"'):'';
   return '<'+x.t+cls+link+'>'+html(x.v)+'</'+x.t+'>';
  }).join('');
 }
 return html(cleanRich(value||[]));
}
// Only authenticated requests may fetch private photographs. Never put credentials in a URL.
const pending=new Map();
export async function hydratePhotos(root,password){
 const photos=Array.from(root.querySelectorAll('img[data-photo]:not([src])'));
 await Promise.all(photos.map(async el=>{
  const id=el.dataset.photo;
  if(!photoId(id))return;
  if(!pending.has(id)){
   const task=fetch(endpoint+'photo',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',
    body:JSON.stringify({id,...authorization(password)}),credentials:'omit',redirect:'error',signal:AbortSignal.timeout(30000)})
    .then(async r=>{if(!r.ok||!r.headers.get('Content-Type')?.startsWith('image/'))throw Error('Не удалось открыть снимок.');
     return URL.createObjectURL(await r.blob())})
    .catch(e=>{pending.delete(id);throw e});
   pending.set(id,task);
  }
  const src=await pending.get(id);
  if(el.dataset.photo===id)el.src=src;
 }));
}
export function clearPhotos(){
 for(const value of pending.values())value.then(url=>URL.revokeObjectURL(url)).catch(()=>{});
 pending.clear();
}
export async function uploadPhoto(file,password){
 if(!file||!/^image\/(jpeg|png|webp|avif|gif|bmp)$/i.test(file.type))throw Error('Выберите снимок в формате JPG, PNG или WebP.');
 if(file.size>35*1024*1024)throw Error('Снимок больше 35 МБ.');
 const image=new Image(),url=URL.createObjectURL(file);
 try{
  image.src=url;
  try{await image.decode()}catch{throw Error('Не удалось открыть изображение. Проверьте формат файла.')}
  const ratio=Math.min(1,1920/Math.max(image.naturalWidth,image.naturalHeight));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));
  canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio));
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fffcf4';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  const data=canvas.toDataURL('image/jpeg',.9).split(',')[1];
  const r=await request('photos',{password,images:[{data}]});
  if(!photoId(r.ids?.[0]))throw Error('Не удалось сохранить снимок.');
  return r.ids[0];
 }finally{URL.revokeObjectURL(url)}
}

const aliases={b:'strong',i:'em',strike:'s',div:'p'};
const positions=['left','center','right','wide','justify'];
function readRich(root){
 function walk(parent,depth=0){
  if(depth>22)return [parent.textContent];
  return Array.from(parent.childNodes).flatMap(n=>{
   if(n.nodeType===3)return [n.data];
   if(n.nodeType!==1)return [];
   const tag=n.localName,t=aliases[tag]||tag;
   const align=positions.find(k=>n.classList.contains('rich-'+k))||n.style.textAlign;
   if(tag==='figure'){
    const id=n.querySelector('img')?.dataset.photo;
    const caption=n.querySelector('figcaption')?.textContent||'';
    return photoId(id)?[{t:'img',id,caption,align}]:[];
   }
   if(tag==='img')return [];
   let v=walk(n,depth+1);
   if(t==='span'||t==='font'){
    const st=n.style;
    if(st.fontWeight==='bold'||Number(st.fontWeight)>=600)v=[{t:'strong',v}];
    if(st.fontStyle==='italic')v=[{t:'em',v}];
    if(st.textDecoration.includes('underline'))v=[{t:'u',v}];
    if(st.textDecoration.includes('line-through'))v=[{t:'s',v}];
   }
   if(!richTags.includes(t))return v;
   const item={t,v,align};
   if(t==='a'){
    item.href=safeLink(n.getAttribute('href'));
    if(!item.href)return v;
   }
   return [item];
  });
 }
 if(!root.textContent.trim()&&!root.querySelector('figure,hr'))return [];
 return cleanRich(walk(root));
}
function make(tag,cls='',text=''){
 const e=document.createElement(tag);e.className=cls;e.textContent=text;return e;
}
function action(text,title,fn,cls=''){
 const b=make('button',cls,text);
 b.type='button';b.title=title;b.setAttribute('aria-label',title);b.onclick=fn;return b;
}
function modal(title,confirmText,handler){
 const dialog=make('dialog','rich-dialog');
 const form=make('form'),content=make('div','rich-fields'),error=make('p','rich-warning');
 const close=()=>dialog.close();
 const cancel=action(confirmText?'Отмена':'Закрыть','Закрыть',close);
 const actions=make('div','rich-actions');
 actions.append(cancel);
 if(confirmText){
  const submit=make('button','rich-confirm',confirmText);submit.type='submit';actions.append(submit);
 }
 form.append(make('h2','',title),content,error,actions);
 form.onsubmit=e=>{
  e.preventDefault();
  try{handler?.();close()}catch(err){error.textContent=err.message}
 };
 dialog.append(form);document.body.append(dialog);
 dialog.onclose=()=>dialog.remove();
 function input(title,initial='',placeholder=''){
  const wrap=make('label','',title),el=make('input');
  el.value=initial;el.placeholder=placeholder;wrap.append(el);content.append(wrap);return el;
 }
 return {dialog,content,error,input,show:()=>dialog.showModal(),close};
}
const commands=[
 ['↶','Отменить','undo'],['↷','Вернуть','redo'],
 ['Ж','Полужирный','bold'],['К','Курсив','italic'],['Ч','Подчёркнутый','underline'],['abc','Зачёркнутый','strikeThrough'],
 ['• ≡','Маркированный список','insertUnorderedList'],['1 ≡','Нумерованный список','insertOrderedList'],
 ['❝','Цитата','formatBlock','blockquote'],['—','Разделительная линия','insertHorizontalRule'],
 ['⇤','По левому краю','justifyLeft'],['↔','По центру','justifyCenter'],['⇥','По правому краю','justifyRight'],
 ['Т×','Очистить оформление','removeFormat']
];

export function mountRich(container,{value=[],people=[],onChange=()=>{},password,placeholder='Текст истории…'}){
 const root=make('div','rich-editor'),tools=make('div','rich-tools'),pad=make('div','rich-body rich-pad'),status=make('div','rich-status');
 const file=make('input');
 file.type='file';file.hidden=true;file.accept='image/jpeg,image/png,image/webp,image/avif';
 pad.contentEditable='true';pad.setAttribute('role','textbox');pad.setAttribute('aria-multiline','true');
 pad.dataset.placeholder=placeholder;pad.setAttribute('aria-label',placeholder);pad.innerHTML=renderRich(value,true);
 tools.setAttribute('role','toolbar');tools.setAttribute('aria-label','Оформление текста');
 root.append(tools,pad,status,file);container.replaceChildren(root);
 let saved,busy=false;
 const getValue=()=>readRich(pad);
 const warn=e=>{status.textContent=e.message||String(e);status.classList.add('is-error')};
 const hydrate=()=>hydratePhotos(pad,password).catch(warn);
 const buttons=[];
 function remember(){
  const sel=window.getSelection();
  if(sel.rangeCount&&pad.contains(sel.anchorNode)&&pad.contains(sel.focusNode)){
   saved=sel.getRangeAt(0).cloneRange();
   for(const [b,key] of buttons)b.setAttribute('aria-pressed',String(document.queryCommandState(key)));
  }
 }
 function restore(){
  pad.focus({preventScroll:true});
  if(!saved||!pad.contains(saved.commonAncestorContainer)){
   saved=document.createRange();saved.selectNodeContents(pad);saved.collapse(false);
  }
  const sel=window.getSelection();sel.removeAllRanges();sel.addRange(saved);return sel;
 }
 function changed(){
  remember();
  try{const data=getValue();if(!busy){status.classList.remove('is-error');status.textContent=''}onChange(data)}
  catch(e){warn(e)}
 }
 function exec(command,arg=null){
  restore();document.execCommand(command,false,arg);changed();
 }
 for(const evt of ['mouseup','keyup','focus','touchend','blur'])pad.addEventListener(evt,remember);
 pad.oninput=changed;
 tools.onmousedown=e=>{if(e.target.closest('button'))e.preventDefault()};
 const format=make('select','rich-format');format.setAttribute('aria-label','Стиль абзаца');
 for(const [k,v] of [['p','Абзац'],['h2','Заголовок'],['h3','Подзаголовок'],['blockquote','Цитата']])format.add(new Option(v,k));
 format.onchange=()=>{exec('formatBlock',format.value);format.value='p'};
 tools.append(format);
 for(const [symbol,title,key,arg] of commands){
  const button=action(symbol,title,()=>exec(key,arg),'rich-'+key);tools.append(button);
  if(['bold','italic','underline','strikeThrough','insertUnorderedList','insertOrderedList'].includes(key))buttons.push([button,key]);
 }
 function insertLink(person=false){
  const selected=saved?.toString()||'';
  const base=saved?.startContainer;
  const old=(base?.nodeType===3?base.parentElement:base)?.closest('a');
  const dialog=modal(person?'Ссылка на человека':'Ссылка','Вставить',()=>{
   const href=safeLink(person?chosen:address.value.trim());
   if(!href)throw Error(person?'Выберите человека в списке.':'Укажите ссылку, начинающуюся с https:// или http://');
   const label=text.value.trim()||selected||href;
   if(old&&pad.contains(old)){saved=document.createRange();saved.selectNode(old)}
   dialog.close();exec('insertHTML',renderRich([{t:'a',href,v:[label]}]));
  });
  const text=dialog.input('Текст ссылки',selected||old?.textContent||'');
  let chosen='',address;
  if(person){
   const search=dialog.input('Найти в родословной','','Фамилия, имя или отчество');
   const list=make('div','rich-results');
   dialog.content.append(list);
   const normalize=s=>s.toLowerCase().replaceAll('ё','е');
   function results(){
    const tokens=normalize(search.value).split(/\s+/).filter(Boolean);
    list.replaceChildren();let count=0;
    for(const p of people){
     const name=[p.f||p.m,p.n,p.t].filter(Boolean).join(' ');
     const data=normalize(name+' '+(p.m||'')+' '+p.i);
     if(!tokens.every(t=>data.includes(t)))continue;
     const item=action([name,p.b||p.l,'№ '+p.i].filter(Boolean).join(' · '),name,()=>{
      chosen='#p-'+p.i;
      if(!selected)text.value=name;
      for(const b of list.children)b.setAttribute('aria-pressed',String(b===item));
     });
     list.append(item);if(++count>=25)break;
    }
    if(!count)list.append(make('p','','Совпадений нет'));
   }
   search.oninput=()=>{chosen='';results()};results();search.autofocus=true;
  }else{
   address=dialog.input('Адрес',old?.getAttribute('href')||'','https://…');address.autofocus=true;
  }
  dialog.show();
 }
 function picture(id,existing){
  const dialog=modal('Фотография',existing?'Применить':'Вставить',()=>{
   const html=renderRich([{t:'img',id,caption:caption.value.trim(),align:align.value}],true);
   if(existing){saved=document.createRange();saved.selectNode(existing)}
   dialog.close();exec('insertHTML',html+(existing?'':'<p><br></p>'));hydrate();
  });
  const shot=make('img','rich-shot');shot.dataset.photo=id;dialog.content.append(shot);
  const caption=dialog.input('Подпись',existing?.querySelector('figcaption')?.textContent||'','Кто запечатлён на снимке');
  caption.maxLength=1000;
  const label=make('label','','Расположение'),align=make('select');
  for(const [k,title] of [['center','По центру'],['wide','На всю ширину'],['left','Слева от текста'],['right','Справа от текста']])align.add(new Option(title,k));
  align.value=positions.find(k=>existing?.classList.contains('rich-'+k))||'center';
  label.append(align);dialog.content.append(label);
  if(existing)dialog.content.append(action('Убрать из текста','Убрать из текста',()=>{
   saved=document.createRange();saved.selectNode(existing);dialog.close();exec('delete');
  },'rich-delete'));
  dialog.show();
  hydratePhotos(dialog.content,password).catch(e=>{dialog.error.textContent=e.message});
 }
 async function upload(f){
  if(busy||!f)return;
  busy=true;status.textContent='Загружаем снимок…';status.classList.remove('is-error');
  try{
   const id=await uploadPhoto(f,password);
   if(root.isConnected){status.textContent='';picture(id)}
  }catch(e){warn(e)}finally{busy=false;file.value=''}
 }
 pad.onclick=e=>{
  const figure=e.target.closest('figure');
  if(figure){e.preventDefault();picture(figure.querySelector('img').dataset.photo,figure)}
  else if(e.target.closest('a')){e.preventDefault();remember();insertLink()}
 };
 pad.onkeydown=e=>{
  if((e.ctrlKey||e.metaKey)&&e.code==='KeyK'){e.preventDefault();remember();insertLink()}
 };
 file.onchange=()=>upload(file.files[0]);
 pad.onpaste=e=>{
  e.preventDefault();remember();
  const f=e.clipboardData.files[0];
  if(f)upload(f);else exec('insertText',e.clipboardData.getData('text/plain'));
 };
 pad.ondragover=e=>e.preventDefault();
 pad.ondrop=e=>{e.preventDefault();const f=e.dataTransfer.files[0];if(f)upload(f);else exec('insertText',e.dataTransfer.getData('text/plain'))};
 function preview(){
  const d=modal('Предпросмотр истории');
  const content=make('div','rich-body');
  content.innerHTML=renderRich(getValue(),true);
  if(!content.childNodes.length)content.textContent='Напишите историю, чтобы увидеть её здесь.';
  content.onclick=e=>{const a=e.target.closest('a[href^="#"]');if(a){e.preventDefault();window.open('./'+a.getAttribute('href'),'_blank','noopener')}};
  d.content.append(content);d.dialog.classList.add('rich-preview');d.show();
  hydratePhotos(content,password).catch(e=>{d.error.textContent=e.message});
 }
 tools.append(action('Ссылка','Вставить ссылку (Ctrl+K)',()=>insertLink()),action('Человек','Ссылка на человека',()=>insertLink(true)),
  action('Фото','Вставить фотографию',()=>file.click()),action('Просмотр','Предпросмотр истории',preview,'rich-view'));
 hydrate();
 return {getValue,busy:()=>busy};
}
