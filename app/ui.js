const $ = (id) => document.getElementById(id)
const paths = {
  play: 'M6 4 L20 12 6 20Z',
  pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
  sound: 'M11 4 5 9H2v6h3l6 5z M15 8q4 4 0 8 M18 5q7 7 0 14',
  mute: 'M11 4 5 9H2v6h3l6 5z M16 9l6 6m0-6-6 6',
  full: 'M3 9V4h6m6 0h6v5m0 6v5h-6m-6 0H3v-5',
  in: 'M7 4H4v16h3M20 12H9m5-5-5 5 5 5',
  out: 'M17 4h3v16h-3M4 12h11m-5-5 5 5-5 5',
  reset: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  paste: 'M9 5H6q-2 0-2 2v13q0 2 2 2h12q2 0 2-2V7q0-2-2-2h-3M9 3h6v4H9z',
  upload: 'M4 15v5h16v-5M12 16V3m-5 5 5-5 5 5',
  download: 'M4 16v4h16v-4M12 3v12m-5-5 5 5 5-5',
  folder: 'M2 19V5q0-1 1-1h6l3 3h9q1 0 1 1v11q0 1-1 1H3q-1 0-1-1zM2 10h20',
  keyboard:
    'M3 5h18q1 0 1 1v12q0 1-1 1H3q-1 0-1-1V6q0-1 1-1z M6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M6 12h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M8 15h8',
  close: 'M6 6l12 12M18 6 6 18',
  down: 'M6 9l6 6 6-6',
  cut: 'M10 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M10 17a4 4 0 1 1-8 0 4 4 0 1 1 8 0M9 9l12 11M9 15 21 4',
  sliders:
    'M3 6h6m4 0h8M9 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M3 12h12m4 0h2M15 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M3 18h3m4 0h11M6 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  video: 'M4 5h10q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2zM16 10l6-4v12l-6-4',
  music:
    'M9 18V5l12-2v13M9 18a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0M21 16a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
}
function icon(el, type) {
  el.querySelector('svg')?.remove()
  el.insertAdjacentHTML(
    'afterbegin',
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="' +
      (['play', 'pause'].includes(type) ? 'currentColor' : 'none') +
      '" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
      paths[type] +
      '"/></svg>',
  )
}
document.querySelectorAll('[data-icon]').forEach((el) => icon(el, el.dataset.icon))
const key = location.hash.slice(1)
const video = $('video')
let a = 0,
  b = 24,
  d = 24,
  limit = false,
  format = 'mp4',
  busy = false,
  revision = -1,
  thumbnails,
  hasAudio = true
async function api(route, body = {}) {
  const file = body instanceof File
  const headers = { 'X-Clipper': key }
  if (file) headers['X-Filename'] = encodeURIComponent(body.name)
  const res = await fetch('/' + route, {
    method: 'POST',
    headers,
    body: file ? body : JSON.stringify(body),
  })
  const result = await res.json()
  if (!res.ok) throw new Error(result.error || 'Session expired. Open Clipper again.')
  return result
}
function notice(text, success = false) {
  $('message').hidden = false
  $('message').classList.toggle('error', !success)
  $('show').hidden = !success
  $('text').textContent = text
}
$('dismiss').onclick = () => ($('message').hidden = true)
$('folder').onclick =
  $('show').onclick =
  $('location').onclick =
    () => api('folder').catch((e) => notice(e.message))
$('keys').onclick = () => $('shortcuts').showModal()
$('close').onclick = () => $('shortcuts').close()
const pad = (n) => String(n).padStart(2, '0')
function time(t, decimal = false) {
  const x = decimal ? Math.round(t * 10) : Math.floor(t) * 10
  return (
    (x >= 36000 ? pad(Math.floor(x / 36000)) + ':' : '') +
    pad(Math.floor(x / 600) % 60) +
    ':' +
    pad(Math.floor(x / 10) % 60) +
    (decimal ? '.' + (x % 10) : '')
  )
}
function parse(s) {
  if (!/^\d+(:\d{1,2}){0,2}([.,]\d+)?$/.test(s.trim())) return NaN
  return s
    .trim()
    .replace(',', '.')
    .split(':')
    .reduce((t, v) => 60 * t + Number(v), 0)
}
const clamp = (n, min, max) => Math.max(min, Math.min(max, n))
const pct = (x) => clamp((100 * x) / d, 0, 100) + '%'
function draw() {
  $('selection').style.left = pct(a)
  $('selection').style.right = pct(d - b)
  $('start').value = time(a, true)
  $('end').value = time(b, true)
  $('duration').textContent = time(b - a, true)
  for (const [id, v] of [
    ['left', a],
    ['right', b],
  ]) {
    $(id).setAttribute('aria-valuenow', v)
    $(id).setAttribute('aria-valuemax', d)
    $(id).setAttribute('aria-valuetext', time(v, true))
  }
  const width = $('strip').clientWidth
  const small = ((b - a) / d) * width < 34
  // Keep both handles within reach even when the selection is narrower than one pixel.
  const x = clamp(((a + b) / 2 / d) * width, 15, width - 15)
  $('left').style.transform = small ? 'translateX(' + (x - (a / d) * width - 14) + 'px)' : ''
  $('right').style.transform = small ? 'translateX(' + (x - (b / d) * width + 14) + 'px)' : ''
}
function playhead() {
  if (limit && video.currentTime >= b) {
    limit = false
    video.pause()
    video.currentTime = b
  }
  $('elapsed').textContent = time(video.currentTime)
  $('needle').style.left = pct(video.currentTime)
}
function loop() {
  playhead()
  if (!video.paused) requestAnimationFrame(loop)
}
function seek(t) {
  limit = false
  video.currentTime = clamp(t, 0, d)
  playhead()
}
function mark(left, t) {
  video.pause()
  t = Math.round(t * 10) / 10
  if (left) a = clamp(t, 0, b - 0.1)
  else b = clamp(t, a + 0.1, d)
  draw()
  seek(left ? a : b)
}
for (const [id, left] of [
  ['start', true],
  ['end', false],
]) {
  $(id).onfocus = () => $(id).select()
  $(id).onkeydown = (e) => {
    if (e.key === 'Enter') $(id).blur()
    if (e.key === 'Escape') {
      draw()
      $(id).blur()
    }
  }
  $(id).onchange = () => {
    const value = parse($(id).value)
    if (!isFinite(value)) {
      draw()
      notice('Enter seconds or a time like 01:23.4.')
      return
    }
    mark(left, value)
  }
  $(left ? 'left' : 'right').onkeydown = (e) => {
    if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault()
      mark(left, (left ? a : b) + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 0.1))
    }
  }
}
$('markIn').onclick = () => mark(true, video.currentTime)
$('markOut').onclick = () => mark(false, video.currentTime)
$('reset').onclick = () => {
  video.pause()
  a = 0
  b = d
  seek(0)
  draw()
}
$('timeline').onpointerdown = (e) => {
  if (e.button !== 0) return
  e.preventDefault()
  const rect = $('strip').getBoundingClientRect(),
    target = e.target.id
  const pos = (ev) => clamp((ev.clientX - rect.left) / rect.width, 0, 1) * d
  const origin = pos(e),
    initial = a,
    len = b - a
  let moved = false
  video.pause()
  $('timeline').setPointerCapture(e.pointerId)
  function move(ev) {
    const x = pos(ev)
    if (target === 'left' || target === 'right') {
      const left = target === 'left'
      mark(left, (left ? initial : initial + len) + x - origin)
    } else if (target === 'selection' && (Math.abs(x - origin) * rect.width) / d > 3) {
      moved = true
      a = clamp(Math.round((initial + x - origin) * 10) / 10, 0, d - len)
      b = a + len
      draw()
      seek(a)
    } else if (!moved) seek(x)
  }
  if (!['left', 'right'].includes(target)) move(e)
  $('timeline').onpointermove = move
  $('timeline').onlostpointercapture = () => ($('timeline').onpointermove = null)
}
function play(selected = false) {
  limit = selected
  if (selected) video.currentTime = a
  video.play().catch((e) => {
    if (e.name !== 'AbortError') notice('Could not play this video. Try a different source.')
  })
}
video.onclick = $('play').onclick = () => (video.paused ? play() : video.pause())
$('preview').onclick = () => (limit && !video.paused ? video.pause() : play(true))
function updatePlayback() {
  icon($('play'), video.paused ? 'play' : 'pause')
  $('play').setAttribute('aria-label', video.paused ? 'Play' : 'Pause')
  const previewing = limit && !video.paused
  $('preview').textContent = previewing ? 'Pause clip' : 'Preview clip'
  icon($('preview'), previewing ? 'pause' : 'play')
}
video.onplay = () => {
  updatePlayback()
  loop()
}
video.onpause = updatePlayback
video.ontimeupdate = playhead
video.onvolumechange = () => {
  const off = video.muted || video.volume === 0
  icon($('mute'), off ? 'mute' : 'sound')
  $('mute').setAttribute('aria-label', off ? 'Unmute' : 'Mute')
  $('volume').value = off ? 0 : video.volume
}
video.volume = 0.65
$('volume').oninput = () => {
  video.muted = false
  video.volume = Number($('volume').value)
}
$('mute').onclick = () => {
  if (!video.volume) {
    video.volume = 0.65
    video.muted = false
  } else video.muted = !video.muted
}
$('speed').onclick = () => {
  const rates = [1, 1.25, 1.5, 2, 0.5, 0.75]
  video.playbackRate = rates[(rates.indexOf(video.playbackRate) + 1) % rates.length]
  $('speed').textContent = video.playbackRate + '×'
}
$('full').onclick = () =>
  document.fullscreenElement ? document.exitFullscreen() : $('viewer').requestFullscreen()
document.onkeydown = (e) => {
  if (
    e.ctrlKey ||
    e.altKey ||
    e.metaKey ||
    $('shortcuts').open ||
    ['INPUT', 'SELECT'].includes(e.target.tagName)
  )
    return
  const k = e.key.toLowerCase()
  if (k === ' ' && e.target.tagName === 'BUTTON' && e.target.matches(':focus-visible')) return
  const btn = { ' ': 'play', i: 'markIn', o: 'markOut', m: 'mute', p: 'preview' }[k]
  if (btn) {
    e.preventDefault()
    $(btn).click()
  }
  if (!e.defaultPrevented && ['arrowleft', 'arrowright'].includes(k)) {
    e.preventDefault()
    seek(video.currentTime + (e.shiftKey ? 0.1 : 1) * (k === 'arrowleft' ? -1 : 1))
  }
}

function filmstrip() {
  if (thumbnails) {
    thumbnails.onseeked = null
    thumbnails.removeAttribute('src')
    thumbnails.load()
  }
  const ghost = (thumbnails = document.createElement('video'))
  const ctx = $('frames').getContext('2d')
  ctx.clearRect(0, 0, 1440, 90)
  let i = 0
  const seekFrame = () => (ghost.currentTime = ((i + 0.5) * d) / 10)
  ghost.muted = true
  ghost.onloadedmetadata = seekFrame
  ghost.onseeked = () => {
    const h = ghost.videoHeight,
      w = ghost.videoWidth
    const scale = Math.max(144 / w, 90 / h)
    ctx.drawImage(
      ghost,
      (w - 144 / scale) / 2,
      (h - 90 / scale) / 2,
      144 / scale,
      90 / scale,
      i * 144,
      0,
      144,
      90,
    )
    if (++i < 10) seekFrame()
    else {
      ghost.onseeked = null
      ghost.removeAttribute('src')
      ghost.load()
    }
  }
  ghost.src = video.src
}
function setFormat(f) {
  format = f
  const mp4 = f === 'mp4'
  $('mp4').setAttribute('aria-pressed', mp4)
  $('mp3').setAttribute('aria-pressed', !mp4)
  $('qualityLabel').textContent = mp4 ? 'Video quality' : 'Audio quality'
  const choices = mp4
    ? [
        ['Original resolution', 'original'],
        ['Up to 720p', '720'],
        ['Up to 480p', '480'],
      ]
    : [
        ['320 kbps', '320'],
        ['192 kbps', '192'],
        ['128 kbps', '128'],
      ]
  $('quality').replaceChildren(...choices.map((pair) => new Option(...pair)))
  $('suffix').textContent = '.' + format
  $('download').textContent = 'Download ' + format.toUpperCase()
  icon($('download'), 'download')
}
$('mp4').onclick = () => setFormat('mp4')
$('mp3').onclick = () => setFormat('mp3')
setFormat(format)

async function status() {
  const state = await api('status')
  $('ready').textContent = state.ready ? 'FFmpeg ready' : 'Run setup'
  $('ready').classList.toggle('error', !state.ready)
  if (state.job) {
    const p = Math.round(state.job.percent)
    $('task').textContent = state.job.status + (p ? ' ' + p + '%' : '')
    if (p) document.querySelector('progress').value = p
    else document.querySelector('progress').removeAttribute('value')
  }
  if (state.revision <= revision) return
  revision = state.revision
  const sample = !revision
  d = state.duration
  a = sample ? 4 : 0
  b = sample ? 19 : d
  limit = false
  hasAudio = state.audio
  $('mp3').disabled = !hasAudio
  if (!hasAudio) setFormat('mp4')
  $('name').value = state.title + ' - Clip'
  $('sample').hidden = !sample
  $('total').textContent = time(d)
  $('ticks').replaceChildren(
    ...Array.from({ length: 7 }, (_, i) => {
      const span = document.createElement('span')
      span.textContent = time((i * d) / 6, d < 6)
      span.style.left = (i * 100) / 6 + '%'
      return span
    }),
  )
  video.onloadedmetadata = () => {
    seek(sample ? 8 : 0)
    filmstrip()
  }
  video.onerror = () => notice('This preview could not be played. Try a different video.')
  video.src = '/video/' + key + '/' + revision
  video.playbackRate = parseFloat($('speed').textContent)
  draw()
}
async function run(route, body) {
  if (busy) return
  busy = true
  video.pause()
  $('message').hidden = true
  $('busy').hidden = false
  $('task').textContent = 'Preparing…'
  document.querySelector('progress').removeAttribute('value')
  const controls = ['load', 'browse', 'paste', 'settings', 'download', 'url']
  controls.forEach((id) => ($(id).disabled = true))
  const poll = setInterval(() => status().catch(() => {}), 500)
  try {
    const result = await api(route, body)
    if (result.name) notice('Saved ' + result.name, true)
    if (route === 'local') $('url').value = ''
    await status()
  } catch (e) {
    if (e.message !== 'Cancelled') notice(e.message)
  } finally {
    clearInterval(poll)
    $('busy').hidden = true
    controls.forEach((id) => ($(id).disabled = false))
    busy = false
  }
}
$('source').onsubmit = (e) => {
  e.preventDefault()
  if (!$('url').value.trim()) {
    $('url').focus()
    notice('Paste a YouTube link first.')
    return
  }
  run('load', { url: $('url').value })
}
$('paste').onclick = async () => {
  try {
    $('url').value = await navigator.clipboard.readText()
    $('url').focus()
  } catch {
    $('url').focus()
    notice('Press Ctrl + V to paste your link.')
  }
}
$('browse').onclick = () => $('file').click()
$('file').onchange = () => {
  if ($('file').files[0]) run('local', $('file').files[0])
  $('file').value = ''
}
$('cancel').onclick = () => api('cancel').catch((e) => notice(e.message))
$('download').onclick = () =>
  run('export', { start: a, end: b, format, quality: $('quality').value, name: $('name').value })
new ResizeObserver(() => draw()).observe($('strip'))
status().catch((e) => notice(e.message))
setInterval(() => {
  if (!busy) status().catch(() => notice('Session closed. Open Clipper again.'))
}, 20000)
