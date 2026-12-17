# Clipper

A Windows app for turning a YouTube link or a local video into an MP4 or MP3. It includes an original 24-second sample with audio so you can try the editor offline.

## Install on Windows

1. Download [Clipper for Windows](https://github.com/Adam-krisciunas/youtube-clipper/releases/latest/download/Clipper-Windows-x64.zip) and extract the ZIP. You can also clone this repo.
2. Double-click **Install Clipper.cmd** in the extracted folder. The first install needs an internet connection and roughly 600 MB of free space for tools, plus space for your videos.
3. Open **Clipper** from the desktop or Start menu. Setup also starts it automatically.

Use Windows 10 or 11 x64 with Microsoft Edge or Chrome, Windows PowerShell, Windows Script Host and curl.exe. The installer runs under your account, downloads pinned binaries over HTTPS and checks their SHA-256 hashes before installation. Everything goes in `%LOCALAPPDATA%\Clipper` except the shortcuts and your saved clips. It leaves the system PATH unchanged.

## Make a clip

1. Paste a YouTube video, Shorts or youtu.be link. Select **Load video**. Or choose **Open file** to import a local video.
2. Drag the green edges of the filmstrip, drag the whole selection to move it, or type times in seconds or `HH:MM:SS.s`. Click the filmstrip to seek. **Preview clip** plays just the selection.
3. Choose MP4 or MP3, set quality and edit the file name. Click **Download**.
4. **My clips** opens `%USERPROFILE%\Downloads\Clipper`. Duplicate names get a number. You can export more clips without reloading the source.

| Keyboard | Action |
| --- | --- |
| Space | Play or pause |
| I / O | Set start or end to the playhead |
| Left / right | Seek one second |
| Shift + left / right | Seek one tenth of a second |
| P | Preview the selection |
| M | Toggle mute |

## Media and privacy

- Use videos you own or have permission to download and edit. Clipper downloads the full source to a temporary folder before editing. Allow space for the source, preview and export. Large imports can take several minutes.
- YouTube imports target up to 1080p. The app uses yt-dlp with its included JavaScript components and Deno. It does not read browser cookies. Live streams, sign-in requirements, network restrictions or YouTube changes can prevent imports. Try a recorded video or **Open file**. Local imports accept files up to 8 GiB.
- MP4 uses H.264 with AAC when audio is present. Choose source resolution, up to 720p or up to 480p. MP3 uses 128, 192 or 320 kbps and requires an audio track. Higher output bitrates cannot recover lost detail.
- FFmpeg re-encodes the requested time interval. Exact output duration can vary by a frame. The local web interface binds to 127.0.0.1 on a random port. Each launch has its own session. Local videos stay on this computer.
- Closing the window lets the helper quit and clean up temporary media after about two idle minutes. Running jobs finish first. A crash or power loss may leave a temporary folder under `%TEMP%\Clipper-*`.

## Maintenance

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
& "$env:LOCALAPPDATA\Clipper\bin\node.exe" --test test/clipper.test.js
& "$env:LOCALAPPDATA\Clipper\bin\node.exe" app/server.js --open
```

Set `CLIPPER_BIN` to use another folder containing the tools, or `CLIPPER_OUTPUT` to override the export folder during development. The Windows shortcuts use the default folder. Run `app/server.js` without `--open` to print a private local session URL and keep the server running until Ctrl+C.
