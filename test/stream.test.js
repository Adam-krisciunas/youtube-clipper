const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { join } = require('node:path')
const { execFileSync } = require('node:child_process')
const { createStream, parseIndex, interval } = require('../app/stream')
const tmp = fs.mkdtempSync(join(require('node:os').tmpdir(), 'clipper-stream-'))
process.env.CLIPPER_OUTPUT = tmp
const { exportClip } = require('../app/media')
require('node:test').after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }))
const windows = process.platform === 'win32'
const bin =
  process.env.CLIPPER_BIN ||
  (windows
    ? join(process.env.LOCALAPPDATA, 'Clipper', 'bin')
    : join(process.env.PREFIX || '/usr', 'bin'))
const executable = (name) => join(bin, name + (windows ? '.exe' : ''))
const formats = () => [
  {
    protocol: 'https',
    url: 'https://test.googlevideo.com/v',
    height: 720,
    vcodec: 'avc1.4d401f',
    acodec: 'none',
  },
  { protocol: 'https', url: 'https://test.googlevideo.com/a', acodec: 'mp4a.40.2', vcodec: 'none' },
]

test('segment boundaries exclude adjacent fragments', () => {
  const segments = [0, 1, 2].map((i) => ({
    start: i * 5,
    end: i * 5 + 5,
    offset: 200 + i * 100,
    bytes: 100,
  }))
  assert.deepEqual(interval(segments, 5, 10), { from: 300, to: 400 })
  assert.deepEqual(interval(segments, 4.9, 10.1), { from: 200, to: 500 })
  assert.throws(() => interval(segments, 16, 17))
})

test('rejects non-range servers without reading the media body', async (t) => {
  let reads = 0
  t.mock.method(global, 'fetch', async () => ({
    status: 200,
    headers: new Headers(),
    body: { cancel() {} },
    arrayBuffer() {
      reads++
    },
  }))
  await assert.rejects(createStream({ formats: formats() }), /could not serve/)
  assert.equal(reads, 0)
  await assert.rejects(createStream({ formats: [] }), /no supported/)
  await assert.rejects(createStream({ is_live: true }), /recorded video/)
})

test('real fragmented MP4 over mock CDN only fetches requested portions', async (t) => {
  const tracks = {},
    calls = []
  for (const id of ['v', 'a']) {
    const file = join(tmp, id + '.mp4')
    execFileSync(
      executable('ffmpeg'),
      [
        '-nostdin',
        '-v',
        'error',
        '-i',
        join(__dirname, '../app/sample.mp4'),
        '-map',
        '0:' + id,
        '-c',
        'copy',
        '-movflags',
        '+dash+global_sidx',
        '-frag_duration',
        '2000000',
        file,
      ],
      { windowsHide: true },
    )
    tracks[id] = fs.readFileSync(file)
  }
  t.mock.method(global, 'fetch', async (url, { headers }) => {
    const id = url.pathname.slice(1)
    const track = tracks[id]
    const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(headers.Range)
    calls.push([id, Number(start), Number(end) + 1])
    return new Response(track.subarray(Number(start), Number(end) + 1), {
      status: 206,
      headers: { 'Content-Range': 'bytes ' + start + '-' + end + '/' + track.length },
    })
  })
  const media = await createStream({ formats: formats(), title: 'Clipper sample' })
  assert.deepEqual(calls, [
    ['v', 0, 4096],
    ['a', 0, 4096],
  ])
  assert.ok(!JSON.stringify(media.remote.manifest).includes('googlevideo.com'))
  const seg = parseIndex(tracks.v).segments[8]
  assert.deepEqual(
    await media.remote.fragment('v', 8),
    tracks.v.subarray(seg.offset, seg.offset + seg.bytes),
  )
  await media.remote.fragment('v', 8)
  assert.equal(calls.length, 3)
  for (const format of ['mp4', 'mp3']) {
    calls.length = 0
    const options = {
      start: 16.4,
      end: 17.7,
      format,
      quality: format === 'mp4' ? 'original' : '192',
      name: 'Range',
    }
    const name = await exportClip(media, options, {}, tmp)
    const ids = format === 'mp4' ? ['v', 'a'] : ['a']
    assert.deepEqual(
      calls,
      ids.map((id) => {
        const s = parseIndex(tracks[id]).segments[8]
        return [id, s.offset, s.offset + s.bytes]
      }),
    )
    const data = JSON.parse(
      execFileSync(
        executable('ffprobe'),
        [
          '-v',
          'error',
          '-of',
          'json',
          '-show_entries',
          'stream=codec_name,duration',
          join(tmp, name),
        ],
        { windowsHide: true },
      ),
    )
    assert.equal(data.streams.length, ids.length)
    for (const s of data.streams) assert.ok(Math.abs(Number(s.duration) - 1.3) < 0.06)
  }
  assert.equal(fs.readdirSync(tmp).filter((n) => n.startsWith('selection-')).length, 0)
})
