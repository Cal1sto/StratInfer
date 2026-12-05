param(
    [Parameter(Mandatory=$true)][string]$CorpusRoot,
    [Parameter(Mandatory=$true)][string]$MeasuredRoot,
    [Parameter(Mandatory=$true)][string]$OutputRoot,
    [string]$HistoricalRoot,
    [string]$CodingBaseline,
    [int]$CasesPerDomain = 24,
    [switch]$WaitForFull
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [Console]::OutputEncoding
$corpus = (Resolve-Path -LiteralPath $CorpusRoot).Path
$measured = (Resolve-Path -LiteralPath $MeasuredRoot).Path
New-Item -ItemType Directory -Path $OutputRoot -Force | Out-Null
$root = (Resolve-Path -LiteralPath $OutputRoot).Path
$node = (Get-Command node).Source
$domains = @('agent','research','analysis','calculation','os','security','coding')
$lockPath = Join-Path $root 'calibration.lock'
$lock = [IO.File]::Open($lockPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
try {
    $bytes = [Text.Encoding]::UTF8.GetBytes([string]$PID)
    $lock.Write($bytes,0,$bytes.Length)
    $lock.Flush()
    $selected = Join-Path $root 'cases'
    & $node (Join-Path $PSScriptRoot 'build-calibration.mjs') --corpus $corpus --output $selected --count $CasesPerDomain
    if ($LASTEXITCODE -ne 0) { throw 'Could not freeze calibration cases' }
    $fullFile = Join-Path $measured 'domain-comparison.json'
    $fullLock = Join-Path $measured 'suite.lock'
    if (-not (Test-Path -LiteralPath $fullFile) -or (Test-Path -LiteralPath $fullLock)) {
        [Console]::WriteLine('Waiting for the seven-domain v10 benchmark before using the GPU.')
        while (-not (Test-Path -LiteralPath $fullFile) -or (Test-Path -LiteralPath $fullLock)) {
            if (-not $WaitForFull) { throw 'The seven-domain run is not complete' }
            if (Test-Path -LiteralPath (Join-Path $root 'pause.requested')) { exit 75 }
            Start-Sleep -Seconds 90
        }
    }
    $full = Get-Content -LiteralPath $fullFile -Raw | ConvertFrom-Json
    if (-not $full.complete -or $full.liveOutcomes -ne 21000 -or $full.conditions.version -ne 'artifact-paired-v10') {
        throw 'Calibration requires a completed seven-domain v10 campaign'
    }
    $engine = & $node --input-type=module -e 'import {suiteFingerprint} from "./services/code-workflow/real-benchmark/qualification.mjs"; console.log(await suiteFingerprint());'
    if ($LASTEXITCODE -ne 0 -or $engine -ne $full.conditions.suiteFingerprint) { throw 'The runner no longer matches the measured suite' }
    $runner = Join-Path $PSScriptRoot 'launch-isolated.ps1'
    foreach ($lanes in 2,4,8) {
        foreach ($domain in $domains) {
            if ((Test-Path -LiteralPath (Join-Path $root 'pause.requested')) -or (Test-Path -LiteralPath $fullLock)) { exit 75 }
            $manifest = Join-Path $selected "$domain/manifest.jsonl"
            $out = Join-Path $root "lanes-$lanes/$domain"
            [Console]::WriteLine("START $domain at $lanes clients")
            & (Join-Path $PSHOME 'pwsh.exe') -NoProfile -File $runner -CorpusRoot (Join-Path $corpus $domain) -Manifest $manifest -OutputRoot $out -Lanes $lanes -Limit $CasesPerDomain -IdleSeconds 5 -Model $full.conditions.model
            if ($LASTEXITCODE -eq 75) { exit 75 }
            if ($LASTEXITCODE -ne 0) { throw "Calibration failed for $domain at $lanes clients" }
        }
    }
    $options = @('--directory',$root,'--full',$measured,'--selection',$selected)
    if ($HistoricalRoot) { $options += @('--historical',(Resolve-Path -LiteralPath $HistoricalRoot).Path) }
    if ($CodingBaseline) { $options += @('--coding-baseline',(Resolve-Path -LiteralPath $CodingBaseline).Path) }
    & $node (Join-Path $PSScriptRoot 'summarize-equilibrium.mjs') @options
    if ($LASTEXITCODE -ne 0) { throw 'Calibration results cannot be compared' }
} finally {
    $lock.Dispose()
    Remove-Item -LiteralPath $lockPath
}
