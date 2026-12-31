// 선생님 수업 화면: 파일 보내기 + 자료 받기(폴더 자동 정리)
import { r, get, set, update, push, onValue, onChildAdded, onChildChanged, serverTimestamp } from './fb.js';
import { serveLinks, sendBlob, recvBlob, toB64, fromB64, fmtSize, isRunnable, FILE_MAX, FALLBACK_MAX, CHUNK, MB } from './p2p.js';
import { kvGet, kvPut, kvDel, kvKeys, openFolder, writeNew } from './folder.js';

export function mountTeacherFiles({ lid, les, el, memberOf, total, setCollect, onChange, isEnded }) {
  /* 한꺼번에 3명까지만 주고받고, 나머지는 차례를 기다림 */
  let running = 0; const waiting = [];
  const slot = async (onWait) => { if (running >= 3) { onWait && onWait(); await new Promise((s) => waiting.push(s)); } else running++; };
  const free = () => { const w = waiting.shift(); if (w) w(); else running--; };

  /* ───────── 자료 받기 ───────── */
  let base = null, on = false, hands = {}, showMissing = false;
  /** 폴더에 저장하고 '받음' 기록을 남김. pump(write) 가 내용을 써 넣음 */
  async function save(uid, meta, pump) {
    const m = memberOf(uid);
    const name = await writeNew(base, [les.className, `${les.date} ${les.period}교시`, `${m.sid} ${m.name}`], meta.name, pump);
    await set(r(`handin/${lid}/${uid}/${meta.id}`), { name, size: meta.size, t: serverTimestamp() });
  }
  function refuse(uid, m) {
    if (!memberOf(uid)) return '이 수업의 학생이 아니에요';
    if (typeof m.id !== 'string' || !/^[\w-]{1,40}$/.test(m.id) || typeof m.name !== 'string' || !Number.isInteger(m.size) || m.size < 1) return '파일 정보가 잘못됐어요';
    if (m.size > FILE_MAX) return `${FILE_MAX / MB}MB보다 큰 파일은 받을 수 없어요`;
    if (isRunnable(m.name)) return '이 종류의 파일은 받을 수 없어요';
    if (!on || !base) return '지금은 자료를 받지 않고 있어요';
    return null;
  }
  function saveFailed(er) {
    if (['NotAllowedError', 'NotFoundError', 'QuotaExceededError'].includes(er.name)) {
      stop(); toast(er.name === 'QuotaExceededError' ? '디스크 공간이 부족해서 자료 받기를 멈췄어요' : '폴더에 저장할 수 없어서 자료 받기를 멈췄어요. [자료 받기]를 다시 눌러 주세요.', 8000);
      return '선생님 컴퓨터에 저장하지 못했어요. 선생님께 말해 주세요';
    }
    return '저장하지 못했어요. 다시 내 주세요';
  }
  const done = (uid, id) => !!(hands[uid] && hands[uid][id]);

  async function onPut(uid, w, m) {
    if (done(uid, m.id)) return w.send({ k: 'ok' });
    let why = refuse(uid, m); if (why) return w.send({ k: 'no', why });
    await slot(() => w.send({ k: 'wait' }));
    try {
      why = refuse(uid, m); if (why) return w.send({ k: 'no', why });
      let cut = null;
      try {
        await save(uid, m, async (write) => { w.send({ k: 'go' }); await recvBlob(w, m.size, async (b) => { await write(b); }).catch((er) => { if (w.closed) cut = er; throw er; }); });
        w.send({ k: 'ok' });
      } catch (er) { if (!cut) { console.warn(er); w.send({ k: 'no', why: saveFailed(er) }); } }
    } finally { free(); }
  }
  /* 직접 연결이 안 되는 학생이 Firebase 를 거쳐 낸 작은 파일 */
  const slowBusy = new Set();
  async function onSlow(s) {
    const uid = s.key, m = s.val(); if (!m || m.err || slowBusy.has(uid + m.id)) return;
    slowBusy.add(uid + m.id);
    await slot();
    try {
      const why = refuse(uid, m) || (m.size > FALLBACK_MAX || !(m.n >= 1 && m.n <= 9) ? '파일 정보가 잘못됐어요' : null);
      if (why && !done(uid, m.id)) { await set(r(`handmeta/${lid}/${uid}/err`), why); return; }
      if (!done(uid, m.id)) {
        const v = (await get(r(`handdata/${lid}/${uid}`))).val() || {};
        const parts = Array.from({ length: m.n }, (_, i) => fromB64(v['c' + i]));
        if (parts.reduce((a, b) => a + b.length, 0) !== m.size) { await set(r(`handmeta/${lid}/${uid}/err`), '파일이 다 오지 않았어요. 다시 내 주세요'); return; }
        await save(uid, m, async (write) => { for (const p of parts) await write(p); });
      }
      await update(r(''), { [`handmeta/${lid}/${uid}`]: null, [`handdata/${lid}/${uid}`]: null });
    } catch (er) { console.warn(er); set(r(`handmeta/${lid}/${uid}/err`), saveFailed(er)).catch(() => {}); }
    finally { slowBusy.delete(uid + m.id); free(); }
  }
  onChildAdded(r('handmeta/' + lid), onSlow); onChildChanged(r('handmeta/' + lid), onSlow);

  async function start(pickNew) {
    if (isEnded()) return;
    const h = await openFolder(pickNew, base); if (!h) return;
    base = h; on = true; await setCollect(true); render();
    toast(`자료 받기를 켰어요. '${h.name}' 폴더에 저장돼요.`, 4000);
  }
  function stop() { on = false; setCollect(false); render(); }
  el.collectBtn.onclick = () => (on ? stop() : start(false));

  const countOf = (sid) => Object.entries(hands).reduce((n, [uid, v]) => n + (memberOf(uid) && memberOf(uid).sid === sid ? Object.keys(v).length : 0), 0);
  onValue(r('handin/' + lid), (s) => { hands = s.val() || {}; render(); onChange(); });
  function render() {
    el.collectBtn.classList.toggle('on', on);
    el.collectBtn.innerHTML = ic('download') + (on ? '자료 받기 끝내기' : '자료 받기');
    const any = Object.keys(hands).length;
    el.handBox.hidden = !on && !any; if (el.handBox.hidden) return;
    const list = total(), missing = list.filter((s) => !countOf(s.sid));
    el.handBox.innerHTML = `<div class="sf-h">${on ? '자료 받는 중' : '받은 자료'}</div>
      <div class="sf"><span class="sf-n">냄 <b>${list.length - missing.length}</b>/${list.length}</span>
        ${missing.length ? `<button class="small" data-miss>${showMissing ? '닫기' : `안 낸 ${missing.length}명`}</button>` : ''}</div>
      ${showMissing && missing.length ? `<div class="small" style="line-height:1.7">${missing.map((s) => esc(s.name)).join(', ')}</div>` : ''}
      ${on ? `<div class="sf"><span class="sf-n muted" title="${esc(base.name)}">저장 폴더: ${esc(base.name)}</span><button class="small" data-dir>바꾸기</button></div>` : ''}`;
  }
  el.handBox.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if ('miss' in b.dataset) { showMissing = !showMissing; render(); } else start(true); };

  /* ───────── 파일 보내기 ───────── */
  let sent = {}, gets = {}; const upBusy = new Set();
  const fkey = (fid) => `file:${lid}:${fid}`;
  (async () => { for (const k of await kvKeys()) if (String(k).startsWith('file:') && !String(k).startsWith(`file:${lid}:`)) await kvDel(k); })().catch(() => {});
  async function sendFiles(list) {
    if (isEnded()) return;
    for (const f of list) {
      if (f.size > FILE_MAX) { toast(`${f.name}: ${FILE_MAX / MB}MB보다 큰 파일은 보낼 수 없어요`, 5000); continue; }
      if (!f.size) { toast(`${f.name}: 빈 파일이에요`, 5000); continue; }
      try {
        const fid = push(r('files/' + lid)).key;
        await kvPut(fkey(fid), f);
        await set(r(`files/${lid}/${fid}`), { name: f.name, size: f.size, type: f.type || '', t: serverTimestamp() });
        toast(`보냈어요: ${f.name}`);
      } catch (er) { toast('보내지 못했어요: ' + er.message, 5000); }
    }
  }
  el.sendBtn.onclick = () => el.sendIn.click();
  el.sendIn.onchange = () => { const l = [...el.sendIn.files]; el.sendIn.value = ''; if (l.length) sendFiles(l); };
  const LOST = '선생님이 파일을 다시 보내야 해요';
  async function onGet(uid, w, m) {
    if (!memberOf(uid)) return w.send({ k: 'no', why: '이 수업의 학생이 아니에요' });
    const f = sent[m.fid] && await kvGet(fkey(m.fid)).catch(() => null);
    if (!f) return w.send({ k: 'no', why: LOST });
    await slot(() => w.send({ k: 'wait' }));
    try { w.send({ k: 'file', size: f.size }); await sendBlob(w, f); await w.next(30000); }
    finally { free(); }
  }
  /* 직접 연결이 안 되는 학생이 있을 때만, 작은 파일을 Firebase 에 한 번 올림 */
  async function upload(fid) {
    const f = sent[fid]; if (!f || f.n || f.size > FALLBACK_MAX || upBusy.has(fid)) return;
    upBusy.add(fid);
    try {
      const b = await kvGet(fkey(fid)); if (!b) return;
      const u8 = new Uint8Array(await b.arrayBuffer()), n = Math.ceil(u8.length / CHUNK);
      for (let i = 0; i < n; i++) await set(r(`filedata/${lid}/${fid}/c${i}`), toB64(u8.subarray(i * CHUNK, (i + 1) * CHUNK)));
      if (sent[fid]) await set(r(`files/${lid}/${fid}/n`), n);
    } catch (er) { console.warn(er); } finally { upBusy.delete(fid); }
  }
  let wants = {};
  const checkWants = () => Object.keys(wants).forEach(upload);
  onValue(r('filewant/' + lid), (s) => { wants = s.val() || {}; checkWants(); });
  onValue(r('files/' + lid), (s) => { sent = s.val() || {}; renderSent(); checkWants(); });
  onValue(r('fileget/' + lid), (s) => { gets = s.val() || {}; renderSent(); });
  function renderSent() {
    const ids = Object.keys(sent).sort((a, b) => (sent[a].t || 0) - (sent[b].t || 0));
    el.sentBox.hidden = !ids.length;
    const n = total().length;
    el.sentBox.innerHTML = '<div class="sf-h">보낸 파일</div>' + ids.map((id) => {
      const f = sent[id], c = new Set(Object.keys(gets[id] || {}).map((u) => (memberOf(u) ? memberOf(u).sid : u))).size;
      return `<div class="sf"><span class="sf-n" title="${esc(f.name)}">${esc(f.name)}</span><span class="sf-m">${fmtSize(f.size)} · 받음 ${c}${n ? '/' + n : ''}</span><button class="sf-x" data-fid="${id}" title="학생 화면에서 지우기">${ic('x')}</button></div>`;
    }).join('');
  }
  el.sentBox.onclick = (e) => {
    const b = e.target.closest('.sf-x'); if (!b) return; const fid = b.dataset.fid;
    update(r(''), { [`files/${lid}/${fid}`]: null, [`filedata/${lid}/${fid}`]: null, [`fileget/${lid}/${fid}`]: null, [`filewant/${lid}/${fid}`]: null }).catch((er) => toast(er.message));
    kvDel(fkey(fid)).catch(() => {});
  };

  serveLinks(lid, async (uid, w) => {
    try {
      for (;;) {
        const m = await w.next();
        if (m.k === 'put') await onPut(uid, w, m); else if (m.k === 'get') await onGet(uid, w, m);
      }
    } catch (_) { w.close(); }
  });
  render();
  return { countOf, refresh: () => { render(); renderSent(); }, active: () => running };
}
