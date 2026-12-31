// 학생 제출물을 선생님 드라이브에 옮기는 프로그램 (Apps Script 웹 앱)
// 관리 화면만 부름. 학생은 못 씀 → 학생 제출은 Firebase 가 받으므로 여기가 느리거나 멈춰도 제출에는 영향 없음
// 실행: 나(선생님) · 액세스: 모든 사용자. 요청마다 Firebase 로그인 토큰으로 선생님인지 확인
var DB = 'https://ssaem-class-5726-default-rtdb.asia-southeast1.firebasedatabase.app/';
var ROOT = '가림고 정보 수업', FOLDER = 'application/vnd.google-apps.folder', MAX = 10 * 1000 * 1000;

function doGet() { return out({ ok: true, app: 'class-drive' }); }

function doPost(e) {
  try {
    var q = JSON.parse(e.postData.contents);
    if (q.op !== 'put' || !Array.isArray(q.dirs) || q.dirs.length > 5 || !q.key) throw new Error('bad');
    teacher(q.token);
    return out({ ok: true, id: put(q) });
  } catch (er) {
    console.warn(er && er.message);
    return out({ ok: false, error: ['auth', 'size', 'bad'].indexOf(er.message) >= 0 ? er.message : 'busy' });
  }
}
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** teachers 목록은 선생님만 읽을 수 있음(보안 규칙). 가짜 토큰이나 학생 토큰이면 Firebase 가 거절함 */
function teacher(token) {
  if (!token) throw new Error('auth');
  var res = UrlFetchApp.fetch(DB + 'teachers.json?shallow=true&auth=' + encodeURIComponent(token), { muteHttpExceptions: true }), c = res.getResponseCode();
  if (c === 400 || c === 401 || c === 403) throw new Error('auth');
  if (c !== 200) throw new Error('busy');
  if (!JSON.parse(res.getContentText())) throw new Error('auth');
}
function put(q) {
  var name = clean(q.name, 150), names = [ROOT].concat(q.dirs.map(function (d) { return clean(d, 90); })), t = tag(q.key);
  var bytes = Utilities.base64Decode(String(q.data || '')); if (!bytes.length || bytes.length > MAX) throw new Error('size');
  var lock = LockService.getScriptLock(); lock.waitLock(50000);
  try {
    var old = find('file', t); if (old) return old;   // 응답이 끊겨 다시 보낸 것이면 먼저 저장한 것을 그대로 씀
    var parent = 'root', path = '';
    names.forEach(function (n) {
      path += '/' + n; var d = tag(path);
      parent = find('dir', d) || Drive.Files.create({ name: n, mimeType: FOLDER, parents: [parent], appProperties: { dir: d } }, null, { fields: 'id' }).id;
    });
    return Drive.Files.create({ name: name, parents: [parent], appProperties: { file: t } }, Utilities.newBlob(bytes, 'application/octet-stream', name), { fields: 'id' }).id;
  } finally { lock.releaseLock(); }
}
function find(k, v) {
  var f = Drive.Files.list({ q: "trashed = false and appProperties has { key='" + k + "' and value='" + v + "' }", fields: 'files(id)' }).files;
  return f && f.length ? f[0].id : null;
}
function tag(key) { return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(key), Utilities.Charset.UTF_8)).slice(0, 40); }
function clean(s, n) { return String(s || '').replace(/[\\\/:*?"<>|\u0000-\u001f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '_').trim().slice(-n) || '이름 없음'; }
