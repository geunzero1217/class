// 관리 화면의 대화: 왼쪽 학생 목록 + 오른쪽 대화 창
import { r, get, set, onValue, serverTimestamp, now } from './fb.js';
import { dayKey, fmtDay, fmtClock } from './posts.js';
import { mountChat } from './chat.js';

let meta = {}, people = [], cur = null, chat = null, box = null, q = '', closed = false;
const unread = (uid) => { const m = meta[uid]; return !!(m && m.msg && m.msg.f === 's' && m.msg.at > (m.tread || 0)); };
/** 새 메시지 수를 계속 지켜봄 (다른 화면에 있을 때도 왼쪽 메뉴와 탭 제목에 표시) */
export function watchInbox(onCount) {
  onValue(r('chatmeta'), (s) => { meta = s.val() || {}; onCount(Object.keys(meta).filter(unread).length); if (box) list(); });
  onValue(r('chatset/off'), (s) => { closed = s.val() === true; const c = box && $('#chOff', box); if (c) c.checked = !closed; });
}
export function closeInbox() { if (chat) chat.stop(); chat = null; box = null; }

/** 대화 화면. classes: 지금 반 목록, to: 바로 열 학생 uid */
export async function openInbox(el, classes, to) {
  closeInbox(); box = el; if (to) cur = to;
  el.innerHTML = `<div class="ib"><aside class="ib-l"><div class="ib-s"><input type="text" id="chQ" placeholder="이름, 학번 검색" aria-label="학생 검색"></div><div class="ib-list" id="chList"></div>
    <label class="ib-o"><input type="checkbox" id="chOff"> 학생 메시지 받기</label></aside><section class="ib-r" id="chR"></section></div>`;
  $('#chOff', el).checked = !closed; $('#chQ', el).value = q;
  $('#chQ', el).oninput = (e) => { q = e.target.value.trim(); list(); };
  $('#chOff', el).onchange = async (e) => { const on = e.target.checked; try { await set(r('chatset/off'), on ? null : true); toast(on ? '학생이 메시지를 보낼 수 있습니다.' : '학생의 메시지 받기를 중지했습니다.'); } catch (_) { e.target.checked = !on; toast('저장하지 못했습니다.'); } };
  $('#chList', el).onclick = (e) => { const b = e.target.closest('[data-u]'); if (b) pick(b.dataset.u); };
  pick(cur, true);
  const [a, ros] = await Promise.all([get(r('accounts')), get(r('rosters'))]);
  if (box !== el) return;
  const rosters = ros.val() || {}, ids = Object.keys(classes).filter((id) => !classes[id].arch);
  people = Object.entries(a.val() || {}).map(([uid, x]) => {
    const c = ids.find((id) => classes[id].year === x.year && rosters[id] && rosters[id]['s' + x.sid] && rosters[id]['s' + x.sid].n === x.n);
    return { uid, sid: x.sid, name: x.name, cls: c ? classes[c].name : '' };
  }).filter((p) => p.cls || meta[p.uid]);
  list(); if (cur) pick(cur, true);
}
const at = (p) => (meta[p.uid] && meta[p.uid].msg ? meta[p.uid].msg.at : 0);
function list() {
  const row = (p) => { const m = meta[p.uid] && meta[p.uid].msg; return `<button data-u="${p.uid}" class="${p.uid === cur ? 'on' : ''} ${unread(p.uid) ? 'un' : ''}"><span class="av">${esc([...p.name][0])}</span><span class="t"><span class="l1"><b>${esc(p.name)}</b><small>${esc(p.sid)}${p.cls ? ' · ' + esc(p.cls) : ''}</small></span>${m ? `<span class="l2">${m.f === 't' ? '나: ' : ''}${esc(m.last)}</span>` : ''}</span>${m ? `<time>${dayKey(m.at) === dayKey(now()) ? fmtClock(m.at) : fmtDay(m.at).replace(/ \(.*/, '')}</time>` : ''}${unread(p.uid) ? '<i class="un-d" aria-label="읽지 않음"></i>' : ''}</button>`; };
  const f = people.filter((p) => !q || p.name.includes(q) || String(p.sid).includes(q));
  const talk = f.filter(at).sort((a, b) => at(b) - at(a)), rest = f.filter((p) => !at(p)).sort((a, b) => String(a.sid).localeCompare(String(b.sid), 'ko', { numeric: true }));
  const h = (talk.length ? `<h3>대화</h3>${talk.map(row).join('')}` : '') + (rest.length ? `<h3>학생</h3>${rest.map(row).join('')}` : '') || `<p class="kind">${q ? '검색 결과가 없습니다.' : '계정이 있는 학생이 없습니다.'}</p>`;
  const el = $('#chList', box); if (el._h !== h) { el.innerHTML = h; el._h = h; }
}
function pick(uid, quiet) {
  const again = uid === cur && chat; cur = uid;
  if (again && !quiet) { chat.focus(); return; }
  if (chat) { chat.stop(); chat = null; }
  const p = people.find((x) => x.uid === uid), R = $('#chR', box);
  $('.ib', box).classList.toggle('opened', !!p);
  if (!p) { R.innerHTML = '<p class="empty">학생을 선택하세요.</p>'; return; }
  R.innerHTML = `<div class="ib-h"><button class="xb ib-b" aria-label="목록">${ic('prev')}</button><b>${esc(p.name)}</b><span class="kind">${esc(p.sid)}${p.cls ? ' · ' + esc(p.cls) : ''}</span></div><div class="ch"></div>`;
  $('.ib-b', R).onclick = () => { cur = null; pick(null, true); list(); };
  chat = mountChat($('.ch', R), { uid, me: 't', names: { s: p.name, t: '박근영' }, empty: '주고받은 메시지가 없습니다.', onRead: () => { if (unread(uid)) set(r(`chatmeta/${uid}/tread`), serverTimestamp()).catch(() => {}); } });
  if (!quiet) moveIn($('.ch', R)); chat.focus(); list();
}
