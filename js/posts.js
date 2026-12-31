// 공지·과제 공통 (학생 화면 js/home.js, 관리 화면 js/posts-admin.js)
// posts/{cid}/{pid} 글 · postfiles/{fid} 첨부 파일 내용 · subs/{cid}/{pid}/{uid} 제출 · subdata/… 제출 파일 내용(드라이브로 옮기면 지움) · feedback/… 피드백
import { r, get, set, update, auth } from './fb.js';
import { DRIVE_URL } from './firebase-config.js';
import { toB64, fromB64, CHUNK, MB, fmtSize, isRunnable } from './p2p.js';
export { fmtSize, isRunnable };

export const ATT_MAX = 10 * MB;          // 첨부 파일 한 개
export const SUB_MAX = 10 * MB, SUB_N = 3; // 제출 파일 한 개, 개수 (규칙과 같아야 함)

/** 파일을 조각내어 path/c0, c1… 에 올림. 반환: 조각 수 */
export async function putFile(path, file, onProgress = () => {}) {
  const u8 = new Uint8Array(await file.arrayBuffer()), n = Math.ceil(u8.length / CHUNK);
  for (let i = 0; i < n; i++) { onProgress(i / n); await set(r(`${path}/c${i}`), toB64(u8.subarray(i * CHUNK, (i + 1) * CHUNK))); }
  onProgress(1); return n;
}
export async function takeFile(path, meta, onProgress = () => {}) {
  const out = []; let size = 0;
  for (let i = 0; i < meta.n; i++) { onProgress(i / meta.n); const b = fromB64((await get(r(`${path}/c${i}`))).val()); size += b.length; out.push(b); }
  if (size !== meta.size) throw new Error('파일이 완전하지 않습니다.');
  onProgress(1); return out;
}
export function saveAs(parts, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(parts, { type: 'application/octet-stream' }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
/** 선생님 드라이브에 저장 (관리 화면에서만 씀). 구글이 가끔 응답 없이 멈춰서 60초에 끊고 다시 보냄. 같은 key 는 두 번 저장되지 않음 */
export async function drive(body) {
  for (let i = 0; ; i++) {
    let res;
    try {
      const token = await auth.currentUser.getIdToken();
      // text/plain 이어야 브라우저가 사전 확인 요청(Apps Script 가 못 받음)을 보내지 않음
      const x = await fetch(DRIVE_URL, { method: 'POST', body: JSON.stringify({ ...body, token }), signal: AbortSignal.timeout(60000), headers: { 'Content-Type': 'text/plain;charset=utf-8' } });
      res = await x.json();
    } catch (_) { res = { ok: false, error: 'busy' }; }
    if (res.ok) return res;
    if (res.error !== 'busy' || i >= 3) throw Object.assign(new Error(res.error), { drive: res.error });
    await new Promise((ok) => setTimeout(ok, 1500 * (i + 1) + Math.random() * 3000));
  }
}
/** 줄바꿈을 살리고 주소를 링크로 (먼저 esc 로 막은 뒤) */
export const bodyHtml = (s) => esc(s).replace(/https?:\/\/[^\s<]+/g, (u) => { const m = u.match(/^(.*?)((?:[.,)\]]|&quot;|&#39;)*)$/); return `<a href="${m[1]}" target="_blank" rel="noopener noreferrer">${m[1]}</a>${m[2]}`; });

export const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
export const fmtDay = (ms) => { const d = new Date(ms); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${'일월화수목금토'[d.getDay()]})`; };
export const fmtClock = (ms) => new Date(ms).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
export const isLate = (post, sub) => !!(post.due && sub.at > post.due);

/** 글 지우기 (제출물·피드백 포함). 첨부 파일은 다른 반에서 안 쓸 때만 지움 */
export async function deletePost(cid, pid) {
  const p = (await get(r(`posts/${cid}/${pid}`))).val();
  const u = { [`posts/${cid}/${pid}`]: null, [`subs/${cid}/${pid}`]: null, [`subdata/${cid}/${pid}`]: null, [`feedback/${cid}/${pid}`]: null, [`subq/${cid}/${pid}`]: null };
  for (const fid of Object.keys((p && p.files) || {})) await dropFile(fid, cid, pid, u);
  await update(r(''), u);
}
export async function dropFile(fid, cid, pid, u) {
  const use = (await get(r('postuse/' + fid))).val() || {}, me = `${cid}_${pid}`;
  u[`postuse/${fid}/${me}`] = null;
  if (!Object.keys(use).some((k) => k !== me)) u[`postfiles/${fid}`] = null;
}
export async function deleteClassPosts(cid) {
  for (const pid of Object.keys((await get(r('posts/' + cid))).val() || {})) await deletePost(cid, pid);
}
/** 학생이 자기 반을 찾을 수 있게: enroll/{학년도}/s{학번}/{cid} */
export async function syncEnroll(cid, year, roster) {
  if (!year) return;
  const u = {}; for (const k of Object.keys(roster || {})) u[`enroll/${year}/${k}/${cid}`] = true;
  if (Object.keys(u).length) await update(r(''), u);
}
