import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync, readFileSync, rmSync, rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readAtdb,readPictures} from '../docs/atdb.mjs';

// Симулируем только отсутствие Node при выборе реализации. До следующего
// await среда уже восстановлена. Тесты не используют данные семейного архива.
function browser(bytes,fn=readAtdb) {
  const proc = globalThis.process;
  try {
    globalThis.process = undefined;
    return fn(bytes);
  } finally {
    globalThis.process = proc;
  }
}

function fixture(extra = '') {
  const dir = mkdtempSync(join(tmpdir(),'sample-atdb-'));
  const file = join(dir,'test.db');
  try {
    const db = new DatabaseSync(file);
    try {
      db.exec('PRAGMA page_size=512');
      db.exec([
        'CREATE TABLE Persons (id INTEGER PRIMARY KEY, sex INTEGER)',
        'CREATE TABLE ValuesStr (id INTEGER PRIMARY KEY, rec_table INTEGER, rec_id INTEGER, f_id INTEGER, vstr TEXT)',
        'CREATE TABLE Events (id INTEGER PRIMARY KEY)',
        'CREATE TABLE EventDetails (id INTEGER PRIMARY KEY, p_id INTEGER, er_id INTEGER, e_id INTEGER)',
        'CREATE TABLE ValuesLinks (id INTEGER PRIMARY KEY, rec_id INTEGER, rec_table INTEGER, f_id INTEGER, vlink_id INTEGER)',
        'CREATE TABLE ValuesDates (id INTEGER PRIMARY KEY, rec_table INTEGER, rec_id INTEGER, y INTEGER)',
        'INSERT INTO Persons VALUES (1,1),(2,2),(3,2),(4,1)',
        'INSERT INTO Events VALUES (1),(2),(3),(4)',
        'INSERT INTO EventDetails VALUES (1,1,5,1),(2,2,6,1),(3,2,3,2),(4,1,2,2),(5,3,1,2),(6,4,1,3),(7,3,4,4)',
        "INSERT INTO ValuesStr VALUES (1,13,1,66,' Отец '),(2,13,2,65,'Иванова'),(3,13,3,73,' '),(4,14,8,93,'Село')",
        'INSERT INTO ValuesStr VALUES (5,4,91,9,hex(zeroblob(2048)))',
        "INSERT INTO ValuesStr VALUES (6,13,3,66,'Дочь')",
        'INSERT INTO ValuesLinks VALUES (1,2,7,28,8)',
        'INSERT INTO ValuesDates VALUES (1,7,2,20*100),(2,7,3,20*100+1),(3,7,4,20*100+2)',
        extra
      ].join(';\n'));
    } finally {
      db.close();
    }
    const data = readFileSync(file);
    const offset = new Uint8Array(data.length+7);
    offset.set(data,7);
    return offset.subarray(7);
  } finally {
    rmSync(file,{force:true});
    rmdirSync(dir);
  }
}

for (const [mode,read,images] of [['Node',readAtdb,readPictures],['Браузер',browser,b=>browser(b,readPictures)]]) {
  test(mode+' • читает простую базу без документов и без полей месяца и дня', async () => {
    const data = fixture();
    const before = data.slice();
    assert.deepEqual(await read(data), [
      {i:1,g:1,n:'Отец',p:[],s:[2],extra:{'Рождение детей':['Дочь · 2000 · Село']}},
      {i:2,g:2,m:'Иванова',p:[],s:[1],extra:{'Рождение детей':['Дочь · 2000 · Село']}},
      {i:3,g:2,n:'Дочь',l:'Село',c:20,b:'2000',death:'2002',p:[1,2],s:[]},
      {i:4,g:1,c:21,b:'2001',p:[],s:[]}
    ]);
    assert.deepEqual(await images(data),[]);
    assert.deepEqual(data,before);
  });
  test(mode+' • учитывает точность дат, связи, источники и изображения без путей', async () => {
    const data = fixture([
      'ALTER TABLE ValuesDates ADD COLUMN d INTEGER',
      'ALTER TABLE ValuesDates ADD COLUMN m INTEGER',
      'ALTER TABLE ValuesDates ADD COLUMN type INTEGER',
      'ALTER TABLE ValuesDates ADD COLUMN calendar INTEGER',
      'ALTER TABLE ValuesDates ADD COLUMN y2 INTEGER',
      'UPDATE ValuesDates SET d=7,m=3,calendar=1 WHERE id=1',
      'UPDATE ValuesDates SET type=7 WHERE id=2',
      'UPDATE ValuesDates SET type=10,y2=y+1 WHERE id=3',
      'INSERT INTO Events VALUES (5),(6)',
      'INSERT INTO EventDetails VALUES (8,3,30,5),(9,4,31,5),(10,4,9,6),(11,1,10,6),(12,4,27,1)',
      "INSERT INTO ValuesStr VALUES (7,13,3,89,'Заметка'),(8,13,4,66,'Иван'),(9,7,4,38,'по болезни'),(10,16,1,110,'Метрическая книга'),(11,15,1,105,'л. 4'),(12,4,1,9,'C:\\private\\секрет.jpg')",
      'INSERT INTO ValuesLinks VALUES (2,4,7,28,8),(3,3,13,63,8)',
      'CREATE TABLE SourceDetails(id INTEGER PRIMARY KEY,s_id INTEGER,rec_table INTEGER,rec_id INTEGER)',
      'CREATE TABLE Documents(id INTEGER PRIMARY KEY,path TEXT,preview BLOB)',
      'CREATE TABLE DocumentDetails(id INTEGER PRIMARY KEY,d_id INTEGER,rec_table INTEGER,rec_id INTEGER)',
      'INSERT INTO SourceDetails VALUES (1,1,7,2)',
      'INSERT INTO DocumentDetails VALUES (1,1,16,1),(2,2,13,1),(3,2,7,5)',
      "INSERT INTO Documents VALUES (1,'/private/файл',CAST(X'FFD8FF'||zeroblob(2700)||X'FFD9' AS BLOB)),(2,'локальное имя',X'89504E470D0A1A0A'),(3,'без снимка',NULL)"
    ].join(';'));
    const people = await read(data), child = people[2];
    assert.equal(child.b,'07.03.2000');
    assert.equal(child.death,'2002–2003');
    assert.equal(child.deathPlace,'Село');
    assert.equal(child.bio,'Заметка');
    assert.deepEqual(child.extra['Место жительства'],['Село']);
    assert.deepEqual(child.extra['Крещение'],['Крёстный отец — Иван']);
    assert.deepEqual(child.extra['Причина смерти'],['по болезни']);
    assert.deepEqual(child.extra['Даты по старому стилю'],['Рождение · 07.03.2000']);
    assert.match(child.extra['Источники'][0],/Метрическая книга, л\. 4/);
    assert.equal(people[3].b,'около 2001');
    assert.deepEqual(people[3].p,[]);
    assert.deepEqual(people[3].extra['Усыновление'],['Приёмный отец — Отец']);
    assert.deepEqual(people[3].extra['Крестники'],['Дочь']);
    assert.ok(people[3].extra['Поручительство при браке'].length);
    const pictures = await images(data);
    assert.equal(pictures.length,2);
    assert.equal(pictures[0].bytes.length,2705);
    assert.equal(pictures[0].label,'Метрическая книга');
    assert.ok(pictures.every(p=>p.bytes instanceof Uint8Array));
    assert.deepEqual(pictures[0].people,[1,2,3]);
    assert.deepEqual(pictures[1].people,[1,3,4]);
    assert.doesNotMatch(JSON.stringify({people,pictures}),/private|секрет|локальное имя/);
  });
  test(mode+' • отказывает при подмене таблицы представлением и дублировании роли', async () => {
    await assert.rejects(read(fixture('DROP TABLE Persons; CREATE VIEW Persons AS SELECT 1 AS id,1 AS sex')),/Древо Жизни/);
    await assert.rejects(read(fixture('INSERT INTO EventDetails VALUES (8,2,3,2)')),/роли/);
  });
  test(mode+' • отказывает для неподходящего, обрезанного или повреждённого файла', async () => {
    await assert.rejects(read(null),/\.atdb/);
    await assert.rejects(read(new Uint8Array(512)),/\.atdb/);
    const bytes = fixture();
    await assert.rejects(read(bytes.subarray(0,-512)),/повреждён/);
    bytes[100] = 0xff;
    await assert.rejects(read(bytes),/повреждён/);
  });
}
