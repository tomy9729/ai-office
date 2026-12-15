param(
    [string]$AppPath = (Join-Path $env:LOCALAPPDATA 'Programs\t3code\T3 Code (Beta).exe'),
    [string]$BaseDir = (Join-Path $env:USERPROFILE '.t3'),
    [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$executable = Get-Item -LiteralPath $AppPath
$t3ProcessNames = @('T3 Code (Beta)', $executable.BaseName)
if (Get-Process -Name $t3ProcessNames -ErrorAction SilentlyContinue) {
    throw 'Close T3 Code or stop its existing server normally before starting the AI Office server.'
}

$serverArchive = Get-Item -LiteralPath (Join-Path $executable.DirectoryName 'resources\server.asar')
$serverEntry = Join-Path $serverArchive.FullName 'apps\server\dist\bin.mjs'
$preload = Get-Item -LiteralPath (Join-Path $PSScriptRoot 't3-office-preload.mjs')
$preloadUri = [Uri]::new($preload.FullName).AbsoluteUri
$serverArguments = @(
    '--import', $preloadUri, $serverEntry,
    '--mode', 'web', '--host', '127.0.0.1', '--base-dir', $BaseDir
)
if ($NoBrowser) {
    $serverArguments += '--no-browser'
}

$previousElectronMode = $env:ELECTRON_RUN_AS_NODE
try {
    $env:ELECTRON_RUN_AS_NODE = '1'
    & $executable.FullName @serverArguments
    if ($LASTEXITCODE -ne 0) {
        throw "T3 Code server exited with code $LASTEXITCODE."
    }
} finally {
    $env:ELECTRON_RUN_AS_NODE = $previousElectronMode
}
