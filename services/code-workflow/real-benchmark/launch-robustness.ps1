param(
    [Parameter(Mandatory=$true)][string]$CorpusRoot,
    [Parameter(Mandatory=$true)][string]$FullResearchCorpus
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$root = (Resolve-Path -LiteralPath $CorpusRoot).Path
$research = (Resolve-Path -LiteralPath $FullResearchCorpus).Path
$gatePath = Join-Path $root 'robustness-gate.json'
$oracle = Join-Path $root 'fresh/manifest.jsonl'
if (-not (Test-Path -LiteralPath $oracle)) { throw 'A previously unseen analysis cohort is required.' }
$variants = [ordered]@{}
foreach ($lanes in 2,8) {
    $folder = Join-Path $root ('lanes-' + $lanes)
    & (Join-Path $PSHOME 'pwsh.exe') -NoProfile -File (Join-Path $PSScriptRoot 'launch-recovery.ps1') -RecoveryRoot $root -OutputRoot $folder -Lanes $lanes
    if ($LASTEXITCODE -notin 0,2) { throw ('The robustness run stopped at ' + $lanes + ' clients.') }
    $variants[[string]$lanes] = Get-Content -LiteralPath (Join-Path $folder 'pilot-gate.json') -Raw | ConvertFrom-Json
}
$pass = @($variants.Values | Where-Object { -not $_.passed }).Count -eq 0
[ordered]@{ passed=$pass; perConcurrency=$variants } | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $gatePath -Encoding utf8
if (-not $pass) { exit 2 }
$output = Join-Path $root 'measured-research-1000'
& (Join-Path $PSHOME 'pwsh.exe') -NoProfile -File (Join-Path $PSScriptRoot 'launch-isolated.ps1') -CorpusRoot $research -OutputRoot $output -Limit 1000 -Lanes 8
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$compared = Get-Content -LiteralPath (Join-Path $output 'comparison.json') -Raw | ConvertFrom-Json
$armMetrics = [ordered]@{}
foreach ($arm in 'workflow','mcp','sequential') {
    $armMetrics[$arm] = [ordered]@{ tested=$compared.arms.$arm.evaluated; exact=$compared.arms.$arm.exact }
}
$passedFull = @($armMetrics.Values | Where-Object { $_.exact -ne 1000 -or $_.tested -ne 1000 }).Count -eq 0
[ordered]@{ passed=$passedFull; arms=$armMetrics } | ConvertTo-Json -Depth 5 |
    Set-Content -LiteralPath (Join-Path $output 'full-accuracy-gate.json') -Encoding utf8
if (-not $passedFull) { exit 2 }
