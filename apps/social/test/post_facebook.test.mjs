// Facebook 릴스 게시: 정상 흐름, 다른 페이지 차단, 중복 차단, 처리 오류, 입력 검사.
import test from 'node:test';
import assert from 'node:assert/strict';
import { publishFacebookReel } from '../lib/facebook.mjs';
import { facebookInputErrors } from '../post_facebook.mjs';

const TEXT = '1월 1일부터 벌써 운동을 빼먹었나요? 괜찮아요.';
const account = { page_name: 'Havit Korea' };
const base = { token: 't', account, video: Buffer.from('abc'), description: TEXT, waitMs: 1, retryWaitMs: 1 };

function fakeGraph({ name = 'Havit Korea 하비트', recent = [], finishFails = false, status = { publishing_phase: { status: 'complete' } } } = {}) {
  const calls = [];
  globalThis.fetch = async (url, opt = {}) => {
    const u = new URL(url);
    const body = opt.body instanceof URLSearchParams ? Object.fromEntries(opt.body) : opt.body;
    calls.push({ m: opt.method || 'GET', host: u.hostname, path: u.pathname, body, headers: opt.headers });
    const ok = (j) => ({ ok: true, json: async () => j });
    if (u.hostname === 'rupload.facebook.com') return ok({ success: true });
    if (u.pathname.endsWith('/me')) return ok({ id: '9', name });
    if (u.pathname.endsWith('/9/video_reels')) {
      if (!opt.method) return ok({ data: recent });
      if (body.upload_phase === 'start') return ok({ video_id: 'v1', upload_url: 'https://rupload.facebook.com/video-upload/v1' });
      return finishFails ? { ok: false, json: async () => ({ error: { message: 'limit' } }) } : ok({ success: true });
    }
    return ok({ status });
  };
  return calls;
}

test('업로드 뒤 공개로 게시하고 AI 표시를 켠다', async () => {
  const calls = fakeGraph();
  const r = await publishFacebookReel({ ...base, synthetic: true });
  const up = calls.find((c) => c.host === 'rupload.facebook.com');
  assert.equal(up.headers.file_size, '3');
  const fin = calls.find((c) => c.body?.upload_phase === 'finish');
  assert.equal(fin.body.video_state, 'PUBLISHED');
  assert.equal(fin.body.is_ai_generated, 'true');
  assert.equal(fin.body.description, TEXT);
  assert.deepEqual(r, { id: 'v1', url: 'https://www.facebook.com/reel/v1', published: true });
});

test('다른 페이지 토큰이면 올리지 않는다', async () => {
  const calls = fakeGraph({ name: 'Havit Japan' });
  await assert.rejects(publishFacebookReel(base), /다른 페이지/);
  assert.ok(!calls.some((c) => c.m === 'POST'));
});

test('같은 설명의 릴스가 있으면 다시 올리지 않는다', async () => {
  const calls = fakeGraph({ recent: [{ id: 'old', description: TEXT }] });
  assert.equal((await publishFacebookReel(base)).id, 'old');
  assert.ok(!calls.some((c) => c.m === 'POST'));
});

test('처리에 실패한 릴스는 이미 있는 것으로 보지 않는다', async () => {
  const calls = fakeGraph({ recent: [{ id: 'old', description: TEXT, status: { video_status: 'error' } }] });
  assert.equal((await publishFacebookReel(base)).id, 'v1');
  assert.ok(calls.some((c) => c.body?.upload_phase === 'finish'));
});

test('게시 요청·영상 처리 오류는 실패로 알린다', async () => {
  fakeGraph({ finishFails: true });
  await assert.rejects(publishFacebookReel(base), /limit/);
  fakeGraph({ status: { video_status: 'error' } });
  await assert.rejects(publishFacebookReel(base), /영상 처리 오류/);
});

test('입력 검사', () => {
  assert.deepEqual(facebookInputErrors({ account, video: 'a.mp4', description: TEXT }), []);
  assert.equal(facebookInputErrors({ account: undefined, video: 'a.mov', description: '' }).length, 3);
});

test('managedPages: /me/accounts 에서 빠진 페이지를 허용된 ID 로 찾아 합친다', async () => {
  const { managedPages } = await import('../lib/facebook.mjs');
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const p = new URL(url).pathname.replace(/^\/v[\d.]+/, '');
    const body = {
      '/me/accounts': { data: [{ id: '1', name: 'A', access_token: 'a' }] },
      '/debug_token': { data: { granular_scopes: [{ scope: 'pages_show_list', target_ids: ['1', '2', '3'] }] } },
      '/2': { id: '2', name: 'B', access_token: 'b' },
    }[p];
    return new Response(JSON.stringify(body || { error: { message: 'no' } }), { status: body ? 200 : 400 });
  };
  try {
    assert.deepEqual((await managedPages('u', { appId: '9', appSecret: 's' })).map((p) => p.id), ['1', '2']);
  } finally { globalThis.fetch = real; }
});
