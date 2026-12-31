// 학생 계정 만들기·비밀번호 초기화 (관리 화면에서만 씀)
// 다른 사람의 비밀번호를 바꾸는 일은 이 Firebase 프로젝트 주인의 구글 허락이 있어야만 된다.
// 허락(토큰)은 팝업으로 받아 이 창의 메모리에만 두고, 저장하지 않는다. 약 1시간 뒤 저절로 끝난다.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { initializeAuth, inMemoryPersistence, browserPopupRedirectResolver, signInWithPopup, GoogleAuthProvider } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { firebaseConfig } from './firebase-config.js';
import { EMU, PROJECT, r, get, set, update, serverTimestamp, normName, studentEmail } from './fb.js';

const API = (EMU ? 'http://127.0.0.1:9099/' : 'https://') + 'identitytoolkit.googleapis.com/v1/projects/' + PROJECT + '/accounts';
let token = null, tokenUntil = 0, tokenApp = null;

async function adminToken() {
  if (EMU) return 'owner';
  if (token && Date.now() < tokenUntil) return token;
  tokenApp ||= initializeAuth(initializeApp(firebaseConfig, 'account-admin'), { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });
  const p = new GoogleAuthProvider();
  p.addScope('https://www.googleapis.com/auth/identitytoolkit');
  p.setCustomParameters({ prompt: 'select_account' });
  let res;
  try { res = await signInWithPopup(tokenApp, p); }
  catch (er) {
    throw new Error(er.code === 'auth/popup-blocked' ? '팝업이 막혔어요. 주소창 오른쪽에서 팝업을 허용하고 다시 눌러 주세요.'
      : er.code === 'auth/popup-closed-by-user' || er.code === 'auth/cancelled-popup-request' ? '구글 확인 창이 닫혔어요. 다시 눌러 주세요.' : '구글 확인을 하지 못했어요: ' + er.message);
  }
  token = GoogleAuthProvider.credentialFromResult(res).accessToken; tokenUntil = Date.now() + 50 * 60000;
  return token;
}
async function call(path, body) {
  const t = await adminToken();
  const res = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify(body) });
  const v = await res.json().catch(() => ({}));
  if (res.ok) return v;
  const code = (v.error && v.error.message) || String(res.status);
  if (res.status === 401 || res.status === 403) { token = null; throw new Error('이 구글 계정으로는 학생 계정을 관리할 수 없어요. Firebase 프로젝트를 만든 구글 계정을 골라 주세요.\n(' + code + ')'); }
  const er = new Error(code); er.code = code; throw er;
}

/** 헷갈리는 글자(0 o 1 l i)를 뺀 무작위 8글자 */
export function randomPassword() {
  const A = 'abcdefghjkmnpqrstuvwxyz23456789', out = [];
  while (out.length < 8) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && out.length < 8) out.push(A[b % 31]);
  return out.join('');
}
export async function listAccounts() {
  const v = (await get(r('accounts'))).val() || {};
  return Object.entries(v).map(([uid, a]) => ({ uid, ...a }));
}
const setPw = (localId, password) => call(':update', { localId, password, validSince: String(Math.floor(Date.now() / 1000)) });

async function createOne(s, year) {
  const email = studentEmail(year, s.sid), pw = randomPassword();
  let uid;
  try { uid = (await call('', { email, password: pw })).localId; }
  catch (er) {
    if (!/^EMAIL_EXISTS|^DUPLICATE_EMAIL/.test(er.code || '')) throw er;
    // 예전에 만들다 만 계정이거나 누가 먼저 만들어 둔 계정: 비밀번호를 새로 바꿔 선생님 것으로 만든다
    const found = (await call(':lookup', { email: [email] })).users;
    if (!found || !found[0]) throw er;
    uid = found[0].localId; await setPw(uid, pw);
  }
  await set(r('accounts/' + uid), { sid: String(s.sid), name: s.name, n: normName(s.name), year, must: true, at: serverTimestamp() });
  return { sid: s.sid, name: s.name, pw };
}
/** 학생 여러 명의 계정을 한꺼번에 만든다. 일부가 실패해도 만든 것은 돌려준다 */
export async function createAccounts(students, year, onProgress) {
  await adminToken();
  const queue = [...students], made = [], failed = [];
  let stop = false;
  const work = async () => {
    while (queue.length && !stop) {
      const s = queue.shift();
      try { made.push(await createOne(s, year)); }
      catch (er) { failed.push({ sid: s.sid, why: er.message }); if (!er.code) stop = true; }
      onProgress && onProgress(`만드는 중 ${made.length}/${students.length}`);
    }
  };
  await Promise.all([1, 2, 3, 4].map(work));
  made.sort((a, b) => String(a.sid).localeCompare(String(b.sid)));
  return { made, failed };
}
export async function resetPassword(uid) {
  const pw = randomPassword();
  await update(r('accounts/' + uid), { must: true });
  await setPw(uid, pw);
  return pw;
}
