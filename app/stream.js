// Keep signed track URLs on the loopback server. Serve only indexed ranges.
const { open } = require('node:fs/promises')
const { join } = require('node:path')

const unsupported =
  'This video has no supported seekable MP4 stream. Try another link or open a local video.'
const expired = 'YouTube could not serve that segment. Reload the link and try again.'
const maxIndex = 2 * 1024 * 1024
const chunkSize = 4 * 1024 * 1024

function parseIndex(buffer) {
  // An ISO BMFF sidx box maps presentation times to contiguous fragment byte ranges.
  for (let p = 0; p + 8 <= buffer.length;) {
    const size = buffer.readUInt32BE(p)
    if (size < 8 || p + size > maxIndex) throw new Error(unsupported)
    if (p + size > buffer.length) return null
    if (buffer.toString('ascii', p + 4, p + 8) !== 'sidx') {
      p += size
      continue
    }
    const box = buffer.subarray(p, p + size)
    const version = box[8],
      scale = box.readUInt32BE(16)
    if (version > 1 || !scale) throw new Error(unsupported)
    let pos = 20
    const number = () => {
      const n = version ? Number(box.readBigUInt64BE(pos)) : box.readUInt32BE(pos)
      pos += version ? 8 : 4
      return n
    }
    let ticks = number(),
      offset = p + size + number()
    const count = box.readUInt16BE(pos + 2)
    pos += 4
    if (!count || pos + count * 12 > box.length) throw new Error(unsupported)
    const segments = []
    for (let i = 0; i < count; i++, pos += 12) {
      const bytes = box.readUInt32BE(pos),
        length = box.readUInt32BE(pos + 4)
      if (!bytes || bytes >= 0x80000000 || !length || !Number.isSafeInteger(offset + bytes))
        throw new Error(unsupported)
      segments.push({ start: ticks / scale, end: (ticks + length) / scale, offset, bytes })
      ticks += length
      offset += bytes
    }
    return { init: buffer.subarray(0, p), segments, duration: ticks / scale }
  }
  return null
}

async function range(track, start, end, signal) {
  const url = new URL(track.url)
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.googlevideo.com'))
    throw new Error(unsupported)
  for (let attempt = 0; attempt < 3; attempt++) {
    signal?.throwIfAborted()
    try {
      const response = await fetch(url, {
        redirect: 'error',
        headers: {
          'User-Agent': track.http_headers?.['User-Agent'] || 'Mozilla/5.0',
          'Accept-Encoding': 'identity',
          Range: 'bytes=' + start + '-' + end,
        },
        signal: AbortSignal.any([AbortSignal.timeout(20000), ...(signal ? [signal] : [])]),
      })
      const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range'))
      // Never consume an unbounded 200 response if the CDN ignores Range.
      if (
        response.status !== 206 ||
        !match ||
        Number(match[1]) !== start ||
        Number(match[2]) !== Math.min(end, Number(match[3]) - 1)
      ) {
        await response.body?.cancel()
        throw new Error(expired)
      }
      const buf = Buffer.from(await response.arrayBuffer())
      if (buf.length === Number(match[2]) - start + 1) return buf
    } catch {
      signal?.throwIfAborted()
    }
  }
  throw new Error(expired)
}

async function index(track, signal) {
  if (track.index) return track.index
  let buffer = Buffer.alloc(0)
  for (let size = 4096; size <= maxIndex; size *= 2) {
    const part = await range(track, buffer.length, size - 1, signal)
    buffer = Buffer.concat([buffer, part])
    const parsed = parseIndex(buffer)
    if (parsed) return (track.index = parsed)
    if (buffer.length < size) break
  }
  throw new Error(unsupported)
}

async function createStream(info, signal) {
  if (info.is_live || info.live_status === 'is_upcoming')
    throw new Error('Choose a recorded video instead of a live stream.')
  const direct = info.formats.filter((f) => f.protocol === 'https' && f.url)
  const videos = direct
    .filter((f) => /^avc1/.test(f.vcodec) && f.acodec === 'none' && f.height <= 1080)
    .sort((a, b) => a.height - b.height || a.fps - b.fps)
  const audio = direct
    .filter((f) => f.acodec === 'mp4a.40.2' && f.vcodec === 'none' && (f.audio_channels || 2) <= 2)
    .at(-1)
  if (!videos.length || !audio) throw new Error(unsupported)
  const video = videos.find((f) => f.height >= 360) || videos.at(-1)
  const [vi, ai] = await Promise.all([index(video, signal), index(audio, signal)])
  const board = info.formats
    .filter((f) => f.protocol === 'mhtml' && f.fragments?.length && f.columns && f.rows && f.fps)
    .sort((a, b) => Math.abs(a.width - 160) - Math.abs(b.width - 160))[0]
  const previous = new Map()
  async function fragment(type, n) {
    if (type === 'sheet') {
      const src = board?.fragments[n]?.url
      if (!src || new URL(src).origin !== 'https://i.ytimg.com')
        throw new Error('Thumbnail unavailable')
      const result = await fetch(src, { redirect: 'error', signal: AbortSignal.timeout(12000) })
      if (!result.ok) throw new Error('Thumbnail unavailable')
      return Buffer.from(await result.arrayBuffer())
    }
    const track = type === 'v' ? video : audio
    if (n === 'init') return track.index.init
    const seg = track.index.segments[n]
    if (!seg || seg.bytes > 16 * 1024 * 1024) throw new Error(unsupported)
    const id = type + n
    if (!previous.has(id)) {
      if (previous.size >= 10) previous.delete(previous.keys().next().value)
      previous.set(
        id,
        range(track, seg.offset, seg.offset + seg.bytes - 1).catch((err) => {
          previous.delete(id)
          throw err
        }),
      )
    }
    return previous.get(id)
  }
  const duration = Math.min(vi.duration, ai.duration)
  return {
    title: info.title,
    duration,
    audio: true,
    remote: {
      videos,
      audio,
      fragment,
      manifest: {
        duration,
        height: video.height,
        maxHeight: videos.at(-1).height,
        board: board && {
          fps: board.fps,
          columns: board.columns,
          rows: board.rows,
          count: board.fragments.length,
        },
        tracks: [
          {
            id: 'v',
            mime: 'video/mp4; codecs="' + video.vcodec + '"',
            ends: vi.segments.map((s) => s.end),
          },
          {
            id: 'a',
            mime: 'audio/mp4; codecs="' + audio.acodec + '"',
            ends: ai.segments.map((s) => s.end),
          },
        ],
      },
    },
  }
}

function interval(segments, start, end) {
  const first = segments.find((s) => s.end > start)
  const last = segments.findLast((s) => s.start < end)
  if (!first || !last || first.offset > last.offset) throw new Error(unsupported)
  return { from: first.offset, to: last.offset + last.bytes }
}

async function downloadSelection(remote, { format, quality, start, end }, job, dir) {
  const tracks = [remote.audio]
  if (format === 'mp4') {
    const max = quality === 'original' ? 1080 : Number(quality)
    tracks.unshift(remote.videos.findLast((f) => f.height <= max) || remote.videos[0])
  }
  job.status = 'Fetching selected segments…'
  const signal = job.controller?.signal
  const ranges = await Promise.all(
    tracks.map(async (track) => {
      const { init, segments } = await index(track, signal)
      return { track, init, ...interval(segments, start, end) }
    }),
  )
  const total = ranges.reduce((n, r) => n + r.to - r.from, 0)
  let received = 0
  const inputs = ['-copyts']
  for (const { track, init, from, to } of ranges) {
    const file = join(dir, track === remote.audio ? 'audio.m4a' : 'video.mp4')
    const handle = await open(file, 'wx')
    try {
      // Preserve the fragment timestamps but omit the index of the unrequested media.
      await handle.writeFile(init)
      for (let p = from; p < to; p += chunkSize) {
        const bytes = await range(track, p, Math.min(to, p + chunkSize) - 1, signal)
        await handle.writeFile(bytes)
        received += bytes.length
        job.percent = (received / total) * 100
      }
    } finally {
      await handle.close()
    }
    inputs.push('-i', file)
  }
  return [...inputs, '-ss', String(start)]
}

module.exports = { parseIndex, interval, createStream, downloadSelection }
