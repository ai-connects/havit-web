// Facebook 페이지 게시 권한을 .env 에 저장한다(값은 화면에 나오지 않음). 새 페이지를 만들면 다시 실행한다.
//   node facebook_auth.mjs   — 본인 터미널 앱에서 실행(채팅 안에서 실행하지 말 것)
// 준비: Meta 앱 「Havit Page Publisher」의 앱 ID·시크릿, 그래프 API 탐색기에서 만든 사용자 토큰(페이지 전체 선택)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { ENV_FILE as ENV, config } from './lib/source.mjs';
import { FB_SCOPES, fbTokenKey, grantedScopes, isExpectedPage, longLivedUserToken, managedPages } from './lib/facebook.mjs';

if (!process.stdin.isTTY) { console.error('터미널 앱에서 직접 실행하세요'); process.exit(1); }

/** 붙여넣은 값을 화면에 보이지 않게 받는다. */
const askHidden = (q) => new Promise((resolve) => {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  process.stdout.write(`${q}\n   (붙여넣고 Enter — 글자는 화면에 안 보임)\n`); // readline 이 현재 줄을 지우므로 줄을 바꿔 둔다
  rl._writeToOutput = () => {};
  rl.question('', (v) => { rl.close(); process.stdout.write(v.trim() ? ' (입력됨)\n' : ' (비어 있음)\n'); resolve(v.trim()); });
});

try {
  const appId = await askHidden('1/3 앱 ID');
  const appSecret = await askHidden('2/3 앱 시크릿 코드');
  const token = await askHidden('3/3 사용자 액세스 토큰');
  if (!/^\d+$/.test(appId) || !appSecret || !token) throw new Error('세 값을 모두 넣어야 합니다(앱 ID 는 숫자)');
  const granted = await grantedScopes(token);
  const missing = FB_SCOPES.filter((s) => !granted.includes(s));
  if (missing.length) throw new Error(`토큰에 빠진 권한: ${missing.join(', ')}`);
  const pages = await managedPages(await longLivedUserToken({ appId, appSecret, token }), { appId, appSecret });
  console.log(`페이스북이 알려준 페이지 ${pages.length}개: ${pages.map((p) => p.name).join(' / ') || '없음'}`);
  const lines = existsSync(ENV) ? readFileSync(ENV, 'utf8').split('\n').filter(Boolean) : [];
  const saved = new Map();
  for (const a of config('accounts').accounts.filter((x) => x.channel === 'facebook')) {
    const page = pages.find((p) => isExpectedPage(p, a));
    console.log(page ? `✅ ${a.lang}: ${page.name}` : `–  ${a.lang}: 페이지 없음(${a.page_name})`);
    if (page) saved.set(fbTokenKey(a.lang), page.access_token);
  }
  if (!saved.size) throw new Error('연결된 HAVIT 페이지가 없음 — 토큰을 만들 때 페이지를 모두 골랐는지 확인하세요');
  const keep = lines.filter((l) => !saved.has(l.split('=')[0]));
  writeFileSync(ENV, [...keep, ...[...saved].map(([k, v]) => `${k}=${v}`)].join('\n') + '\n', { mode: 0o600 });
  console.log(`저장 완료: ${saved.size}개 페이지`);
} catch (e) { console.error(`❌ ${String(e.message).slice(0, 300)}`); process.exitCode = 1; }
