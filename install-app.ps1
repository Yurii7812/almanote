# almanote の画面版（GUI）のインストールと更新（Windows 10 / 11）。PowerShell に貼る:
#   irm https://raw.githubusercontent.com/Yurii7812/almanote/main/install-app.ps1 | iex
# ・%LOCALAPPDATA%\almanote-app-data に置き、スタートメニューに almanote を作る（管理者権限は不要）
# もう一度動かすと更新する。書いたものと設定には触らない。
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}
  $url = if ($env:ALMANOTE_APP_URL) { $env:ALMANOTE_APP_URL } else { 'https://github.com/Yurii7812/almanote/releases/latest/download' }
  $ja = (Get-UICulture).Name -like 'ja*'
  function T($j, $e) { if ($ja) { $j } else { $e } }
  $base = Join-Path $env:LOCALAPPDATA 'almanote-app-data'
  $app = Join-Path $base 'app'
  $tmp = Join-Path $base ('new-' + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force $tmp | Out-Null
  try {
    $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
    $f = "almanote-app-win-$arch.zip"
    Write-Host (T 'almanote を取得しています…' 'Downloading almanote...')
    $zip = Join-Path $tmp $f
    Invoke-WebRequest -UseBasicParsing "$url/$f" -OutFile $zip
    $sums = Join-Path $tmp 'sums'
    Invoke-WebRequest -UseBasicParsing "$url/SHA256SUMS" -OutFile $sums
    $want = (Get-Content $sums | Where-Object { ($_ -split '\s+')[1] -eq $f }) -split '\s+' | Select-Object -First 1
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $want) { throw (T 'ファイルが壊れています（sha256 が合いません）。' 'The download is damaged (sha256 mismatch).') }
    $new = Join-Path $tmp 'app'
    Expand-Archive $zip $new
    if (-not (Test-Path (Join-Path $new 'almanote-app.exe'))) { throw (T '中身が足りません。' 'The download is incomplete.') }
    if ($env:ALMANOTE_WAIT) {
      # アプリの中からの更新：知らせて、アプリが閉じるのを待つ
      [Console]::Out.WriteLine('ready'); [Console]::Out.Flush()
      Wait-Process -Id ([int]$env:ALMANOTE_WAIT) -Timeout 30 -ErrorAction SilentlyContinue
    }
    if (Test-Path $app) {
      # 閉じた直後は、少しの間つかまれていることがある
      for ($i = 0; ; $i++) {
        try { Move-Item $app (Join-Path $tmp 'old'); break }
        catch { if ($i -ge 40) { throw (T 'almanote が開いています。閉じてから、もう一度入れてください。' 'almanote is open. Close it and try again.') }; Start-Sleep -Milliseconds 250 }
      }
    }
    Move-Item $new $app
    $exe = Join-Path $app 'almanote-app.exe'
    try {
      $link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Programs')) 'almanote (GUI).lnk'))
      $link.TargetPath = $exe
      $link.Save()
    } catch {}
    if ($env:ALMANOTE_WAIT) { Remove-Item Env:ALMANOTE_WAIT; Start-Process $exe }
    else { Write-Host (T 'できました。スタートメニューの almanote (GUI) から始まります。' 'Done. Open almanote (GUI) from the Start menu.') }
  } finally { Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue }
}
