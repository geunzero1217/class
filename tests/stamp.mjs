// 사이트에 올리기 직전에 실행: node tests/stamp.mjs
// 브라우저에 남은 예전 js·css 가 새 파일과 섞여 빈 화면이 되는 것을 막는다 (GitHub Pages 는 파일을 10분 동안 기억하게 함)
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const root = new URL('../', import.meta.url), at = (p) => new URL(p, root);
const js = readdirSync(at('js/')).filter((f) => f.endsWith('.js')).sort(), css = readdirSync(at('css/')).filter((f) => f.endsWith('.css')).sort();
const h = createHash('sha256');
for (const p of [...js.map((f) => 'js/' + f), ...css.map((f) => 'css/' + f)]) h.update(p).update(readFileSync(at(p), 'utf8').replace(/\r/g, ''));
const v = h.digest('hex').slice(0, 8);
const map = `<script type="importmap">${JSON.stringify({ imports: Object.fromEntries(js.filter((f) => f !== 'common.js').map((f) => ['./js/' + f, `./js/${f}?v=${v}`])) })}</script>\n`;
for (const f of ['index.html', 'student.html', 'admin.html', 'teacher.html', 'view.html']) {
  let s = readFileSync(at(f), 'utf8').replace(/<script type="importmap">.*?<\/script>\r?\n/s, '');
  s = s.replace(/((?:src|href)="(?:js|css)\/[\w-]+\.(?:js|css))(?:\?v=\w+)?"/g, `$1?v=${v}"`).replace('</head>', () => map + '</head>');
  writeFileSync(at(f), s);
}
console.log('v=' + v);
