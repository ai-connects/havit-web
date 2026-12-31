// YouTube 채널 1개의 업로드 권한을 받아 .env 에 저장한다(토큰은 화면에 출력하지 않음).
//   node youtube_auth.mjs <lang>
// 준비: Google Cloud 에서 YouTube Data API v3 사용 설정 → OAuth 클라이언트(데스크톱 앱) → .env 의 YT_CLIENT_ID / YT_CLIENT_SECRET
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { ENV_FILE as ENV, config } from './lib/source.mjs';
import { SCOPES, exchangeCode, myChannel, ytTokenKey } from './lib/youtube.mjs';

try { process.loadEnvFile(ENV); } catch { /* .env 없음 */ }
const lang = process.argv[2];
const account = config('accounts').accounts.find((a) => a.channel === 'youtube' && a.lang === lang);
const { YT_CLIENT_ID: clientId, YT_CLIENT_SECRET: clientSecret } = process.env;
if (!account) { console.error('사용법: node youtube_auth.mjs <ko|ja|en|zh-tw|es|pt-br|id|de|fr>'); process.exit(1); }
if (!clientId || !clientSecret) { console.error('.env 에 YT_CLIENT_ID / YT_CLIENT_SECRET 을 먼저 넣으세요'); process.exit(1); }

const verifier = randomBytes(48).toString('base64url');
const state = randomBytes(16).toString('hex');
const server = createServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const redirectUri = `http://127.0.0.1:${server.address().port}`;
const url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
  client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES.join(' '), state,
  access_type: 'offline', prompt: 'consent select_account', code_challenge_method: 'S256',
  code_challenge: createHash('sha256').update(verifier).digest('base64url'),
})}`;
console.log(`브라우저에서 @${account.handle} 채널을 고르고 허용하세요. 창이 안 열리면:\n${url}\n`);
if (process.platform === 'darwin') execFile('open', [url]);

const timer = setTimeout(() => { console.error('5분 안에 승인되지 않아 종료'); process.exit(1); }, 300e3);
try {
  const code = await new Promise((resolve, reject) => server.on('request', (req, res) => {
    const q = new URL(req.url, redirectUri).searchParams;
    if (q.get('state') !== state) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end('완료했습니다. 터미널로 돌아가 결과를 확인하세요.');
    if (q.get('code')) resolve(q.get('code')); else reject(new Error(`승인 안 됨: ${q.get('error')}`));
  }));
  const t = await exchangeCode({ clientId, clientSecret, code, verifier, redirectUri });
  if (!t.refresh_token) throw new Error('갱신 토큰을 받지 못함');
  const me = await myChannel(t.access_token);
  if (me.id !== account.channel_id) throw new Error(`다른 채널(${me.title} ${me.handle})을 골랐습니다. 다시 실행해 @${account.handle} 을 고르세요`);
  const key = ytTokenKey(lang);
  const lines = existsSync(ENV) ? readFileSync(ENV, 'utf8').split('\n').filter((l) => l && !l.startsWith(`${key}=`)) : [];
  writeFileSync(ENV, [...lines, `${key}=${t.refresh_token}`].join('\n') + '\n', { mode: 0o600 });
  console.log(`✅ 저장: YouTube ${lang} = ${me.title} (${me.handle})`);
} catch (e) { console.error(`❌ ${String(e.message).slice(0, 300)}`); process.exitCode = 1; }
clearTimeout(timer);
server.close();
server.closeAllConnections();
