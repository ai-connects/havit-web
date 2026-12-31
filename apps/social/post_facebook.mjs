// 내 컴퓨터의 세로 영상 1건을 Facebook 페이지 릴스로 올린다(수동 실행 전용). 기본은 페이지 확인만 하고, --upload 를 붙이면 바로 공개된다.
//   node post_facebook.mjs --lang en --video a.mp4 --description-file d.txt [--ai] [--upload]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ENV_FILE, config } from './lib/source.mjs';
import { fbTokenKey, isExpectedPage, myPage, publishFacebookReel } from './lib/facebook.mjs';

/** 게시 전 입력 검사. 문제가 있으면 오류 문구 배열을 돌려준다. */
export function facebookInputErrors({ account, video, description }) {
  const errors = [];
  if (!account?.page_name) errors.push('--lang 에 해당하는 Facebook 페이지 없음');
  if (!/\.mp4$/i.test(video || '')) errors.push('--video 는 mp4 파일이어야 함');
  if (!description?.trim() || description.length > 2200) errors.push('설명은 1~2200자');
  return errors;
}

async function main() {
  try { process.loadEnvFile(ENV_FILE); } catch { /* .env 없음 */ }
  const { values: v } = parseArgs({ options: {
    lang: { type: 'string' }, video: { type: 'string' }, 'description-file': { type: 'string' },
    ai: { type: 'boolean', default: false }, upload: { type: 'boolean', default: false },
  } });
  if (config('control').publishing_paused || process.env.SOCIAL_PAUSED === 'true') throw new Error('긴급 중지 중 — 올리지 않음');
  const account = config('accounts').accounts.find((a) => a.channel === 'facebook' && a.lang === v.lang);
  const description = v['description-file'] ? readFileSync(v['description-file'], 'utf8').trim() : '';
  const errors = facebookInputErrors({ account, video: v.video, description });
  if (errors.length) throw new Error(errors.join(', '));
  const video = readFileSync(v.video);
  const token = process.env[fbTokenKey(v.lang)];
  if (!token) throw new Error('Facebook 권한 없음 — node facebook_auth.mjs 먼저 실행');
  const page = await myPage(token);
  if (!isExpectedPage(page, account)) throw new Error(`다른 페이지 토큰: ${page.name}`);
  console.log(`페이지: ${page.name} (${page.id}) · ${(video.length / 1e6).toFixed(1)}MB`);
  if (!v.upload) { console.log('확인만 함: 올리려면 --upload'); return; }
  const r = await publishFacebookReel({ token, account, video, description, synthetic: v.ai });
  console.log(`${r.recovered ? '이미 올라가 있던 영상' : r.published ? '게시됨' : '게시 요청됨(아직 처리 중 — 잠시 뒤 확인)'}: ${r.url}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(String(e.message).slice(0, 500)); process.exit(1); });
}
