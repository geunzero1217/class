# 수업 화면 미러링 + 출석 — 인계 문서 (Claude Code용)

> 2026-11-17, 이전 PC의 Claude Code 세션에서 정리. 이 폴더(= GitHub 저장소 `geunzero1217/class`)를 열면 먼저 이 문서를 읽을 것.

## 사용자
- 한국 고등학교 선생님. **모든 답변은 한국어로.** 코드·명령·파일 이름만 그대로.
- 핵심 요구: ① 내 화면·콘텐츠 공유와 시연, ② 필기, ③ 학생 접속 상태(보는 중 🟢 / 이탈 🔴) 확인, ④ 출석 정리.
- 주로 **화면 실습 시연**(전체 화면 공유 + 다른 프로그램 조작)을 보여 줌.

## 수업 흐름 (사용자가 정한 방식 — 바꾸지 말 것)
1. 선생님이 반과 학생 명단(학번·이름)을 미리 등록
2. 반 수업을 **날짜 + 교시(1~7)** 로 연다 → 6자리 **수업 코드**
3. 학생은 사이트에서 **코드 + 학번 + 이름** 입력 → 그 수업에 입장 (명단에 있어야 함)
4. 출석 자동 판정: 수업을 연 뒤 `lateMin`(기본 10분) 안 첫 입장 = 출석, 이후 = 지각, 미입장 = 결석. 선생님이 출석/지각/결석/조퇴로 직접 변경 가능
5. 같은 날짜·교시를 다시 열면 같은 수업으로 이어짐. 한 반에 열린 수업은 하나
6. 반별 출석부(모든 수업 × 학생) + CSV 내보내기

## 구조 (서버 없음)
| 부분 | 내용 |
|---|---|
| 화면 | GitHub Pages: https://geunzero1217.github.io/class/ (저장소 `geunzero1217/class`, public, main 브랜치 루트) |
| 데이터·로그인 | Firebase 프로젝트 `ssaem-class-5726` (Spark 무료). Realtime Database `asia-southeast1`, Auth: Google(선생님) + 익명(학생) |
| 승인된 도메인 | localhost, ssaem-class-5726.firebaseapp.com, ssaem-class-5726.web.app, geunzero1217.github.io |
| 외부 라이브러리 | Firebase JS SDK 10.12.2 (gstatic), pdf.js 3.11.174, qrcodejs 1.0.0 (cdnjs) — 학교망에서 모두 접속 확인함 |

### 파일
- `index.html` 학생 입장 · `student.html` 학생 화면 · `admin.html` 선생님 관리(구글 로그인) · `teacher.html?l=수업ID` 수업 진행 · `view.html?k=모니터키` 자리 모니터(보기 전용, 출석 무관)
- `js/viewer.js` 선생님 화면 받기(`mountViewer`) — 학생 화면과 자리 모니터가 같이 씀 (화면 상태·슬라이드·필기·레이저·WebRTC 재시도·사진 전송)
- `js/firebase-config.js` Firebase 설정값, `iceServers`(STUN/TURN), `LATE_MINUTES`, `PERIODS`
- `js/fb.js` Firebase 초기화·수업 열기/닫기/삭제·출석 계산(`attRows`)·PDF/이미지→슬라이드(`uploadDeck`)·`SlideCache`
  - `r('')` = DB 루트 (여러 경로 한꺼번에 `update`). **`ref(db, '')`는 오류**라서 `r()`가 빈 문자열이면 `ref(db)`를 쓰게 고쳐 둠
- `js/common.js` 무대(Stage), 필기(Ink: 좌표 0~1, 저장은 `"x,y;x,y"` 0~10000 정수), `stateKey`, `renderView`
- `css/style.css`, `database.rules.json` (보안 규칙), `firebase.json` + `.firebaserc` (규칙 배포용)
- `미리보기.bat` (이 PC에서 `python -m http.server 5500`) — 저장소에는 안 올림

### 데이터 모양 (Realtime Database)
```
teachers/{uid}                 선생님 (구글). 아무도 없을 때 처음 로그인한 계정이 자동 등록
teacherInvites/{이메일}         선생님으로 추가할 구글 계정 이메일 (소문자, '.' → ','). 그 계정이 처음 로그인하면 teachers 에 자동 등록 (규칙이 email_verified + 초대 확인). 2026-11-27 사용자 학교 계정 2개 추가함 (목록은 CLI로 확인, 공개 저장소라 여기 안 적음)
classes/{cid}                  {name, created}
rosters/{cid}/s{학번}          {sid, name, n(공백 뺀 이름)}   ← 키 앞에 's' (숫자 키가 배열로 바뀌는 것 방지)
decks/{cid}/{did}              {name, pages:[{w,h}], created}
slides/{did}/p{i}              JPEG dataURL (1600px, q0.75)
lessons/{lid}                  {cid, className, date, period, code, status:'open'|'closed', openedAt, closedAt, lateMin, memo(수업 메모·진도: 관리 화면 수업 목록의 '수업 메모')}
codes/{code}                   lid (열린 수업만)
members/{lid}/{uid}            학생 입장 {sid, n, name, at(서버시각)} — 규칙이 명단(n)과 대조
presence/{lid}/{uid}           {s:'active'|'away', t} (onDisconnect 로 삭제)
att/{lid}/s{학번}              {activeMs, away, manual} — 선생님 수업 화면이 열려 있을 때 기록
live/{lid}                     화면 상태 {mode, deckId, page, url, board, boardCount, aspect, sharing, shareId}
ink/{lid}/{key}/{strokeId}     필기 {t, c, s, p, done}
pointer/{lid}                  레이저 {k, x, y}
rtc/{lid}/{uid}                WebRTC 신호 {req, offer, answer, tc/*, sc/*}
relay/{lid}/want/{uid}, frame  우회 전송 (WebRTC 실패 학생에게 1.2초마다 960px JPEG)
current                        {lid, cid, className, period} 자리 모니터가 따라갈 '지금 수업' (수업 열기·수업 화면 열기 때 설정, 종료·삭제 때 지움)
displayKey                     자리 모니터 열쇠 (관리 화면에서 만들기/새로 만들기 → 예전 주소 막힘)
viewers/{uid}                  모니터(익명)가 적는 열쇠. 규칙: displayKey 와 같아야 current 수업의 live·ink·pointer·rtc·relay 접근
displays/{lid}/{uid}           연결된 자리 모니터 (선생님 화면에 '자리 모니터 N대')
files/{lid}/{fid}              선생님이 보낸 파일 {name,size,type,n(조각 수),t}  (Spark 요금제는 Storage 못 써서 DB에 넣음, 한 파일 20MB까지)
filedata/{lid}/{fid}/c{i}      파일 조각 (base64, 원본 600KB씩)
fileget/{lid}/{fid}/{uid}      학생이 내려받음 true (선생님 화면 '받음 N/전체')
```
보안 규칙은 실제로 시험함: 학생은 명단·출석·다른 수업·선생님 목록을 못 읽고, 화면 상태·명단을 못 씀. 코드(`codes/{code}`) 확인만 가능.

## 수정 → 올리기
- 이전 PC에는 git이 없어서 `gh api -X PUT repos/geunzero1217/class/contents/<경로>`로 파일을 올렸음. 새 PC에 git이 있으면 그냥 `git add / commit / push`.
- GitHub Pages는 푸시 후 1분 안에 반영됨.
- 보안 규칙 바꾼 뒤: `firebase.cmd deploy --only database --project ssaem-class-5726`
  - **⚠ 이 PC의 firebase CLI는 기본 프로젝트가 다른 프로젝트(aitranslator-…)로 잡혀 있음. 모든 firebase 명령에 `--project ssaem-class-5726`을 꼭 붙일 것.**
  - Git Bash에서 `database:get /경로` 쓸 때는 `export MSYS_NO_PATHCONV=1` (안 하면 `/`가 Git 폴더 경로로 바뀜)
- 내 PC에서 미리 보기: 이 폴더에서 `python -m http.server 5500` → http://localhost:5500/admin.html (localhost는 승인된 도메인)
- 시험할 때: **사용자의 실제 반(예: 1학년 1반)에 수업을 열거나 데이터를 쓰지 말 것.** `zzTest` 같은 시험용 반·수업을 CLI(`firebase database:update / 파일.json --force`)로 만들고 끝나면 지울 것.
- 같은 브라우저에서 선생님(구글)과 학생(익명)을 동시에 못 씀 → 학생은 시크릿 창·다른 기기. (index.html은 선생님 로그인 상태면 안내만 하고 막음)

## 확인된 것 (실제 Firebase + GitHub Pages)
학생 입장/명단 대조, 칠판·필기 실시간, 시청 상태 🟢/🔴·탭 제목 `🔴N`·이탈 횟수·시청 시간 기록, 수업 종료(코드·실시간 데이터 정리), 출석 판정, PDF 업로드(3쪽 0.7초), 같은 PC 안 화면 공유(1920×1080 WebRTC 연결 1명). 사용자가 휴대폰으로 실제 입장해 출석·이탈 기록이 남은 것도 확인.

## 2026-11-17 새 PC에서 고친 것
- 우회 전송: `ImageCapture.grabFrame()` 대신 `MediaStreamTrackProcessor`(트랙 복제본)로 최신 프레임을 계속 받아 둠. 화면이 멈춰 있으면 grabFrame이 끝나지 않아 전송이 멈추던 문제 해결(브라우저에서 확인: 정지 화면은 프레임 1장만 옴). 화면이 바뀔 때만 전송. 선생님 화면에 `📷 사진 전송 N명 (약 xMB)` 표시
- 학생 화면 위쪽에 `🎥 실시간 영상 / ⏳ 영상 연결 중 / 📷 사진으로 보는 중` 표시. `videoReady`는 연결(connected) 뒤에만 true
- 화면 공유 시작하면 깜빡이는 `📌 학생 현황 창 띄우기` 안내(전체 화면 공유 시 작은 창도 찍힌다는 경고 포함). 작은 창은 인원 수 + 이탈 학생 이름 크게
- `모두 지우기`는 확인 창 없이 지우고 Ctrl+Z로 복구. `toast()`는 전체 화면 요소 안에 붙음
- 사진 전송 한 수업 300MB 한도(`RELAY_LIMIT`)
- **방향 결정(사용자)**: 학생은 학교 와이파이, 선생님 PC도 무선 랜으로 같은 학생망 → 영상(WebRTC) 직접 연결이 기본. TURN·PC 서버 방식은 보류
- 사진 전송은 **기본 꺼짐** (`live.relay`, 선생님 화면 `📷 영상 안 되는 학생에게 사진 보내기` 체크). 학생은 10초 안에 연결 안 되면 안내 + 8초마다 재시도 (`rtc/{lid}/{uid}.n` = 시도 번호, offer/answer에도 n)
- `🔧 영상 연결 돕기` = 마이크 권한만 받아 둠 (크롬이 mDNS 대신 진짜 내부 IP를 쓰게) — 효과는 미확인
- [화면 공유 시작] 한 번에 getDisplayMedia → documentPictureInPicture 를 await 없이 차례로 호출해 현황 창 자동으로 띄움. 안 되면 깜빡이는 안내. 현황 창에 모든 학생 이름(이탈 크게, 보는 중·미접속은 작은 칩). **실제 크롬에서 자동 열림 미확인** (앱 브라우저 창은 Document PiP 없음)
- 현황 창 디자인(사용자 요청): 출석 전광판처럼 학번 순 이름 칩만. 보는 중 = 초록, 그 외 전부 = 빨강. 이모지 없음(점은 CSS). 폰트 Pretendard(cdnjs) — 토스 프로덕트 산스는 공개 라이선스가 아니라 대신 씀. 창 300×160, 이름 11px, 내용 opacity .72(마우스 올리면 1)
- **사이트 전체 디자인(사용자 요청)**: 토스 느낌 미니멀(흰 카드·회색 배경 #f2f4f6·파랑 #3182f6, 테두리 없음). **이모지 쓰지 말 것** → `js/common.js`의 `ICONS`(직접 그린 선 아이콘) — HTML은 `data-ic="이름"`, JS 문자열은 `ic('이름')`. 상태 점은 CSS(`.pill::before`, `.cnt i`). 탭 제목은 `(N명 안 봄)`
- 아직 실제 수업(구글 로그인 + 학생 와이파이 휴대폰 여러 대)으로는 시험 안 함

## 2026-11-23 고친 것 (사용자 실제 수업 후 요청)
- 실제 수업: 학교 PC를 학생 와이파이에 연결하니 대부분 연결됨. **몇몇 학생은 화면 공유가 안 보임** (원인 미확정)
  - 대응: 학생 수에 따라 한 명당 영상 양 자동 조절(`tuneSenders`, 전체 약 25Mbps, 12명 넘으면 초당 10장), 공유 정보에 영상 안 되는 학생 이름 표시, 마이크 권한 없으면 `[영상 연결 돕기]` 안내(권한 있으면 버튼 숨김), 학생 ICE 후보 추가 실패 시 다시 시도
  - 학생 재시도 완화(viewer.js): 연결 시도 중이면 최대 30초 기다림(전엔 10초에 끊고 새로 시작), 연결이 잠깐 끊기면 15초 기다림(전엔 5초). 사용자가 핫스팟 노트북 ↔ 데이터 휴대폰으로 시험 → '됐다 안 됐다' 보고 (서로 다른 망은 TURN 없이는 불안정이 정상)
  - 그래도 안 되면: 해당 학생 기기·와이파이(5G/2.4G, 다른 공유기, 데이터 사용 여부) 확인 → 공유기 사이가 막힌 거라면 TURN 서버 필요
- 이탈 알림음 삭제 (알림음 체크도 없앰)
- **실습 모드** (`live.practice`): 학생 목록 위 버튼 + 현황 창의 `실습 모드` 버튼. 켜 두면 이탈 횟수 안 셈, 현황 창 빨강 → 회색, 탭 제목 `(실습 중)`, 학생 화면 안내 줄 '실습 시간이에요…'
- **파일 보내기**: 선생님 위쪽 `파일 보내기` → 학생 화면 위쪽 '선생님이 보낸 파일' 버튼으로 내려받기. 선생님 학생 목록 위 '보낸 파일'에 받은 인원·X(지우기). 수업 종료·삭제 때 같이 지움

## 하다 만 일 (우선순위 순)
1. **화면 공유가 학생 휴대폰(다른 망)에서 안 보임** — 사용자 보고. 같은 PC 안에서는 WebRTC 정상 → 학교망↔이동통신망 사이 P2P 연결 실패로 추정. 확인할 것:
   - 우회 전송(relay)이 실제로 오는지 — 특히 선생님 탭이 **뒤로 가 있을 때**(다른 프로그램 시연 중) `ImageCapture.grabFrame()`/video 캡처가 계속 되는지. 시험 중 사용자가 중단시킴.
   - 근본 해결: `iceServers`에 **TURN 서버** 추가 (Cloudflare Realtime TURN, metered.ca 등 — 계정 필요, 사용자와 상의)
   - 학생 화면에 "영상 연결 중 / 사진으로 보는 중" 상태 표시 추가
2. **전체 화면 공유 중 학생 현황을 볼 수 없음** — 다른 프로그램을 쓰면 오른쪽 목록이 안 보임. `📌 학생 목록 띄우기`(Document Picture-in-Picture)는 있으나 사용자가 모르는 듯. 공유 시작 후 크게 깜빡이는 "📌 현황 창 띄우기" 안내, 작은 창은 인원 수 + 이탈 학생 이름 위주로 크게. (PiP 창도 전체 화면 공유에 찍혀 학생에게 보임 — 사용자에게 알릴 것)
3. **전체 화면에서 '모두 지우기'를 누르면 전체 화면이 풀림** — `confirm()` 대화상자 때문. 확인 창 없이 지우고 되돌리기(Ctrl+Z)로 복구되게 바꾸거나, 화면 안 확인 상자로 교체. `toast()`도 전체 화면 요소(`document.fullscreenElement`) 안에 붙여야 보임.

## 이전 PC에서 만든 옛 버전 (참고만)
같은 폴더 상위에 PC 서버 버전(`server.py`, aiohttp + cloudflared)이 있었음. 학교 교사망이 `api.trycloudflare.com`을 막아서 GitHub Pages + Firebase로 바꿈. 더 이상 쓰지 않음.

## 새 PC 준비
```
winget install OpenJS.NodeJS.LTS
winget install Git.Git
winget install GitHub.cli
npm install -g firebase-tools @google/clasp
gh auth login --web          (GitHub 계정 geunzero1217)
firebase login               (Firebase 프로젝트 ssaem-class-5726 이 있는 구글 계정)
clasp login                  (Apps Script 쓸 때. script.google.com/home/usersettings 에서 API 켜기)
gh repo clone geunzero1217/class
```

## 2026-12-30 플랫폼화 1단계: 학생 로그인 (브랜치 `platform-login`)
- 사용자 결정: 로그인(학번+이름+비밀번호) 뒤 **수업 코드도 입력**, 선생님은 혼자 씀(본인 구글 계정 여러 개가 모든 반을 봄), 학생이 낸 파일은 **선생님 컴퓨터 폴더**에 저장, 순서는 **로그인 → 자료 받기 → 수행평가**
- 학생 = Firebase 이메일/비밀번호 로그인. 가상 이메일 `y{학년도}-{학번}@student.invalid` (`js/fb.js` `studentLogin`). 브라우저를 닫으면 로그아웃, localStorage 에 학번·이름 안 남김
- `accounts/{uid}` = {sid, name, n, year, must(첫 비밀번호 안 바꿈), at}. 선생님만 씀. 여기 없는 계정은 아무 권한 없음. `classes/{cid}/year` 가 계정 학년도와 같아야 입장됨 (계정 만들기 때 저장)
- `members` 에 `code` 추가: 규칙이 수업 코드·계정·명단을 모두 대조
- 계정 만들기·비밀번호 초기화: 관리 화면 → 학생 명단 (`js/accounts.js`). 프로젝트 주인 구글 계정의 허락(팝업)으로 Google API 를 부름. 토큰은 메모리에만. 첫 비밀번호는 한 번만 보여 주고 저장 안 함
- 규칙 시험: `firebase emulators:start --only auth,database --project demo-class` (Java 21 필요) → `node tests/rules-login.mjs`. 화면 시험은 localhost 에서 `localStorage.emu = '1'` (선생님은 localhost, 학생은 127.0.0.1 로 열면 동시에 가능)
- 적용 순서: Firebase 콘솔에서 이메일/비밀번호 로그인 켜기 → 규칙 배포 + main 에 올리기(같이) → 반마다 계정 만들기

## 2026-12-30 자료 받기 + 직접 파일 주고받기 (같은 브랜치 `platform-login`)
- 파일은 Firebase 를 거치지 않고 WebRTC 데이터 통로로 직접 주고받음(`js/p2p.js`, 신호만 `frtc/{lid}/{uid}`). 한 파일 100MB, 동시에 3명, 나머지는 차례 대기. 직접 연결이 안 되면 5MB 이하만 Firebase 를 거침 (`handmeta`·`handdata`, `filewant`→`filedata`)
- 선생님 `js/files-teacher.js`: [자료 받기] → 폴더 한 번 고르기(File System Access, 크롬·엣지만, IndexedDB `class-files`에 기억) → `반/날짜 교시/학번 이름/파일`. 같은 이름은 (2)를 붙임. 저장이 끝나야 `handin/{lid}/{uid}/{id}` 기록. 실행 파일은 막음. `live.collect` = 받는 중 (새로고침하면 꺼짐)
- 보내는 파일은 선생님 브라우저 IndexedDB 에 두고 학생이 누를 때 전송 → **수업 화면이 열려 있어야 받을 수 있음**
- 학생 `js/files-student.js`: 위쪽 줄에서 내기·받기. 파일 고르는 창이 떠 있는 동안(최대 1분) 이탈로 안 셈
- 수업이 끝나면 `js/fb.js` `LIVE_PATHS` 를 모두 지움 (새 임시 경로를 만들면 여기에 추가)
- `Stage.fit()` 이 안쪽 여백을 안 빼서 오른쪽이 조금 잘리던 것 고침
- 확인: 규칙 시험 107개, 가짜 30명이 2MB씩 동시에 내기(내용 일치). 실제 폴더 고르기 창과 실제 와이파이 여러 대는 미확인

## 2026-12-30 학생 화면 새 디자인 1단계: 로그인·홈·수업 (같은 브랜치)
- 사용자가 정한 것: 슬랙 느낌(남색 메뉴), 폰트 Noto Sans KR, 과목 구분 없음, 이름 '가림고 정보 수업 / 박근영 선생님', 메뉴는 홈·공지·과제·평가·대화. **화면 문구는 구글 클래스룸·슬랙에서 쓰는 표준 용어로**(파일 첨부, 제출, 다운로드, 제출 완료…). 말하듯 풀어 쓴 문구 금지
- 견본: `_mock_slack.html` (이 PC에만 있음). 아직 없는 메뉴는 화면에 안 보이게 두고, 기능이 완성될 때 하나씩 추가
- `css/student.css` = 학생 화면 전용. `index.html`(로그인·비밀번호 변경·홈), `student.html`(수업). 선생님·모니터 화면은 예전 `css/style.css`
- 수업 화면: 선생님 화면만 꽉 차게. 버튼(파일·전체 화면·나가기)은 마우스를 움직이거나 누를 때 2.5초만 보임. 웹페이지 모드에서는 움직임을 알 수 없어 옅게 계속 보임. 파일이 왔거나 자료를 받는 중일 때만 아래에 버튼이 나옴
- [나가기]는 홈으로 돌아가기만 함(로그아웃 아님). 이미 입장한 수업은 코드 없이 다시 참여
- 홈의 '3교시 수업 중'은 `current` 를 읽음. 규칙: 자기 반 수업이거나 수업이 없을 때만 학생이 읽을 수 있음. 막히면 15초마다 다시 확인
- 확인: 규칙 시험 113개, 가짜 서버로 로그인→코드→화면 공유→파일 받기·제출→실습 모드→나가기·재참여→수업 종료. 실제 휴대폰·학교망에서 구글 폰트가 나오는지는 미확인(막히면 맑은 고딕으로 나옴)
- 다음: 2 공지·과제 → 3 평가(데이터 모양·규칙을 먼저 사용자에게 보여 주기) → 4 대화(이용 시간 등 규칙 먼저)

## 2026-12-30 2단계: 공지·과제 (같은 브랜치)
- 사용자 결정: 학생 페이지에는 선생님 로그인 링크를 두지 않음 (선생님은 `admin.html` 주소로 직접 들어감)
- 학생 `js/home.js` (홈·공지·과제·제출), 관리 `js/posts-admin.js` (작성·제출 현황·피드백·파일 저장), 공통 `js/posts.js`, 폴더 저장 `js/folder.js` (수업 중 자료 받기와 같이 씀)
- 데이터: `posts/{cid}/{pid}` {k:'notice'|'task', t, b, at, due, late(마감 후 제출 허용), files, ed} · `postfiles/{fid}/c{i}` 첨부 내용(여러 반이 같이 씀, `postuse/{fid}` 로 쓰는 글을 세고 아무도 안 쓰면 삭제) · `subs/{cid}/{pid}/{uid}` {sid, name, at, text, files{f0~f2}, got(컴퓨터에 저장한 시각)} · `subdata/…/{uid}/f0~f2/c0~c8` 제출 파일 내용 · `feedback/{cid}/{pid}/{uid}` · `seen/{uid}` 공지를 마지막으로 본 시각 · `enroll/{학년도}/s{학번}/{cid}` 학생이 자기 반을 찾는 목록(반을 열 때마다 명단과 맞춤)
- 제출 파일은 한 개 5MB, 3개까지(규칙이 막음). [드라이브에 저장] → 선생님 드라이브로 옮기고 `subdata` 삭제(Spark 1GB 한도 때문, 아래 참고). 제출한 뒤에는 고칠 수 없고 제출 취소 후 다시 제출
- 확인: 규칙 시험 162개, 가짜 서버로 작성→첨부 다운로드→제출→취소→재제출→저장→피드백→수정→삭제, 마감 전후, 휴대폰 크기. 실제 폴더 고르기 창과 실제 Firebase 는 미확인

## 2026-12-30 제출물을 선생님 구글 드라이브로 (같은 브랜치)
- 사용자 결정: 과제 제출물은 학교 구글 계정 드라이브에 보관. 학교 계정에서 웹 앱 '모든 사용자' 배포가 됨(확인). clasp 는 개인 계정이라 못 쓰고 script.google.com 편집기에서 고침 (프로젝트 '가림고 정보 수업 - 과제 저장')
- **학생 제출을 Apps Script 로 바로 보내지 말 것.** 예전 데이터 수행평가(바탕화면 `데이터 수행평가/CLAUDE.md` 12번)에서 Apps Script 가 쓰기를 한 줄로 처리하고 요청 약 15%가 멈춰서 로그인 지연·답안 사라짐이 있었음 → 학생 제출은 Firebase 가 받고, 관리 화면 [드라이브에 저장]이 한 명씩 옮김. 드라이브에 저장된 뒤에만 사이트에서 지움. 멈추면 다시 누르면 됨(같은 `key` 는 두 번 저장 안 됨)
- `apps-script/Code.gs` + `appsscript.json` (권한은 이 프로그램이 만든 파일만 `drive.file`, 외부 연결). 요청마다 Firebase 토큰으로 `teachers` 를 읽어 선생님인지 확인. 주소는 `js/firebase-config.js` `DRIVE_URL`, 폴더 `DRIVE_FOLDER`. 고친 뒤에는 배포 관리 → 수정 → **새 버전** (새 배포를 만들면 주소가 바뀜)
- `subs/…/files/f0/d` = 드라이브 파일 id (선생님만 씀)
- 확인: 규칙 시험 164개, 가짜 드라이브로 멈춤·재시도·저장. 바깥 접속과 가짜 토큰 거절, 드라이브 폴더 만들기는 실제로 확인. **선생님 로그인으로 실제 드라이브에 파일을 넣는 것은 미확인**
- 다음(제안, 사용자 확인 전): 양식형 과제·수행평가 = 선생님이 칸(글, 캡처 사진)을 만들고 학생이 채움. 자동 저장, 브라우저 사본, 예전 저장이 새 저장을 덮지 않게 저장 번호. **지금 과제 화면은 제출 전에 새로고침하면 쓰던 글이 사라짐**

## 2026-12-31 실제 사이트에 적용함
- 이메일/비밀번호 로그인 켬, 새 보안 규칙 배포, main 에 올림. **이제 계정 없는 학생은 수업에 못 들어옴** → 반마다 관리 화면 학생 명단에서 [계정 만들기]를 해야 함 (적용 당시 실제 반은 모두 계정 없음)
- **js·css 를 고치면 올리기 직전에 `node tests/stamp.mjs` 를 꼭 실행할 것.** 파일 주소에 버전(`?v=`)을 붙여 예전 파일과 섞이지 않게 함. 안 하면 최대 10분쯤 빈 화면이 나올 수 있음(적용 때 실제로 겪음). 새 js 파일도 자동으로 들어감
- 시험용: 반 `zzTest`, 학생 99999 테스트, 과제 '제출 테스트'. 사용자가 부탁한 테스트 계정이니 남겨 둘 것
- 되돌리기: 예전 규칙은 이 PC `_backup/rules-live-20261231.json`, 예전 사이트는 커밋 `073aa43`

## 2026-12-31 관리자 화면 새 디자인, 초기 비밀번호, 개인정보 동의 (사용자 확인 후 적용함)
- 사용자가 정한 것: 겉모습은 슬랙, 관리자 사이트의 쓰는 방식은 구글 클래스룸(반 카드 홈, 보관처리·복원, 전체 화면 과제 만들기). 학교 로고(영어 뺌). 로그인은 가운데로 학교·과목(크게)·선생님 성함, 메뉴는 로고 + 두 줄
- `css/admin.css`(`student.css` 위에 얹음). `css/style.css` 는 이제 수업 진행·자리 모니터 전용이고 색만 맞춤. 줄 끝 버튼은 `moreMenu()`(점 세 개)로 모음
- 보관처리 = `classes/{cid}/arch`(시각). 열린 수업을 끝내고 `enroll` 에서 빼서 학생 화면에서 숨김. 기록은 그대로, 관리자는 보기만 가능. **삭제는 보관처리된 반에서만**
- 초기 비밀번호 `12345678` (`js/fb.js` `INIT_PW`, 사용자 결정). 만들 때·초기화할 때 모두 같음. 첫 로그인 전에는 다른 학생이 먼저 들어올 수 있으니 수업 시간에 다 같이 첫 로그인하도록 안내
- 개인정보 동의 `js/privacy.js` → `accounts/{uid}/agree` {v, at}. 순서: 로그인 → 동의 → 비밀번호 변경 → 홈. 규칙: 동의가 없으면 `must` 를 지울 수 없음. 내용을 바꾸면 `VER` 를 올림(다시 동의). 보유 기간 '학년도 끝나는 2월 말'이라고 적었으므로 **2월 말에 계정·기록을 지우는 기능이 필요함(아직 없음)**
- 확인: 규칙 시험 171개, 가짜 서버로 학생 추가→계정→동의→비밀번호→제출→보관→복원→초기화, 휴대폰 크기

## 2026-12-31 학교 Google 계정 연결 (사용자 확인 후 적용함)
- 학생이 원하면 내 계정에서 학교 Google 계정(`js/firebase-config.js` `STUDENT_DOMAIN` = icedu.kr)을 연결하고, 다음부터 [학교 Google 계정으로 로그인]. 첫 로그인은 꼭 학번으로(동의·비밀번호 변경 뒤 연결). 같은 uid 라 기록이 이어짐
- 규칙은 학생 로그인 방법에 google.com 을 추가했고 `accounts/{uid}` 등록 조건은 그대로. 학교 주소인지는 화면 코드에서만 확인(규칙에서는 연결된 구글 주소가 안 보임)
- 비밀번호 초기화는 Google 연결도 끊음(다른 사람이 붙여 둔 계정이 남지 않게). 동의서 `VER` 2 = 구글 이메일·이름·사진 주소(선택) 추가
- 확인: 규칙 시험 186개, 가짜 구글 창으로 연결·다른 주소 거절·로그인·해제·초기화. **미확인: 실제 학생 학교 계정.** 학교 관리자가 외부 사이트 로그인을 막아 두었을 수 있음(특히 미성년 계정)

## 2026-12-31 대화, 화면 움직임, 동의서 수정 (사용자 확인 후 적용함)
- 대화 = 학생과 선생님 1:1 글자 메시지만(사진·파일·학생끼리 대화 없음). `js/chat.js`(대화 창, 양쪽 공용), `js/chat-admin.js`(관리 화면 목록). 데이터 `chats/{uid}/{mid}` {f:'s'|'t', t, at} · `chatmeta/{uid}` {msg(마지막 메시지), sread, tread} · `chatset/off` 학생이 보내기 중지
- 학생은 보낸 메시지를 고치거나 지울 수 없고(기록 보존), 선생님은 자기 메시지를 지울 수 있음. 1000자까지. 이용 시간 제한은 없고 [학생 메시지 받기]로 켜고 끔
- 움직임: `js/common.js` `moveIn`/`moveOut`, 나머지는 `css/student.css`·`css/admin.css` 끝부분. 0.1~0.25초로 짧게. '애니메이션 줄이기' 설정이면 끔
- 동의서 `VER` 3: 대화 추가, 국외 보관을 Firebase / Google Drive / GitHub 로 나눔. 학교 드라이브(icedu.kr)는 교육청 AIEP 계정이지만 Firebase 는 개인 프로젝트라 교육청 동의로 대신할 수 없음 (교육청과 구글의 계약 문서는 공개 자료에서 못 찾음)
- 확인: 규칙 시험 230개, 가짜 서버로 양쪽 대화·읽지 않음 표시·중지·삭제·검색, 휴대폰 크기

## 2026-12-31 제출물 드라이브 자동 저장 (**확인받은 뒤 적용할 것**)
- 학생 제출 → Firebase(전과 같음) → `apps-script/Code.gs` `sync` 가 5분마다 드라이브로 옮기고 사이트의 파일을 지움. 관리 화면이나 선생님 컴퓨터가 꺼져 있어도 됨. [지금 저장]은 그대로 있음. 학생이 Apps Script 를 직접 부르지 않는 것은 그대로
- 학생이 제출할 때 `subq/{cid}/{pid}/{uid}` = true (옮길 목록)를 같이 적음. 다 옮기면 지움. `drivesync` {at, left} = 마지막 실행. 20분 넘게 소식이 없으면 제출 현황에 '자동 저장이 중지되었습니다'
- 자동 저장 전용 계정: `setup` 을 한 번 실행하면 `drive-…@robot.invalid` 계정을 만들고 비밀번호는 스크립트 속성에만 둠. uid 를 `robots/{uid}` = true 로 CLI 에서 등록해야 작동. 이 계정은 옮길 목록·제출물·과제 제목·반 이름만 읽고, 저장 표시와 파일 삭제만 할 수 있음
- 다시 제출하면 드라이브의 예전 파일 이름 앞에 `[이전 제출] ` 을 붙임(지우지 않음). 제출 파일은 10MB × 3개
- 적용 순서: 규칙 배포 + main → script.google.com 편집기에 Code.gs·appsscript.json 붙여 넣기 → `setup` 실행(선생님이 권한 허용) → 웹 앱 새 버전 배포 → `robots` 등록
- 확인: `node tests/drive-sync.mjs`(가짜 드라이브), 규칙 시험 268개. **실제 드라이브에서는 미확인**
