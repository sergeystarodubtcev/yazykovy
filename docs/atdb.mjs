// «Древо Жизни». Только данные, нужные для дерева. Книги, снимки и заметки
// остаются в исходном файле. Ни URL, ни SQL от вызывающего кода не принимаются.
const fields = new Map([[64,'f'], [65,'m'], [66,'n'], [67,'t'], [73,'j']]);
const tables = {
  Persons: ['id', 'sex'],
  ValuesStr: ['rec_table', 'rec_id', 'f_id', 'vstr'],
  EventDetails: ['e_id', 'er_id', 'p_id'],
  Events: ['id'],
  ValuesLinks: ['rec_table', 'rec_id', 'f_id', 'vlink_id'],
  ValuesDates: ['rec_table', 'rec_id', 'y']
};
const wrongFormat = 'Нужен файл .atdb из программы «Древо Жизни».';
const damaged = 'Файл .atdb повреждён или эта версия формата не поддерживается.';
class ImportError extends Error {}
function check(ok, message = damaged) {
  if (!ok) throw new ImportError(message);
}
function id(value) {
  check(Number.isSafeInteger(value) && value > 0);
  return value;
}

// В обоих режимах читаются только обычные таблицы с ключом id INTEGER PRIMARY KEY.
// Предоставленный базой текст схемы нигде не исполняется.
function schema(records) {
  const definitions = new Map();
  for (const [name, type, root, sql] of records) {
    if (typeof name !== 'string' || !Object.hasOwn(tables, name)) continue;
    check(type === 'table' && !definitions.has(name) && typeof sql === 'string', wrongFormat);
    check(/^\s*CREATE\s+TABLE\s/i.test(sql) && !/\bWITHOUT\s+ROWID\b/i.test(sql), wrongFormat);
    const body = sql.slice(sql.indexOf('(') + 1);
    check(/^\s*[\["\x60]?id[\]"\x60]?\s+INTEGER\s+PRIMARY\s+KEY\b/i.test(body), wrongFormat);
    const cols = body.split(',').map(s => s.trim().match(/^[\["\x60]?(\w+)/)?.[1]?.toLowerCase());
    const indices = tables[name].map(k => cols.indexOf(k));
    check(indices.every(j => j >= 0), wrongFormat);
    definitions.set(name, {root: id(root), indices});
  }
  check(definitions.size === Object.keys(tables).length, wrongFormat);
  return definitions;
}

function assemble(rows) {
  const people = new Map(), places = new Map(), births = new Map(), events = new Map();
  for (const [i,g] of rows('Persons')) {
    check(!people.has(id(i)) && (g === 1 || g === 2), 'Проверьте номера и пол людей в файле.');
    people.set(i, {i,g,p:[],s:[]});
    check(people.size <= 100000, 'Файл содержит более 100 000 персон.');
  }
  check(people.size, 'В файле нет персон.');
  for (const [table,i,field,value] of rows('ValuesStr')) {
    if (!(table === 13 && fields.has(field) || table === 14 && field === 93)) continue;
    if (value == null) continue;
    check(typeof value === 'string' && value.length <= 500 && !/[\x00-\x08\x0e-\x1f]/.test(value));
    const text = value.trim();
    if (!text) continue;
    if (table === 14) places.set(id(i), text);
    else {
      check(people.has(i));
      people.get(i)[fields.get(field)] = text;
    }
  }
  for (const [e] of rows('Events')) {
    check(!events.has(id(e)) && events.size < 500000);
    events.set(e, null);
  }
  for (const [e,role,p] of rows('EventDetails')) {
    if (![1,2,3,5,6].includes(role)) continue;
    check(people.has(p) && events.has(e), 'Нет записи об участнике семейного события.');
    const group = events.get(e) ?? [];
    check(!group[role], 'В одном событии повторяются роли участников.');
    group[role] = p;
    events.set(e, group);
  }
  // Для детей сохраняется порядок «отец, мать», для браков — порядок событий.
  for (const [e,group] of events) {
    if (!group) continue;
    const [,child,father,mother,,husband,wife] = group;
    if (child) {
      const person = people.get(child);
      births.set(e, person);
      for (const p of [father,mother]) if (p) {
        check(child !== p && !person.p.includes(p) && person.p.length < 2,
          'Проверьте родительские связи в файле.');
        person.p.push(p);
      }
    }
    if (husband && wife) {
      check(husband !== wife, 'В браке дважды указан один человек.');
      people.get(husband).s.push(wife);
      people.get(wife).s.push(husband);
    }
  }
  for (const [table,e,field,place] of rows('ValuesLinks')) {
    if (table === 7 && field === 28 && births.has(e) && places.has(place))
      births.get(e).l = places.get(place);
  }
  for (const [table,e,year] of rows('ValuesDates')) {
    if (table === 7 && births.has(e) && year) {
      check(Number.isInteger(year) && year > 0 && year <= 2100, 'Проверьте век рождения.');
      births.get(e).c = Math.ceil(year / 100);
    }
  }
  return Array.from(people.values());
}

// Node 24 не открывает SQLite непосредственно из Uint8Array. Временная копия
// создаётся вне сайта с закрытыми правами и удаляется также при ошибке чтения.
async function nativeRead(bytes) {
  const {DatabaseSync} = await import('node:sqlite');
  const fs = await import('node:fs');
  const {join} = await import('node:path');
  const {tmpdir} = await import('node:os');
  const dir = fs.mkdtempSync(join(tmpdir(),'atdb-'));
  const path = join(dir,'source.db');
  let db;
  try {
    fs.writeFileSync(path, bytes, {flag:'wx',mode:0o600});
    db = new DatabaseSync(path, {readOnly:true, allowExtension:false});
    db.enableDefensive?.(true);
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA temp_store=MEMORY');
    function select(sql) {
      const stmt = db.prepare(sql);
      stmt.setReturnArrays(true);
      return stmt.iterate();
    }
    schema(select('SELECT name,type,rootpage,sql FROM main.sqlite_schema'));
    // Только локальные константы из tables. NOT INDEXED исключает индексы из файла.
    return assemble(name => select('SELECT '+tables[name].join(',')+' FROM main.'+name+' NOT INDEXED'));
  } finally {
    try { db?.close(); }
    finally {
      fs.rmSync(path,{force:true});
      fs.rmdirSync(dir);
    }
  }
}

// Браузер: обход только табличных B-деревьев SQLite 3 без SQL-движка,
// зависимостей и сетевых запросов. Поддерживаются страницы переполнения.
function browserRead(bytes, file, size) {
  const usable = size - file.getUint8(20);
  const encoding = [null,'utf-8','utf-16le','utf-16be'][file.getUint32(56)];
  check(usable >= 480 && encoding);
  const decoder = new TextDecoder(encoding, {fatal:true});
  const seen = new Set();
  function page(number) {
    check(number > 0 && number <= bytes.length/size && !seen.has(number));
    seen.add(number);
    return (number-1)*size;
  }
  function variable(view, at, limit) {
    let value = 0;
    for (let k=0; k<9; ++k) {
      check(at < limit);
      const b = view.getUint8(at++);
      value = k === 8 ? value*256+b : value*128+(b&127);
      if (b < 128 || k === 8) {
        check(Number.isSafeInteger(value));
        return [value,at];
      }
    }
  }
  function payload(at, length, end) {
    check(length > 0 && length <= Math.min(bytes.length, 4*1024*1024));
    if (length <= usable-35) {
      check(at+length <= end);
      return new DataView(bytes.buffer,bytes.byteOffset+at,length);
    }
    const min = Math.floor((usable-12)*32/255)-23;
    const ideal = min+(length-min)%(usable-4);
    let used = ideal <= usable-35 ? ideal : min;
    check(at+used+4 <= end);
    const out = new Uint8Array(length);
    out.set(bytes.subarray(at,at+used));
    let next = file.getUint32(at+used);
    while (used < length) {
      const offset = page(next);
      next = file.getUint32(offset);
      const n = Math.min(usable-4,length-used);
      out.set(bytes.subarray(offset+4,offset+4+n),used);
      used += n;
    }
    check(next === 0);
    return new DataView(out.buffer);
  }
  const widths = [0,1,2,3,4,6,8,8,0,0];
  function record(view, rowid, indices) {
    const [header,first] = variable(view,0,view.byteLength);
    check(header >= first && header <= view.byteLength);
    let at = first, offset = header, column = 0;
    const result = Array(indices.length).fill(null);
    while (at < header) {
      const [type,after] = variable(view,at,header);
      at = after;
      check(type !== 10 && type !== 11 && column < 2000);
      const n = type < 10 ? widths[type] : Math.floor((type-12)/2);
      check(offset+n <= view.byteLength);
      const dest = indices.indexOf(column);
      if (dest >= 0) {
        if (type === 0) result[dest] = column === 0 ? rowid : null;
        else if (type <= 6) {
          let v = view.getInt8(offset);
          for (let j=1;j<n;++j) v = v*256 + view.getUint8(offset+j);
          check(Number.isSafeInteger(v));
          result[dest] = v;
        } else if (type === 8 || type === 9) result[dest] = type-8;
        else {
          check(type >= 13 && type%2 === 1);
          result[dest] = decoder.decode(new Uint8Array(view.buffer,view.byteOffset+offset,n));
        }
      }
      offset += n;
      ++column;
    }
    check(offset === view.byteLength);
    return result;
  }
  function* scan(number,indices,depth=0) {
    check(depth < 40);
    const base = page(number), head = base+(number === 1 ? 100 : 0), end = base+usable;
    const kind = file.getUint8(head), count = file.getUint16(head+3);
    check(kind === 5 || kind === 13);
    const cells = head + (kind === 5 ? 12 : 8);
    check(cells+count*2 <= end);
    let lastKey = 0;
    for (let j=0; j<count; ++j) {
      const start = base+file.getUint16(cells+j*2);
      check(start >= cells+count*2 && start < end);
      if (kind === 5) {
        check(start+4 < end);
        yield* scan(file.getUint32(start),indices,depth+1);
      } else {
        const [length,after] = variable(file,start,end);
        const [key,pos] = variable(file,after,end);
        check(key > lastKey);
        lastKey = key;
        yield record(payload(pos,length,end),key,indices);
      }
    }
    if (kind === 5) yield* scan(file.getUint32(head+8),indices,depth+1);
  }
  const defs = schema(scan(1,[1,0,3,4]));
  return assemble(name => {
    const {root,indices} = defs.get(name);
    return scan(root,indices);
  });
}

export async function readAtdb(bytes) {
  try {
    check(bytes instanceof Uint8Array && bytes.length >= 512, wrongFormat);
    check(bytes.length <= 256*1024*1024, 'Выберите файл .atdb размером до 256 МБ.');
    const file = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    check(new TextDecoder().decode(bytes.subarray(0,16)) === 'SQLite format 3\0', wrongFormat);
    const size = file.getUint16(16) === 1 ? 65536 : file.getUint16(16);
    check(size >= 512 && !(size & (size-1)) && bytes.length%size === 0);
    check(file.getUint32(28) <= bytes.length/size);
    if (globalThis.process?.versions?.node) return await nativeRead(bytes);
    return browserRead(bytes,file,size);
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError(damaged);
  }
}
