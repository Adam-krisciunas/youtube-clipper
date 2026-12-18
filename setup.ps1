param([switch]$RefreshMediaTools, [switch]$ToolsOnly, [switch]$NoLaunch, [string]$Root = "$env:LOCALAPPDATA\Clipper")
$ErrorActionPreference = 'Stop'
if (-not [Environment]::Is64BitOperatingSystem) { throw 'Clipper requires 64-bit Windows.' }
$bin = Join-Path $Root 'bin'
$cache = Join-Path $Root 'packages'
New-Item -ItemType Directory -Force -Path $bin,$cache | Out-Null

function Get-ClipperPackage($Name, $Urls, $Sha, $Download) {
    $local = Join-Path $PSScriptRoot ('offline\' + [IO.Path]::GetFileName($Urls[0]))
    if (Test-Path -LiteralPath $local -PathType Leaf) {
        if ((Get-FileHash -LiteralPath $local -Algorithm SHA256).Hash -ne $Sha) {
            throw "Invalid checksum for $local. Extract a fresh copy of the installer."
        }
        return $local
    }

    foreach ($url in $Urls) {
        Write-Host "Downloading $Name from $url"
        & curl.exe --proto '=https' --proto-redir '=https' --fail --location --retry 2 --connect-timeout 20 --progress-bar --output $Download $url
        if ($LASTEXITCODE) {
            Write-Warning "Download failed (curl exit $LASTEXITCODE)."
        } elseif ((Get-FileHash -LiteralPath $Download -Algorithm SHA256).Hash -eq $Sha) {
            return $Download
        } else {
            Write-Warning "$Name checksum mismatch. Discarding download."
        }
        if (Test-Path -LiteralPath $Download) { Remove-Item -LiteralPath $Download }
    }
    throw "Could not obtain a verified copy of $Name. Check your connection and run setup again."
}

function Install-ClipperTool($Name, [string[]]$Urls, $Sha, $Files) {
    $marker = Join-Path $cache "$Name.sha256"
    $refresh = $RefreshMediaTools -and $Name -in 'Node','FFmpeg'
    if (-not $refresh -and (Test-Path $marker) -and (([string](Get-Content $marker -Raw)).Trim() -eq $Sha) -and
        -not ($Files | Where-Object { -not (Test-Path (Join-Path $bin $_)) })) {
        Write-Host "$Name is installed."
        return
    }
    Write-Host "Installing $Name ..."
    $download = Join-Path $cache "$Name.download"
    if (Test-Path -LiteralPath $download) { Remove-Item -LiteralPath $download }
    $file = Get-ClipperPackage $Name $Urls $Sha $download
    # Invalidate the old install before replacing binaries so an interrupted repair can retry.
    if (Test-Path -LiteralPath $marker) { Remove-Item -LiteralPath $marker }
    if ($Urls[0].EndsWith('.zip')) {
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $archive = [IO.Compression.ZipFile]::OpenRead($file)
        try {
            foreach ($item in $Files) {
                $entry = $archive.Entries | Where-Object Name -eq $item | Select-Object -First 1
                if (-not $entry) { throw "$item missing from $Name" }
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $bin $item), $true)
            }
        } finally { $archive.Dispose() }
    } else {
        Copy-Item -LiteralPath $file -Destination (Join-Path $bin $Files[0]) -Force
    }
    Set-Content -Path $marker -Value $Sha
    if ($file -eq $download) { Remove-Item -LiteralPath $file }
}
Install-ClipperTool 'Node' 'https://nodejs.org/dist/v24.24.0/win-x64/node.exe' '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e' @('node.exe')
Install-ClipperTool 'FFmpeg' @(
    'https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip',
    'https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-9.1-essentials_build.zip'
) 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd' @('ffmpeg.exe','ffprobe.exe','ffplay.exe')
Install-ClipperTool 'yt-dlp' 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp.exe' '4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6' @('yt-dlp.exe')
Install-ClipperTool 'Deno' 'https://github.com/denoland/deno/releases/download/v2.9.9/deno-x86_64-pc-windows-msvc.zip' 'efdeb5d780faba02b4af2dddaaae6b360c188f97f0e43774df56e0240b7aeade' @('deno.exe')
if ($ToolsOnly) { return }

$dest = Join-Path $Root 'app'
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Copy-Item -Path "$PSScriptRoot\app\*" -Destination $dest -Recurse -Force
$shell = New-Object -ComObject WScript.Shell
foreach ($place in 'Desktop','Programs') {
    $link = $shell.CreateShortcut((Join-Path $shell.SpecialFolders.Item($place) 'Clipper.lnk'))
    $link.TargetPath = "$env:SystemRoot\System32\wscript.exe"
    $link.Arguments = '"' + $dest + '\Open.vbs"'
    $link.WorkingDirectory = $dest
    $link.IconLocation = "$dest\clipper.ico"
    $link.Save()
}
Write-Host 'Clipper installed. Open Clipper from the desktop or Start menu.'
if (-not $NoLaunch) { Start-Process -FilePath 'wscript.exe' -ArgumentList $link.Arguments -WindowStyle Hidden }
