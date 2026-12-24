import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync, readFileSync, rmSync, rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readAtdb} from '../docs/atdb.mjs';

// Симулируем только отсутствие Node при выборе реализации. До следующего
// await среда уже восстановлена. Тесты не используют данные семейного архива.
function browser(bytes) {
  const proc = globalThis.process;
  try {
    globalThis.process = undefined;
    return readAtdb(bytes);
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
        'INSERT INTO ValuesStr VALUES (5,13,1,89,hex(zeroblob(2048)))',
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

for (const [mode,read] of [['Node',readAtdb],['Браузер',browser]]) {
  test(mode+' • извлекает имена, родство, место и только век рождения', async () => {
    const data = fixture();
    const before = data.slice();
    assert.deepEqual(await read(data), [
      {i:1,g:1,n:'Отец',p:[],s:[2]},
      {i:2,g:2,m:'Иванова',p:[],s:[1]},
      {i:3,g:2,l:'Село',c:20,p:[1,2],s:[]},
      {i:4,g:1,c:21,p:[],s:[]}
    ]);
    assert.deepEqual(data,before);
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
