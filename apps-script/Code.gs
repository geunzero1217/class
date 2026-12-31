// 학생 제출물을 선생님 드라이브에 옮기는 프로그램 (Apps Script)
// ① sync: 5분마다 스스로 실행. Firebase 의 '옮길 목록'(subq)을 보고 드라이브에 저장한 뒤 사이트의 파일을 지움
// ② doPost: 관리 화면의 [지금 저장]. 요청마다 Firebase 로그인 토큰으로 선생님인지 확인
// 학생은 이 프로그램을 부르지 않음 → 여기가 느리거나 멈춰도 학생 제출에는 영향 없음
// 처음 한 번: 편집기에서 setup 실행 → 기록에 나온 번호를 Firebase robots/{번호} = true 로 등록
var DB = 'https://ssaem-class-5726-default-rtdb.asia-southeast1.firebasedatabase.app/';
var AUTH = 'https://identitytoolkit.googleapis.com/v1/accounts:', KEY = 'AIzaSyADwOKcRFH2jKax51MB42JvgmAiMU9ku6Q';   // 웹페이지에도 들어 있는 공개 값
var ROOT = '가림고 정보 수업', FOLDER = 'application/vnd.google-apps.folder', MAX = 10 * 1000 * 1000, OLD = '[이전 제출] ';

function doGet() { return out({ ok: true, app: 'class-drive' }); }

function doPost(e) {
  try {
    var q = JSON.parse(e.postData.contents);
    if (q.op !== 'put' || !Array.isArray(q.dirs) || q.dirs.length > 5 || !q.key) throw new Error('bad');
    teacher(q.token);
    return out({ ok: true, id: put(q, Utilities.base64Decode(String(q.data || ''))) });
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

/* ── 자동 저장 ── */
/** 처음 한 번 실행. 자동 저장 전용 계정을 만들고(비밀번호는 이 프로그램 안에만 저장) 5분마다 실행되게 함 */
function setup() {
  var p = PropertiesService.getScriptProperties();
  if (!p.getProperty('email')) {
    var email = 'drive-' + Utilities.getUuid().slice(0, 8) + '@robot.invalid', pw = Utilities.getUuid() + Utilities.getUuid();
    account('signUp', email, pw); p.setProperties({ email: email, pw: pw });
  }
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'sync') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('sync').timeBased().everyMinutes(5).create();
  console.log('자동 저장 계정 번호: ' + account('signInWithPassword', p.getProperty('email'), p.getProperty('pw')).localId);
}
function account(op, email, pw) {
  var res = UrlFetchApp.fetch(AUTH + op + '?key=' + KEY, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ email: email, password: pw, returnSecureToken: true }), muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('자동 저장 계정 ' + op + ' 실패 ' + res.getResponseCode());
  return JSON.parse(res.getContentText());
}
function sync() {
  var one = LockService.getUserLock(); if (!one.tryLock(100)) return;   // 앞의 실행이 아직 안 끝났으면 다음 차례에
  var end = Date.now() + 4 * 60000, left = 0, bad = 0;
  try {
    var p = PropertiesService.getScriptProperties(), token = account('signInWithPassword', p.getProperty('email'), p.getProperty('pw')).idToken;
    var get = function (path) { return JSON.parse(ask(token, path)); }, patch = function (u) { ask(token, '', 'patch', u); };
    var todo = [], q = get('subq') || {};
    Object.keys(q).forEach(function (c) { Object.keys(q[c]).forEach(function (t) { Object.keys(q[c][t]).forEach(function (u) { todo.push([c, t, u]); }); }); });
    todo.forEach(function (x) {
      if (Date.now() > end) { left++; return; }
      try { move(x, get, patch, token); } catch (er) { bad++; console.warn(x.join('/') + ' ' + (er && er.message)); }   // 한 명이 안 돼도 나머지는 계속. 안 된 것은 다음에 다시
    });
    patch({ drivesync: { at: { '.sv': 'timestamp' }, left: left + bad } });
  } finally { one.releaseLock(); }
}
function move(x, get, patch, token) {
  var path = x.join('/'), v = get('subs/' + path), done = {}; done['subq/' + path] = null;
  if (!v || v.got) { patch(done); return; }   // 제출을 취소했거나 이미 저장됨
  var title = get('posts/' + x[0] + '/' + x[1] + '/t'), cls = get('classes/' + x[0] + '/name');
  if (!title || !cls) { patch(done); return; }
  var to = { dirs: [cls, title + ' (' + x[1].slice(-4) + ')', v.sid + ' ' + v.name], sub: path, at: v.at };
  Object.keys(v.files || {}).forEach(function (k) {
    var f = v.files[k], urls = [], b64 = '';
    for (var i = 0; i < f.n; i++) urls.push(DB + 'subdata/' + path + '/' + k + '/c' + i + '.json?auth=' + token);
    for (i = 0; i < urls.length; i += 6) UrlFetchApp.fetchAll(urls.slice(i, i + 6).map(function (u) { return { url: u, muteHttpExceptions: true }; })).forEach(function (r) {
      var c = r.getResponseCode() === 200 && JSON.parse(r.getContentText()); if (!c) throw new Error('조각을 읽지 못함'); b64 += c;   // 조각은 3의 배수 크기라 그대로 이어 붙일 수 있음
    });
    var bytes = Utilities.base64Decode(b64); if (bytes.length !== f.size) throw new Error('크기가 다름');
    done['subs/' + path + '/files/' + k + '/d'] = put(with_(to, path + '/' + v.at + '/' + k, f.name), bytes);
  });
  if (v.text) put(with_(to, path + '/' + v.at + '/text', '제출 내용.txt'), Utilities.newBlob('\ufeff' + v.text.replace(/\r?\n/g, '\r\n')).getBytes());
  if (get('subs/' + path + '/at') !== v.at) return;   // 저장하는 사이에 취소했거나 다시 제출함 → 사이트의 것은 그대로 두고 다음 차례에
  done['subs/' + path + '/got'] = Date.now(); done['subdata/' + path] = null;
  patch(done);
}
function with_(to, key, name) { return { dirs: to.dirs, sub: to.sub, at: to.at, key: key, name: name }; }
function ask(token, path, method, body) {
  var o = { method: method || 'get', muteHttpExceptions: true }; if (body) { o.contentType = 'application/json'; o.payload = JSON.stringify(body); }
  var res = UrlFetchApp.fetch(DB + path + '.json?auth=' + token, o);
  if (res.getResponseCode() !== 200) throw new Error((path || '쓰기') + ' ' + res.getResponseCode());
  return res.getContentText();
}

/* ── 드라이브에 넣기 ── */
function put(q, bytes) {
  var name = clean(q.name, 150), names = [ROOT].concat(q.dirs.map(function (d) { return clean(d, 90); })), t = tag(q.key);
  if (!bytes.length || bytes.length > MAX) throw new Error('size');
  var lock = LockService.getScriptLock(); lock.waitLock(50000);
  try {
    var old = find('file', t); if (old) return old;   // 응답이 끊겨 다시 보낸 것이면 먼저 저장한 것을 그대로 씀
    var parent = 'root', path = '';
    names.forEach(function (n) {
      path += '/' + n; var d = tag(path);
      parent = find('dir', d) || Drive.Files.create({ name: n, mimeType: FOLDER, parents: [parent], appProperties: { dir: d } }, null, { fields: 'id' }).id;
    });
    var props = { file: t };
    if (q.sub && q.at) {   // 취소하고 다시 제출한 경우: 먼저 저장된 파일은 지우지 않고 이름 앞에 표시만 함
      props.sub = tag(q.sub); props.at = String(q.at);
      (Drive.Files.list({ q: has('sub', props.sub), fields: 'files(id,name,appProperties)' }).files || []).forEach(function (f) {
        if (f.appProperties.at !== props.at && f.name.indexOf(OLD) !== 0) Drive.Files.update({ name: OLD + f.name }, f.id);
      });
    }
    return Drive.Files.create({ name: name, parents: [parent], appProperties: props }, Utilities.newBlob(bytes, 'application/octet-stream', name), { fields: 'id' }).id;
  } finally { lock.releaseLock(); }
}
function find(k, v) {
  var f = Drive.Files.list({ q: has(k, v), fields: 'files(id)' }).files;
  return f && f.length ? f[0].id : null;
}
function has(k, v) { return "trashed = false and appProperties has { key='" + k + "' and value='" + v + "' }"; }
function tag(key) { return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(key), Utilities.Charset.UTF_8)).slice(0, 40); }
function clean(s, n) { return String(s || '').replace(/[\\\/:*?"<>|\u0000-\u001f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '_').trim().slice(-n) || '이름 없음'; }
