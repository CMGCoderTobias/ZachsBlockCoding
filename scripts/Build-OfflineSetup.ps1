param([Parameter(Mandatory)][string]$AgentVersion)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'release-environment.ps1')
$version = (Get-Content (Join-Path $projectRoot 'package.json') -Raw | ConvertFrom-Json).version
if ($AgentVersion -notmatch '^\d\.\d\.\d$') { throw 'Invalid signed agent release version.' }
$agentRoot = Join-Path (Split-Path $projectRoot -Parent) 'RebornUpdateAgent'
$metadata = Join-Path $projectRoot ".release-build/$version/updater-config"
$appRelease = Join-Path $projectRoot "release-output/$version"
$agentRelease = Join-Path $agentRoot "release-output/rebornupdateagent/$AgentVersion"
$setup = Join-Path $appRelease "ZachsBlockCoding-$version-Offline-Setup.exe"
$arguments = @{
    AppId = 'zachsblockcoding'
    DisplayName = 'ZachsBlockCoding'
    AppVersion = $version
    InstallDirectoryName = 'ZachsBlockCoding'
    AppConfig = "$metadata/app-config.json"
    BootstrapConfig = "$metadata/agent-bootstrap.json"
    LauncherConfig = "$metadata/reborn-launch.json"
    InstalledLauncherName = 'RebornAppLauncher.exe'
    OutputPath = $setup
    ArtifactRoot = "$agentRoot/.release-build/$AgentVersion/win-x64"
    AppManifest = "$appRelease/reborn-update-manifest.json"
    AppPackage = "$appRelease/zachsblockcoding-$version-win-x64.zip"
    AgentManifest = "$agentRelease/reborn-update-manifest.json"
    AgentPackage = "$agentRelease/rebornupdateagent-$AgentVersion-win-x64.zip"
    StagingDirectory = "$projectRoot/.zbc-runtime/installer-build"
}
& "$agentRoot/scripts/New-RebornAppInstaller.ps1" @arguments
if ($LASTEXITCODE) { throw 'Offline setup build failed.' }
$test = Start-Process -FilePath $setup -ArgumentList '--self-test' -WindowStyle Hidden -Wait -PassThru
if ($test.ExitCode) { throw 'Offline setup self-test failed.' }
Write-Host "Offline setup: $setup"
