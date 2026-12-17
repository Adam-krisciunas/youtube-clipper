const { test, after } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { join } = require('node:path')
const { execFileSync } = require('node:child_process')
const tmp = fs.mkdtempSync(join(require('node:os').tmpdir(), 'clipper-test-'))
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }))
process.env.CLIPPER_OUTPUT = tmp
const { youtube, cleanName } = require('../app/media')
const { start } = require('../app/server')

test('normalizes video links and discards playlist and tracking parameters', () => {
  for (const link of [
    'youtu.be/abcdefgh123?t=20',
    'https://m.youtube.com/watch?list=x&v=abcdefgh123',
    'https://youtube.com/shorts/abcdefgh123?si=test',
    'www.youtube.com/embed/abcdefgh123',
  ]) {
    assert.equal(youtube(link), 'https://www.youtube.com/watch?v=abcdefgh123')
  }
  for (const invalid of [
    'file:///private',
    'https://youtube.com.example.org/watch?v=abcdefgh123',
    'https://youtube.com@evil.test/shorts/abcdefgh123',
    'https://youtu.be/invalid',
    '--help',
    'youtube.com/playlist?list=x',
  ]) {
    assert.throws(() => youtube(invalid))
  }
})

test('sanitizes Windows file names', () => {
  assert.equal(cleanName('CON.txt'), 'Clip')
  assert.equal(cleanName('A <clip> ? '), 'A clip')
  assert.equal(cleanName('..'), 'Clip')
})

test('local app imports, seeks and exports clips', async (t) => {
  const app = await start()
  t.after(app.close)
  const { origin, hash } = new URL(app.url)
  const key = hash.slice(1)
  async function post(route, data = {}, headers = {}) {
    const res = await fetch(origin + '/' + route, {
      method: 'POST',
      headers: { 'X-Clipper': key, ...headers },
      body: Buffer.isBuffer(data) ? data : JSON.stringify(data),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error || String(res.status))
    return body
  }
  await assert.rejects(post('status', {}, { 'X-Clipper': 'wrong' }), /403/)
  await assert.rejects(post('status', {}, { Origin: 'https://example.com' }), /403/)
  await assert.rejects(post('load', { url: 'https://example.com/' }), /YouTube/)
  assert.equal((await post('status')).revision, 0)
  const sample = fs.readFileSync(join(__dirname, '../app/sample.mp4'))
  await post('local', sample, { 'X-Filename': 'Test%20Clip.mp4' })
  const state = await post('status')
  assert.equal(state.title, 'Test Clip')
  assert.equal(state.audio, true)
  assert.equal(state.duration, 24)
  const res = await fetch(origin + '/video/' + key + '/' + state.revision, {
    headers: { Range: 'bytes=0-99' },
  })
  assert.equal(res.status, 206)
  assert.equal((await res.arrayBuffer()).byteLength, 100)
  const base = { name: 'Test Clip', start: 3.2, end: 4.7, format: 'mp4', quality: 'original' }
  await assert.rejects(post('export', { ...base, end: 25 }), /range/)
  await assert.rejects(post('export', { ...base, quality: 'unknown' }), /settings/)
  for (const [format, quality, expected] of [
    ['mp4', 'original', 'Test Clip.mp4'],
    ['mp4', '480', 'Test Clip (2).mp4'],
    ['mp3', '320', 'Test Clip.mp3'],
  ]) {
    const { name } = await post('export', { ...base, format, quality })
    assert.equal(name, expected)
    const probe = join(
      process.env.CLIPPER_BIN || join(process.env.LOCALAPPDATA, 'Clipper', 'bin'),
      'ffprobe.exe',
    )
    const info = JSON.parse(
      execFileSync(probe, [
        '-v',
        'error',
        '-of',
        'json',
        '-show_entries',
        'stream=codec_name,height:format=duration',
        join(tmp, name),
      ]),
    )
    assert.ok(Math.abs(info.format.duration - 1.5) < 0.05)
    assert.deepEqual(
      info.streams.map((s) => s.codec_name),
      format === 'mp4' ? ['h264', 'aac'] : ['mp3'],
    )
    if (format === 'mp4') assert.equal(info.streams[0].height, quality === '480' ? 480 : 720)
  }
})
