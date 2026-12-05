param(
    [Parameter(Mandatory=$true)][string]$CorpusRoot,
    [Parameter(Mandatory=$true)][string]$OutputRoot,
    [string]$Manifest,
    [int]$Lanes = 8,
    [int]$Limit = 1000,
    [int]$IdleSeconds = 15,
    [string]$Endpoint = 'http://127.0.0.1:11441',
    [string]$Model = 'qwen3.8-flash-next-iq3_s',
    [ValidateSet('full','compact')][string]$CatalogStyle = 'full',
    [switch]$WorkflowOnly
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [Console]::OutputEncoding
$env:PYTHONDONTWRITEBYTECODE = '1'
$corpus = (Resolve-Path -LiteralPath $CorpusRoot).Path
$workspace = Join-Path $corpus 'workspace'
$manifestPath = if ($Manifest) { (Resolve-Path -LiteralPath $Manifest).Path } else { Join-Path $corpus 'manifest.jsonl' }
New-Item -ItemType Directory -Path $OutputRoot -Force | Out-Null
$folder = (Resolve-Path -LiteralPath $OutputRoot).Path
$pause = Join-Path $folder 'pause.requested'
$python = (Get-Command python -ErrorAction Stop).Source
$node = (Get-Command node -ErrorAction Stop).Source
$oracle = Join-Path $folder 'preflight.json'
if (-not (Test-Path -LiteralPath $oracle)) {
    & $node (Join-Path $PSScriptRoot 'preflight.mjs') --workspace $workspace --manifest $manifestPath --output $oracle --limit $Limit --python $python
    if ($LASTEXITCODE -ne 0) { throw 'No valid oracle: benchmark not started' }
}
$health = Invoke-RestMethod -Uri ($Endpoint.TrimEnd('/') + '/health') -TimeoutSec 5
if ($health.service -ne 'strata' -or $health.model -ne $Model -or -not $health.loaded) {
    throw 'Warm the expected local model before measuring energy'
}
$arms = if ($WorkflowOnly) { @('workflow') } else { @('workflow','mcp','sequential') }
foreach ($arm in $arms) {
    if (Test-Path -LiteralPath $pause) { exit 75 }
    $receipts = Join-Path $folder ($arm + '.jsonl')
    if (Test-Path -LiteralPath $receipts) {
        $last = Get-Content -LiteralPath $receipts -Tail 1 | ConvertFrom-Json
        if ($last.type -eq 'finish') { continue }
    }
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
    $energy = Join-Path $folder ($arm + '-energy-' + $stamp + '.json')
    & $python (Join-Path $PSScriptRoot 'energy-meter.py') --arm $arm --receipts $receipts --output $energy --idle-seconds $IdleSeconds -- $node (Join-Path $PSScriptRoot 'run.mjs') --arm $arm --workspace $workspace --manifest $manifestPath --preflight $oracle --output $receipts --lanes $Lanes --limit $Limit --python $python --endpoint $Endpoint --model $Model --stop-file $pause --catalog-style $CatalogStyle
    if ($LASTEXITCODE -eq 75) { exit 75 }
    if ($LASTEXITCODE -ne 0) { throw ('Isolated arm failed: ' + $arm) }
}
if ($WorkflowOnly) { return }
$paired = Join-Path $folder 'paired.jsonl'
$energy = Join-Path $folder 'energy.json'
if (-not ((Test-Path -LiteralPath $paired) -and (Test-Path -LiteralPath $energy))) {
    & $node (Join-Path $PSScriptRoot 'merge-isolated.mjs') --directory $folder
    if ($LASTEXITCODE -ne 0) { throw 'Isolated measurements could not be paired' }
}
if ($Limit -eq 1000) {
    $summary = Join-Path $PSScriptRoot 'summary.mjs'
    $metrics = & $node $summary --receipts $paired --energy $energy
    if ($LASTEXITCODE -ne 0) { throw 'Incomplete qualification; no report written' }
    $report = & $node $summary --receipts $paired --energy $energy --markdown
    if ($LASTEXITCODE -ne 0) { throw 'Report generation failed' }
    $metrics | Set-Content -LiteralPath (Join-Path $folder 'comparison.json') -Encoding utf8
    $report | Set-Content -LiteralPath (Join-Path $folder 'comparison.md') -Encoding utf8
}
