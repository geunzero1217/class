// 보안 규칙 시험 (가짜 서버에서만). 먼저: firebase emulators:start --only auth,database --project demo-class
// 실행: node tests/rules-login.mjs
const A = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1', D = 'http://127.0.0.1:9000', NS = 'ns=demo-class-default-rtdb';
const J = { 'Content-Type': 'application/json' }, OWN = { ...J, Authorization: 'Bearer owner' };
const post = async (u, b, h = J) => { const r = await fetch(u, { method: 'POST', headers: h, body: JSON.stringify(b) }); const v = await r.json(); if (!r.ok) throw new Error(u + ' ' + JSON.stringify(v)); return v; };
const db = async (m, p, tok, body) => (await fetch(`${D}/${p}.json?${NS}${tok ? '&auth=' + tok : ''}`, { method: m, headers: tok ? J : OWN, body: body === undefined ? undefined : JSON.stringify(body) }));
const admin = async (p, v) => { const r = await db('PUT', p, null, v); if (!r.ok) throw new Error(await r.text()); };
let ok = 0, bad = 0;
const t = (n, c) => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n); };
const can = async (n, m, p, tok, b) => t('됨   ' + n, (await db(m, p, tok, b)).ok);
const no = async (n, m, p, tok, b) => t('막힘 ' + n, (await db(m, p, tok, b)).status === 401);

await fetch(`http://127.0.0.1:9099/emulator/v1/projects/demo-class/accounts`, { method: 'DELETE', headers: OWN });
await admin('', null);
const mk = async (sid) => { const e = `y2026-${sid}@student.invalid`; await post(`${A}/projects/demo-class/accounts`, { email: e, password: 'abcd2345' }, OWN); return post(`${A}/accounts:signInWithPassword?key=x`, { email: e, password: 'abcd2345', returnSecureToken: true }); };
const a = await mk('90101'), b = await mk('90102'), m = await mk('90103'), other = await mk('90201');
const self = await post(`${A}/accounts:signUp?key=x`, { email: 'y2026-90199@student.invalid', password: 'abcd2345', returnSecureToken: true });
const anon = await post(`${A}/accounts:signUp?key=x`, { returnSecureToken: true });
const mon = await post(`${A}/accounts:signUp?key=x`, { returnSecureToken: true });
const tea = await post(`${A}/accounts:signInWithIdp?key=x`, { requestUri: 'http://localhost', returnSecureToken: true, postBody: 'providerId=google.com&id_token=' + encodeURIComponent(JSON.stringify({ sub: 't1', email: 't@example.com', email_verified: true })) });
const acc = (sid, n, x = {}) => ({ sid, n, name: n, year: 2026, ...x });
await admin('', {
  teachers: { [tea.localId]: { email: 't@example.com' } },
  classes: { c1: { name: 'zzTest', year: 2026 }, c2: { name: 'zzOther', year: 2026 }, cOld: { name: 'zzOld', year: 2025 } },
  rosters: { c1: { s90101: { sid: '90101', name: '가', n: '가' }, s90102: { sid: '90102', name: '나', n: '나' }, s90103: { sid: '90103', name: '다', n: '다' } }, c2: { s90201: { sid: '90201', name: '라', n: '라' } }, cOld: { s90101: { sid: '90101', name: '가', n: '가' } } },
  accounts: { [a.localId]: acc('90101', '가'), [b.localId]: acc('90102', '나'), [m.localId]: acc('90103', '다', { must: true }), [other.localId]: acc('90201', '라') },
  lessons: { l1: { cid: 'c1', status: 'open', code: '123456' }, l2: { cid: 'c1', status: 'closed', code: '222222' }, lOld: { cid: 'cOld', status: 'open', code: '333333' } },
  codes: { 123456: 'l1', 333333: 'lOld' }, current: { lid: 'l1', cid: 'c1' }, displayKey: 'KEY',
  live: { l1: { mode: 'deck' } }, decks: { c1: { d1: { name: 'x' } } }, slides: { d1: { p0: 'img' } }, att: { l1: { s90101: { away: 1 } } },
});
const mem = (sid, n, x = {}) => ({ sid, n, name: n, code: '123456', at: { '.sv': 'timestamp' }, ...x });
const T = (u) => u.idToken;

// 구글 계정을 연결한 학생: 같은 uid, 로그인 방법만 google.com
const idp = (sub, email, x = {}) => post(`${A}/accounts:signInWithIdp?key=x`, { requestUri: 'http://localhost', returnSecureToken: true, postBody: 'providerId=google.com&id_token=' + encodeURIComponent(JSON.stringify({ sub, email, email_verified: true })), ...x });
await idp('gb', 'b@icedu.kr', { idToken: b.idToken }); await idp('gm', 'm@icedu.kr', { idToken: m.idToken });
const gb = await idp('gb', 'b@icedu.kr'), gm = await idp('gm', 'm@icedu.kr'), gx = await idp('gx', 'x@icedu.kr');
t('됨   연결한 구글로 로그인하면 같은 계정', gb.localId === b.localId && gm.localId === m.localId);
await can('연결한 구글로 로그인한 학생이 코드 확인', 'GET', 'codes/123456', T(gb));
await can('연결한 구글로 로그인한 학생이 자기 반 과제 읽기', 'GET', 'posts/c1', T(gb));
await no('연결한 구글로 로그인한 학생이 다른 반 과제 읽기', 'GET', 'posts/c2', T(gb));
await no('연결한 구글로 로그인한 학생이 명단 읽기', 'GET', 'rosters', T(gb));
await no('연결한 구글로 로그인한 학생이 남의 계정 읽기', 'GET', `accounts/${a.localId}`, T(gb));
await no('구글로 들어와도 첫 비밀번호 안 바꾼 학생은 막힘', 'GET', 'codes/123456', T(gm));
for (const p of ['codes/123456', 'posts/c1', 'accounts', 'live/l1', 'current']) await no('등록 안 된 구글 계정이 읽기: ' + p, 'GET', p, T(gx));
await no('등록 안 된 구글 계정이 입장', 'PUT', `members/l1/${gx.localId}`, T(gx), mem('90101', '가'));
await no('등록 안 된 구글 계정이 스스로 등록', 'PUT', `accounts/${gx.localId}`, T(gx), acc('90101', '가'));
await no('등록 안 된 구글 계정이 선생님 되기', 'PUT', `teachers/${gx.localId}`, T(gx), { email: 'x@icedu.kr' });

await can('등록된 학생이 코드 확인', 'GET', 'codes/123456', T(a));
await no('익명이 코드 확인', 'GET', 'codes/123456', T(anon));
await no('스스로 만든 계정이 코드 확인', 'GET', 'codes/123456', T(self));
await no('첫 비밀번호 안 바꾼 학생이 코드 확인', 'GET', 'codes/123456', T(m));
await no('코드 목록 전체 읽기', 'GET', 'codes', T(a));
await no('틀린 코드로 입장', 'PUT', `members/l1/${a.localId}`, T(a), mem('90101', '가', { code: '000000' }));
await no('코드 없이 입장', 'PUT', `members/l1/${a.localId}`, T(a), mem('90101', '가', { code: null }));
await no('친구 이름으로 입장', 'PUT', `members/l1/${a.localId}`, T(a), mem('90102', '나'));
await no('다른 반 학생 입장', 'PUT', `members/l1/${other.localId}`, T(other), mem('90201', '라'));
await no('끝난 수업 입장', 'PUT', `members/l2/${a.localId}`, T(a), mem('90101', '가', { code: '222222' }));
await no('지난 학년도 반 입장', 'PUT', `members/lOld/${a.localId}`, T(a), mem('90101', '가', { code: '333333' }));
await no('입장 시각 속이기', 'PUT', `members/l1/${a.localId}`, T(a), mem('90101', '가', { at: 1000 }));
await no('익명 입장', 'PUT', `members/l1/${anon.localId}`, T(anon), mem('90101', '가'));
await no('스스로 만든 계정 입장', 'PUT', `members/l1/${self.localId}`, T(self), mem('90101', '가'));
await no('첫 비밀번호 안 바꾼 학생 입장', 'PUT', `members/l1/${m.localId}`, T(m), mem('90103', '다'));
await no('입장 전 수업 화면 읽기', 'GET', 'live/l1', T(a));
await can('정상 입장', 'PUT', `members/l1/${a.localId}`, T(a), mem('90101', '가'));
await no('입장 기록 고치기', 'PUT', `members/l1/${a.localId}`, T(a), mem('90101', '가'));
await can('입장 후 수업 화면 읽기', 'GET', 'live/l1', T(a));
await can('입장 후 수업 정보 읽기', 'GET', 'lessons/l1', T(a));
await can('접속 상태 쓰기', 'PUT', `presence/l1/${a.localId}`, T(a), { s: 'active' });
await can('자기 계정 읽기', 'GET', `accounts/${a.localId}`, T(a));
await no('남의 계정 읽기', 'GET', `accounts/${b.localId}`, T(a));
await no('계정 전체 읽기', 'GET', 'accounts', T(a));
await no('자기 이름 바꾸기', 'PUT', `accounts/${a.localId}/n`, T(a), '나');
await no('자기 계정 지우기', 'DELETE', `accounts/${a.localId}`, T(a));
await no('스스로 만든 계정이 등록하기', 'PUT', `accounts/${self.localId}`, T(self), acc('90101', '가'));
await no('must 를 다른 값으로', 'PUT', `accounts/${m.localId}/must`, T(m), 'x');
await no('동의 없이 must 지우기', 'DELETE', `accounts/${m.localId}/must`, T(m));
const AG = { v: 1, at: { '.sv': 'timestamp' } };
await no('남의 동의 적기', 'PUT', `accounts/${m.localId}/agree`, T(a), AG);
await no('등록 안 된 계정이 동의 적기', 'PUT', `accounts/${self.localId}/agree`, T(self), AG);
await no('동의 시각 속이기', 'PUT', `accounts/${m.localId}/agree`, T(m), { v: 1, at: 1 });
await no('동의에 다른 값 넣기', 'PUT', `accounts/${m.localId}/agree`, T(m), { ...AG, x: 1 });
await can('내 동의 적기', 'PUT', `accounts/${m.localId}/agree`, T(m), AG);
await no('동의 지우기', 'DELETE', `accounts/${m.localId}/agree`, T(m));
await can('비밀번호 바꾼 뒤 must 지우기', 'DELETE', `accounts/${m.localId}/must`, T(m));
await no('남의 must 지우기', 'DELETE', `accounts/${m.localId}/must`, T(a));
await no('학생이 선생님 되기', 'PUT', `teachers/${a.localId}`, T(a), { email: 'x' });
for (const p of ['rosters', 'classes', 'att', 'members', 'teachers', 'teacherInvites', 'displayKey', 'lessons', '']) await no('학생이 읽기: ' + (p || '전체'), 'GET', p, T(a));
for (const p of ['accounts', 'slides/d1', 'decks/c1/d1', 'live/l1', 'rosters', '']) { await no('익명이 읽기: ' + (p || '전체'), 'GET', p, T(anon)); await no('스스로 만든 계정이 읽기: ' + (p || '전체'), 'GET', p, T(self)); }
await can('자기 반 자료', 'GET', 'decks/c1/d1', T(a)); await no('남의 반 자료', 'GET', 'decks/c1/d1', T(other)); await can('슬라이드', 'GET', 'slides/d1', T(a));
await can('자리 모니터 열쇠', 'PUT', `viewers/${mon.localId}`, T(mon), 'KEY'); await no('틀린 열쇠', 'PUT', `viewers/${anon.localId}`, T(anon), 'NO');
for (const p of ['current', 'live/l1', 'slides/d1', 'decks/c1/d1']) await can('모니터가 읽기: ' + p, 'GET', p, T(mon));
for (const p of ['accounts', 'members/l1', 'rosters', 'codes/123456']) await no('모니터가 읽기: ' + p, 'GET', p, T(mon));
for (const p of ['accounts', 'rosters', 'members', 'att', 'codes/123456', 'decks/c1/d1', 'slides/d1']) await can('선생님이 읽기: ' + p, 'GET', p, T(tea));
// ── 지금 수업 (자기 반만)
await can('우리 반의 지금 수업', 'GET', 'current', T(a)); await no('다른 반의 지금 수업', 'GET', 'current', T(other));
await no('익명이 지금 수업', 'GET', 'current', T(anon)); await no('스스로 만든 계정이 지금 수업', 'GET', 'current', T(self)); await no('학생이 지금 수업 바꾸기', 'PUT', 'current', T(a), { lid: 'x' });
await admin('current', { lid: 'lOld', cid: 'cOld' }); await no('지난 학년도 반의 지금 수업', 'GET', 'current', T(a));
await admin('current', null); await can('수업이 없을 때', 'GET', 'current', T(other)); await admin('current', { lid: 'l1', cid: 'c1' });
await can('선생님이 계정 등록', 'PUT', 'accounts/zz', T(tea), acc('90104', '마'));

// ── 자료 받기·파일 보내기
const hm = { id: 'x1', name: 'a.txt', size: 10, n: 1 };
await no('받기 꺼짐: 파일 정보 쓰기', 'PUT', `handmeta/l1/${a.localId}`, T(a), hm);
await no('받기 꺼짐: 파일 조각 쓰기', 'PUT', `handdata/l1/${a.localId}/c0`, T(a), 'QUJD');
await admin('live/l1/collect', true);
await can('받기 켜짐: 파일 정보 쓰기', 'PUT', `handmeta/l1/${a.localId}`, T(a), hm);
await can('받기 켜짐: 파일 조각 쓰기', 'PUT', `handdata/l1/${a.localId}/c0`, T(a), 'QUJD');
await no('너무 큰 파일 정보', 'PUT', `handmeta/l1/${a.localId}`, T(a), { ...hm, size: 9e6 });
await no('너무 큰 조각', 'PUT', `handdata/l1/${a.localId}/c0`, T(a), 'A'.repeat(800001));
await no('조각 개수 넘김', 'PUT', `handdata/l1/${a.localId}/c9`, T(a), 'A');
await no('남의 이름으로 내기', 'PUT', `handmeta/l1/${b.localId}`, T(a), hm);
await no('입장 안 한 학생이 내기', 'PUT', `handmeta/l1/${b.localId}`, T(b), hm);
await no('스스로 만든 계정이 내기', 'PUT', `handmeta/l1/${self.localId}`, T(self), hm);
await no('낸 기록 스스로 만들기', 'PUT', `handin/l1/${a.localId}/x1`, T(a), { name: 'a', size: 1, t: 1 });
await can('선생님이 낸 기록 쓰기', 'PUT', `handin/l1/${a.localId}/x1`, T(tea), { name: 'a', size: 1, t: 1 });
await can('선생님이 실패 이유 쓰기', 'PUT', `handmeta/l1/${a.localId}/err`, T(tea), '이유');
await can('자기 낸 기록 읽기', 'GET', `handin/l1/${a.localId}`, T(a));
await admin('members/l1/' + b.localId, mem('90102', '나'));
for (const p of ['handin', 'handmeta', 'handdata', 'frtc']) { await no('남의 것 읽기: ' + p, 'GET', `${p}/l1/${a.localId}`, T(b)); await no('전체 읽기: ' + p, 'GET', `${p}/l1`, T(b)); await no('모니터가 읽기: ' + p, 'GET', `${p}/l1`, T(mon)); }
await can('자기 연결 신호 쓰기', 'PUT', `frtc/l1/${a.localId}`, T(a), { offer: { n: 1, sdp: 'x' } });
await no('남의 연결 신호 쓰기', 'PUT', `frtc/l1/${a.localId}`, T(b), { offer: { n: 1, sdp: 'x' } });
await no('모니터가 연결 신호 쓰기', 'PUT', `frtc/l1/${mon.localId}`, T(mon), { offer: { n: 1, sdp: 'x' } });
await can('다른 길로 받기 요청', 'PUT', `filewant/l1/f1/${a.localId}`, T(a), true);
await no('남의 이름으로 요청', 'PUT', `filewant/l1/f1/${a.localId}`, T(b), true);
await no('학생이 보낸 파일 목록 고치기', 'PUT', 'files/l1/f1', T(a), { name: 'x' });
await no('학생이 받기 켜기', 'PUT', 'live/l1/collect', T(a), true);
// ── 공지·과제
const past = Date.now() - 1e6, soon = Date.now() + 1e8;
await admin('posts/c1', { n1: { k: 'notice', t: '공지', at: 1 }, t1: { k: 'task', t: '과제', at: 1, due: soon }, tOld: { k: 'task', t: '마감', at: 1, due: past }, tLate: { k: 'task', t: '늦게', at: 1, due: past, late: true } });
await admin('postfiles/pf1', { c0: 'QUJD' }); await admin('enroll/2026', { s90101: { c1: true }, s90102: { c1: true } });
const sub = (x = {}) => ({ sid: '90101', name: '가', at: { '.sv': 'timestamp' }, text: '답', files: { f0: { name: 'a.txt', size: 3, n: 1 } }, ...x });
const SP = `subs/c1/t1/${a.localId}`, SD = `subdata/c1/t1/${a.localId}`;
await can('우리 반 글 읽기', 'GET', 'posts/c1', T(a)); await can('첨부 파일 읽기', 'GET', 'postfiles/pf1', T(a)); await can('내 반 찾기', 'GET', 'enroll/2026/s90101', T(a));
await no('남의 반 찾기', 'GET', 'enroll/2026/s90102', T(a)); await no('첨부 파일 전체 목록', 'GET', 'postfiles', T(a)); await no('학생이 글 쓰기', 'PUT', 'posts/c1/x', T(a), { k: 'notice' }); await no('첨부 파일 쓰기', 'PUT', 'postfiles/pf1/c0', T(a), 'x');
for (const [n, u] of [['다른 반', other], ['익명', anon], ['스스로 만든 계정', self], ['모니터', mon]]) { await no(n + ' 글 읽기', 'GET', 'posts/c1', T(u)); await no(n + ' 제출', 'PUT', `subs/c1/t1/${u.localId}`, T(u), sub()); }
await no('익명 첨부 파일', 'GET', 'postfiles/pf1', T(anon)); await no('지난 학년도 반 글', 'GET', 'posts/cOld', T(a));
await can('제출 파일 올리기', 'PUT', SD + '/f0/c0', T(a), 'QUJD'); await no('네 번째 파일', 'PUT', SD + '/f3/c0', T(a), 'QUJD'); await no('파일 조각 넘김', 'PUT', SD + '/f0/c17', T(a), 'QUJD'); await no('큰 조각', 'PUT', SD + '/f0/c0', T(a), 'A'.repeat(800001));
await no('남의 자리에 올리기', 'PUT', `subdata/c1/t1/${b.localId}/f0/c0`, T(a), 'QUJD');
await no('제출 시각 속이기', 'PUT', SP, T(a), sub({ at: 1000 })); await no('남의 학번으로 제출', 'PUT', SP, T(a), sub({ sid: '90102' })); await no('저장됨 표시를 스스로', 'PUT', SP, T(a), sub({ got: 1 })); await no('드라이브 번호를 학생이 적기', 'PUT', SP, T(a), sub({ files: { f0: { name: 'a', size: 1, n: 1, d: 'x' } } })); await no('이상한 칸 추가', 'PUT', SP, T(a), sub({ score: 100 })); await no('너무 긴 글', 'PUT', SP, T(a), sub({ text: 'a'.repeat(5001) }));
await no('공지에 제출', 'PUT', `subs/c1/n1/${a.localId}`, T(a), sub()); await no('없는 과제에 제출', 'PUT', `subs/c1/zz/${a.localId}`, T(a), sub()); await no('마감 후 제출', 'PUT', `subs/c1/tOld/${a.localId}`, T(a), sub()); await can('마감 후 제출 허용', 'PUT', `subs/c1/tLate/${a.localId}`, T(a), sub());
await can('제출', 'PUT', SP, T(a), sub()); await no('제출한 것 몰래 고치기', 'PUT', SP, T(a), sub({ text: '다른 답' })); await no('제출한 파일 몰래 바꾸기', 'PUT', SD + '/f0/c0', T(a), 'WFla');
await can('내 제출 읽기', 'GET', SP, T(a)); await no('친구 제출 읽기', 'GET', SP, T(b)); await no('친구 파일 읽기', 'GET', SD, T(b)); await no('제출 전체 읽기', 'GET', 'subs/c1/t1', T(a)); await no('친구 제출 지우기', 'DELETE', SP, T(b));
await can('선생님이 드라이브 번호 적기', 'PUT', SP + '/files/f0/d', T(tea), 'abc'); await can('선생님이 저장됨 표시', 'PUT', SP + '/got', T(tea), 1); await no('없는 제출에 저장됨 표시', 'PUT', `subs/c1/t1/${b.localId}/got`, T(tea), 1);
await can('제출 취소', 'DELETE', SP, T(a)); await no('학생이 피드백 쓰기', 'PUT', `feedback/c1/t1/${a.localId}`, T(a), { t: 'x' }); await can('선생님 피드백', 'PUT', `feedback/c1/t1/${a.localId}`, T(tea), { t: '좋아요', at: 1 }); await can('내 피드백 읽기', 'GET', `feedback/c1/t1/${a.localId}`, T(a)); await no('친구 피드백 읽기', 'GET', `feedback/c1/t1/${a.localId}`, T(b));
await can('공지 읽은 시각', 'PUT', `seen/${a.localId}`, T(a), { '.sv': 'timestamp' }); await no('남의 읽은 시각', 'GET', `seen/${a.localId}`, T(b)); await no('읽은 시각에 다른 값', 'PUT', `seen/${a.localId}`, T(a), 'x');
// ── 대화
const ct = (f, x = {}) => ({ f, t: '안녕', at: { '.sv': 'timestamp' }, ...x }), cm = (f, x = {}) => ({ f, last: '안녕', at: { '.sv': 'timestamp' }, ...x }), CA = `chats/${a.localId}`, MA = `chatmeta/${a.localId}`;
await can('학생이 메시지 보내기', 'PATCH', '', T(a), { [CA + '/m1']: ct('s'), [MA + '/msg']: cm('s') }); await can('연결한 구글로도 보내기', 'PUT', `chats/${b.localId}/m1`, T(gb), ct('s'));
await can('선생님 답장', 'PATCH', '', T(tea), { [CA + '/m2']: ct('t'), [MA + '/msg']: cm('t') }); await can('내 대화 읽기', 'GET', CA, T(a)); await can('선생님이 전체 목록 읽기', 'GET', 'chatmeta', T(tea));
await no('친구 대화 읽기', 'GET', CA, T(b)); await no('친구 대화 목록 정보 읽기', 'GET', MA, T(b)); await no('대화 전체 읽기', 'GET', 'chats', T(a)); await no('목록 전체 읽기', 'GET', 'chatmeta', T(a));
await no('친구 이름으로 보내기', 'PUT', `chats/${b.localId}/m9`, T(a), ct('s')); await no('선생님인 척 보내기', 'PUT', CA + '/m3', T(a), ct('t')); await no('목록에 선생님인 척', 'PUT', MA + '/msg', T(a), cm('t')); await no('선생님이 학생인 척', 'PUT', CA + '/m3', T(tea), ct('s'));
await no('보낸 메시지 고치기', 'PUT', CA + '/m1', T(a), ct('s', { t: '다름' })); await no('보낸 메시지 지우기', 'DELETE', CA + '/m1', T(a)); await no('선생님 메시지 지우기', 'DELETE', CA + '/m2', T(a)); await no('대화 통째로 지우기', 'DELETE', CA, T(a)); await no('목록 정보 지우기', 'DELETE', MA + '/msg', T(a));
await no('너무 긴 메시지', 'PUT', CA + '/m4', T(a), ct('s', { t: 'x'.repeat(1001) })); await no('빈 메시지', 'PUT', CA + '/m4', T(a), ct('s', { t: '' })); await no('시각 속이기', 'PUT', CA + '/m4', T(a), ct('s', { at: 1 })); await no('다른 값 끼워 넣기', 'PUT', CA + '/m4', T(a), ct('s', { z: 1 }));
await admin(`accounts/${m.localId}/must`, true);   // 앞 시험에서 비밀번호를 바꿨으므로 다시 '안 바꾼' 상태로
for (const [n, u] of [['익명', anon], ['스스로 만든 계정', self], ['등록 안 된 구글 계정', gx], ['첫 비밀번호 안 바꾼 학생', m], ['모니터', mon]]) { await no(n + ' 메시지 보내기', 'PUT', `chats/${u.localId}/m1`, T(u), ct('s')); await no(n + ' 대화 읽기', 'GET', CA, T(u)); }
await can('학생이 읽은 시각', 'PUT', MA + '/sread', T(a), { '.sv': 'timestamp' }); await no('학생이 선생님 읽은 시각 고치기', 'PUT', MA + '/tread', T(a), 1); await can('선생님이 읽은 시각', 'PUT', MA + '/tread', T(tea), { '.sv': 'timestamp' });
await no('학생이 받기 설정 고치기', 'PUT', 'chatset/off', T(a), true); await can('선생님이 받기 중지', 'PUT', 'chatset/off', T(tea), true); await can('학생이 받기 설정 읽기', 'GET', 'chatset/off', T(a));
await no('중지 중에 학생이 보내기', 'PUT', CA + '/m5', T(a), ct('s')); await can('중지 중에도 선생님은 보내기', 'PUT', CA + '/m5', T(tea), ct('t')); await can('중지 중에도 지난 대화 읽기', 'GET', CA, T(a)); await can('다시 받기', 'DELETE', 'chatset/off', T(tea)); await can('다시 보내기', 'PUT', CA + '/m6', T(a), ct('s')); await can('선생님이 메시지 삭제', 'DELETE', CA + '/m2', T(tea));
// ── 드라이브 자동 저장 (robots 에 등록된 전용 계정)
const rb = await post(`${A}/accounts:signUp?key=x`, { email: 'drive-1@robot.invalid', password: 'abcd2345xx', returnSecureToken: true }), SQ = `subq/c1/t1/${a.localId}`;
await admin('posts/c1/t1', { k: 'task', t: '과제', at: 1, due: soon }); await admin(SP, null); await admin(SD, null);
await no('등록 전 자동 저장 계정이 목록 읽기', 'GET', 'subq', T(rb)); await no('스스로 등록하기', 'PUT', `robots/${rb.localId}`, T(rb), true); await no('학생이 등록하기', 'PUT', `robots/${a.localId}`, T(a), true); await admin(`robots/${rb.localId}`, true);
await no('제출 없이 옮길 목록에 넣기', 'PUT', SQ, T(a), true); await can('열일곱 번째 조각', 'PUT', SD + '/f0/c16', T(a), 'QUJD'); await no('열여덟 번째 조각', 'PUT', SD + '/f0/c17', T(a), 'QUJD');
await can('제출과 함께 옮길 목록에 넣기', 'PATCH', '', T(a), { [SP]: sub({ files: { f0: { name: 'a.txt', size: 10000000, n: 17 } } }), [SQ]: true }); await no('남의 것을 목록에 넣기', 'PUT', SQ, T(b), true); await no('학생이 목록 읽기', 'GET', 'subq', T(a)); await no('목록에 다른 값', 'PUT', SQ, T(a), 'x');
await can('자동 저장 계정이 목록 읽기', 'GET', 'subq', T(rb)); await can('제출 읽기', 'GET', SP, T(rb)); await can('제출 파일 읽기', 'GET', SD + '/f0/c16', T(rb)); await can('과제 제목 읽기', 'GET', 'posts/c1/t1/t', T(rb)); await can('반 이름 읽기', 'GET', 'classes/c1/name', T(rb));
for (const p of ['teachers', 'accounts', 'rosters', 'classes', 'posts/c1', 'subs', 'chats', 'chatmeta', 'feedback', 'att', 'enroll', 'robots', `accounts/${a.localId}`, CA]) await no('자동 저장 계정이 읽기: ' + p, 'GET', p, T(rb));
await no('자동 저장 계정이 제출 고치기', 'PUT', SP + '/text', T(rb), 'x'); await no('자동 저장 계정이 제출 지우기', 'DELETE', SP, T(rb)); await no('자동 저장 계정이 파일 바꾸기', 'PUT', SD + '/f0/c0', T(rb), 'WFla');
await no('없는 제출에 저장됨 표시', 'PUT', `subs/c1/t1/${b.localId}/got`, T(rb), 1); await no('학생이 저장됨 표시', 'PUT', SP + '/got', T(a), 1); await no('학생이 드라이브 번호', 'PUT', SP + '/files/f0/d', T(a), 'x');
await can('저장 끝난 뒤 한꺼번에 정리', 'PATCH', '', T(rb), { [SP + '/files/f0/d']: 'abc', [SP + '/got']: 5, [SD]: null, [SQ]: null }); await can('자동 저장 시각', 'PUT', 'drivesync', T(rb), { at: 1, left: 0 }); await no('학생이 자동 저장 시각 쓰기', 'PUT', 'drivesync', T(a), { at: 1 });
console.log(`\n통과 ${ok}, 실패 ${bad}`); process.exitCode = bad ? 1 : 0;
