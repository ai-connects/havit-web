// 주간 세로 영상(언어별 파일)을 YouTube·Facebook·Instagram·Threads 에 한 번에 올린다(수동 실행 전용).
//   node post_video.mjs --dir ~/Desktop/week02 --copy videos/week02.json [--channels youtube,facebook,instagram,threads] [--langs ko,en] [--skip-missing] [--upload]
// 기본은 확인만 한다. --upload 를 붙이면 전체 공개로 올린다. 다시 실행하면 이미 올라간 것은 건너뛴다.
// YouTube·Facebook 은 이 컴퓨터의 .env 토큰, Instagram·Threads 는 S3 공개 주소 + GitHub Actions(social-post-reel) 로 올린다.
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { fbTokenKey, isExpectedPage, myPage, publishFacebookReel } from './lib/facebook.mjs';
import { bannedErrors } from './lib/lint.mjs';
import { ENV_FILE, config, readJson } from './lib/source.mjs';
import { accessToken, myChannel, uploadYouTube, ytTokenKey } from './lib/youtube.mjs';
import { facebookInputErrors } from './post_facebook.mjs';
import { reelInputErrors } from './post_reel.mjs';
import { youtubeInputErrors } from './post_youtube.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const run = async (cmd, args) => (await promisify(execFile)(cmd, args, { cwd: HERE, maxBuffer: 2e7 })).stdout;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WORKFLOW = 'social-post-reel.yml';
export const CHANNELS = ['youtube', 'facebook', 'instagram', 'threads'];
const VIA_ACTIONS = ['instagram', 'threads'];

/** 폴더(하위 폴더 제외)에서 언어별 영상 찾기: 파일 이름이 _<언어>.mp4 로 끝나야 한다. */
export function findVideos(files, langs) {
  const videos = {};
  const errors = [];
  for (const lang of langs) {
    const hits = files.filter((f) => f.toLowerCase().endsWith(`_${lang}.mp4`));
    if (hits.length === 1) videos[lang] = hits[0];
    else errors.push(`${lang}: 영상 ${hits.length}개(1개여야 함, 이름 끝이 _${lang}.mp4)`);
  }
  return { videos, errors };
}

/** 채널별 설명글. AI 음성 안내는 모든 채널에 들어간다. 프로필 링크 안내는 Instagram·Threads 만. */
export function caption(channel, copy, lines) {
  const extra = [VIA_ACTIONS.includes(channel) && `👉 ${lines.profile_link}`, `🎙️ ${lines.ai_voice}`].filter(Boolean).join('\n');
  return [copy.body.trim(), extra, copy.hashtags.trim()].join('\n\n');
}

/** 올리기 전 문구 검사(길이·금지어·빈칸). */
export function copyErrors({ channel, lang, copy, lines, account, video }) {
  if (!copy?.title?.trim() || !copy?.body?.trim() || !copy?.hashtags?.trim()) return ['title·body·hashtags 가 모두 있어야 함'];
  const text = caption(channel, copy, lines);
  const errors = bannedErrors(`${copy.title}\n${text}`, lang);
  if (channel === 'youtube') errors.push(...youtubeInputErrors({ account, video, title: copy.title, description: text, privacy: 'public' }));
  else if (channel === 'facebook') errors.push(...facebookInputErrors({ account, video, description: text }));
  else errors.push(...reelInputErrors({ channel, lang, videoUrl: 'https://check', caption: text, token: 'actions' }));
  return errors;
}

const ytAccess = (lang) => accessToken({ clientId: process.env.YT_CLIENT_ID, clientSecret: process.env.YT_CLIENT_SECRET, refreshToken: process.env[ytTokenKey(lang)] });
const hasToken = ({ channel, lang }) => channel === 'youtube'
  ? Boolean(process.env.YT_CLIENT_ID && process.env.YT_CLIENT_SECRET && process.env[ytTokenKey(lang)])
  : channel !== 'facebook' || Boolean(process.env[fbTokenKey(lang)]);

/** 토큰이 맞는 계정 것인지 확인하고 계정 이름을 돌려준다. */
async function checkAccount({ channel, lang, account }) {
  if (channel === 'youtube') {
    const me = await myChannel(await ytAccess(lang));
    if (me.id !== account.channel_id) throw new Error(`다른 채널 토큰: ${me.title}`);
    return `${me.title} (${me.handle})`;
  }
  const page = await myPage(process.env[fbTokenKey(lang)]);
  if (!isExpectedPage(page, account)) throw new Error(`다른 페이지 토큰: ${page.name}`);
  return page.name;
}

async function uploadDirect({ channel, lang, account, copy, text, file }) {
  const video = readFileSync(file);
  if (channel === 'facebook') {
    const r = await publishFacebookReel({ token: process.env[fbTokenKey(lang)], account, video, description: text, synthetic: true });
    return `${r.recovered ? '이미 있음' : r.published ? '게시됨' : '처리 중(잠시 뒤 확인)'} ${r.url}`;
  }
  const r = await uploadYouTube({ token: await ytAccess(lang), expectedChannelId: account.channel_id, video, title: copy.title, description: text, tags: config('video').youtube_tags, lang, privacy: 'public', synthetic: true });
  if (r.privacy && r.privacy !== 'public') throw new Error(`올라갔지만 ${r.privacy} 상태 — YouTube 스튜디오에서 공개로 바꾸세요: ${r.url}`);
  return `${r.recovered ? '이미 있음(공개 상태는 직접 확인)' : '게시됨'} ${r.url}`;
}

/** S3 공개 주소를 만든다. 이름에 내용 해시가 들어가 다른 영상을 덮어쓰지 않고, 이미 있으면 다시 올리지 않는다. */
async function publicUrl(file) {
  const bucket = process.env.SOCIAL_MEDIA_BUCKET || 'havit-prod-us-east';
  const prefix = process.env.SOCIAL_MEDIA_PREFIX || 'image/sns';
  const hash = createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 10);
  const key = `${prefix}/reels/${path.basename(file, path.extname(file)).toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}-${hash}.mp4`;
  const url = `https://${bucket}.s3.amazonaws.com/${key}`;
  const exists = async () => (await fetch(url, { method: 'HEAD' })).ok;
  if (await exists()) return url;
  await run('aws', ['s3', 'cp', file, `s3://${bucket}/${key}`, '--content-type', 'video/mp4', '--only-show-errors']);
  if (!await exists()) throw new Error(`S3 에 올렸지만 공개 주소가 열리지 않음: ${url}`);
  return url;
}

/** post_reel.mjs 로그에서 게시 주소를 읽는다(「게시됨: …」, 「게시됨(이미 올라가 있던 게시물): …」). */
export const postedUrl = (log) => log.match(/게시됨[^:\n]*: (https:\S+)/)?.[1] || null;
const runs = async () => JSON.parse(await run('gh', ['run', 'list', `--workflow=${WORKFLOW}`, '-L', '20', '--json', 'databaseId,displayTitle,status,conclusion']));

/** GitHub Actions 로 1건 게시하고 끝날 때까지 기다린다. 대기 중인 실행은 새 실행에 밀려 취소되므로, 앞선 실행이 끝난 뒤 시작한다. */
async function uploadViaActions({ channel, lang, text, url, ref }) {
  const until = async (what, fn, tries, ms) => {
    for (let i = 0; i < tries; i++) { const v = await fn(); if (v) return v; await sleep(ms); }
    throw new Error(`시간 초과: ${what}`);
  };
  await until('앞선 게시 작업', async () => (await runs()).every((r) => r.status === 'completed'), 90, 10000);
  const id = randomUUID();
  await run('gh', ['workflow', 'run', WORKFLOW, '--ref', ref, '-f', `channel=${channel}`, '-f', `lang=${lang}`, '-f', `video_url=${url}`, '-f', `caption=${text}`, '-f', 'dry_run=false', '-f', `request_id=${id}`]);
  const mine = async () => (await runs()).find((r) => r.displayTitle.includes(id));
  const done = await until('GitHub 작업 — 게시됐을 수 있으니 계정을 먼저 확인', async () => { const r = await mine(); return r?.status === 'completed' && r; }, 180, 5000);
  const log = await run('gh', ['run', 'view', String(done.databaseId), '--log']);
  const posted = postedUrl(log);
  if (done.conclusion !== 'success' || !posted) throw new Error(`GitHub 작업 ${done.databaseId} ${done.conclusion} — gh run view ${done.databaseId} --log-failed`);
  return `게시됨 ${posted}`;
}

async function pool(items, size, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => { while (queue.length) await fn(queue.shift()); }));
}

async function main() {
  try { process.loadEnvFile(ENV_FILE); } catch { /* .env 없음 */ }
  const settings = config('video');
  const { values: v } = parseArgs({ options: {
    dir: { type: 'string' }, copy: { type: 'string' }, channels: { type: 'string', default: CHANNELS.join(',') },
    langs: { type: 'string', default: Object.keys(settings.langs).join(',') }, ref: { type: 'string', default: 'main' },
    'skip-missing': { type: 'boolean', default: false }, upload: { type: 'boolean', default: false },
  } });
  if (!v.dir || !v.copy) throw new Error('--dir(영상 폴더)와 --copy(문구 파일)가 필요함');
  if (config('control').publishing_paused || process.env.SOCIAL_PAUSED === 'true') throw new Error('긴급 중지 중 — 올리지 않음');
  const channels = v.channels.split(',');
  const langs = v.langs.split(',');
  const unknown = [...channels.filter((c) => !CHANNELS.includes(c)), ...langs.filter((l) => !settings.langs[l])];
  if (unknown.length) throw new Error(`모르는 채널·언어: ${unknown.join(', ')}`);

  const { videos, errors } = findVideos(readdirSync(v.dir), langs);
  const copies = readJson(path.resolve(v.copy));
  const accounts = config('accounts').accounts;
  const jobs = channels.flatMap((channel) => langs.filter((l) => videos[l]).map((lang) => {
    const job = { channel, lang, name: `${channel} ${lang}`, copy: copies[lang], file: path.join(v.dir, videos[lang]), account: accounts.find((a) => a.channel === channel && a.lang === lang) };
    const bad = copyErrors({ ...job, lines: settings.langs[lang], video: job.file });
    errors.push(...bad.map((e) => `${job.name}: ${e}`));
    return bad.length ? job : { ...job, text: caption(channel, job.copy, settings.langs[lang]) };
  }));

  const missing = jobs.filter((j) => !hasToken(j));
  const ready = jobs.filter(hasToken);
  await pool(ready.filter((j) => !VIA_ACTIONS.includes(j.channel)), 4, async (j) => {
    try { console.log(`확인  ${j.name}: ${await checkAccount(j)}`); } catch (e) { errors.push(`${j.name}: ${e.message}`); }
  });
  const actions = ready.filter((j) => VIA_ACTIONS.includes(j.channel));
  if (actions.length) {
    await run('gh', ['auth', 'status']).then(() => console.log('확인  GitHub 로그인'), () => errors.push('GitHub 로그인 필요: gh auth login'));
    await run('aws', ['sts', 'get-caller-identity']).then(() => console.log('확인  AWS 로그인(업로드 권한은 올릴 때 확인됨)'), () => errors.push('AWS 로그인 필요: aws login (다른 프로필이면 AWS_PROFILE 지정)'));
  }
  for (const j of missing) console.log(`권한 없음  ${j.name}`);
  if (missing.length && !v['skip-missing']) errors.push(`권한 없는 계정 ${missing.length}개 — README 의 연결 방법대로 연결하거나 --skip-missing 으로 빼고 진행`);
  if (errors.length) throw new Error(`올리지 않음:\n- ${errors.join('\n- ')}`);
  if (!v.upload) { console.log(`\n확인 끝: ${ready.length}건 준비됨. 전체 공개로 올리려면 --upload`); return; }

  const failed = [];
  const attempt = async (j, fn) => {
    try { console.log(`✅ ${j.name}: ${await fn()}`); } catch (e) { failed.push(j.name); console.log(`❌ ${j.name}: ${String(e.stderr || e.message).trim().slice(0, 400)}`); }
  };
  await Promise.all([
    pool(ready.filter((j) => !VIA_ACTIONS.includes(j.channel)), 3, (j) => attempt(j, () => uploadDirect(j))),
    pool(actions, 1, (j) => attempt(j, async () => uploadViaActions({ ...j, ref: v.ref, url: await publicUrl(j.file) }))),
  ]);
  console.log(`\n결과: 성공 ${ready.length - failed.length} · 실패 ${failed.length} · 권한 없어 뺌 ${missing.length}`);
  if (failed.length) throw new Error(`실패: ${failed.join(', ')} — 같은 명령을 다시 실행하면 이미 올라간 것은 건너뜀`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(String(e.message).slice(0, 3000)); process.exit(1); });
}
