// 학생 홈: 공지·과제 보기와 제출
import { r, get, set, update, remove, onValue, serverTimestamp, now, query, limitToLast } from './fb.js';
import { mountChat } from './chat.js';
import { SUB_MAX, SUB_N, fmtSize, isRunnable, putFile, takeFile, saveAs, bodyHtml, dayKey, fmtDay, fmtClock, isLate } from './posts.js';

const VIEW = { home: '홈', notice: '공지', task: '과제', chat: '대화' }, TEACHER = '박근영';

export function mountHome({ uid, acc }) {
  let view = 'home', open = null, seen = null, posts = {};      // posts[pid] = {id, cid, ...글}
  const subs = {}, fb = {}, draft = {}, kept = {}, busy = {}, watched = new Set(), byClass = {};
  const today = () => dayKey(now());

  /* ── 대화 ── */
  let chat = null, talk = [], sread = null, shown = null, moving = false, next = null;   // next: 창이 닫히는 동안 누른 버튼 (닫힌 뒤 바로 처리)
  onValue(query(r('chats/' + uid), limitToLast(50)), (s) => { talk = Object.values(s.val() || {}); draw(); }, () => {});
  onValue(r(`chatmeta/${uid}/sread`), (s) => { sread = s.val() || 0; draw(); if (chat) chat.read(); }, () => {});
  const newTalk = () => (sread == null ? 0 : talk.filter((m) => m.f === 't' && m.at > sread).length);
  const openChat = () => { chat ||= mountChat($('#chat'), { uid, me: 's', names: { s: acc.name, t: TEACHER }, empty: `${TEACHER} 선생님과 나만 볼 수 있는 대화입니다. 궁금한 점을 보내세요.`, onRead: () => { if (newTalk()) set(r(`chatmeta/${uid}/sread`), serverTimestamp()).catch(() => {}); } }); };
  const phone = () => matchMedia('(max-width: 720px)').matches;

  /* ── 데이터 ── */
  onValue(r(`enroll/${acc.year}/s${acc.sid}`), (s) => Object.keys(s.val() || {}).forEach(watchClass), () => {});
  onValue(r('seen/' + uid), (s) => { seen = s.val() || 0; draw(); });
  function watchClass(cid) {
    if (byClass[cid]) return; byClass[cid] = {};
    onValue(r('posts/' + cid), (s) => {
      byClass[cid] = s.val() || {};
      posts = {}; for (const [c, v] of Object.entries(byClass)) for (const [id, p] of Object.entries(v)) posts[id] = { id, cid: c, ...p };
      for (const p of Object.values(posts)) if (p.k === 'task' && !watched.has(p.id)) {
        watched.add(p.id);
        onValue(r(`subs/${p.cid}/${p.id}/${uid}`), (x) => { subs[p.id] = x.val(); draw(); }, () => {});
        onValue(r(`feedback/${p.cid}/${p.id}/${uid}`), (x) => { fb[p.id] = x.val(); draw(); }, () => {});
      }
      if (open && !posts[open]) open = null;
      if (view === 'notice') markSeen();
      draw();
    }, () => { byClass[cid] = {}; });
  }
  const list = (k) => Object.values(posts).filter((p) => !k || p.k === k).sort((a, b) => b.at - a.at);
  const canSubmit = (p) => !p.due || p.late || now() <= p.due;
  const todo = () => list('task').filter((p) => !subs[p.id] && canSubmit(p)).sort((a, b) => (a.due || 9e15) - (b.due || 9e15));
  const unread = () => (seen == null ? 0 : list('notice').filter((p) => p.at > seen).length);
  const markSeen = () => { if (unread()) set(r('seen/' + uid), serverTimestamp()).catch(() => {}); };

  /* ── 그리기 ── */
  const dueText = (p) => (!p.due ? '마감 없음' : `${dayKey(p.due) === today() ? '오늘' : fmtDay(p.due)} ${fmtClock(p.due)} 마감`);
  const isHot = (p) => !subs[p.id] && p.due && (dayKey(p.due) === today() || now() > p.due);
  function tag(p) {
    const s = subs[p.id];
    if (s) return `<span class="tag g">${isLate(p, s) ? '기한 후 제출' : '제출 완료'}</span>`;
    if (p.due && now() > p.due) return `<span class="tag r">${canSubmit(p) ? '기한 지남' : '미제출'}</span>`;
    return p.due && dayKey(p.due) === today() ? '<span class="tag r">오늘 마감</span>' : '<span class="tag">미제출</span>';
  }
  const fileRows = (p) => Object.entries(p.files || {}).map(([fid, f]) => `<button class="file" data-get="${fid}" data-p="${p.id}" ${busy[fid] ? 'disabled' : ''}>${ic('doc')}<span class="n">${esc(f.name)}<small>${fmtSize(f.size)}</small></span><b>${busy[fid] || '다운로드'}</b></button>`).join('');
  const msg = (p) => `<article class="msg"><span class="av t">${TEACHER[0]}</span><div class="m"><b>${TEACHER}</b><span class="when">${fmtClock(p.at)}${p.ed ? ' · 수정됨' : ''}</span>${p.k === 'task'
    ? `<div>새 과제가 등록되었습니다.</div><div class="att"><div class="t"><b>${esc(p.t)}</b><div class="kind ${isHot(p) ? 'red' : ''}">${dueText(p)}</div></div><button class="btn w" data-open="${p.id}">보기</button></div>`
    : `<div class="nt">${esc(p.t)}</div>${p.b ? `<div class="body">${bodyHtml(p.b)}</div>` : ''}${fileRows(p)}`}</div></article>`;
  const feed = (a) => { let d = ''; return a.map((p) => { const k = dayKey(p.at), h = k === d ? '' : `<div class="day">${k === today() ? '오늘' : fmtDay(p.at)}</div>`; d = k; return h + msg(p); }).join(''); };
  const row = (p) => `<button class="tr ${open === p.id ? 'sel' : ''}" data-open="${p.id}">${ic('doc')}<span class="t"><b>${esc(p.t)}</b><span class="kind">${dueText(p)}</span></span>${tag(p)}</button>`;
  const sec = (t, a, none) => (a.length || none ? `<h2>${t}</h2>${a.map(row).join('') || `<p class="kind">${none}</p>`}` : '');

  const put = (el, html) => { if (el._h !== html) { el.innerHTML = html; el._h = html; } };   // 바뀐 것만 다시 그림
  function draw() {
    const cnt = { notice: view === 'notice' ? 0 : unread(), task: todo().length, chat: newTalk() };
    const nav = Object.entries(VIEW).map(([k, n]) => `<button data-v="${k}" class="${view === k ? 'on' : ''} ${cnt[k] ? 'un' : ''}">${ic({ home: 'home', notice: 'megaphone', task: 'doc', chat: 'chat' }[k])}<span>${n}</span>${cnt[k] ? `<i class="cnt">${cnt[k]}</i>` : ''}</button>`).join('');
    put($('#nav'), nav); put($('#bar'), nav);
    $('#home').dataset.view = view; $('#home').classList.toggle('opened', !!open);
    put($('#hdW'), VIEW[view]); put($('#hdM'), view === 'home' ? `가림고등학교<small>정보 · ${TEACHER} 선생님</small>` : VIEW[view]);
    document.title = (cnt.chat ? `(${cnt.chat}) ` : '') + '가림고등학교 정보';
    $('#chat').hidden = view !== 'chat'; $('#flow').hidden = view === 'chat'; if (view === 'chat') openChat();
    const due = todo();
    $('#due').hidden = view !== 'home'; $('#due').classList.toggle('none', !due.length);
    put($('#due'), `<h2>마감 예정</h2>${due.map((p) => `<button data-open="${p.id}"><b>${esc(p.t)}</b><span class="kind ${isHot(p) ? 'red' : ''}">${dueText(p)}</span></button>`).join('') || '<p class="kind">예정된 과제가 없습니다.</p>'}`);
    if (view === 'chat') { /* 대화 창이 스스로 그림 */ } else if (view === 'task') {
      const a = list('task');
      put($('#flow'), `<div class="todo">${sec('진행 중', due, '진행 중인 과제가 없습니다.')}${sec('제출 완료', a.filter((p) => subs[p.id]), '제출한 과제가 없습니다.')}${sec('마감', a.filter((p) => !subs[p.id] && !canSubmit(p)))}</div>`);
    } else put($('#flow'), feed(list(view === 'notice' ? 'notice' : null)) || `<p class="empty">${view === 'notice' ? '등록된 공지가 없습니다.' : '등록된 게시물이 없습니다.'}</p>`);
    drawRight();
    if (shown !== view) { if (shown) moveIn($(view === 'chat' ? '#chat' : '#flow')); shown = view; if (chat && view === 'chat') { const g = $('.ch-log', $('#chat')); g.scrollTop = g.scrollHeight; chat.read(); chat.focus(); } }
  }
  function drawRight() {
    const box = $('#right'), p = posts[open], was = box.hidden; if (moving) return; box.hidden = !p; if (p && was) moveIn(box, phone() ? 'full' : 'side'); if (!p) { put(box, ''); return; }
    const s = subs[p.id], d = draft[p.id] ||= { text: '', files: [] }, ing = busy[p.id];
    let h = `<div class="hd"><h1>과제</h1><button class="xb" data-close aria-label="닫기">${ic('x')}</button></div><div class="bd"><h2>${esc(p.t)}</h2>
      <div class="kind">${TEACHER} · ${fmtDay(p.at)} 등록 · <span class="${isHot(p) ? 'red' : ''}">${dueText(p)}</span></div>${p.b ? `<div class="body">${bodyHtml(p.b)}</div>` : ''}
      ${p.files ? `<h3>첨부 파일</h3>${fileRows(p)}` : ''}<div class="work"><div class="wh"><b>내 과제</b>${tag(p)}</div>`;
    if (s) {
      h += Object.values(s.files || {}).map((f) => `<div class="file">${ic('doc')}<span class="n">${esc(f.name)}<small>${fmtSize(f.size)}</small></span></div>`).join('')
        + (s.text ? `<div class="body mine">${bodyHtml(s.text)}</div>` : '') + `<p class="kind">${dayKey(s.at) === today() ? '오늘' : fmtDay(s.at)} ${fmtClock(s.at)} 제출</p>`
        + (canSubmit(p) ? `<button class="btn w" data-undo ${ing ? 'disabled' : ''}>제출 취소</button>` : '');
    } else if (!canSubmit(p)) h += '<p class="kind">마감되어 제출할 수 없습니다.</p>';
    else {
      h += d.files.map((f, i) => `<div class="file">${ic('doc')}<span class="n">${esc(f.name)}<small>${fmtSize(f.size)}</small></span><button data-rm="${i}" ${ing ? 'disabled' : ''}>삭제</button></div>`).join('')
        + (d.files.length < SUB_N ? `<button class="drop" data-pick ${ing ? 'disabled' : ''}><b>파일 첨부</b><span class="kind">드래그하거나 클릭하여 업로드 · 파일당 ${SUB_MAX / 1e6}MB, 최대 ${SUB_N}개</span></button>` : '')
        + `<textarea id="subText" rows="3" maxlength="5000" placeholder="내용 입력" aria-label="내용 입력" ${ing ? 'disabled' : ''}></textarea>
        <div class="err" role="alert">${esc(d.err || '')}</div><button class="btn" data-send ${ing || !(d.files.length || d.text.trim()) ? 'disabled' : ''}>${ing || '제출'}</button>`;
    }
    h += '</div>' + (fb[p.id] ? `<h3>선생님 피드백</h3><div class="body mine">${bodyHtml(fb[p.id].t)}</div>` : '') + '</div>';
    if (box._h === h) return;
    const t0 = $('#subText'), foc = t0 && document.activeElement === t0, sel = foc && [t0.selectionStart, t0.selectionEnd], top = box._id === p.id && $('.bd', box) ? $('.bd', box).scrollTop : 0;
    put(box, h); box._id = p.id; $('.bd', box).scrollTop = top;
    const t = $('#subText'); if (t) { t.value = d.text; if (foc) { t.focus(); t.setSelectionRange(...sel); } }
  }

  async function closeRight() {
    if (!open || moving) return; moving = true; const a = await moveOut($('#right'), phone() ? 'full' : 'side');
    moving = false; open = null; if (a) a.cancel(); if (next) { const b = next; next = null; act(b); } else draw();
  }

  /* ── 제출 ── */
  function add(files) {
    const d = draft[open]; if (!d || subs[open] || busy[open]) return; d.err = '';
    for (const f of files) {
      if (d.files.length >= SUB_N) { d.err = `파일은 최대 ${SUB_N}개까지 첨부할 수 있습니다.`; break; }
      if (isRunnable(f.name)) d.err = `${f.name}: 제출할 수 없는 형식입니다. zip으로 압축해 첨부하세요.`;
      else if (f.size > SUB_MAX) d.err = `${f.name}: ${SUB_MAX / 1e6}MB 이하의 파일만 첨부할 수 있습니다.`;
      else if (!f.size) d.err = `${f.name}: 빈 파일입니다.`;
      else d.files.push({ name: f.name.slice(-200), size: f.size, file: f });
    }
    draw();
  }
  async function submit(p) {
    const d = draft[p.id], root = `${p.cid}/${p.id}/${uid}`; if (busy[p.id]) return;
    d.err = ''; busy[p.id] = '제출 중'; draw();
    try {
      // 이미 올라가 있는 파일(제출 취소한 것)은 그 자리를 그대로 쓰고, 빈 자리에 새 파일을 올림
      const used = new Set(d.files.filter((f) => f.slot).map((f) => f.slot)), free = ['f0', 'f1', 'f2'].filter((x) => !used.has(x));
      for (const x of free) await remove(r(`subdata/${root}/${x}`));
      const fresh = d.files.filter((f) => !f.slot);
      for (const [i, f] of fresh.entries()) {
        const slot = free.shift();
        f.n = await putFile(`subdata/${root}/${slot}`, f.file, (q) => { busy[p.id] = `업로드 중 ${i + 1}/${fresh.length} · ${Math.floor(q * 100)}%`; draw(); });
        f.slot = slot;
      }
      const files = Object.fromEntries(d.files.map((f) => [f.slot, { name: f.name, size: f.size, n: f.n }]));
      await update(r(''), { [`subq/${root}`]: true, [`subs/${root}`]: { sid: acc.sid, name: acc.name, at: serverTimestamp(), text: d.text.trim() || null, files: d.files.length ? files : null } });   // subq: 드라이브에 옮길 목록
      kept[p.id] = d.files.filter((f) => f.file); delete draft[p.id]; toast('제출되었습니다.');
    } catch (er) { console.warn(er); d.err = canSubmit(p) ? '제출하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.' : '마감되어 제출할 수 없습니다.'; }
    delete busy[p.id]; draw();
  }
  async function undo(p) {
    const again = () => (kept[p.id] || []).map(({ name, size, file }) => ({ name, size, file })), gone = (s) => s.got && Object.keys(s.files || {}).length > again().length;
    if (!subs[p.id]) return;
    if (!confirm(gone(subs[p.id]) ? '제출을 취소하시겠습니까?\n이미 드라이브에 저장된 파일은 다시 첨부해야 합니다.' : '제출을 취소하시겠습니까?')) return;
    const s = subs[p.id]; if (!s) return; busy[p.id] = '취소 중'; draw();
    try {
      await remove(r(`subs/${p.cid}/${p.id}/${uid}`));
      draft[p.id] = { text: s.text || '', files: s.got ? again() : Object.entries(s.files || {}).map(([slot, f]) => ({ ...f, slot })) };
      toast('제출이 취소되었습니다.');
    } catch (_) { toast('취소하지 못했습니다. 인터넷 연결을 확인하세요.', 4000); }
    delete busy[p.id]; draw();
  }
  async function download(p, fid) {
    const f = p.files[fid]; if (busy[fid]) return; busy[fid] = '0%'; draw();
    try { saveAs(await takeFile('postfiles/' + fid, f, (q) => { busy[fid] = `${Math.floor(q * 100)}%`; draw(); }), f.name); }
    catch (_) { toast('다운로드하지 못했습니다. 다시 시도하세요.', 4000); }
    delete busy[fid]; draw();
  }

  /* ── 누르기 ── */
  $('#home').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (b && !b.disabled) act(b);
  });
  function act(b) {
    const d = b.dataset, p = posts[open];
    if (moving) { if (d.v || d.open) next = b; return; }
    if (d.v) { view = d.v; open = null; if (view === 'notice') markSeen(); draw(); $('#flow').parentNode.scrollTop = 0; $('#flow').scrollTop = 0; }
    else if (d.open) { const sw = open && open !== d.open; open = d.open; draw(); if (sw) moveIn($('.bd', $('#right'))); }
    else if ('close' in d) closeRight();
    else if (d.get) download(posts[d.p], d.get);
    else if ('pick' in d) $('#subIn').click();
    else if (d.rm) { draft[open].files.splice(+d.rm, 1); draw(); }
    else if ('send' in d) submit(p); else if ('undo' in d) undo(p);
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open && !$('dialog[open]')) closeRight(); });
  $('#subIn').onchange = () => { const l = [...$('#subIn').files]; $('#subIn').value = ''; add(l); };
  $('#right').addEventListener('input', (e) => {
    if (e.target.id !== 'subText') return; const d = draft[open]; d.text = e.target.value;
    $('[data-send]', $('#right')).disabled = !(d.files.length || d.text.trim()); $('#right')._h = null;
  });
  // 파일을 끌어다 놓기. 다른 곳에 놓아도 브라우저가 그 파일을 열지 않게 막음
  document.addEventListener('dragover', (e) => { e.preventDefault(); const z = e.target.closest && e.target.closest('.drop'); $$('.drop').forEach((x) => x.classList.toggle('over', x === z)); });
  document.addEventListener('drop', (e) => { e.preventDefault(); $$('.drop').forEach((x) => x.classList.remove('over')); if (e.target.closest && e.target.closest('.work')) add([...e.dataTransfer.files]); });
  window.addEventListener('beforeunload', (e) => { if (Object.keys(busy).some((k) => posts[k])) e.preventDefault(); });
  setInterval(draw, 30000);   // 마감 시각이 지나면 표시도 바뀌게
  draw();
}
