param([switch]$Dev)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

# The bundled development runtime is optional; a system Node.js 24 works too.
$portableNode = Join-Path $PSScriptRoot '.tools\node-v24.24.0-win-x64'
if (Test-Path -LiteralPath (Join-Path $portableNode 'node.exe')) {
    $env:PATH = $portableNode + ';' + $env:PATH
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw (
        'Install Node.js 24 LTS from https://nodejs.org ' +
        'and run this script again.'
    )
}
$nodeVersion = & node --version
if ($nodeVersion -notmatch '^v24\.') { throw 'SQLDB requires Node.js 24 LTS.' }
if (-not (Test-Path -LiteralPath 'node_modules')) {
    & npm.cmd ci
    if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
}
if ($Dev) {
    Write-Host 'SQLDB development: http://127.0.0.1:5173'
    & npm.cmd run dev
} else {
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'Application build failed.' }
    Write-Host 'Open SQLDB at http://127.0.0.1:3001'
    & npm.cmd start
}
