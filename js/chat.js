// 선생님과 학생의 1:1 대화 창 (학생 js/home.js, 관리 js/chat-admin.js 가 같이 씀)
// chats/{학생 uid}/{mid} = {f:'s'|'t', t, at} · chatmeta/{학생 uid} = {msg:{f,last,at}(목록에 보일 마지막 메시지), sread, tread(읽은 시각)} · chatset/off = 학생이 보내기 중지
import { r, get, update, push, onValue, serverTimestamp, query, limitToLast, now } from './fb.js';
import { bodyHtml, dayKey, fmtDay, fmtClock } from './posts.js';

export const MSG_MAX = 1000;
const STEP = 100, GROUP = 5 * 60000, drafts = {};
const preview = (t) => t.replace(/\s+/g, ' ').trim().slice(0, 80);
const root = (uid, mid, m) => ({ [`chats/${uid}/${mid}`]: m, [`chatmeta/${uid}/msg`]: m && { f: m.f, last: preview(m.t), at: m.at } });

/** 선생님이 자기 메시지 삭제. 목록의 마지막 메시지도 맞춤 */
async function removeMsg(uid, mid) {
  const l = Object.entries((await get(query(r('chats/' + uid), limitToLast(2)))).val() || {}), u = { [`chats/${uid}/${mid}`]: null };
  if (l.length && l.at(-1)[0] === mid) { const p = l.length > 1 ? l[0][1] : null; u[`chatmeta/${uid}/msg`] = p && { f: p.f, last: preview(p.t), at: p.at }; }
  await update(r(''), u);
}

/** box 안에 대화 창을 그림. me: 's' 학생 / 't' 선생님, names: {s, t}, onRead: 화면에 보이는 동안 상대 메시지가 있으면 부름. 반환: 닫기 함수들 */
export function mountChat(box, { uid, me, names, empty, onRead = () => {} }) {
  let msgs = null, n = STEP, off = null, stopped = false, last = '', err = '';
  const seen = new Set(), pending = new Set();
  box.innerHTML = `<div class="ch-log" role="log" aria-live="polite" tabindex="0" aria-label="대화 내용"></div>
    <form class="ch-in"><div class="ch-box"><textarea rows="1" maxlength="${MSG_MAX}" placeholder="${esc(me === 's' ? names.t + ' 선생님께' : names.s + '에게')} 메시지 보내기" aria-label="메시지 입력"></textarea><button class="ch-go" aria-label="보내기" title="보내기" disabled>${ic('send')}</button></div><div class="err" role="alert"></div><p class="kind ch-off" hidden>현재 메시지를 보낼 수 없습니다. 선생님이 메시지 받기를 중지했습니다.</p></form>`;
  const log = $('.ch-log', box), form = $('form', box), ta = $('textarea', box), go = $('.ch-go', box);

  function draw() {
    if (!msgs) return;
    const near = log.scrollHeight - log.scrollTop - log.clientHeight < 80, first = !seen.size, h0 = log.scrollHeight, top = log.scrollTop;
    const ids = Object.keys(msgs); let d = '', prev = null;
    log.innerHTML = (ids.length >= n ? '<button class="ch-more" data-more>이전 메시지 보기</button>' : '') + (ids.map((id) => {
      const m = msgs[id], k = dayKey(m.at), day = k === d ? '' : `<div class="day">${k === dayKey(now()) ? '오늘' : fmtDay(m.at)}</div>`;
      const same = !day && prev && prev.f === m.f && m.at - prev.at < GROUP; d = k; prev = m;
      const nm = names[m.f];
      return `${day}<article class="msg ${same ? 'cont' : ''} ${pending.has(id) ? 'pend' : ''}" data-id="${id}">${same ? '<span class="av0"></span>' : `<span class="av ${m.f === 't' ? 't' : ''}">${esc([...nm][0])}</span>`}<div class="m">${same ? '' : `<b>${esc(nm)}</b><span class="when">${fmtClock(m.at)}</span>`}<div class="body">${bodyHtml(m.t)}</div></div>${me === 't' && m.f === 't' ? `<button class="ch-del" data-del="${id}" aria-label="메시지 삭제" title="삭제">${ic('x')}</button>` : ''}</article>`;
    }).join('') || `<p class="empty">${esc(empty)}</p>`);
    const fresh = ids.filter((id) => !seen.has(id)); fresh.forEach((id) => seen.add(id));
    const end = ids.at(-1);
    if (!first && end !== last && fresh.includes(end)) moveIn($(`[data-id="${end}"]`, log), 'up');
    const mine = end && msgs[end].f === me && end !== last;
    if (first || near || mine) log.scrollTop = log.scrollHeight;
    else if (fresh.length && end === last) log.scrollTop = top + log.scrollHeight - h0;   // 위쪽에 이전 메시지가 붙은 경우 보던 자리 유지
    else log.scrollTop = top;
    last = end; read();
  }
  const read = () => { if (!stopped && !document.hidden && box.offsetParent && msgs) onRead(Object.values(msgs).filter((m) => m.f !== me).at(-1)); };
  function watch() {
    if (off) off();
    off = onValue(query(r('chats/' + uid), limitToLast(n)), (s) => { msgs = s.val() || {}; draw(); }, () => { log.innerHTML = '<p class="empty">대화를 불러오지 못했습니다. 새로고침하세요.</p>'; });
  }
  const size = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; go.disabled = !ta.value.trim(); drafts[uid] = ta.value; };
  async function send() {
    const t = ta.value.trim(); if (!t) return;
    const mid = push(r('chats/' + uid)).key; pending.add(mid);
    ta.value = ''; err = ''; $('.err', form).textContent = ''; size(); ta.focus();
    try { await update(r(''), root(uid, mid, { f: me, t, at: serverTimestamp() })); }
    catch (_) { if (!stopped) { if (!ta.value) { ta.value = t; size(); } $('.err', form).textContent = '보내지 못했습니다. 다시 시도하세요.'; } }
    pending.delete(mid); const el = $(`[data-id="${mid}"]`, log); if (el) el.classList.remove('pend');
  }
  form.onsubmit = (e) => { e.preventDefault(); send(); };
  ta.oninput = size;
  ta.onkeydown = (e) => {   // 한글을 조합하는 중의 Enter 는 글자 확정이라 보내지 않음. 휴대폰에서는 줄바꿈
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229 && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); send(); }
  };
  log.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if ('more' in b.dataset) { n += STEP; watch(); }
    else if (b.dataset.del && confirm('메시지를 삭제하시겠습니까?\n학생 화면에서도 삭제됩니다.')) { try { await removeMsg(uid, b.dataset.del); } catch (_) { toast('삭제하지 못했습니다.'); } }
  };
  const offSet = me === 's' ? onValue(r('chatset/off'), (s) => { const x = s.val() === true; $('.ch-box', form).hidden = x; $('.ch-off', form).hidden = !x; }, () => {}) : () => {};
  document.addEventListener('visibilitychange', read);
  ta.value = drafts[uid] || ''; watch(); size();
  return { read, focus: () => { if (!matchMedia('(pointer: coarse)').matches) ta.focus(); }, stop: () => { stopped = true; if (off) off(); offSet(); document.removeEventListener('visibilitychange', read); } };
}
