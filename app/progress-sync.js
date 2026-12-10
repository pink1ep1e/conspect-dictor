export function createProgressSync({ snapshot, restore, message, signal }) {
  const endpoint = '/api/progress';
  let version = null, last = '', sending = false, timer, failures = 0, lastSaved = 0;
  let latest = JSON.stringify(snapshot());
  const initial = latest;
  function retry(delay) {
    clearTimeout(timer);
    timer = setTimeout(()=> { if(version===null) void pull(true); else void flush(); },delay);
  }
  async function flush() {
    if (signal.aborted || version===null || sending || latest===last) return;
    sending = true;
    const sent = latest;
    try {
      const response = await fetch(endpoint,{method:'PUT',cache:'no-store',keepalive:true,
        headers:{'Content-Type':'application/json'},body:JSON.stringify({version,checkpoint:JSON.parse(sent)})});
      if (!response.ok && response.status!==409) throw new Error('save');
      const doc = await response.json();
      version = doc.version;
      failures = 0;
      if (response.status===409) {
        last = JSON.stringify(doc.checkpoint);
        restore(doc.checkpoint, true);
        latest = JSON.stringify(snapshot());
        message('Позиция обновилась с другого устройства.');
      } else {
        last = sent;
        lastSaved = Date.now();
        message('Сохранено на сервере.');
      }
    } catch {
      failures++;
      message('Сервер пока недоступен. Изменения сохранены в этом браузере.');
    } finally {
      sending = false;
      if (latest!==last) retry(failures ? Math.min(30000,1000*2**Math.min(failures,5)) : 300);
    }
  }
  async function pull(first = false) {
    if (signal.aborted || sending || (!first && latest!==last)) return;
    try {
      const response = await fetch(endpoint,{signal,cache:'no-store'});
      if (!response.ok) throw new Error('read');
      const doc = await response.json();
      if (signal.aborted || sending || (!first && latest!==last) || (version!==null && doc.version<=version)) return;
      version = doc.version;
      failures = 0;
      if (doc.checkpoint) {
        last = JSON.stringify(doc.checkpoint);
        restore(doc.checkpoint, !first || latest!==initial);
        latest = JSON.stringify(snapshot());
        message('Прогресс загружен с сервера.');
      } else {
        const point = JSON.parse(latest);
        const fresh = point.selected === 0 && point.chapters.every(item => !item.cursor && !item.seconds && !item.done.length)
          && JSON.stringify(point.settings) === JSON.stringify({pace:18,density:118,rate:1,size:6,voice:'',punct:true,measured:true,sentenceFirst:true,calibrated:false});
        last = fresh ? latest : '';
        message('Позиция будет сохранена на сервере.');
      }
      if (latest!==last) retry(150);
    } catch {
      if (signal.aborted) return;
      message('Сервер пока недоступен. Используется сохранение браузера.');
      if (version===null) retry(4000);
    }
  }
  return {
    load:()=>pull(true),
    resume:()=>pull(false),
    update(immediate=false) {
      if (signal.aborted) return;
      const next = JSON.stringify(snapshot());
      if(next===latest && !immediate) return;
      latest = next;
      if (immediate) void flush();
      else if(version!==null && latest!==last) retry(Math.max(0, 250-Date.now()+lastSaved));
    },
    close() { clearTimeout(timer); }
  };
}
