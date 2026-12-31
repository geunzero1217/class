// 관리 화면: 공지·과제 작성과 제출 현황
import { r, get, update, push, onValue, serverTimestamp, now } from './fb.js';
import { ATT_MAX, fmtSize, isRunnable, putFile, takeFile, saveAs, drive, fmtDay, fmtClock, isLate, deletePost, dropFile, bodyHtml } from './posts.js';
import { DRIVE_FOLDER } from './firebase-config.js';
import { toB64 } from './p2p.js';

const NAME = { notice: '공지', task: '과제' };
const when = (ms) => `${fmtDay(ms)} ${fmtClock(ms)}`;
const local = (ms) => { const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString(); return [d.slice(0, 10), d.slice(11, 16)]; };

/** 바깥을 눌러도 안 닫히는 창 (쓰던 글이 사라지지 않게) */
function sheet(html, onClose) {
  const m = document.createElement('div'); m.className = 'modal full'; m.innerHTML = `<div class="box">${html}</div>`;
  document.body.appendChild(m);
  const close = () => { m.remove(); onClose && onClose(); };
  return { el: m.firstChild, close };
}

/** kind 글 목록을 box 에 그림. isHere() 는 아직 이 탭을 보고 있는지 */
export async function tabPosts(box, kind, { cls, classes, isHere }) {
  const cid = cls.id, again = () => isHere() && tabPosts(box, kind, { cls, classes, isHere });
  const all = (await get(r('posts/' + cid))).val() || {};
  const ids = Object.keys(all).filter((id) => all[id].k === kind).sort((a, b) => all[b].at - all[a].at);
  const subs = kind === 'task' && ids.length ? (await get(r('subs/' + cid))).val() || {} : {};
  if (!isHere()) return;
  const total = Object.keys(cls.roster).length;
  box.innerHTML = `
    <div class="tools"><button class="primary" data-new>${ic('plus')}${NAME[kind]} 작성</button>
      ${classes[cid] && classes[cid].year ? '' : '<span class="small red">학생 계정이 없습니다. [학생]에서 계정을 먼저 만드세요.</span>'}</div>
    <div>${ids.map((id) => {
      const p = all[id], n = doneSids(cls.roster, subs[id]).size, files = Object.keys(p.files || {}).length;
      return `<div class="tr">${ic(kind === 'task' ? 'edit' : 'megaphone')}<button class="t" data-${kind === 'task' ? 'view' : 'edit'}="${id}"><b>${esc(p.t)}</b><span class="kind">${when(p.at)}${files ? ` · 첨부 ${files}개` : ''}${kind === 'task' ? ` · ${p.due ? when(p.due) + ' 마감' : '마감 없음'}` : ''}</span></button>
        ${kind === 'task' ? `<button data-view="${id}">제출 ${n}/${total}</button>` : ''}
        ${moreMenu(`<button data-edit="${id}">수정</button><button class="danger" data-del="${id}">삭제</button>`)}</div>`;
    }).join('') || `<div class="none">등록된 ${NAME[kind]}가 없습니다.</div>`}</div>`;
  box.querySelector('[data-new]').onclick = () => compose(kind, null, null, { cid, classes }, again);
  $$('[data-edit]', box).forEach((b) => (b.onclick = () => compose(kind, b.dataset.edit, all[b.dataset.edit], { cid, classes }, again)));
  $$('[data-view]', box).forEach((b) => (b.onclick = () => showSubs(cls, b.dataset.view, all[b.dataset.view], again)));
  $$('[data-del]', box).forEach((b) => (b.onclick = async () => {
    const p = all[b.dataset.del], left = Object.values(subs[b.dataset.del] || {}).filter((s) => s.files && !s.got).length;
    if (!confirm(`'${p.t}' ${NAME[kind]}를 삭제하시겠습니까?\n${kind === 'task' ? '사이트의 제출물과 피드백도 함께 삭제됩니다. 드라이브에 저장한 파일은 남습니다.\n' : ''}삭제한 후에는 되돌릴 수 없습니다.${left ? `\n\n아직 드라이브에 저장하지 않은 제출물이 ${left}명 있습니다.` : ''}`)) return;
    b.disabled = true;
    try { await deletePost(cid, b.dataset.del); toast('삭제되었습니다.'); } catch (er) { alert(er.message); }
    again();
  }));
}
const doneSids = (roster, subs) => new Set(Object.values(subs || {}).filter((s) => s && roster['s' + s.sid]).map((s) => s.sid));

/* ── 작성·수정 ── */
function compose(kind, pid, post, { cid, classes }, done) {
  const p = post || { t: '', b: '', files: {} }, keep = { ...(p.files || {}) }; let add = [], busy = false;
  const [dd, dt] = p.due ? local(p.due) : ['', '23:59'];
  const others = Object.keys(classes).filter((id) => !classes[id].arch).sort((a, b) => classes[a].name.localeCompare(classes[b].name));
  const s = sheet(`
    <form class="compose">
      <div class="fh"><button type="button" class="xb" data-x aria-label="닫기">${ic('x')}</button><h3>${NAME[kind]}</h3><span class="spacer"></span><button class="primary" data-ok>${pid ? '저장' : kind === 'task' ? '과제 만들기' : '게시'}</button></div>
      <div class="fb"><div class="fm">
        <div class="err" role="alert"></div>
        <label>제목<input type="text" name="t" maxlength="100" required></label>
        <label>${kind === 'task' ? '안내' : '내용'}<textarea name="b" rows="10" maxlength="10000"></textarea></label>
        <div><button type="button" data-file>${ic('clip')}파일 첨부</button> <span class="small muted">파일당 ${ATT_MAX / 1e6}MB 이하</span><input type="file" multiple hidden><div data-files></div></div>
      </div><div class="fs">
        ${pid ? '' : `<fieldset><legend>대상</legend>${others.map((id) => `<label class="ck"><input type="checkbox" name="cid" value="${id}" ${id === cid ? 'checked' : ''}>${esc(classes[id].name)}</label>`).join('')}</fieldset>`}
        ${kind === 'task' ? `<label>기한<input type="date" name="dd" value="${dd}"></label><label>시간<input type="time" name="dt" value="${dt}"></label>
        <label class="ck"><input type="checkbox" name="late" ${!pid || p.late ? 'checked' : ''}>기한 후 제출 허용</label>` : ''}
      </div></div>
    </form>`);
  const f = $('form', s.el), inp = $('input[type=file]', f), err = $('.err', f), ok = $('[data-ok]', f);
  f.t.value = p.t; f.b.value = p.b || ''; f.t.focus();
  const drawFiles = () => {
    $('[data-files]', f).innerHTML = Object.entries(keep).map(([id, x]) => `<div class="sf"><span class="sf-n">${esc(x.name)}</span><span class="sf-m">${fmtSize(x.size)}</span><button type="button" class="sf-x" data-k="${id}" aria-label="삭제">${ic('x')}</button></div>`).join('')
      + add.map((x, i) => `<div class="sf"><span class="sf-n">${esc(x.name)}</span><span class="sf-m">${fmtSize(x.size)}</span><button type="button" class="sf-x" data-a="${i}" aria-label="삭제">${ic('x')}</button></div>`).join('');
  };
  drawFiles();
  $('[data-file]', f).onclick = () => inp.click();
  inp.onchange = () => {
    for (const x of inp.files) { if (x.size > ATT_MAX) toast(`${x.name}: ${ATT_MAX / 1e6}MB 이하의 파일만 첨부할 수 있습니다.`, 5000); else if (x.size) add.push(x); }
    inp.value = ''; drawFiles();
  };
  $('[data-files]', f).onclick = (e) => { const b = e.target.closest('button'); if (!b || busy) return; if (b.dataset.k) delete keep[b.dataset.k]; else add.splice(+b.dataset.a, 1); drawFiles(); };
  $('[data-x]', f).onclick = () => { if (!busy && (!(f.t.value !== p.t || f.b.value !== (p.b || '') || add.length) || confirm('작성 중인 내용이 사라집니다. 닫으시겠습니까?'))) s.close(); };
  f.onsubmit = async (e) => {
    e.preventDefault(); if (busy) return; err.textContent = '';
    const cids = pid ? [cid] : $$('[name=cid]:checked', f).map((x) => x.value);
    if (!f.t.value.trim()) { err.textContent = '제목을 입력하세요.'; return; }
    if (!cids.length) { err.textContent = '대상 반을 선택하세요.'; return; }
    busy = true; ok.disabled = true;
    const made = [];
    try {
      const files = { ...keep };
      for (const [i, x] of add.entries()) {
        const fid = push(r('postfiles')).key; made.push(fid);
        const n = await putFile('postfiles/' + fid, x, (q) => { ok.textContent = `업로드 중 ${i + 1}/${add.length} · ${Math.floor(q * 100)}%`; });
        files[fid] = { name: x.name.slice(-200), size: x.size, n };
      }
      const due = kind === 'task' && f.dd.value ? new Date(`${f.dd.value}T${f.dt.value || '23:59'}:59`).getTime() : null;
      const v = { k: kind, t: f.t.value.trim(), b: f.b.value.trim(), due, late: kind === 'task' && f.late.checked ? true : null, files: Object.keys(files).length ? files : null };
      const u = {};
      for (const c of cids) {
        const id = pid || push(r('posts/' + c)).key;
        if (pid) for (const [k, x] of Object.entries({ ...v, ed: serverTimestamp() })) u[`posts/${c}/${id}/${k}`] = x;
        else u[`posts/${c}/${id}`] = { ...v, at: serverTimestamp() };
        for (const fid of made) u[`postuse/${fid}/${c}_${id}`] = true;
        if (pid) for (const fid of Object.keys(p.files || {})) if (!keep[fid]) await dropFile(fid, c, id, u);
      }
      await update(r(''), u);
      s.close(); toast(pid ? '저장되었습니다.' : '게시되었습니다.'); done();
    } catch (er) {
      for (const fid of made) update(r(''), { [`postfiles/${fid}`]: null }).catch(() => {});
      err.textContent = '게시하지 못했습니다: ' + er.message; ok.textContent = pid ? '저장' : kind === 'task' ? '과제 만들기' : '게시'; ok.disabled = false;
    }
    busy = false;
  };
}

/* ── 제출 현황 ── */
function showSubs(cls, pid, post, done) {
  const cid = cls.id, path = `${cid}/${pid}`; let subs = {}, fb = {}, busy = false, open = null, auto;
  const s = sheet(`<div class="fh"><button class="xb" data-x aria-label="닫기">${ic('x')}</button><h3>${esc(post.t)}<span class="kind">${esc(cls.name)} · ${post.due ? when(post.due) + ' 마감' : '마감 없음'}</span></h3><span class="spacer"></span>
      <a class="btn" href="https://drive.google.com/drive/folders/${DRIVE_FOLDER}" target="_blank" rel="noopener">${ic('folder')}드라이브 열기</a><button data-save></button></div>
    <div class="fw"><div class="nums" data-cnt></div>
    <div class="small muted">제출물은 드라이브의 <b>가림고 정보 수업 / ${esc(cls.name)} / ${esc(post.t)} / 학번 이름</b> 폴더에 5분마다 자동으로 저장되고, 저장된 파일은 사이트에서 삭제됩니다. <span data-auto></span></div>
    <table class="stu-table"><thead><tr><th>학번</th><th>이름</th><th>상태</th><th>제출물</th><th>피드백</th></tr></thead><tbody></tbody></table></div>`, () => { offs.forEach((o) => o()); done(); });
  const list = Object.values(cls.roster).sort((a, b) => String(a.sid).localeCompare(String(b.sid)));
  const of = (sid) => Object.entries(subs).filter(([, x]) => x && x.sid === sid).sort((a, b) => b[1].at - a[1].at)[0];
  const waiting = () => list.map((m) => of(m.sid)).filter((x) => x && !x[1].got);
  function draw() {
    const n = list.filter((m) => of(m.sid)).length, w = waiting().length;
    $('[data-cnt]', s.el).innerHTML = `<div><b>${n}</b>제출 완료</div><div><b>${list.length - n}</b>미제출</div>`;
    if (!busy) { const b = $('[data-save]', s.el); b.innerHTML = `${ic('download')}지금 저장 (${w}명)`; b.disabled = !w; }
    const old = !auto || now() - auto.at > 20 * 60000; $('[data-auto]', s.el).innerHTML = auto === undefined ? '' : old ? '<b class="red">자동 저장이 중지되었습니다. [지금 저장]을 누르세요.</b>' : `마지막 확인 ${fmtClock(auto.at)}${auto.left ? ` · 대기 ${auto.left}건` : ''}`;
    const ta = $('tbody textarea', s.el), draft = ta && ta.value, focused = ta && document.activeElement === ta;
    $('tbody', s.el).innerHTML = list.map((m) => {
      const x = of(m.sid); if (!x) return `<tr><td>${esc(m.sid)}</td><td>${esc(m.name)}</td><td class="muted">미제출</td><td></td><td></td></tr>`;
      const [uid, v] = x, c = fb[uid];
      const files = Object.entries(v.files || {}).map(([k, f]) => (f.d ? `<a class="btn small" href="https://drive.google.com/file/d/${encodeURIComponent(f.d)}/view" target="_blank" rel="noopener">${ic('doc')}${esc(f.name)}</a>` : v.got ? `<div class="small muted">${esc(f.name)}</div>` : `<button class="small" data-one="${uid}|${k}">${ic('download')}${esc(f.name)}</button>`)).join(' ');
      return `<tr><td>${esc(m.sid)}</td><td>${esc(m.name)}</td>
        <td><span class="st ${isLate(post, v) ? 'st-late">기한 후 제출' : 'st-present">제출 완료'}</span><div class="small muted">${when(v.at)}${v.got ? '<br>저장됨' : ''}</div></td>
        <td>${files}${v.text ? `<div class="small sub-text">${bodyHtml(v.text)}</div>` : ''}</td>
        <td>${open === uid ? `<textarea rows="3" maxlength="3000"></textarea><div class="row" style="margin-top:4px"><button class="small primary" data-fbs="${uid}">저장</button><button class="small" data-fbx>취소</button></div>`
          : `${c ? `<div class="small sub-text">${bodyHtml(c.t)}</div>` : ''}<button class="small" data-fb="${uid}">${c ? '수정' : '작성'}</button>`}</td></tr>`;
    }).join('') || '<tr><td colspan="5" class="muted">등록된 학생이 없습니다.</td></tr>';
    const t2 = $('tbody textarea', s.el); if (t2) { t2.value = ta ? draft : (fb[open] || {}).t || ''; if (focused || !ta) t2.focus(); }
  }
  const offs = [onValue(r('subs/' + path), (x) => { subs = x.val() || {}; draw(); }), onValue(r('feedback/' + path), (x) => { fb = x.val() || {}; draw(); }), onValue(r('drivesync'), (x) => { auto = x.val(); draw(); })];

  // 한 명씩 차례로 드라이브에 옮김. 드라이브에 저장된 것을 확인한 뒤에만 사이트에서 지움 → 중간에 멈춰도 다시 누르면 이어짐
  async function saveAll() {
    if (busy) return; busy = true; const b = $('[data-save]', s.el); b.disabled = true; let n = 0; const bad = [], todo = waiting();
    for (const [uid, v] of todo) {
      b.textContent = `저장 중 ${n + 1}/${todo.length}`;
      try {
        const who = `${v.sid} ${(cls.roster['s' + v.sid] || v).name}`, to = { op: 'put', sub: `${path}/${uid}`, at: v.at, dirs: [cls.name, `${post.t} (${pid.slice(-4)})`, who] }, u = {};
        for (const [k, f] of Object.entries(v.files || {})) {
          const parts = await takeFile(`subdata/${path}/${uid}/${k}`, f), all = new Uint8Array(await new Blob(parts).arrayBuffer());
          u[`subs/${path}/${uid}/files/${k}/d`] = (await drive({ ...to, key: `${path}/${uid}/${v.at}/${k}`, name: f.name, data: toB64(all) })).id;
        }
        if (v.text) await drive({ ...to, key: `${path}/${uid}/${v.at}/text`, name: '제출 내용.txt', data: toB64(new TextEncoder().encode('\ufeff' + v.text.replace(/\r?\n/g, '\r\n'))) });
        // 저장하는 사이에 학생이 취소했거나 다시 냈으면 사이트의 것은 그대로 둠
        if ((await get(r(`subs/${path}/${uid}/at`))).val() === v.at) await update(r(''), { ...u, [`subs/${path}/${uid}/got`]: now(), [`subdata/${path}/${uid}`]: null, [`subq/${path}/${uid}`]: null });
        n++;
      } catch (er) { bad.push(`${v.sid}: ${{ busy: '드라이브가 응답하지 않습니다.', auth: '선생님 로그인을 확인할 수 없습니다.', size: '파일이 너무 큽니다.' }[er.drive] || er.message}`); if (er.drive === 'auth') break; }
    }
    busy = false; draw(); toast(`${n}명의 제출물을 드라이브에 저장했습니다.`, 4000);
    if (bad.length) alert('저장하지 못한 항목이 있습니다. 사이트에는 그대로 있으니 다시 저장하세요.\n\n' + bad.slice(0, 15).join('\n'));
  }
  s.el.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if ('x' in d) { if (!busy) s.close(); }
    else if ('save' in d) saveAll();
    else if (d.one) {
      const [uid, k] = d.one.split('|'), f = subs[uid].files[k];
      if (isRunnable(f.name)) { alert('실행 파일은 내려받을 수 없습니다.'); return; }
      b.disabled = true; try { saveAs(await takeFile(`subdata/${path}/${uid}/${k}`, f), f.name); } catch (er) { alert(er.message); } b.disabled = false;
    } else if (d.fb) { open = d.fb; const t = $('tbody textarea', s.el); if (t) t.remove(); draw(); } else if ('fbx' in d) { open = null; draw(); }
    else if (d.fbs) {
      const t = $('tbody textarea', s.el).value.trim();
      try { await update(r('feedback/' + path), { [d.fbs]: t ? { t, at: serverTimestamp() } : null }); open = null; draw(); toast('저장되었습니다.'); } catch (er) { alert(er.message); }
    }
  };
}
