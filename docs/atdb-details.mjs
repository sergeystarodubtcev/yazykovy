// Сведения об одном событии могут быть нужны нескольким людям. Отдельно
// сохраняем родственные связи и роли участников, например восприемников.
const fields = new Map([[64,'f'], [65,'m'], [66,'n'], [67,'t'], [73,'j'], [89,'bio']]);
const titles = new Map([[1,'Рождение'],[2,'Смерть'],[3,'Брак'],[7,'Крещение'],
  [8,'Усыновление'],[33,'Служба'],[34,'Погребение']]);
const inferred = new Map([[1,1],[4,2],[5,3],[6,3],[9,8],[30,7],[36,34]]);
const join = (...pieces) => pieces.filter(Boolean).join(' · ');
const two = n => String(n).padStart(2,'0');
function day(d,m,y) {
  if (!Number.isInteger(y) || y < 1 || y > 2100) return '';
  if (!Number.isInteger(m) || m < 1 || m > 12) return String(y);
  const suffix = two(m)+'.'+y;
  return Number.isInteger(d) && d > 0 && d <= 31 ? two(d)+'.'+suffix : suffix;
}
function date(y,m,d,y2,m2,d2,type) {
  const a = day(d,m,y), b = day(d2,m2,y2);
  if (!a) return b;
  if (b && b !== a) return type === 4 ? 'между '+a+' и '+b : a+'–'+b;
  const prefix = {1:'после ',2:'до ',7:'около ',8:'с '};
  return (prefix[type] || '') + a;
}
function fullName(person, birthName=false) {
  if (!person) return '';
  const surname = birthName ? person.m || person.f : person.f || person.m;
  return [person.n,person.t,surname].filter(Boolean).join(' ');
}
function eventName(e, people) {
  const who = role => fullName(people.get(e.roles[role]),[1,6,30].includes(role));
  const subject = e.type === 3 ? [who(5),who(6)].filter(Boolean).join(' и ')
    : who(1) || who(4) || who(30) || who(36) || who(9) || who(26);
  return join(titles.get(e.type) || 'Событие',subject);
}
function text(value) {
  if (typeof value !== 'string') return '';
  // Не публикуем локальные адреса, даже если путь попал в поле названия.
  return value.replace(/\r\n?/g,'\n').split('\n')
    .filter(s => !/(?:[A-Za-z]:[\\/]|file:|\\\\|(?:^|\s)\/[^\s/])/i.test(s))
    .join('\n').trim();
}
function publicURL(value) {
  try {
    const url = new URL(value);
    if (!['https:','http:'].includes(url.protocol) || !url.hostname.includes('.') ||
        url.username || url.password || /^[\d.]+$/.test(url.hostname)) return '';
    return url.origin+url.pathname;
  } catch { return ''; }
}
function add(p, section, ...parts) {
  const line = join(...parts);
  if (!p || !line) return;
  const entries = ((p.extra ??= {})[section] ??= []);
  if (!entries.includes(line)) entries.push(line);
}
function collect(map, key, value) {
  if (!map.has(key)) map.set(key,new Set());
  map.get(key).add(value);
}

function annotateEvent(e, people) {
  const role = r => people.get(e.roles[r]);
  const name = r => fullName(role(r),[1,6,30].includes(r));
  const when = join(e.date && e.date+(e.oldStyle?' (ст. ст.)':''),e.place);
  const birth = role(1), death = role(4);
  if (birth) {
    if (e.date) birth.b = e.date;
    if (e.year) birth.c = Math.ceil(e.year/100);
    if (e.place) birth.l = e.place;
    if (e.oldStyle) add(birth,'Даты по старому стилю','Рождение',e.date);
    for (const r of [2,3]) if (role(r)) {
      if (when) add(role(r),'Рождение детей',name(1),when);
    }
  }
  if (death) {
    if (e.date) death.death = e.date;
    if (e.place) death.deathPlace = e.place;
    if (e.oldStyle) add(death,'Даты по старому стилю','Смерть',e.date);
    add(death,'Причина смерти',e.cause);
  }
  if (role(5) || role(6)) {
    const witnesses = e.witnesses.map(i => fullName(people.get(i))).filter(Boolean);
    for (const r of [5,6]) {
      if (!role(r) || !when && !witnesses.length) continue;
      const spouse = name(r===5 ? 6 : 5);
      add(role(r),'Брак',spouse,when);
      if (witnesses.length) add(role(r),'Брак','Поручители — '+witnesses.join(', '));
    }
    for (const p of e.witnesses) add(people.get(p),'Поручительство при браке',
      [name(5),name(6)].filter(Boolean).join(' и '),when);
  }
  if (role(30)) {
    add(role(30),'Крещение',when);
    for (const r of [31,32]) if (role(r)) {
      if (name(r)) add(role(30),'Крещение',(r===31?'Крёстный отец — ':'Крёстная мать — ')+name(r));
      add(role(r),'Крестники',name(30),when);
    }
  }
  if (role(9)) {
    add(role(9),'Усыновление',when);
    for (const r of [10,11]) if (role(r)) {
      if (name(r)) add(role(9),'Усыновление',(r===10?'Приёмный отец — ':'Приёмная мать — ')+name(r));
      if (name(9)) add(role(r),'Усыновление',
        (role(9).g===1?'Приёмный сын — ':'Приёмная дочь — ')+name(9),when);
    }
  }
  add(role(36),'Погребение',when);
  if (e.type===33) add(role(26),'Служба',when,...e.notes);
  else if (!titles.has(e.type)) {
    for (const i of e.people) add(people.get(i),'События',when,...e.notes);
  } else for (const item of e.notes) {
    for (const i of e.people) add(people.get(i),'Заметки о событиях',titles.get(e.type),item);
  }
}

function linkDocuments(rows,data,pictures) {
  const {events,people,sources,urls,pages,labels} = data;
  const bySource = new Map(), byDocument = new Map(), captions = new Map();
  const linked = (table,i) => {
    if (table===13 && people.has(i)) return [i];
    if (table===7) return events.get(i)?.people || [];
    if (table===16) return bySource.get(i) || [];
    return [];
  };
  for (const [detail,source,table,i] of rows('SourceDetails')) {
    const citation = [sources.get(source),pages.get(detail)].filter(Boolean).join(', ');
    const context = table===7 && events.has(i) ? eventName(events.get(i),people) : '';
    for (const person of linked(table,i)) {
      collect(bySource,source,person);
      if (!pictures && citation) add(people.get(person),'Источники',context,citation);
      if (!pictures && urls.has(source)) add(people.get(person),'Электронные источники',urls.get(source));
    }
  }
  for (const [document,table,i] of rows('DocumentDetails')) {
    let caption = '';
    if (table === 13) caption = join('Семейный архив',fullName(people.get(i)));
    if (table === 16) caption = sources.get(i);
    if (table === 7 && events.has(i)) {
      const e = events.get(i);
      caption = join(eventName(e,people),e.date);
    }
    if (!captions.has(document) && caption) captions.set(document,caption);
    for (const person of linked(table,i)) collect(byDocument,document,person);
  }
  function description(i) {
    const name = (labels.get(i)||'').replace(/_/g,' ').replace(/\s+/g,' ').trim();
    // Подпись из архива важнее имени файла, записанного камерой или сканером.
    if (/[а-яё]/i.test(name) && !/^обложка\d*$/i.test(name)) return name;
    return captions.get(i) || 'Семейный архив';
  }
  if (!pictures) {
    for (const [i,persons] of byDocument) {
      for (const p of persons) add(people.get(p),'Архивные материалы',description(i));
    }
    return Array.from(people.values());
  }
  const photos = [];
  for (const [i,bytes] of rows('Documents')) {
    if (!(bytes instanceof Uint8Array)) continue;
    const jpeg = bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
    const png = bytes[0]===137 && bytes[1]===80 && bytes[2]===78 && bytes[3]===71;
    if (!jpeg && !png) continue;
    photos.push({id:i,label:description(i),bytes,people:[...(byDocument.get(i)||[])].sort((a,b)=>a-b)});
  }
  return photos;
}

export function assemble(rows,pictures,check,id) {
  const people = new Map(), places = new Map(), events = new Map(), notes = new Map();
  const sources = new Map(), urls = new Map(), pages = new Map(), labels = new Map(), causes = new Map();
  const placeNotes = new Map();
  for (const [i,g] of rows('Persons')) {
    check(!people.has(id(i)) && (g===1 || g===2), 'Проверьте номера и пол людей в файле.');
    people.set(i,{i,g,p:[],s:[]});
    check(people.size <= 100000,'Файл содержит более 100 000 персон.');
  }
  check(people.size,'В файле нет персон.');
  for (const [table,i,field,value] of rows('ValuesStr')) {
    if (value==null) continue;
    if (table===16 && field===115) {
      const url = publicURL(value);
      if (url) urls.set(i,url);
      continue;
    }
    const str = text(value);
    if (!str) continue;
    if (table===13 && fields.has(field)) {
      check(people.has(i) && str.length <= (field===89?16000:500) && !/[\x00-\x08\x0e-\x1f]/.test(str));
      people.get(i)[fields.get(field)] = str;
    } else if (table===14 && (field===93 || field===94 && !places.has(i))) places.set(id(i),str);
    else if (table===14 && field===104) placeNotes.set(i,str);
    else if (table===16 && field===110) sources.set(i,str);
    else if (table===15 && field===105) pages.set(i,str);
    else if (table===4 && field===9) labels.set(i,str);
    else if (table===7 && field===38) causes.set(i,str);
    else if (table===7) collect(notes,i,str);
  }
  for (const [e,type] of rows('Events')) {
    check(!events.has(id(e)) && events.size < 500000);
    events.set(e,{type,roles:[],witnesses:[],people:new Set(),notes:notes.get(e)||[],cause:causes.get(e)});
  }
  for (const [e,r,p] of rows('EventDetails')) {
    check(people.has(p) && events.has(e),'Нет записи об участнике семейного события.');
    const event = events.get(e);
    event.people.add(p);
    event.type ??= inferred.get(r);
    if (r===27) event.witnesses.push(p);
    else if ([1,2,3,4,5,6,9,10,11,26,30,31,32,36].includes(r)) {
      check(!event.roles[r],'В одном событии повторяются роли участников.');
      event.roles[r] = p;
    }
  }
  for (const [table,i,field,place] of rows('ValuesLinks')) {
    if (!places.has(place)) continue;
    const name = places.get(place);
    if (table===7 && field===28 && events.has(i)) events.get(i).place = name;
    if (table===13 && field===63) add(people.get(i),'Место жительства',name,placeNotes.get(place));
  }
  for (const [table,i,y,m,d,y2,m2,d2,type,calendar] of rows('ValuesDates')) {
    if (table!==7 || !events.has(i)) continue;
    const e = events.get(i);
    if (e.roles[1] && y) check(Number.isInteger(y) && y>0 && y<=2100,'Проверьте век рождения.');
    e.year = y;
    e.date = date(y,m,d,y2,m2,d2,type);
    if (e.date && y) e.order = y*10000+(m||0)*100+(d||0);
    e.oldStyle = calendar===1 && !!e.date;
  }
  for (const e of events.values()) {
    const [,child,father,mother,,husband,wife] = e.roles;
    if (child) for (const p of [father,mother]) if (p) {
      const person = people.get(child);
      check(child!==p && !person.p.includes(p) && person.p.length<2,'Проверьте родительские связи в файле.');
      person.p.push(p);
    }
    if (husband && wife) {
      check(husband!==wife,'В браке дважды указан один человек.');
      people.get(husband).s.push(wife);
      people.get(wife).s.push(husband);
    }
  }
  // В карточках события идут по времени. Порядок родителей и браков для
  // дерева сохраняем прежним, чтобы обновление не меняло существующие связи.
  if (!pictures) {
    const ordered = [...events.values()].sort((a,b)=>(a.order??Infinity)-(b.order??Infinity));
    for (const e of ordered) annotateEvent(e,people);
  }
  return linkDocuments(rows,{events,people,sources,urls,pages,labels},pictures);
}
