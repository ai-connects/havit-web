// desktop-release 단위 시험: node scripts/test-desktop-release.mjs
import assert from 'node:assert/strict'
import { compareVersions, mergeLatest, parseName, readExe } from './desktop-release.mjs'

assert.equal(parseName('HAVIT-0.834.3.dmg').platform, 'mac')
assert.equal(parseName('HAVIT-0.834.3.zip').platform, 'windows')
for (const bad of ['HAVIT-0.830.6-8517-main-test.dmg', 'HAVIT-Setup.exe', 'HAVIT-0.834.dmg']) assert.throws(() => parseName(bad))
assert.ok(compareVersions('0.834.10', '0.834.9') > 0)
assert.equal(compareVersions('1.0.0', '1.0.0'), 0)
// 한쪽만 올리면 다른 쪽 버전은 그대로
const before = { mac: { version: '0.834.3', file: 'mac/HAVIT-0.834.3.dmg' }, windows: { version: '0.834.3', file: 'windows/HAVIT-0.834.3.zip' } }
assert.deepEqual(mergeLatest(before, [{ platform: 'windows', version: '0.835.0', name: 'HAVIT-0.835.0.zip' }]),
  { mac: before.mac, windows: { version: '0.835.0', file: 'windows/HAVIT-0.835.0.zip' } })
assert.throws(() => readExe(Buffer.alloc(100)))
console.log('test-desktop-release: ok')
