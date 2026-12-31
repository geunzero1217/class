// 드라이브 자동 저장 시험: apps-script/Code.gs 를 가짜 구글 서비스로 실행해 가짜 서버(에뮬레이터)의 제출물을 옮겨 봄
// 먼저: firebase emulators:start --only auth,database --project demo-class · 실행: node tests/drive-sync.mjs
import vm from 'node:vm'; import { readFileSync } from 'node:fs'; import { createHash, randomUUID, randomBytes } from 'node:crypto'; import { execFileSync } from 'node:child_process';
const A = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:', D = 'http://127.0.0.1:9000/', NS = 'ns=demo-class-default-rtdb';
let fail = null;   // 드라이브 오류 흉내
const files = [], props = {}, triggers = [], log = [];
const http = (u, o = {}) => {   // Apps Script 처럼 기다리는 요청
  if (u.startsWith(D)) u += (u.includes('?') ? '&' : '?') + NS;
  const a = ['-s', '-g', '-X', (o.method || 'get').toUpperCase(), '-w', '\n%{http_code}', u]; if (o.payload) a.push('-H', 'Content-Type: application/json', '--data-binary', '@-');
  const s = execFileSync('curl', a, { input: o.payload || '', maxBuffer: 1e8 }).toString(), i = s.lastIndexOf('\n');
  return { getResponseCode: () => +s.slice(i + 1), getContentText: () => s.slice(0, i) };
};
const lock = { tryLock: () => true, waitLock() {}, releaseLock() {} };
const g = {
  console: { log: (m) => log.push(m), warn: (m) => log.push('경고 ' + m) }, JSON, Date, Object, String, Array, Error, encodeURIComponent,
  UrlFetchApp: { fetch: http, fetchAll: (l) => l.map((x) => http(x.url, x)) }, LockService: { getUserLock: () => lock, getScriptLock: () => lock },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperties: (o) => Object.assign(props, o) }) },
  ScriptApp: { getProjectTriggers: () => triggers.map((h) => ({ getHandlerFunction: () => h, h })), deleteTrigger: (t) => triggers.splice(triggers.indexOf(t.h), 1), newTrigger: (h) => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => triggers.push(h) }) }) }) },
  Utilities: { getUuid: randomUUID, base64Decode: (s) => Buffer.from(s, 'base64'), base64EncodeWebSafe: (b) => b.toString('base64url'), computeDigest: (_, s) => createHash('sha256').update(s).digest(), DigestAlgorithm: {}, Charset: {}, newBlob: (b, t, n) => ({ getBytes: () => Buffer.from(b), b: Buffer.from(b), n }) },
  Drive: { Files: {
    list: ({ q }) => { const m = q.match(/key='(\w+)' and value='([^']+)'/); return { files: files.filter((f) => f.appProperties[m[1]] === m[2]) }; },
    create: (f, blob) => { if (blob && fail && fail(f)) throw new Error('드라이브 멈춤'); const x = { ...f, id: 'id' + files.length, data: blob && blob.b }; files.push(x); return x; },
    update: (x, id) => Object.assign(files.find((f) => f.id === id), x) } },
};
vm.createContext(g); vm.runInContext(readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8').replace(/var DB = '[^']+'/, `var DB = '${D}'`).replace(/var AUTH = '[^']+'/, `var AUTH = '${A}'`), g);
let ok = 0, bad = 0; const t = (n, c) => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n); };
const own = async (m, p, v) => (await fetch(`${D}${p}.json?${NS}`, { method: m, headers: { Authorization: 'Bearer owner' }, body: v === undefined ? undefined : JSON.stringify(v) })).json();
const path = (f) => { const p = []; for (let x = f; x; x = files.find((y) => y.id === x.parents[0])) p.unshift(x.name); return p.join('/'); };
await own('PUT', '', { classes: { c1: { name: '1학년 1반' } }, posts: { c1: { taskAbcd: { k: 'task', t: '센서 값 정리' } } } });
g.setup(); const uid = log.join().match(/번호: (\S+)/)[1]; g.setup();
t('여러 번 실행해도 예약은 하나', triggers.length === 1 && triggers[0] === 'sync');
let threw = false; try { g.sync(); } catch (_) { threw = true; } t('등록하기 전에는 아무것도 못 함', threw);
await own('PUT', 'robots/' + uid, true);
const CH = 600000, big = randomBytes(10000000);
async function hand(u, sid, at, buf, text) {
  const n = Math.ceil(buf.length / CH), c = {}; for (let i = 0; i < n; i++) c['c' + i] = buf.subarray(i * CH, (i + 1) * CH).toString('base64');
  await own('PUT', `subdata/c1/taskAbcd/${u}/f0`, c); await own('PUT', `subs/c1/taskAbcd/${u}`, { sid, name: '김하늘', at, text, files: { f0: { name: '보고서.pdf', size: buf.length, n } } }); await own('PUT', `subq/c1/taskAbcd/${u}`, true);
}
await hand('u1', '90101', 111, big, '첫 줄\n둘째 줄'); await hand('u2', '90102', 112, Buffer.from('작은 파일')); await own('PUT', 'subq/c1/taskAbcd/u3', true);
let once = 0; fail = (f) => f.name === '보고서.pdf' && !once++; g.sync(); fail = null;
let one = await own('GET', 'subs/c1/taskAbcd/u1'), two = await own('GET', 'subs/c1/taskAbcd/u2');
t('드라이브가 한 번 멈춰도 다른 학생 것은 저장', !one.got && two.got && files.some((f) => f.data && f.data.toString() === '작은 파일'));
t('저장 못 한 것은 사이트에 그대로', (await own('GET', 'subdata/c1/taskAbcd/u1/f0/c16')) !== null && (await own('GET', 'drivesync/left')) === 1);
t('취소한 제출은 목록에서 뺌', (await own('GET', 'subq/c1/taskAbcd/u3')) === null);
g.sync(); one = await own('GET', 'subs/c1/taskAbcd/u1'); const f1 = files.find((f) => f.id === one.files.f0.d);
t('다음 차례에 10MB 파일이 똑같이 저장됨', !!one.got && f1.data.equals(big)); t('폴더가 반/과제/학생으로 나뉨: ' + path(f1), path(f1) === '가림고 정보 수업/1학년 1반/센서 값 정리 (Abcd)/90101 김하늘/보고서.pdf');
t('글도 저장됨', files.some((f) => f.name === '제출 내용.txt' && f.data.toString() === '\ufeff첫 줄\r\n둘째 줄')); t('저장 뒤 사이트의 파일과 목록이 비워짐', (await own('GET', 'subdata')) === null && (await own('GET', 'subq')) === null);
const n = files.length; g.sync(); t('할 일이 없으면 아무것도 안 함', files.length === n);
await hand('u1', '90101', 222, Buffer.from('고친 파일')); g.sync();
t('다시 제출하면 예전 파일에 표시', f1.name === '[이전 제출] 보고서.pdf' && files.some((f) => f.name === '보고서.pdf' && f.data.toString() === '고친 파일'));
console.log(`\n통과 ${ok}, 실패 ${bad}`); if (log.some((x) => x.startsWith('경고'))) console.log(log.filter((x) => x.startsWith('경고')).join('\n')); process.exitCode = bad ? 1 : 0;
