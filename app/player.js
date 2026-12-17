// Each player asks the local helper for fragments near its playhead.
// The zoomed filmstrip uses a second, muted player with a video-only buffer.
function streamPlayer(element, base, manifest, report, silent = false) {
  if (!window.MediaSource) throw new Error('Use a browser with Media Source support for streaming.')
  const source = new MediaSource()
  const url = URL.createObjectURL(source)
  const controller = new AbortController()
  const { signal } = controller
  const tracks = manifest.tracks
    .filter((t) => !silent || t.id === 'v')
    .map((t) => ({ ...t, loaded: new Set() }))
  let loading = false,
    timer,
    debounce,
    ready = false
  function stop() {
    controller.abort()
    clearInterval(timer)
    clearTimeout(debounce)
    URL.revokeObjectURL(url)
  }
  function fail(err) {
    if (!signal.aborted) {
      stop()
      report(err.message)
    }
  }
  async function read(t, n) {
    const res = await fetch(base + '/' + t.id + '/' + n, { signal })
    if (!res.ok)
      throw new Error('Could not stream this part of the video. Reload the link and try again.')
    return res.arrayBuffer()
  }
  function update(buffer, operation) {
    return new Promise((resolve, reject) => {
      const done = () => {
        buffer.removeEventListener('error', error)
        resolve()
      }
      const error = () => reject(new Error('Unable to decode this stream. Try another link.'))
      buffer.addEventListener('updateend', done, { once: true })
      buffer.addEventListener('error', error, { once: true })
      operation()
    })
  }
  async function fill(t, at) {
    const { ends, loaded, buffer } = t
    const n = ends.findIndex((end) => end > at)
    if (n < 0) return
    // Bound retained data after long play sessions and large seeks.
    if (loaded.size > 14) {
      for (const i of loaded) {
        if (Math.abs(i - n) <= 3) continue
        const start = i ? ends[i - 1] : 0
        await update(buffer, () => buffer.remove(start, ends[i]))
        loaded.delete(i)
      }
    }
    const ahead = element.paused ? 0 : Math.max(2, element.playbackRate * 2)
    for (let i = n; i < ends.length && (i === n || ends[i - 1] < at + ahead); i++) {
      if (loaded.has(i)) continue
      const data = await read(t, i)
      signal.throwIfAborted()
      if (Math.abs(element.currentTime - at) > Math.max(5, ahead)) return
      await update(buffer, () => buffer.appendBuffer(data))
      loaded.add(i)
    }
  }
  async function pump() {
    if (!ready || loading || signal.aborted || debounce) return
    loading = true
    try {
      const at = Math.min(manifest.duration - 0.001, element.currentTime)
      await Promise.all(tracks.map((t) => fill(t, at)))
      if (!element.paused && element.currentTime >= manifest.duration - 0.03) {
        element.pause()
        element.currentTime = manifest.duration
      }
    } catch (e) {
      fail(e)
    } finally {
      loading = false
    }
  }
  element.addEventListener(
    'seeking',
    () => {
      clearTimeout(debounce)
      debounce = setTimeout(
        () => {
          debounce = null
          pump()
        },
        silent ? 0 : 100,
      )
    },
    { signal },
  )
  element.addEventListener('play', pump, { signal })
  source.addEventListener(
    'sourceopen',
    async () => {
      try {
        for (const t of tracks) {
          if (!MediaSource.isTypeSupported(t.mime))
            throw new Error('Use Chrome or Edge for this stream.')
          t.buffer = source.addSourceBuffer(t.mime)
        }
        await Promise.all(
          tracks.map(async (t) => {
            const data = await read(t, 'init')
            await update(t.buffer, () => t.buffer.appendBuffer(data))
          }),
        )
        signal.throwIfAborted()
        source.duration = manifest.duration
        ready = true
        timer = setInterval(pump, 250)
        if (!silent) pump()
      } catch (e) {
        fail(e)
      }
    },
    { once: true, signal },
  )
  element.src = url
  return stop
}

function storyboard(ctx, base, board, from, width, cells) {
  if (!board) return
  const { fps, columns, rows, count } = board
  const images = new Map()
  for (let i = 0; i < cells; i++) {
    const frame = Math.floor((from + ((i + 0.5) * width) / cells) * fps)
    const sheet = Math.min(count - 1, Math.floor(frame / (columns * rows)))
    if (!images.has(sheet)) {
      const img = new Image()
      img.src = base + '/sheet/' + sheet
      images.set(sheet, img)
    }
    const img = images.get(sheet)
    const cell = frame % (columns * rows)
    img.addEventListener('load', () => {
      const w = img.width / columns,
        h = img.height / rows
      ctx.drawImage(
        img,
        (cell % columns) * w,
        Math.floor(cell / columns) * h,
        w,
        h,
        i * 144,
        0,
        144,
        90,
      )
    })
  }
  return () => {
    for (const img of images.values()) img.removeAttribute('src')
  }
}
