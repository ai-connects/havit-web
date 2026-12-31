// 세로 영상 1건을 사람이 지정해 Instagram 릴스 또는 Threads 에 올린다(GitHub Actions social-post-reel, 수동 실행 전용). 자동 큐·검수와는 별개다.
// 환경: REEL_CHANNEL(instagram 기본|threads), REEL_LANG, REEL_VIDEO_URL, REEL_CAPTION, IG_TOKEN_<언어>·THREADS_TOKEN_<언어>. REEL_DRY_RUN=true 면 계정만 확인하고 올리지 않는다.
import { fileURLToPath } from 'node:url';
import { envKey, findPostedVideo, igToken, publishInstagramReel, publishThreadsVideo, threadsToken, whoami } from './lib/meta.mjs';
import { config } from './lib/source.mjs';

/** Instagram·Threads 문구 길이 검사. */
export function captionErrors(channel, caption) {
  const text = String(caption || '');
  if (!text.trim()) return ['REEL_CAPTION 없음'];
  const threads = channel === 'threads';
  // Threads 는 이모지를 UTF-8 바이트 수로 센다
  const counted = threads ? text.replace(/\p{Extended_Pictographic}/gu, (e) => 'x'.repeat(Buffer.byteLength(e))) : text;
  const max = threads ? 500 : 2200;
  return counted.length > max ? [`REEL_CAPTION 은 ${max}자 이내여야 함`] : [];
}

/** 게시 전 입력 검사. 문제가 있으면 오류 문구 배열을 돌려준다. */
export function reelInputErrors({ channel = 'instagram', lang, videoUrl, caption, token }) {
  const errors = [];
  if (!['instagram', 'threads'].includes(channel)) errors.push('REEL_CHANNEL 은 instagram|threads');
  if (!lang) errors.push('REEL_LANG 없음');
  else if (!token) errors.push(`${channel === 'threads' ? 'THREADS' : 'IG'}_TOKEN_${envKey(lang)} 없음`);
  if (!/^https:\/\/\S+$/.test(videoUrl || '')) errors.push('REEL_VIDEO_URL 은 공개 https 주소여야 함');
  return [...errors, ...captionErrors(channel, caption)];
}

/** 토큰이 그 언어 계정 것이 아니면 오류 문구, 맞으면 null. */
export function wrongAccount({ channel, lang, username }) {
  const account = config('accounts').accounts.find((a) => a.channel === channel && a.lang === lang);
  return account?.handle && account.handle === username ? null : `다른 계정 토큰: @${username} — 기대한 계정 @${account?.handle}`;
}

async function main() {
  const { REEL_CHANNEL: channel = 'instagram', REEL_LANG: lang, REEL_VIDEO_URL: videoUrl, REEL_CAPTION: caption, REEL_DRY_RUN: dryRun } = process.env;
  const token = lang ? (channel === 'threads' ? threadsToken(lang) : igToken(lang)) : undefined;
  const errors = reelInputErrors({ channel, lang, videoUrl, caption, token });
  if (errors.length) throw new Error(errors.join(', '));
  const me = await whoami(channel, token);
  console.log(`계정: @${me.username} (${channel}, ${lang})`);
  const wrong = wrongAccount({ channel, lang, username: me.username });
  if (wrong) throw new Error(wrong);
  if (dryRun === 'true') {
    console.log(`드라이런: 게시하지 않음 · 같은 영상 ${await findPostedVideo(channel, token, caption) || '없음'}`);
    return;
  }
  const r = channel === 'threads'
    ? await publishThreadsVideo({ token, videoUrl, text: caption })
    : await publishInstagramReel({ token, videoUrl, caption });
  console.log(`게시됨${r.recovered ? '(이미 올라가 있던 게시물)' : ''}: ${r.url || '주소 조회 실패'}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(String(e.message).slice(0, 500)); process.exit(1); });
}
