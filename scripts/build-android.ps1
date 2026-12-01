param(
  [string]$ToolsRoot = $env:ANTIGRAVITY_ANDROID_TOOLS,
  [string]$JavaHome = $env:JAVA_HOME,
  [string]$AndroidSdk = $(if ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT } elseif ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { '' }),
  [string]$Version
)
$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot

if (!$JavaHome -and $ToolsRoot) {
  $jdkCandidate = Get-ChildItem -LiteralPath $ToolsRoot -Directory -Filter 'jdk-*' -Recurse -Depth 2 -ErrorAction SilentlyContinue |
    Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'bin\javac.exe') } |
    Select-Object -First 1
  if ($jdkCandidate) { $JavaHome = $jdkCandidate.FullName }
}
if (!$AndroidSdk) {
  if ($ToolsRoot) {
    $AndroidSdk = $ToolsRoot
  } elseif ($env:LOCALAPPDATA) {
    $defaultSdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
    if (Test-Path -LiteralPath $defaultSdk) { $AndroidSdk = $defaultSdk }
  }
}

$platform = Join-Path $AndroidSdk 'platforms\android-35\android.jar'
if (!(Test-Path -LiteralPath $platform)) { $platform = Join-Path $AndroidSdk 'android-35\android.jar' }
$buildTools = Join-Path $AndroidSdk 'build-tools\35.0.0'
if (!(Test-Path -LiteralPath $buildTools)) { $buildTools = Join-Path $AndroidSdk 'android-15' }

if (!$JavaHome -or !(Test-Path -LiteralPath (Join-Path $JavaHome 'bin\javac.exe'))) {
  throw "JDK 17 not found. Set JAVA_HOME or pass -JavaHome <path>."
}
if (!$AndroidSdk -or !(Test-Path -LiteralPath $platform) -or !(Test-Path -LiteralPath (Join-Path $buildTools 'aapt.exe'))) {
  throw "Android SDK Platform 35 and Build-Tools 35.0.0 are required. Set ANDROID_SDK_ROOT or pass -AndroidSdk <path>."
}

$env:JAVA_HOME = $JavaHome

function Invoke-Checked([string]$Tool, [string[]]$Arguments) {
  & $Tool @Arguments
  if ($LASTEXITCODE -ne 0) { throw "Build tool failed: $Tool ($LASTEXITCODE)" }
}

# 1. Generate Android mipmap and adaptive icons
Invoke-Checked 'python' @('scripts/generate-icons.py')

$build = Join-Path $projectRoot 'android\build'
$genDir = Join-Path $build 'gen'
$classesDir = Join-Path $build 'classes'
$dexDir = Join-Path $build 'dex'
$resBuildDir = Join-Path $build 'res'
$releaseDir = Join-Path $projectRoot 'release'
$signingDir = Join-Path $projectRoot '.android-signing'

if (Test-Path -LiteralPath $build) {
  $resolvedBuild = Get-Item -LiteralPath $build
  if ($resolvedBuild.FullName -ne [IO.Path]::GetFullPath($build) -or
      ($resolvedBuild.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw "Unexpected Android build directory: $($resolvedBuild.FullName)"
  }
  Remove-Item -LiteralPath $resolvedBuild.FullName -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $build, $genDir, $classesDir, $dexDir, $resBuildDir, $releaseDir, $signingDir | Out-Null

# 2. Use the checked-in version unless a build explicitly overrides it.
$manifest = Get-Content -Raw -Encoding UTF8 -LiteralPath 'android\AndroidManifest.xml'
if (!$Version) {
  $Version = [regex]::Match($manifest, 'android:versionName="([^"]+)"').Groups[1].Value
}
if ($Version -notmatch '^\d+\.\d{1,2}\.\d{1,2}$') { throw 'Version must be major.minor.patch (minor and patch below 100)' }
$parts = $Version.Split('.')
$versionCode = [int]$parts[0] * 10000 + [int]$parts[1] * 100 + [int]$parts[2]
$manifest = $manifest -replace 'android:versionName="[^"]+"', ('android:versionName="' + $Version + '"')
$manifest = $manifest -replace 'android:versionCode="[^"]+"', ('android:versionCode="' + $versionCode + '"')
$manifestPath = Join-Path $build 'AndroidManifest.xml'
[IO.File]::WriteAllText($manifestPath, $manifest, [Text.UTF8Encoding]::new($false))

Copy-Item -Path 'android\res\*' -Destination $resBuildDir -Recurse -Force

# 3. Generate R.java using aapt
Invoke-Checked (Join-Path $buildTools 'aapt.exe') @(
  'package', '-f', '-m',
  '-J', $genDir,
  '-M', $manifestPath,
  '-S', $resBuildDir,
  '-I', $platform
)

# 4. Compile Java sources (including generated R.java)
$sources = @(
  Get-ChildItem -LiteralPath 'android\src' -Recurse -Filter '*.java' | ForEach-Object FullName
  Get-ChildItem -LiteralPath $genDir -Recurse -Filter '*.java' | ForEach-Object FullName
)
Invoke-Checked (Join-Path $JavaHome 'bin\javac.exe') (
  @('--release', '8', '-encoding', 'UTF-8', '-cp', $platform, '-d', $classesDir) + $sources
)

# 5. Package classes.jar and convert to DEX
$classesJar = Join-Path $build 'classes.jar'
Invoke-Checked (Join-Path $JavaHome 'bin\jar.exe') @('cf', $classesJar, '-C', $classesDir, '.')
Invoke-Checked (Join-Path $buildTools 'd8.bat') @('--release', '--min-api', '26', '--lib', $platform, '--output', $dexDir, $classesJar)

# 6. Package unsigned APK (including android/assets)
$unsigned = Join-Path $build 'unsigned.apk'
$assetsDir = Join-Path $projectRoot 'android\assets'
Invoke-Checked (Join-Path $buildTools 'aapt.exe') @(
  'package', '-f',
  '-M', $manifestPath,
  '-S', $resBuildDir,
  '-A', $assetsDir,
  '-I', $platform,
  '-F', $unsigned
)
Push-Location -LiteralPath $dexDir
try {
  Invoke-Checked (Join-Path $buildTools 'aapt.exe') @('add', $unsigned, 'classes.dex')
} finally {
  Pop-Location
}

# 7. Align APK
$aligned = Join-Path $build 'aligned.apk'
Invoke-Checked (Join-Path $buildTools 'zipalign.exe') @('-f', '-P', '16', '4', $unsigned, $aligned)
Invoke-Checked (Join-Path $buildTools 'zipalign.exe') @('-c', '-P', '16', '4', $aligned)

# 8. Sign APK (dedicated keystore per app)
$keyfile = Join-Path $signingDir 'antigravity-mobile.jks'
$passwordFile = Join-Path $signingDir 'password.txt'
if (!(Test-Path -LiteralPath $keyfile)) {
  if (Test-Path -LiteralPath $passwordFile) {
    throw 'Signing keystore is missing; restore antigravity-mobile.jks before rebuilding.'
  }
  $password = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
  [IO.File]::WriteAllText($passwordFile, $password, [Text.UTF8Encoding]::new($false))
  $env:AG_SIGNING_PASSWORD = $password
  try {
    Invoke-Checked (Join-Path $JavaHome 'bin\keytool.exe') @(
      '-genkeypair', '-keystore', $keyfile, '-storetype', 'JKS',
      '-alias', 'antigravity', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10000',
      '-dname', 'CN=Antigravity Mobile, OU=Local Release, O=Lorcin',
      '-storepass:env', 'AG_SIGNING_PASSWORD', '-keypass:env', 'AG_SIGNING_PASSWORD'
    )
  } finally {
    Remove-Item Env:AG_SIGNING_PASSWORD -ErrorAction SilentlyContinue
  }
}

$env:AG_SIGNING_PASSWORD = [IO.File]::ReadAllText($passwordFile).Trim()
$apk = Join-Path $releaseDir ("Antigravity-" + $Version + "-android.apk")
try {
  Invoke-Checked (Join-Path $buildTools 'apksigner.bat') @(
    'sign', '--ks', $keyfile, '--ks-key-alias', 'antigravity',
    '--ks-pass', 'env:AG_SIGNING_PASSWORD', '--key-pass', 'env:AG_SIGNING_PASSWORD',
    '--out', $apk, $aligned
  )
  Invoke-Checked (Join-Path $buildTools 'apksigner.bat') @('verify', '--verbose', '--print-certs', $apk)
} finally {
  Remove-Item Env:AG_SIGNING_PASSWORD -ErrorAction SilentlyContinue
}

$hashStream = [IO.File]::OpenRead($apk)
$sha256 = [Security.Cryptography.SHA256]::Create()
try {
  $hex = [BitConverter]::ToString($sha256.ComputeHash($hashStream)).Replace('-', '').ToLowerInvariant()
  Write-Output ("SHA256: " + $hex)
} finally {
  $hashStream.Dispose()
  $sha256.Dispose()
}
Write-Output ("APK Size: " + (Get-Item -LiteralPath $apk).Length + " bytes")
Write-Output ("Android APK: " + $apk)
