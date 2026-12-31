// 내 컴퓨터 폴더에 저장하기 (선생님 화면 전용. 크롬·엣지)
/* 고른 폴더와 보낼 파일을 이 브라우저에 기억 (새로고침해도 이어지게) */
const idb = new Promise((res, rej) => { const q = indexedDB.open('class-files', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
const kv = async (mode, fn) => { const s = (await idb).transaction('kv', mode).objectStore('kv'); return new Promise((res, rej) => { const q = fn(s); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); };
export const kvGet = (k) => kv('readonly', (s) => s.get(k)), kvPut = (k, v) => kv('readwrite', (s) => s.put(v, k)), kvDel = (k) => kv('readwrite', (s) => s.delete(k)), kvKeys = () => kv('readonly', (s) => s.getAllKeys());

/** 윈도우에서 쓸 수 있는 파일·폴더 이름으로 */
export function safeName(s, max = 100) {
  let n = String(s || '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '_').replace(/^[\s.]+|[\s.]+$/g, '');
  if (n.length > max) { const m = n.match(/\.[^.]{1,10}$/), ext = m ? m[0] : ''; n = n.slice(0, max - ext.length).trimEnd() + ext; }
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) n = '_' + n;
  return n || '이름없음';
}

/** 저장할 폴더. 전에 고른 폴더가 있으면 그대로 씀. 취소하면 null */
export async function openFolder(pickNew, current = null) {
  if (!window.showDirectoryPicker) { alert('이 브라우저에서는 폴더에 저장할 수 없습니다. 크롬이나 엣지를 사용하세요.'); return null; }
  try {
    let h = pickNew ? null : current || await kvGet('dir').catch(() => null);
    if (h && await h.requestPermission({ mode: 'readwrite' }) !== 'granted') return null;
    if (h) { try { for await (const _ of h.keys()) break; } catch (_) { h = null; toast('이전에 선택한 폴더가 없습니다. 다시 선택하세요.', 5000); } }
    if (!h) { h = await window.showDirectoryPicker({ id: 'handin', mode: 'readwrite', startIn: 'documents' }); await kvPut('dir', h).catch(() => {}); }
    return h;
  } catch (er) {
    if (er.name === 'AbortError') return null;
    if (er.name === 'SecurityError') { toast('버튼을 한 번 더 눌러 폴더를 선택하세요.', 5000); return null; }
    alert('폴더를 열지 못했습니다: ' + er.message); return null;
  }
}

let lock = Promise.resolve();
const oneByOne = (fn) => { const p = lock.then(fn, fn); lock = p.catch(() => {}); return p; };
/** base/dirs…/name 에 새 파일을 씀. 이름이 같으면 덮어쓰지 않고 (2), (3)을 붙임. 쓰다가 실패하면 지움. 반환: 저장된 이름 */
export async function writeNew(base, dirs, name, pump) {
  let d = base;
  for (const p of dirs) d = await d.getDirectoryHandle(safeName(p), { create: true });
  const nm = safeName(name), dot = nm.lastIndexOf('.'), a = dot > 0 ? nm.slice(0, dot) : nm, b = dot > 0 ? nm.slice(dot) : '';
  const f = await oneByOne(async () => {
    for (let i = 1; ; i++) {
      const t = i === 1 ? nm : `${a} (${i})${b}`;
      try { await d.getFileHandle(t); } catch (er) {
        if (er.name === 'TypeMismatchError') continue;
        if (er.name !== 'NotFoundError') throw er;
        return { t, h: await d.getFileHandle(t, { create: true }) };
      }
    }
  });
  let w = null;
  try { w = await f.h.createWritable(); await pump((x) => w.write(x)); await w.close(); }
  catch (er) { try { if (w) await w.abort(); } catch (_) { /* */ } try { await d.removeEntry(f.t); } catch (_) { /* */ } throw er; }
  return f.t;
}
