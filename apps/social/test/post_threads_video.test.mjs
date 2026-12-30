// Threads 영상 게시: 컨테이너 형식, 중복 차단, 처리 오류, 입력 검사.
import test from 'node:test';
import assert from 'node:assert/strict';
import { publishThreadsVideo } from '../lib/meta.mjs';
import { reelInputErrors } from '../post_reel.mjs';

const TEXT = '새해엔 새 코치! 나에게 맞는 코치를 골라 보세요.';
const VIDEO = 'https://cdn.example.com/a.mp4';

function fakeThreads({ recent = [], status = 'FINISHED' } = {}) {
  const calls = [];
  globalThis.fetch = async (url, opt = {}) => {
    const u = new URL(url);
    const m = opt.method || 'GET';
    calls.push({ m, path: u.pathname, body: opt.body ? Object.fromEntries(opt.body) : {} });
    const ok = (j) => ({ ok: true, json: async () => j });
    if (u.pathname.endsWith('/me')) return ok({ id: '1', username: 'havit_app' });
    if (m === 'GET' && u.pathname.endsWith('/1/threads')) return ok({ data: recent });
    if (u.pathname.endsWith('/threads_publish')) return ok({ id: 'p1' });
    if (m === 'POST') return ok({ id: 'c1' });
    if (u.searchParams.get('fields') === 'status') return ok({ status });
    return ok({ permalink: 'https://threads/p1' });
  };
  return calls;
}

test('영상 컨테이너를 VIDEO 형식으로 만들고 게시한다', async () => {
  const calls = fakeThreads();
  const r = await publishThreadsVideo({ token: 't', videoUrl: VIDEO, text: TEXT });
  const create = calls.find((c) => c.m === 'POST' && c.path.endsWith('/1/threads'));
  assert.equal(create.body.media_type, 'VIDEO');
  assert.equal(create.body.video_url, VIDEO);
  assert.equal(create.body.text, TEXT);
  assert.equal(r.url, 'https://threads/p1');
});

test('이미 올라간 글이면 다시 올리지 않는다', async () => {
  const calls = fakeThreads({ recent: [{ id: 'old', text: TEXT, permalink: 'https://threads/old', timestamp: new Date().toISOString() }] });
  const r = await publishThreadsVideo({ token: 't', videoUrl: VIDEO, text: TEXT });
  assert.equal(r.url, 'https://threads/old');
  assert.ok(!calls.some((c) => c.m === 'POST'));
});

test('영상 처리 오류면 게시하지 않고 실패한다', { timeout: 30000 }, async () => {
  const calls = fakeThreads({ status: 'ERROR' });
  await assert.rejects(publishThreadsVideo({ token: 't', videoUrl: VIDEO, text: TEXT }), /컨테이너 오류/);
  assert.ok(!calls.some((c) => c.path.endsWith('/threads_publish')));
});

test('입력 검사: Threads 는 500자까지, 토큰 이름도 Threads 기준', () => {
  const base = { channel: 'threads', lang: 'ko', videoUrl: VIDEO, token: 't' };
  assert.deepEqual(reelInputErrors({ ...base, caption: 'a'.repeat(500) }), []);
  assert.equal(reelInputErrors({ ...base, caption: 'a'.repeat(501) }).length, 1);
  assert.equal(reelInputErrors({ ...base, caption: 'a'.repeat(497) + '💛' }).length, 1);
  assert.match(reelInputErrors({ ...base, caption: TEXT, token: undefined })[0], /THREADS_TOKEN_KO/);
  assert.equal(reelInputErrors({ ...base, channel: 'x', caption: TEXT }).length, 1);
});
