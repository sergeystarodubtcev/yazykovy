import {mountRich,renderRich,uploadPhoto,hydratePhotos} from './rich.mjs';
import {visibilityFields,defaultVisibility} from './family.mjs';
const $=id=>document.getElementById(id);
export function node(tag,text='',cls=''){
 const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;
}
export function button(text,callback,cls){
 const b=node('button',text,cls);b.type='button';b.onclick=callback;return b;
}
const def=key=>!!defaultVisibility[key];
export function visibilityKeys(all,a){
 const fields={...visibilityFields};
 const keys=new Set([...Object.keys(defaultVisibility),...Object.keys(a.visibility||{})]);
 for(const p of all){
  Object.keys(p.extra||{}).forEach(k=>keys.add('extra:'+k));
  for(const k of [...p.hidden||[],...p.published||[]])keys.add(k);
 }
 for(const k of [...keys].sort((a,b)=>a.localeCompare(b,'ru')))if(k.startsWith('extra:'))fields[k]=k.slice(6);
 return fields;
}

export function visibilityView(global,archive,keys,p={}){
 const root=$(global?'globalFields':'perPerson');
 const current={...defaultVisibility,...archive.visibility};
 const input=new Map();
 function value(k){
  const el=input.get(k);
  return global?el.checked:el.value===''?!!current[k]:el.value==='show';
 }
 function group(){
  for(const [key,el] of input){
   if(key.startsWith('extra:'))el.disabled=input.has('extra')&&!value('extra');
  }
 }
 root.replaceChildren();
 for(const extra of [false,true]){
  const entries=Object.entries(keys).filter(([k])=>k.startsWith('extra:')===extra);
  if(!entries.length)continue;
  const box=node('section');
  box.append(node('h3',extra?'Группы сведений':'Поля карточки'));
  if(extra)box.append(node('p','Чтобы показать отдельные группы, включите общий показ дополнительных сведений.','hint'));
  for(const [key,text] of entries){
   const line=node('label','','permission');
   const el=node(global?'input':'select');
   if(global){
    el.type='checkbox';el.checked=!!current[key];
   }else{
    el.add(new Option('По умолчанию · '+(current[key]?'видно':'скрыто'),''));
    el.add(new Option('Показывать','show'));el.add(new Option('Скрывать','hide'));
    el.value=p.hidden?.includes(key)?'hide':p.published?.includes(key)?'show':'';
   }
   input.set(key,el);
   el.dataset.key=key;
   el.onchange=group;
   line.append(node('span',text),el);box.append(line);
  }
  root.append(box);
 }
 group();
 return {
  visible:value,
  getValue(){
   if(global)return Object.fromEntries([...input].map(([k,el])=>[k,el.checked]));
   const hidden=[],published=[];
   for(const [k,el] of input){
    if(el.value==='hide')hidden.push(k);
    if(el.value==='show')published.push(k);
   }
   return {hidden,published};
  },
  reset(){for(const [k,el] of input)el.checked=def(k);group()},
  addExtra(title){
   const k='extra:'+title;
   if(!title||input.has(k))return;
   const label=node('label','','permission');
   const el=node('select');
   el.add(new Option('По умолчанию · скрыто',''));el.add(new Option('Показывать','show'));el.add(new Option('Скрывать','hide'));
   el.dataset.key=k;input.set(k,el);
   label.append(node('span',title),el);root.append(label);group();
  }
 };
}

export function contentView({family,p,password,all,refresh,fail}){
 const editors=new Set();
 const story=$(family?'branchBody':'story');
 const rich=(el,value,placeholder)=>{
  const editor=mountRich(el,{value:structuredClone(value||[]),people:all,password,onChange:()=>refresh(),placeholder});
  editors.add(editor);return editor;
 };
 story.replaceChildren();
 const main=rich(story,family?p.body:p.story,family?'История фамилии, места и документы…':'Запишите воспоминания, добавьте ссылки и снимки…');
 const sections=$('sections'),extra=$('extra'),file=$('imageFile');
 let gallery=structuredClone(p.gallery||[]),target='',uploading=false;
 const primary=family?'cover':'portrait';
 let photo=p[primary]||'';
 sections.replaceChildren();extra.replaceChildren();
 function remove(element,editor){
  if(editor?.busy())return fail('Дождитесь загрузки изображения.');
  if(!window.confirm('Убрать из черновика? До публикации можно отменить все правки.'))return;
  if(editor)editors.delete(editor);
  element.remove();refresh();
 }
 function move(el,step){
  const to=step>0?el.nextElementSibling:el.previousElementSibling;
  if(!to)return;
  if(step>0)to.after(el);else to.before(el);
  refresh();
 }
 function section(item={}){
  const el=node('div','','custom-item'),row=node('div','','bar');
  const title=node('input');title.setAttribute('aria-label','Заголовок раздела');
  title.value=item.title||'';title.placeholder='Название раздела';
  const box=node('div');
  el.append(row,box);sections.append(el);
  const editor=rich(box,item.body,'Текст раздела…');
  el.read=()=>({title:title.value.trim(),body:editor.getValue()});
  const up=button('↑',()=>move(el,-1)),down=button('↓',()=>move(el,1));
  up.setAttribute('aria-label','Поднять раздел');down.setAttribute('aria-label','Опустить раздел');
  row.append(title,up,down,button('Убрать',()=>remove(el,editor),'danger'));
  return title;
 }
 function group(title='',lines=[]){
  const el=node('div','','custom-item'),row=node('div','','bar');
  const name=node('input');name.setAttribute('aria-label','Название группы');
  name.placeholder='Название группы';name.value=title;
  const values=node('div');
  function add(text=''){
   const line=node('div','','bar'),field=node('textarea');
   field.setAttribute('aria-label','Содержание записи');
   field.rows=text.length>150?4:2;field.value=text;field.placeholder='Содержание записи';
   const del=button('✕',()=>{line.remove();refresh()},'danger');
   del.setAttribute('aria-label','Удалить запись');
   line.append(field,del);values.append(line);
   return field;
  }
  const menu=button('＋ Ещё запись',()=>{add().focus();refresh()},'addtext');
  row.append(name,button('Убрать',()=>remove(el),'danger'));
  if(lines.length)lines.forEach(v=>add(v));else add();
  el.read=()=>[name.value.trim(),[...values.querySelectorAll('textarea')].map(v=>v.value.trim())];
  el.append(row,values,menu);extra.append(el);return name;
 }
 if(!family){
  for(const [title,lines] of Object.entries(p.extra||{}))group(title,lines);
  for(const item of p.sections||[])section(item);
  $('addSection').onclick=()=>{section().focus();refresh()};
  $('addExtra').onclick=()=>{group().focus();refresh()};
 }
 function picture(id,caption){
  const img=node('img');img.alt=caption;img.loading='lazy';img.dataset.photo=id;
  return img;
 }
 function hydrate(root){
  if(!root.childElementCount)return;
  Promise.resolve(hydratePhotos(root,password)).catch(e=>{if(root.isConnected)fail(e)});
 }
 function cover(){
  const el=$(primary);
  if(!photo){el.replaceChildren(node('p',family?'Обложка не выбрана.':'Портрет не выбран.','hint'));return}
  const remove=button('Убрать фото',()=>{photo='';cover();refresh()},'danger');
  el.replaceChildren(picture(photo,family?'Обложка':'Портрет'),remove);hydrate(el);
 }
 function renderGallery(){
  const el=$('gallery');el.replaceChildren();
  if(!gallery.length){el.append(node('p','В альбоме пока нет снимков.','hint'));return}
  gallery.forEach((item,index)=>{
   const box=node('div','','photo-card'),content=node('div'),bar=node('div','','bar');
   const label=node('label',item.imported?'Скан из базы · подпись':'Подпись к фото'),caption=node('input');
   caption.value=item.caption||'';caption.oninput=()=>{item.caption=caption.value};
   label.append(caption);
   const redraw=()=>{renderGallery();refresh()};
   if(!item.imported)bar.append(button('Сделать портретом',()=>{photo=item.id;cover();refresh()}));
   if(index>0)bar.append(button('Выше',()=>{gallery.splice(index-1,0,...gallery.splice(index,1));redraw()}));
   if(index<gallery.length-1)bar.append(button('Ниже',()=>{gallery.splice(index+1,0,...gallery.splice(index,1));redraw()}));
   bar.append(button('Убрать',()=>{gallery.splice(index,1);redraw()},'danger'));
   content.append(label,bar);box.append(picture(item.id,'Снимок '+(index+1)),content);el.append(box);
  });
  hydrate(el);
 }
 cover();
 if(!family)renderGallery();
 const controls=[...document.querySelectorAll('[data-photo-input]')];
 for(const b of controls)b.onclick=()=>{
  target=b.dataset.photoInput;
  file.multiple=target==='gallery';file.value='';file.click();
 };
 file.onchange=async()=>{
  if(!file.files.length||uploading)return;
  const files=Array.from(file.files);
  uploading=true;controls.forEach(b=>b.disabled=true);refresh();
  const progress=$('progress');
  let error;
  try{
   for(const [n,f] of files.entries()){
    progress.textContent='Загрузка фото '+(n+1)+' из '+files.length+'…';
    const id=await uploadPhoto(f,password);
    if(target==='gallery'){
     if(!gallery.some(v=>v.id===id))gallery.push({id,caption:''});
    }else photo=id;
   }
  }catch(e){error=e}
  finally{
   uploading=false;controls.forEach(b=>b.disabled=false);
   progress.textContent='';file.value='';
   if(target==='gallery')renderGallery();else cover();
   refresh();if(error)fail(error);
  }
 };
 function groups(){return [...extra.children].map(el=>el.read())}
 function getValue(){
  if(family)return {cover:photo,body:main.getValue()};
  return {portrait:photo,gallery,story:main.getValue(),sections:[...sections.children].map(el=>el.read()),extra:Object.fromEntries(groups())};
 }
 return {getValue,groups,busy:()=>uploading||[...editors].some(ed=>ed.busy())};
}

export function preview(root,key,value,names,person,password){
 if(typeof value==='boolean'&&key!=='hidden'&&key!=='pinned'){
  root.textContent=value?'Видно':'Скрыто';return;
 }
 if(value==null||value===''||(Array.isArray(value)&&value.length===0)){
  root.textContent='—';return;
 }
 const rich=arr=>{
  const el=node('div','','rich-body');
  el.innerHTML=renderRich(arr,true);
  for(const link of el.querySelectorAll('a[href^="#"]')){
   link.href='./'+link.getAttribute('href');link.target='_blank';link.rel='noopener noreferrer';
  }
  root.append(el);
 };
 function picture(id,caption){
  const img=node('img');img.alt='Фото';img.dataset.photo=id;root.append(img);
  if(caption)root.append(node('p',caption));
 }
 if(key==='story'||key==='body')rich(value);
 else if(key==='sections')for(const v of value){root.append(node('strong',v.title));rich(v.body)}
 else if(key==='extra'&&typeof value==='object'){
  for(const [k,lines] of Object.entries(value))root.append(node('strong',k),node('p',lines.join(' · ')));
 }else if(key==='gallery'){for(const item of value)picture(item.id,item.caption)}
 else if(key==='portrait'||key==='cover')picture(value);
 else if(['p','s','include','roots'].includes(key))root.textContent=value.map(person).join(', ');
 else if(['hidden','published'].includes(key)&&Array.isArray(value))root.textContent=value.map(k=>names[k]||k).join(', ');
 else if(key==='g')root.textContent=value===1?'Мужской':'Женский';
 else if(key==='hidden')root.textContent=value?'Скрыта':'Видна';
 else if(key==='pinned')root.textContent=value?'Закреплена':'Не закреплена';
 else if(typeof value==='boolean')root.textContent=value?'Видно':'Скрыто';
 else root.textContent=Array.isArray(value)?value.join(', '):String(value);
 if(root.querySelector('img[data-photo]'))Promise.resolve(hydratePhotos(root,password)).catch(()=>{});
}
