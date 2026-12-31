// 학생 화면: 선생님이 보낸 파일 받기 + 선생님께 파일 내기
import { r, get, set, update, remove, onValue, push } from './fb.js';
import { openLink, sendBlob, recvBlob, toB64, fromB64, fmtSize, isRunnable, FILE_MAX, FALLBACK_MAX, CHUNK, MB } from './p2p.js';

const until = (path, test, ms) => new Promise((res, rej) => {
  let off = null; const t = setTimeout(() => { off && off(); rej(new Error('시간이 초과되었습니다. 다시 시도하세요.')); }, ms);
  off = onValue(r(path), (s) => { let v; try { v = test(s.val()); } catch (er) { clearTimeout(t); setTimeout(() => off && off()); rej(er); return; } if (v) { clearTimeout(t); setTimeout(() => off && off()); res(v); } }, (er) => { clearTimeout(t); rej(er); });
});

export function mountStudentFiles({ lid, uid, dock, panel, btn, input }) {
  let files = {}, mine = {}, collect = false, first = true, sentAt = 0, resumed = true, pickUntil = 0;
  const jobs = [];                     // 내는 중인 파일 {id, file, st, msg}
  const busy = {};                     // 받는 중인 파일 fid → 표시 글
  const hid = new Set(), got = new Set(JSON.parse(sessionStorage.getItem('gotFiles:' + lid) || '[]'));

  /* 한 번에 하나씩 차례대로 */
  let chain = Promise.resolve();
  const inOrder = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };

  /* 화면 아래에는 지금 할 일 하나씩만, 전체 목록은 오른쪽 위 파일 버튼 */
  const pill = (cls, body, x) => `<div class="dk ${cls}">${body}${x ? `<button class="x" data-hide="${x}" aria-label="숨기기">${ic('x')}</button>` : ''}</div>`;
  const nm = (t) => `<span class="n">${esc(t)}</span>`;
  const byTime = (o) => Object.keys(o).sort((a, b) => (o[a].t || 0) - (o[b].t || 0));
  function render() {
    const ids = byTime(files), sent = byTime(mine), left = ids.filter((id) => !got.has(id) && !hid.has(id) && !busy[id]);
    const h = [];
    for (const id of Object.keys(busy)) if (files[id]) h.push(pill('', `<span>${nm(files[id].name)}${esc(busy[id])}</span>`));
    for (const j of jobs) h.push(j.st === 'bad' ? pill('bad', `<button data-open>${nm('제출 실패: ' + j.file.name)}</button>`) : pill('', `<span>${nm(j.file.name)}${esc(j.msg)}</span>`));
    if (collect && !sentAt && !jobs.length && !(resumed && sent.length)) h.push(pill('go', `<button data-put>${ic('upload')}파일 제출</button>`, hid.has('put') ? '' : 'put'));
    if (left.length === 1) h.push(pill('go', `<button data-fid="${left[0]}">${ic('download')}${nm(files[left[0]].name)}다운로드</button>`, left[0]));
    else if (left.length) h.push(pill('go', `<button data-open>${ic('download')}파일 ${left.length}개</button>`, 'all'));
    dock.innerHTML = (hid.has('put') ? h.filter((x) => !x.includes('data-put')) : h).join('');
    btn.hidden = !(ids.length || sent.length || jobs.length || collect);
    if (btn.hidden) panel.hidden = true;
    if (panel.hidden) return;
    let p = `<div class="ph">파일<button data-close aria-label="닫기">${ic('x')}</button></div>`;
    if (ids.length) p += '<h2>받은 파일</h2>' + ids.map((id) => `<div class="fr"><span class="n">${esc(files[id].name)}<small>${busy[id] || fmtSize(files[id].size)}</small></span><button data-fid="${id}" ${busy[id] ? 'disabled' : ''}>${got.has(id) ? '다시 받기' : '다운로드'}</button></div>`).join('');
    if (collect || sent.length || jobs.length) p += '<h2>제출한 파일</h2>'
      + sent.map((id) => `<div class="fr"><span class="n">${esc(mine[id].name)}<small>제출 완료</small></span></div>`).join('')
      + jobs.map((j) => `<div class="fr"><span class="n">${esc(j.file.name)}<small class="${j.st}">${esc(j.msg)}</small></span>${j.st === 'bad' ? `<button data-again="${j.id}">재시도</button><button data-drop="${j.id}">삭제</button>` : ''}</div>`).join('')
      + (collect ? '<button class="btn" data-put>파일 제출</button>' : '');
    panel.innerHTML = p;
  }
  onValue(r('files/' + lid), (s) => { files = s.val() || {}; render(); });
  onValue(r(`handin/${lid}/${uid}`), (s) => { mine = s.val() || {}; render(); });
  onValue(r(`live/${lid}/collect`), (s) => {
    const on = !!s.val();
    if (on && !collect) { sentAt = 0; hid.delete('put'); }   // 다시 받기 시작하면 버튼을 다시 보여 줌
    if (!on) resumed = false;   // 이미 제출하고 다시 들어온 학생에게는 아래 버튼을 또 띄우지 않음
    collect = on; render();
  });

  /* ── 내기 ── */
  function add(list) {
    for (const file of list) {
      if (isRunnable(file.name)) { toast(`${file.name}: 제출할 수 없는 형식입니다. zip으로 압축해 제출하세요.`, 5000); continue; }
      if (file.size > FILE_MAX) { toast(`${file.name}: ${FILE_MAX / MB}MB 이하의 파일만 제출할 수 있습니다.`, 5000); continue; }
      if (!file.size) { toast(`${file.name}: 빈 파일입니다.`, 5000); continue; }
      start({ id: push(r(`handin/${lid}/${uid}`)).key, file });
    }
  }
  function start(j) {
    j.st = 'on'; j.msg = '대기 중'; if (!jobs.includes(j)) jobs.push(j); render();
    inOrder(async () => {
      const say = (m) => { if (j.msg !== m) { j.msg = m; render(); } };
      try { await put(j, say); jobs.splice(jobs.indexOf(j), 1); sentAt = Date.now(); toast('제출되었습니다.'); }
      catch (er) { j.st = 'bad'; j.msg = er.message; }
      render();
    });
  }
  async function put(j, say) {
    let refused = null;
    try {
      say('연결 중');
      const w = await openLink(lid, uid);
      try {
        w.send({ k: 'put', id: j.id, name: j.file.name, size: j.file.size });
        let m;
        while ((m = await w.next(600000)).k === 'wait') say('대기 중');
        if (m.k === 'go') { await sendBlob(w, j.file, (p) => say(`${Math.floor(p * 100)}%`)); m = await w.next(60000); }
        if (m.k === 'ok') return;
        refused = new Error(m.why || '전송하지 못했습니다'); throw refused;
      } finally { w.close(); }
    } catch (er) {
      if (refused) throw refused;
      // 이미 저장됐는데 마지막 대답만 못 받은 경우
      if ((await get(r(`handin/${lid}/${uid}/${j.id}`)).catch(() => null))?.exists()) return;
      if (j.file.size > FALLBACK_MAX) throw new Error(`${er.message} · 와이파이 연결을 확인하세요.`);
    }
    await putSlow(j, say);
  }
  /* 직접 연결이 안 되는 학생: 작은 파일만 Firebase 를 거쳐서 */
  async function putSlow(j, say) {
    const u8 = new Uint8Array(await j.file.arrayBuffer()), n = Math.ceil(u8.length / CHUNK);
    try {
      await remove(r(`handmeta/${lid}/${uid}`)); await remove(r(`handdata/${lid}/${uid}`));
      for (let i = 0; i < n; i++) { say(`${Math.floor((i / n) * 100)}%`); await set(r(`handdata/${lid}/${uid}/c${i}`), toB64(u8.subarray(i * CHUNK, (i + 1) * CHUNK))); }
      await set(r(`handmeta/${lid}/${uid}`), { id: j.id, name: j.file.name.slice(-200), size: u8.length, n });
    } catch (er) { throw new Error(/permission/i.test(er.message + er.code) ? '제출이 마감되었습니다' : er.message); }
    say('저장 확인 중');
    await Promise.race([
      until(`handin/${lid}/${uid}/${j.id}`, (v) => v, 90000),
      until(`handmeta/${lid}/${uid}/err`, (v) => { if (v) throw new Error(v); }, 90000),
    ]);
  }

  /* ── 받기 ── */
  async function fetchFile(fid, say) {
    const f = files[fid], parts = [];
    try {
      say('연결 중');
      const w = await openLink(lid, uid);
      try {
        w.send({ k: 'get', fid });
        let m;
        while ((m = await w.next(600000)).k === 'wait') say('대기 중');
        if (m.k !== 'file') throw new Error(m.why || '파일을 받지 못했습니다');
        await recvBlob(w, m.size, (b) => parts.push(b), (p) => say(`${Math.floor(p * 100)}%`));
        w.send({ k: 'ok' }); await new Promise((s) => setTimeout(s, 200));
        return parts;
      } finally { w.close(); }
    } catch (er) { if (f.size > FALLBACK_MAX) throw new Error(`${er.message} · 와이파이 연결을 확인하세요.`); }
    say('받는 중');
    await set(r(`filewant/${lid}/${fid}/${uid}`), true);
    const n = await until(`files/${lid}/${fid}/n`, (v) => v, 60000);
    const v = (await get(r(`filedata/${lid}/${fid}`))).val() || {};
    const out = Array.from({ length: n }, (_, i) => fromB64(v['c' + i]));
    if (out.reduce((a, b) => a + b.length, 0) !== f.size) throw new Error('파일이 완전히 전송되지 않았습니다. 다시 시도하세요.');
    return out;
  }
  function download(fid) {
    const f = files[fid]; if (!f || busy[fid]) return;
    const say = (m) => { if (busy[fid] !== m) { busy[fid] = m; render(); } };
    say('대기 중');
    inOrder(async () => {
      try {
        const parts = await fetchFile(fid, say);
        const url = URL.createObjectURL(new Blob(parts, { type: 'application/octet-stream' }));
        const a = document.createElement('a'); a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        got.add(fid); try { sessionStorage.setItem('gotFiles:' + lid, JSON.stringify([...got])); } catch (_) { /* */ }
        set(r(`fileget/${lid}/${fid}/${uid}`), true).catch(() => {});
      } catch (er) { toast('다운로드 실패: ' + er.message, 6000); }
      delete busy[fid]; render();
    });
  }

  const click = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.fid) download(d.fid);
    else if ('put' in d) { pickUntil = Date.now() + 60000; input.click(); }
    else if (d.again) start(jobs.find((j) => j.id === d.again));
    else if (d.drop) { jobs.splice(jobs.findIndex((j) => j.id === d.drop), 1); render(); }
    else if (d.hide) { if (d.hide === 'all') Object.keys(files).forEach((id) => hid.add(id)); else hid.add(d.hide); render(); }
    else if ('open' in d) { panel.hidden = false; render(); }
    else if ('close' in d) panel.hidden = true;
  };
  dock.onclick = click; panel.onclick = click;
  btn.onclick = () => { panel.hidden = !panel.hidden; render(); };
  input.onchange = () => { pickUntil = 0; const l = [...input.files]; input.value = ''; add(l); };
  input.addEventListener('cancel', () => { pickUntil = 0; });
  // 파일 고르는 창이 떠 있는 동안(최대 1분)은 이탈로 세지 않게
  return { picking: () => Date.now() < pickUntil, busy: () => Object.keys(busy).length > 0 || jobs.some((j) => j.st !== 'bad') };
}
