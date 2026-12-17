#!/data/data/com.termux/files/usr/bin/bash
# Run inside Termux after extracting Clipper-Android.zip in your home directory.
set -eu
cd "$(dirname "$0")"
if [ ! -d "$HOME/storage/downloads" ] || [ ! -w "$HOME/storage/downloads" ]; then
  echo "Run termux-setup-storage, allow storage access and run this installer again."
  exit 1
fi
test -f app/server.js
pkg update -y
pkg install -y ffmpeg python python-pip
if ! command -v node >/dev/null; then
  pkg install -y nodejs-lts
fi
python -m pip install --upgrade yt-dlp yt-dlp-ejs
node -e 'if (Number(process.versions.node.split(".")[0])<22) throw Error("Update Node.js to version 22 or newer.")'
for tool in node ffmpeg ffprobe yt-dlp termux-open-url; do
  command -v "$tool"
done
mkdir -p "$HOME/storage/downloads/Clipper"
printf '#!%s/bin/bash\ncd %q\nexec node app/server.js --open\n' "$PREFIX" "$PWD" > "$PREFIX/bin/clipper"
chmod +x "$PREFIX/bin/clipper"
echo "Installed. Type clipper in Termux to reopen the editor. Press Ctrl+C in Termux to stop."
exec clipper
