// 내 컴퓨터의 영상 1건을 YouTube 에 올린다(수동 실행 전용). 기본은 계정 확인만 하고, --upload 를 붙여야 올린다.
//   node post_youtube.mjs --lang en --video a.mp4 --title "..." --description-file d.txt [--tags a,b] [--privacy private|unlisted|public] [--ai] [--upload]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ENV_FILE, config } from './lib/source.mjs';
import { accessToken, myChannel, uploadYouTube, ytTokenKey } from './lib/youtube.mjs';

/** 업로드 전 입력 검사. 문제가 있으면 오류 문구 배열을 돌려준다. */
export function youtubeInputErrors({ account, video, title, description, privacy }) {
  const errors = [];
  if (!account) errors.push('--lang 에 해당하는 YouTube 채널 없음');
  if (!/\.mp4$/i.test(video || '')) errors.push('--video 는 mp4 파일이어야 함');
  if (!title?.trim() || title.length > 100 || /[<>]/.test(title)) errors.push('--title 은 1~100자, < > 사용 불가');
  if (!description?.trim() || Buffer.byteLength(description) > 5000 || /[<>]/.test(description)) errors.push('설명은 1~5000바이트, < > 사용 불가');
  if (!['private', 'unlisted', 'public'].includes(privacy)) errors.push('--privacy 는 private|unlisted|public');
  return errors;
}

async function main() {
  try { process.loadEnvFile(ENV_FILE); } catch { /* .env 없음 */ }
  const { values: v } = parseArgs({ options: {
    lang: { type: 'string' }, video: { type: 'string' }, title: { type: 'string' }, 'description-file': { type: 'string' },
    tags: { type: 'string', default: '' }, privacy: { type: 'string', default: 'private' }, ai: { type: 'boolean', default: false }, upload: { type: 'boolean', default: false },
  } });
  if (config('control').publishing_paused || process.env.SOCIAL_PAUSED === 'true') throw new Error('긴급 중지 중 — 올리지 않음');
  const account = config('accounts').accounts.find((a) => a.channel === 'youtube' && a.lang === v.lang);
  const description = v['description-file'] ? readFileSync(v['description-file'], 'utf8').trim() : '';
  const errors = youtubeInputErrors({ account, video: v.video, title: v.title, description, privacy: v.privacy });
  if (errors.length) throw new Error(errors.join(', '));
  const video = readFileSync(v.video);
  const { YT_CLIENT_ID: clientId, YT_CLIENT_SECRET: clientSecret } = process.env;
  const refreshToken = process.env[ytTokenKey(v.lang)];
  if (!clientId || !clientSecret || !refreshToken) throw new Error(`YouTube 권한 없음 — node youtube_auth.mjs ${v.lang} 먼저 실행`);
  const token = await accessToken({ clientId, clientSecret, refreshToken });
  const me = await myChannel(token);
  console.log(`채널: ${me.title} (${me.handle}) · 공개 범위 ${v.privacy} · ${(video.length / 1e6).toFixed(1)}MB`);
  if (!v.upload) { console.log('확인만 함: 올리려면 --upload'); return; }
  const r = await uploadYouTube({ token, expectedChannelId: account.channel_id, video, title: v.title, description, tags: v.tags.split(',').map((t) => t.trim()).filter(Boolean), lang: v.lang, privacy: v.privacy, synthetic: v.ai });
  console.log(`${r.recovered ? '이미 올라가 있던 영상' : `올림(${r.privacy})`}: ${r.url}`);
  if (r.privacy && r.privacy !== v.privacy) console.log(`⚠️ ${v.privacy} 로 요청했지만 ${r.privacy} 로 등록됨 — API 프로젝트 심사 여부 확인`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(String(e.message).slice(0, 500)); process.exit(1); });
}
