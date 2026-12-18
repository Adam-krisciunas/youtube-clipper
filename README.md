# Clipper

Turn a YouTube link or local video into an MP4 or MP3 on Windows or Android. Preview and trim a YouTube video without waiting for a full download. It includes an original 24-second sample with audio so you can try the editor offline.

## Install on Windows

1. Download [Clipper for Windows](https://github.com/Adam-krisciunas/youtube-clipper/releases/latest/download/Clipper-Windows-x64.zip) and extract the ZIP. You can also clone this repo.
2. Double-click **Install Clipper.cmd** in the extracted folder. The first install needs an internet connection and roughly 600 MB of free space for tools, plus space for your videos.
3. Open **Clipper** from the desktop or Start menu. Setup also starts it automatically.

Use Windows 10 or 11 x64 with Microsoft Edge or Chrome, Windows PowerShell, Windows Script Host and curl.exe. The installer runs under your account, downloads pinned binaries over HTTPS and checks their SHA-256 hashes before installation. Everything goes in `%LOCALAPPDATA%\Clipper` except the shortcuts and your saved clips. It leaves the system PATH unchanged.

## Android with Termux (experimental)

This package runs the editor in your phone's browser and does all processing on the phone. It requires [Termux](https://github.com/termux/termux-app#installation) and a browser that supports Media Source Extensions, such as Chrome. The package is a ZIP for Termux. There is no standalone APK. The phone layout was checked in a desktop browser, and the installer still needs testing on an Android device.

1. Install [Termux from F-Droid](https://f-droid.org/packages/com.termux/). Sign into GitHub in your phone's browser and save [Clipper-Android.zip](https://github.com/Adam-krisciunas/youtube-clipper/releases/latest/download/Clipper-Android.zip) in the normal Download folder. Keep the original filename.
2. Open Termux, run `termux-setup-storage` and grant the storage prompt. If you already have access to `~/storage/downloads`, skip this step.
3. Paste the following into Termux. Use a fresh `~/clipper` directory on first install. Updates replace the app files in that folder.

```sh
pkg install -y unzip && unzip -o ~/storage/downloads/Clipper-Android.zip -d ~/clipper && bash ~/clipper/install-android.sh
```

The installer adds FFmpeg, Python, yt-dlp, [yt-dlp-ejs](https://github.com/yt-dlp/yt-dlp/wiki/EJS), Node.js and a `clipper` command in Termux. It opens the browser automatically. If it doesn't, open the local URL printed in Termux. Keep Termux running during editing. Press Ctrl+C in Termux to stop the helper and run `clipper` to open it again. Files appear under **Download / Clipper** and in **My clips**. Closing the browser alone leaves the Termux process running. If Android stops the helper in the background, restart it with `clipper`.

## Make a clip

1. Paste a YouTube video, Shorts or youtu.be link. Select **Load video**. Or choose **Open file** to import a local video.
2. Drag the green edges of the filmstrip, drag the whole selection to move it, or type times in seconds or `HH:MM:SS.s`. Click the filmstrip to seek. **Preview clip** plays just the selection.
3. Use **+** and **−** to zoom around the playhead. **Fit clip** fills the timeline with your selection. Drag the slider below the filmstrip to pan. Click the zoom number to see the full timeline again. At a zoomed span of 15 seconds or less, the filmstrip samples decoded preview frames. Wider views use YouTube storyboard images when available.
4. Choose MP4 or MP3, set quality and edit the file name. Check the duration before clicking **Download**. The initial selection covers the full video.
5. On Windows **My clips** opens `%USERPROFILE%\Downloads\Clipper`. Duplicate names get a number. You can export more clips without reloading the source.

| Keyboard | Action |
| --- | --- |
| Space | Play or pause |
| I / O | Set start or end to the playhead |
| Left / right | Seek one second |
| Shift + left / right | Seek one tenth of a second |
| + / − | Zoom in or out |
| P | Preview the selection |
| M | Toggle mute |

## Media and privacy

- Use videos you own or have permission to download and edit. YouTube loading reads metadata and track indexes. Playback buffers small portions around the playhead. Scrubbing, zooming and watching the video all use data. Watching the entire video can stream the entire preview.
- **Download** fetches the audio and video fragments overlapping your selection. MP3 fetches only audio. Fragment boundaries may extend past the exact cut points. FFmpeg trims the extra frames locally. The temporary fragments are removed after export. Leave room for these fragments and the finished clip.
- The desktop installer supplies Deno, and Android uses Node.js for yt-dlp. Only recorded YouTube videos with direct, seekable H.264 and AAC tracks are supported. Preview normally uses 360p, with up to 1080p available for export. Clipper stops if the server ignores a byte-range request. It never silently falls back to a full source download.
- No browser cookies are read. Live streams, sign-in requirements, network restrictions or YouTube changes can prevent imports. Signed stream links can expire during long sessions. Reload the link if that happens. **Open file** still copies the whole local file into a temporary folder and supports files up to 8 GiB.
- MP4 uses H.264 with AAC when audio is present. Choose source resolution, up to 720p or up to 480p. MP3 uses 128, 192 or 320 kbps and requires an audio track. Higher output bitrates cannot recover lost detail.
- FFmpeg re-encodes the requested time interval. Exact output duration can vary by a frame. The local web interface binds to 127.0.0.1 on a random port. Each launch has its own session. Local videos stay on this computer.
- On Windows, closing the window lets the helper quit and clean up temporary media after about two idle minutes. Running jobs finish first. A crash or power loss may leave a temporary folder under `%TEMP%\Clipper-*`.

## Windows maintenance

If a download fails with HTTP 503, close Clipper, wait two minutes for the helper to exit and run **Repair Clipper.cmd** from this extracted folder. This clears incomplete Node and FFmpeg downloads and replaces their private binaries after verifying the packages. It preserves saved clips, system tools and PATH. The online installer tries the FFmpeg publisher's GitHub release first and then gyan.dev. For offline installation, keep the supplied offline folder beside setup.ps1. Allow about 1.2 GB for the ZIP, extracted folder and installation.

Close Clipper before installing an updated release. Rerun setup from the new ZIP to update the app and any changed tools. To repair missing tools, rerun setup. To uninstall, close the app, wait for its helper to exit, then remove `%LOCALAPPDATA%\Clipper` and the two Clipper shortcuts. Saved clips stay in Downloads.

The installer fetches the following upstream tools directly. Their respective licenses apply.

- [FFmpeg 9.1 Essentials for Windows](https://www.gyan.dev/ffmpeg/builds/) includes ffmpeg.exe, ffprobe.exe and ffplay.exe.
- [yt-dlp 2026.12.12](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12) handles YouTube imports.
- [Deno 2.9.9](https://github.com/denoland/deno/releases/tag/v2.9.9) runs yt-dlp's JavaScript challenges.
- [Node.js 24.24.0](https://nodejs.org/dist/v24.24.0/) runs the loopback server without npm dependencies.

## Development

Run in Windows PowerShell from the checkout. The first command installs only the tools. The test suite uses the included sample and a temporary output folder. The last command opens a development window using the checkout.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\setup.ps1 -ToolsOnly
& "$env:LOCALAPPDATA\Clipper\bin\node.exe" --test "test/*.test.js"
& "$env:LOCALAPPDATA\Clipper\bin\node.exe" app/server.js --open
```

Set `CLIPPER_BIN` to use another folder containing the tools, or `CLIPPER_OUTPUT` to override the export folder during development. The Windows shortcuts use the default folder. Run `app/server.js` without `--open` to print a private local session URL and keep the server running until Ctrl+C.
