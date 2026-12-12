#!/usr/bin/env node
// ============================================================
// FRAGLINE — Windows packaging
// No NSIS / WiX / Inno toolchain is available on this build host, so the
// installer is a PowerShell script instead of a compiled setup.exe. It does
// the same job: copies the app to %LOCALAPPDATA%\Programs\FRAGLINE, creates
// Start Menu and Desktop shortcuts, registers an uninstaller entry, and can
// remove everything again. Produced here:
//
//   dist/FRAGLINE-<v>-windows-<arch>.zip   portable, includes installer scripts
//   dist/FRAGLINE-<v>-windows-<arch>.exe   only when a packaged Node runtime
//                                          is present (see --with-runtime)
//
//   node scripts/build-windows.mjs [--arch x64|arm64] [--with-runtime <dir>]
// ============================================================
import { cpSync, existsSync, mkdirSync, writeFileSync, rmSync, statSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join, relative } from 'node:path';
import { APP_INFO } from '../shared/app-info.js';
import { copyPayload, readme, dirSize, DIST, ROOT, VERSION } from './lib/stage.mjs';

const log = [];
function step(m) { console.log(`  ${m}`); log.push(m); }
function have(cmd) { try { execFileSync('which', [cmd], { stdio: 'ignore' }); return true; } catch { return false; } }

const archArg = process.argv.includes('--arch') ? process.argv[process.argv.indexOf('--arch') + 1] : 'x64';
// A Windows node.exe can be supplied here to build a dependency-free package.
const runtimeIdx = process.argv.indexOf('--with-runtime');
const runtimeDir = runtimeIdx > 0 ? process.argv[runtimeIdx + 1] : '';
const TAG = `${VERSION}-windows-${archArg}`;
let exeFailure = null;
const STAGE = join(DIST, 'build', `FRAGLINE-${TAG}`);

console.log(`\nFRAGLINE build ${VERSION} (windows/${archArg})`);
rmSync(STAGE, { recursive: true, force: true });
mkdirSync(STAGE, { recursive: true });

// 1. payload
const APP = join(STAGE, 'fragline');
copyPayload(APP, (m) => step(m));

// 2. optional bundled runtime
let runtimeBundled = false;
if (runtimeDir) {
  const nodeExe = join(runtimeDir, 'node.exe');
  if (!existsSync(nodeExe)) throw new Error(`--with-runtime: ${nodeExe} not found`);
  cpSync(runtimeDir, join(APP, 'node'), { recursive: true });
  runtimeBundled = true;
  step('bundled Windows Node runtime (no external dependency)');
}

// 3. entry point
const cmd = `@echo off
setlocal enabledelayedexpansion
set "HERE=%~dp0"
if exist "%HERE%fragline\\node\\node.exe" (
  set "NODE=%HERE%fragline\\node\\node.exe"
) else (
  where node >nul 2>nul
  if errorlevel 1 (
    echo FRAGLINE needs Node.js 20 or newer.
    echo Install it from https://nodejs.org then run this again.
    pause
    exit /b 127
  )
  set "NODE=node"
)
"%NODE%" "%HERE%fragline\\desktop\\launcher.mjs" %*
if errorlevel 1 pause
`;
writeFileSync(join(STAGE, 'fragline.cmd'), cmd.replace(/\r?\n/g, '\r\n'));
step('wrote fragline.cmd');

writeFileSync(join(STAGE, 'README.md'), readme(`
Windows
-------
  Portable:      double-click fragline.cmd
  Install:       right-click install.ps1 -> Run with PowerShell
                 (or: powershell -ExecutionPolicy Bypass -File install.ps1)
  Uninstall:     powershell -ExecutionPolicy Bypass -File uninstall.ps1
                 keep player data with: uninstall.ps1 -KeepData

  Single file:   FRAGLINE-${VERSION}-windows-${archArg}.exe (shipped next to this
                 archive) — no Node install, no setup, just double-click.

  The installer copies the app to %LOCALAPPDATA%\\Programs\\FRAGLINE, adds a
  Start Menu shortcut and a Desktop shortcut, and registers a normal
  "Apps & features" uninstall entry.

  This package has ${runtimeBundled ? 'a bundled Node runtime' : 'no bundled runtime'}: ${
    runtimeBundled
      ? 'players do not need to install Node.js.'
      : 'players need Node.js 20 or newer installed (nodejs.org).'}
`));

// 4. install.ps1
const psInstall = `<#
  FRAGLINE installer (PowerShell)
  Installs per-user, so no administrator rights are required.
  Parameters:
    -NoDesktopShortcut   skip the desktop shortcut
    -InstallDir <path>   install somewhere else
#>
[CmdletBinding()]
param(
  [switch]$NoDesktopShortcut,
  [string]$InstallDir = "$env:LOCALAPPDATA\\Programs\\FRAGLINE"
)

$ErrorActionPreference = 'Stop'
$source = Split-Path -Parent $MyInvocation.MyCommand.Definition
$appVersion = '${VERSION}'

Write-Host "FRAGLINE $appVersion installer" -ForegroundColor Cyan

# 1. Node.js check (skipped when the package carries its own runtime)
$bundled = Test-Path (Join-Path $source 'fragline\\node\\node.exe')
if (-not $bundled) {
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) {
    Write-Host 'Node.js 20 or newer is required but was not found on PATH.' -ForegroundColor Yellow
    Write-Host 'Install it from https://nodejs.org/en/download and run this installer again.'
    exit 1
  }
  $v = (& node --version).TrimStart('v')
  if ([version]($v.Split('-')[0]) -lt [version]'20.0.0') {
    Write-Host "Node.js $v is too old; 20 or newer is required." -ForegroundColor Yellow
    exit 1
  }
  Write-Host "Found Node.js $v"
}

# 2. stop a running copy so files are not locked
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*fragline*launcher.mjs*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

# 3. copy files (never touch %LOCALAPPDATA%\\FRAGLINE, which holds player data)
if (Test-Path $InstallDir) { Remove-Item $InstallDir -Recurse -Force }
New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
Copy-Item "$source\\*" $InstallDir -Recurse -Force
Write-Host "Installed to $InstallDir"

# 4. shortcuts
$shell = New-Object -ComObject WScript.Shell
$target = Join-Path $InstallDir 'fragline.cmd'
$icon = Join-Path $InstallDir 'fragline\\desktop\\assets\\fragline.ico'
$startMenu = Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs'
$lnk = $shell.CreateShortcut((Join-Path $startMenu 'FRAGLINE.lnk'))
$lnk.TargetPath = $target
$lnk.WorkingDirectory = $InstallDir
$lnk.IconLocation = $icon
$lnk.Description = 'FRAGLINE — competitive arena FPS'
$lnk.Save()
Write-Host 'Start Menu shortcut created'

if (-not $NoDesktopShortcut) {
  $desktop = [Environment]::GetFolderPath('Desktop')
  $dlnk = $shell.CreateShortcut((Join-Path $desktop 'FRAGLINE.lnk'))
  $dlnk.TargetPath = $target
  $dlnk.WorkingDirectory = $InstallDir
  $dlnk.IconLocation = $icon
  $dlnk.Description = 'FRAGLINE — competitive arena FPS'
  $dlnk.Save()
  Write-Host 'Desktop shortcut created'
}

# 5. add/remove programs entry
$uninstallKey = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\FRAGLINE'
New-Item -Path $uninstallKey -Force | Out-Null
$sizeKb = [int]((Get-ChildItem $InstallDir -Recurse -File | Measure-Object Length -Sum).Sum / 1KB)
Set-ItemProperty -Path $uninstallKey -Name DisplayName -Value 'FRAGLINE'
Set-ItemProperty -Path $uninstallKey -Name DisplayVersion -Value $appVersion
Set-ItemProperty -Path $uninstallKey -Name Publisher -Value 'FRAGLINE Team'
Set-ItemProperty -Path $uninstallKey -Name InstallLocation -Value $InstallDir
Set-ItemProperty -Path $uninstallKey -Name DisplayIcon -Value $icon
Set-ItemProperty -Path $uninstallKey -Name EstimatedSize -Value $sizeKb -Type DWord
Set-ItemProperty -Path $uninstallKey -Name NoModify -Value 1 -Type DWord
Set-ItemProperty -Path $uninstallKey -Name NoRepair -Value 1 -Type DWord
Set-ItemProperty -Path $uninstallKey -Name UninstallString -Value "powershell.exe -ExecutionPolicy Bypass -File \\"$InstallDir\\uninstall.ps1\\""
Write-Host 'Registered in Apps & features'

Write-Host ''
Write-Host 'FRAGLINE is installed. Launch it from the Start Menu.' -ForegroundColor Green
`;
writeFileSync(join(STAGE, 'install.ps1'), psInstall.replace(/\r?\n/g, '\r\n'));
step('wrote install.ps1');

// 5. uninstall.ps1
const psUninstall = `<#
  FRAGLINE uninstaller (PowerShell)
  Removes the program, shortcuts and registry entry.
  Player data in %LOCALAPPDATA%\\FRAGLINE is kept unless -PurgeData is given.
#>
[CmdletBinding()]
param(
  [switch]$PurgeData,
  [string]$InstallDir = "$env:LOCALAPPDATA\\Programs\\FRAGLINE"
)
$ErrorActionPreference = 'Continue'

Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*fragline*launcher.mjs*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

$startMenu = Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs\\FRAGLINE.lnk'
$desktop = Join-Path ([Environment]::GetFolderPath('Desktop')) 'FRAGLINE.lnk'
foreach ($f in @($startMenu, $desktop)) {
  if (Test-Path $f) { Remove-Item $f -Force; Write-Host "Removed $f" }
}

$key = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\FRAGLINE'
if (Test-Path $key) { Remove-Item $key -Recurse -Force; Write-Host 'Removed registry entry' }

if (Test-Path $InstallDir) { Remove-Item $InstallDir -Recurse -Force; Write-Host "Removed $InstallDir" }

$data = Join-Path $env:LOCALAPPDATA 'FRAGLINE'
if ($PurgeData -and (Test-Path $data)) {
  Remove-Item $data -Recurse -Force
  Write-Host 'Player data deleted.'
} elseif (Test-Path $data) {
  Write-Host "Player data kept in $data (delete it manually or rerun with -PurgeData)."
}
Write-Host 'FRAGLINE uninstalled.'
`;
writeFileSync(join(STAGE, 'uninstall.ps1'), psUninstall.replace(/\r?\n/g, '\r\n'));
step('wrote uninstall.ps1');

// 6. zip
const zipPath = join(DIST, `FRAGLINE-${TAG}.zip`);
rmSync(zipPath, { force: true });
if (have('zip')) {
  execFileSync('zip', ['-qry', zipPath, `FRAGLINE-${TAG}`], { cwd: join(DIST, 'build'), maxBuffer: 64 * 1024 * 1024 });
  step(`built ${relative(ROOT, zipPath)} (${(statSync(zipPath).size / 1024 / 1024).toFixed(1)} MiB)`);
} else {
  step('zip unavailable — package left unpacked in dist/build');
}

// 7. single-file .exe — node.exe + the app injected with Node SEA
let exeArtifact = null;
if (runtimeBundled) {
  try {
    const { buildSeaExe } = await import('./lib/sea-exe.mjs');
    const outFile = join(DIST, `FRAGLINE-${VERSION}-windows-${archArg}.exe`);
    const r = buildSeaExe({
      nodeExe: join(runtimeDir, 'node.exe'),
      outFile,
      tmpDir: join(DIST, 'build', 'sea'),
      targetPlatform: 'windows',
      log: (m) => step(m),
    });
    exeArtifact = {
      file: r.relative, bytes: r.bytes, sha256: r.sha256,
      method: 'Node SEA (single executable application)',
      payloadBytes: r.payloadBytes, payloadFiles: r.payloadFiles,
      signatureStripped: r.signatureStripped,
    };
    step(`built ${r.relative} (${(r.bytes / 1024 / 1024).toFixed(1)} MiB, self-contained)`);
  } catch (err) {
    step(`single-file .exe failed: ${err.message.split('\n')[0]}`);
    exeFailure = err.message.split('\n')[0];
  }
}

const report = {
  app: APP_INFO.name, version: VERSION, platform: 'windows', arch: archArg,
  builtAt: new Date().toISOString(),
  runtimeBundled,
  installer: 'PowerShell (install.ps1)',
  compiledSetup: false,
  compiledSetupBlockedBy: 'NSIS/WiX toolchain is not installed and cannot be downloaded on this build host',
  exeProduced: !!exeArtifact,
  exeMethod: exeArtifact ? exeArtifact.method : null,
  exeNote: exeArtifact
    ? 'Single file: node.exe with the app payload injected by Node SEA. Unpacked to the user data directory on first run; needs no Node install.'
    : 'Pass --with-runtime <dir-with-node.exe> to also build the single-file executable.',
  exeFailure: exeFailure || null,
  artifacts: [
    ...(existsSync(zipPath) ? [{
      file: relative(ROOT, zipPath), bytes: statSync(zipPath).size,
      sha256: createHash('sha256').update(readFileSync(zipPath)).digest('hex'),
    }] : []),
    ...(exeArtifact ? [exeArtifact] : []),
  ],
  log,
};
writeFileSync(join(DIST, `build-report-windows-${archArg}.json`), JSON.stringify(report, null, 2));
step('wrote build report');
console.log(`\nDone. Windows package (${runtimeBundled ? 'with' : 'without'} bundled runtime) in dist/`);
