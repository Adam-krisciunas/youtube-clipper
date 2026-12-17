const { spawn } = require('node:child_process')
const { join } = require('node:path')
const { existsSync } = require('node:fs')
const { copyFile, rm, mkdir } = require('node:fs/promises')
const { COPYFILE_EXCL } = require('node:fs').constants
const { homedir } = require('node:os')
const { randomUUID } = require('node:crypto')

const bin = process.env.CLIPPER_BIN || join(process.env.LOCALAPPDATA, 'Clipper', 'bin')
const downloads = process.env.CLIPPER_OUTPUT || join(homedir(), 'Downloads', 'Clipper')
const exe = (name) => join(bin, name + '.exe')
const ready = () => ['ffmpeg', 'ffprobe', 'yt-dlp', 'deno'].every((n) => existsSync(exe(n)))

function youtube(input) {
  let url
  try {
    const s = input.trim()
    url = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s)
  } catch {}
  const bad = new Error('Paste a YouTube video link, such as youtube.com/watch?v=… or youtu.be/…')
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password) throw bad
  const [type, id] = url.pathname.split('/').slice(1)
  const host = url.hostname.replace(/^www\./, '')
  let video
  if (host === 'youtu.be') video = type
  if (
    ['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com'].includes(host)
  ) {
    if (type === 'watch') video = url.searchParams.get('v')
    if (['shorts', 'live', 'embed', 'v'].includes(type)) video = id
  }
  if (!/^[A-Za-z0-9_-]{11}$/.test(video || '')) throw bad
  return 'https://www.youtube.com/watch?v=' + video
}

function cleanName(name) {
  const s = String(name || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 110)
    .replace(/[. ]+$/, '')
  return !s || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s) ? 'Clip' : s
}

function run(name, args, job, onLine = () => {}) {
  if (job.cancelled) throw new Error('Cancelled')
  return new Promise((resolve, reject) => {
    const child = spawn(exe(name), args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    job.child = child
    let out = '',
      err = '',
      partial = ''
    child.stdout.setEncoding('utf8').on('data', (data) => {
      out = (out + data).slice(-64000)
      const lines = (partial + data).split(/\r?\n/)
      partial = lines.pop()
      for (const line of lines) onLine(line)
    })
    child.stderr.setEncoding('utf8').on('data', (s) => {
      err = (err + s).slice(-4000)
    })
    child.on('error', () =>
      reject(new Error('Cannot start ' + name + '. Run Install Clipper again.')),
    )
    child.on('close', (code) => {
      job.child = null
      if (job.cancelled) return reject(new Error('Cancelled'))
      if (code === 0) return resolve(out)
      if (/space left|disk full|not enough space/i.test(err))
        return reject(new Error('Free up disk space and try again.'))
      if (name === 'yt-dlp') {
        const detail =
          err
            .split(/\r?\n/)
            .filter((s) => s.includes('ERROR:'))
            .pop() || ''
        const reason = detail
          .replace(/^.*?(?:ERROR: )(\[youtube\] [\w-]{11}: )?/, '')
          .split(/https?:\/\//)[0]
          .slice(0, 240)
        return reject(
          new Error(
            reason || 'Could not download this video. Check your connection or try another link.',
          ),
        )
      }
      reject(
        new Error(
          name === 'ffprobe'
            ? 'Cannot read this file. Select a playable video.'
            : 'FFmpeg could not process this media. Check available disk space and try a different source.',
        ),
      )
    })
  })
}

async function fetchVideo(url, dir, job) {
  const canonical = youtube(url)
  let title = 'YouTube video'
  job.status = 'Checking YouTube…'
  await run(
    'yt-dlp',
    [
      '--ignore-config',
      '--no-playlist',
      '--no-simulate',
      '--no-cache-dir',
      '--encoding',
      'utf-8',
      '--ffmpeg-location',
      bin,
      '--js-runtimes',
      'deno:' + exe('deno'),
      '--match-filter',
      '!is_live & !is_upcoming',
      '--socket-timeout',
      '20',
      '--retries',
      '3',
      '--max-filesize',
      '8G',
      '--newline',
      '--progress',
      '--no-colors',
      '--print',
      'before_dl:TITLE:%(title)j',
      '--progress-template',
      'download:PROGRESS:%(progress._percent_str)s',
      '-f',
      'bv[vcodec^=avc1][height<=1080]+ba[acodec^=mp4a]/b[vcodec^=avc1][height<=1080]/bv[height<=1080]+ba/b',
      '--merge-output-format',
      'mp4',
      '--remux-video',
      'mp4',
      '-o',
      join(dir, 'source.%(ext)s'),
      '--',
      canonical,
    ],
    job,
    (line) => {
      if (line.startsWith('TITLE:')) {
        try {
          title = JSON.parse(line.slice(6))
        } catch {
          /* Keep the fallback title. */
        }
      }
      if (line.startsWith('PROGRESS:')) {
        job.status = 'Downloading source…'
        job.percent = parseFloat(line.slice(9)) || 0
      }
    },
  )
  if (!existsSync(join(dir, 'source.mp4')))
    throw new Error('Choose a recorded video under 8 GB. Live streams are unsupported.')
  return title
}

async function probe(file, job) {
  const info = JSON.parse(
    await run(
      'ffprobe',
      [
        '-v',
        'error',
        '-protocol_whitelist',
        'file',
        '-format_whitelist',
        'mov,matroska,webm,avi,mpeg,mpegts,flv,asf,ogg,m4v,h264,hevc',
        '-show_entries',
        'format=duration:stream=codec_type,codec_name,pix_fmt',
        '-of',
        'json',
        file,
      ],
      job,
    ),
  )
  const video = info.streams.find((s) => s.codec_type === 'video')
  const audio = info.streams.find((s) => s.codec_type === 'audio')
  const duration = Number(info.format.duration)
  if (!video || !Number.isFinite(duration) || duration < 0.1)
    throw new Error('Select a video with a known duration.')
  return {
    duration,
    audio: !!audio,
    compatible:
      video.codec_name === 'h264' &&
      video.pix_fmt === 'yuv420p' &&
      (!audio || audio.codec_name === 'aac'),
  }
}

function encode(args, length, job) {
  job.percent = 0
  return run('ffmpeg', ['-nostdin', '-v', 'error', '-progress', 'pipe:1', ...args], job, (line) => {
    if (line.startsWith('out_time_us='))
      job.percent = Math.min(99, Number(line.slice(12)) / 10000 / length || 0)
  })
}

async function prepare(dir, title, job, local = false) {
  job.status = 'Preparing preview…'
  const source = join(dir, local ? 'input' : 'source.mp4')
  const info = await probe(source, job)
  let file = source
  if (local || !info.compatible) {
    file = join(dir, 'preview.mp4')
    await encode(
      [
        '-i',
        source,
        '-map',
        '0:v:0',
        '-map',
        '0:a:0?',
        ...(info.compatible
          ? ['-c', 'copy']
          : [
              '-vf',
              'scale=trunc(iw/2)*2:trunc(ih/2)*2',
              '-c:v',
              'libx264',
              '-pix_fmt',
              'yuv420p',
              '-preset',
              'veryfast',
              '-crf',
              '18',
              '-c:a',
              'aac',
              '-b:a',
              '192k',
            ]),
        file,
      ],
      info.duration,
      job,
    )
  }
  return { file, source, dir, title, ...info }
}

async function exportClip(media, options, job, tmp) {
  const { start, end, format, quality } = options
  if (
    ![start, end].every(Number.isFinite) ||
    start < 0 ||
    end > media.duration + 0.1 ||
    end - start < 0.099
  )
    throw new Error('Choose a valid trim range of at least 0.1 seconds.')
  const video = format === 'mp4'
  if (
    !['mp4', 'mp3'].includes(format) ||
    !(video ? ['original', '720', '480'] : ['320', '192', '128']).includes(quality)
  )
    throw new Error('Invalid export settings.')
  if (!video && !media.audio) throw new Error('This video has no audio track.')
  const temp = join(tmp, randomUUID() + '.' + format)
  job.status = 'Exporting ' + format.toUpperCase() + '…'
  const height = quality === 'original' ? 'ih' : 'min(ih\\,' + quality + ')'
  const codec = video
    ? [
        '-map',
        '0:v:0',
        '-map',
        '0:a:0?',
        '-vf',
        'scale=-2:trunc(' + height + '/2)*2',
        '-c:v',
        'libx264',
        '-crf',
        '18',
        '-preset',
        'veryfast',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-movflags',
        '+faststart',
      ]
    : [
        '-map',
        '0:a:0',
        '-vn',
        '-c:a',
        'libmp3lame',
        '-ar',
        '44100',
        '-ac',
        '2',
        '-b:a',
        quality + 'k',
      ]
  try {
    await encode(
      [
        '-ss',
        String(start),
        '-i',
        media.source,
        '-t',
        String(end - start),
        '-map_metadata',
        '-1',
        '-map_chapters',
        '-1',
        ...codec,
        temp,
      ],
      end - start,
      job,
    )
    if (job.cancelled) throw new Error('Cancelled')
    await mkdir(downloads, { recursive: true })
    const base = cleanName(options.name)
    for (let n = 1; ; n++) {
      const name = base + (n === 1 ? '' : ' (' + n + ')') + '.' + format
      try {
        await copyFile(temp, join(downloads, name), COPYFILE_EXCL)
        return name
      } catch (e) {
        if (e.code !== 'EEXIST') throw e
      }
    }
  } finally {
    await rm(temp, { force: true })
  }
}

module.exports = { ready, youtube, cleanName, fetchVideo, prepare, exportClip, downloads, probe }
