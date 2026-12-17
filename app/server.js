const http = require('node:http')
const fs = require('node:fs')
const fsp = fs.promises
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { randomBytes } = require('node:crypto')
const { pipeline } = require('node:stream/promises')
const { spawn } = require('node:child_process')
const media = require('./media')
const { downloads } = media
const files = {
  '/': 'index.html',
  '/ui.js': 'ui.js',
  '/player.js': 'player.js',
  '/style.css': 'style.css',
  '/favicon.ico': 'clipper.ico',
}
const types = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css',
  ico: 'image/x-icon',
  mp4: 'video/mp4',
}

function serve(req, res, file) {
  const { size } = fs.statSync(file)
  const range = req.headers.range
  let start = 0,
    end = size - 1
  if (range) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(range)
    if (match) {
      start = Number(match[1])
      if (match[2]) end = Math.min(end, Number(match[2]))
    }
    if (!match || start > end)
      return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
  }
  res.writeHead(range ? 206 : 200, {
    'Content-Type': types[file.split('.').pop()],
    'Content-Length': end - start + 1,
    'Accept-Ranges': 'bytes',
  })
  if (req.method === 'HEAD') return res.end()
  const stream = fs.createReadStream(file, { start, end })
  stream.on('error', () => res.destroy()).pipe(res)
  res.on('close', () => stream.destroy())
}

const windows = process.platform === 'win32'
function launch(url) {
  if (!windows) {
    spawn('termux-open-url', [url], { stdio: 'ignore' })
      .on('error', () => console.log('Open the URL above in Chrome.'))
      .unref()
    return
  }
  const browser = ['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA']
    .flatMap((key) =>
      ['Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe'].map((p) =>
        join(process.env[key] || '', p),
      ),
    )
    .find((p) => fs.existsSync(p))
  const child = browser
    ? spawn(browser, ['--app=' + url, '--window-size=1220,900'], {
        detached: true,
        stdio: 'ignore',
      })
    : spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], {
        windowsHide: true,
        stdio: 'ignore',
      })
  child.unref()
}

async function start(autoOpen = false) {
  const tmp = await fsp.mkdtemp(join(tmpdir(), 'Clipper-'))
  const key = randomBytes(24).toString('hex')
  const sample = join(__dirname, 'sample.mp4')
  let current = { file: sample, source: sample, title: 'Alpine Sunset', duration: 24, audio: true }
  let job = null,
    revision = 0,
    seen = Date.now(),
    origin
  function cancel() {
    if (!job) return
    job.cancelled = true
    job.controller.abort(new Error('Cancelled'))
    if (!windows) return job.child?.kill()
    if (job.child?.pid)
      spawn('taskkill.exe', ['/PID', String(job.child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      }).on('error', () => job?.child?.kill())
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    )
    const send = (data, code = 200) =>
      res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(data))
    try {
      if (
        'http://' + req.headers.host !== origin ||
        (req.headers.origin && req.headers.origin !== origin)
      )
        return send({}, 403)
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (Object.hasOwn(files, req.url)) return serve(req, res, join(__dirname, files[req.url]))
        const base = '/video/' + key + '/' + revision
        if (current.remote && req.url.startsWith(base + '/')) {
          const remote = current.remote
          if (req.url === base + '/manifest') return send(remote.manifest)
          const path = /^(v|a|sheet)\/(init|\d{1,6})$/.exec(req.url.slice(base.length + 1))
          if (!path) return send({}, 404)
          const bytes = await remote.fragment(path[1], path[2])
          res.setHeader(
            'Content-Type',
            path[1] === 'sheet' ? 'image/jpeg' : 'application/octet-stream',
          )
          return res.end(bytes)
        }
        if (!current.remote && req.url === base) return serve(req, res, current.file)
        return send({}, 404)
      }
      if (req.method !== 'POST' || req.headers['x-clipper'] !== key) return send({}, 403)
      seen = Date.now()
      if (req.url === '/status')
        return send({
          job: job && { status: job.status, percent: job.percent },
          ready: media.ready(),
          revision,
          remote: !!current.remote,
          android: !windows,
          title: current.title,
          audio: current.audio,
          duration: current.duration,
        })
      if (req.url === '/folder') {
        await fsp.mkdir(downloads, { recursive: true })
        if (windows)
          spawn('explorer.exe', [downloads], { stdio: 'ignore', windowsHide: true }).unref()
        else {
          const entries = await fsp.readdir(downloads, { withFileTypes: true })
          return send({
            names: entries
              .filter((f) => f.isFile() && /\.(mp3|mp4)$/i.test(f.name))
              .map((f) => f.name),
          })
        }
        return send({})
      }
      if (!windows && req.url === '/open') {
        const name = decodeURIComponent(req.headers['x-filename'] || '')
        if (
          !/^[^/\\]+\.(mp3|mp4)$/i.test(name) ||
          !(await fsp.lstat(join(downloads, name))).isFile()
        )
          return send({}, 404)
        spawn('termux-open', [join(downloads, name)], { stdio: 'ignore' })
          .on('error', () => {})
          .unref()
        return send({})
      }
      if (req.url === '/cancel') {
        cancel()
        return send({})
      }
      if (job) return send({ error: 'A task is already running.' }, 409)
      if (!['/load', '/local', '/export', '/sample'].includes(req.url)) return send({}, 404)
      let body = {}
      if (req.url !== '/local') {
        let data = ''
        for await (const chunk of req) {
          data += chunk
          if (data.length > 8192) throw new Error('Request too long.')
        }
        body = JSON.parse(data || '{}')
      }
      if (job) return send({ error: 'A task is already running.' }, 409)
      job = { status: 'Preparing…', percent: 0, controller: new AbortController() }
      let dir
      try {
        if (req.url === '/export') {
          const name = await media.exportClip(current, body, job, tmp)
          return send({ name })
        }
        let next
        if (req.url === '/sample')
          next = { file: sample, source: sample, title: 'Alpine Sunset', duration: 24, audio: true }
        else if (req.url === '/load') next = await media.fetchVideo(body.url, job)
        else {
          dir = await fsp.mkdtemp(join(tmp, 'input-'))
          const title = decodeURIComponent(req.headers['x-filename'] || 'Local video').replace(
            /\.[^.]+$/,
            '',
          )
          job.status = 'Opening file…'
          const length = Number(req.headers['content-length'])
          if (!length || length > 8 * 1024 ** 3) throw new Error('Choose a video under 8 GB.')
          let total = 0
          req.on('data', (buf) => {
            total += buf.length
            job.percent = (total / length) * 100
          })
          await pipeline(req, fs.createWriteStream(join(dir, 'input')))
          next = await media.prepare(dir, title, job)
        }
        if (job.cancelled) throw new Error('Cancelled')
        const old = current
        current = next
        revision++
        dir = null
        if (old.dir)
          fsp.rm(old.dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
        send({ revision })
      } finally {
        job = null
        if (dir) await fsp.rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
      }
    } catch (e) {
      if (!res.headersSent) send({ error: e.message }, 400)
    }
  })
  server.requestTimeout = 0
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = 'http://127.0.0.1:' + server.address().port
  const url = origin + '/#' + key
  const timer = setInterval(() => {
    if (autoOpen && windows && !job && Date.now() - seen > 125000) close()
  }, 15000)
  async function close() {
    clearInterval(timer)
    cancel()
    server.close()
    server.closeAllConnections()
    await fsp.rm(tmp, { recursive: true, force: true, maxRetries: 4 }).catch(() => {})
  }
  if (autoOpen) launch(url)
  return { url, close }
}
if (require.main === module)
  start(process.argv.includes('--open')).then(({ url, close }) => {
    console.log(url)
    process.once('SIGINT', close)
    process.once('SIGTERM', close)
  })
module.exports = { start }
