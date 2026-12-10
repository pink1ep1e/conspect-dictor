import { DatabaseSync } from 'node:sqlite';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { mkdirSync } from 'node:fs';
import course from '../../course.json';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const segmenter = new Intl.Segmenter('ru',{granularity:'sentence'});
const totals = course.chapters.map(({title, parts}) =>
  [title.replace(/^[IVX]+\. /, ''), ...parts.flatMap(({title, paragraphs}) =>
    [title, ...paragraphs.flatMap(p => [...segmenter.segment(p)].map(s=>s.segment))])]
    .reduce((n, text) => n + (text.trim().match(/\S+/gu)?.length ?? 0), 0)
);
const defaults = {pace:18,density:118,rate:1,size:6,voice:'',punct:true,measured:true,sentenceFirst:true,calibrated:false};
const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
const headers = {'Cache-Control':'no-store'};
let db;
function database() {
  if (db) return db;
  const file = process.env.CONSPECT_PROGRESS_DB || join(homedir(), '.local', 'share', 'conspect-dictor', 'progress.sqlite3');
  mkdirSync(dirname(file), {recursive:true, mode:0o700});
  db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout=2000; CREATE TABLE IF NOT EXISTS progress (revision TEXT PRIMARY KEY, version INTEGER NOT NULL, state TEXT NOT NULL)');
  return db;
}
function current() {
  const row = database().prepare('SELECT version,state FROM progress WHERE revision=?').get(course.revision);
  return row ? {version:row.version, checkpoint:JSON.parse(row.state)} : {version:0, checkpoint:null};
}
function normalized(value) {
  if (!value || value.revision !== course.revision || !integer(value.selected,0,totals.length-1)
      || !Array.isArray(value.chapters) || value.chapters.length !== totals.length || !value.settings) return null;
  const settings = {};
  for (const [k,v] of Object.entries(defaults)) {
    const next = value.settings[k];
    if (typeof next !== typeof v) return null;
    settings[k] = next;
  }
  if (!integer(settings.pace,4,90) || !integer(settings.density,20,350) || !integer(settings.size,1,6)
      || ![0.8,0.9,1,1.1].includes(settings.rate) || settings.voice.length > 200) return null;
  const chapters = [];
  for (const [i,c] of value.chapters.entries()) {
    if (!c || !integer(c.cursor,0,totals[i]) || !integer(c.seconds,0,31536000) || !Array.isArray(c.done)) return null;
    let last = -1;
    const done = [];
    for (const pair of c.done) {
      if (!Array.isArray(pair) || pair.length !== 2 || !integer(pair[0],last+1,totals[i]-1)
          || !integer(pair[1],pair[0]+1,totals[i])) return null;
      done.push(pair);
      last = pair[1];
    }
    chapters.push({cursor:c.cursor, seconds:c.seconds, done});
  }
  return {revision:course.revision,selected:value.selected,settings,chapters};
}

export function GET() { return Response.json(current(),{headers}); }

export async function PUT(request) {
  const origin = process.env.CONSPECT_PROGRESS_ORIGIN || 'https://tasks.pncode.ru';
  if (request.headers.get('origin') !== origin) return new Response(null,{status:403,headers});
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) return new Response(null,{status:415,headers});
  const reader = request.body?.getReader();
  if (!reader) return new Response(null,{status:400,headers});
  const chunks = [];
  let size = 0, body;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size>60000) {
        void reader.cancel().catch(()=>{});
        return new Response(null,{status:413,headers});
      }
      chunks.push(Buffer.from(value));
    }
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch { return new Response(null,{status:400,headers}); }
  finally { reader.releaseLock(); }
  const value = normalized(body?.checkpoint);
  if (!value || !integer(body?.version,0,Number.MAX_SAFE_INTEGER-1)) return new Response(null,{status:400,headers});
  const d = database();
  if (body.version === 0) {
    const changed = d.prepare('INSERT OR IGNORE INTO progress VALUES (?,1,?)').run(course.revision,JSON.stringify(value));
    if (changed.changes === 1) return Response.json({version:1,checkpoint:value},{headers});
  } else {
    const changed = d.prepare('UPDATE progress SET version=version+1,state=? WHERE revision=? AND version=?')
      .run(JSON.stringify(value),course.revision,body.version);
    if (changed.changes === 1) return Response.json({version:body.version+1,checkpoint:value},{headers});
  }
  return Response.json(current(),{status:409,headers});
}
