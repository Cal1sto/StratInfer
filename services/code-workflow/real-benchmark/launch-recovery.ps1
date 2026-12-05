param(
    [Parameter(Mandatory=$true)][string]$RecoveryRoot,
    [string]$OutputRoot,
    [string]$FullResearchCorpus,
    [int]$Lanes = 8
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$root = (Resolve-Path -LiteralPath $RecoveryRoot).Path
$results = if ($OutputRoot) { $OutputRoot } else { $root }
New-Item -ItemType Directory -Path $results -Force | Out-Null
$runner = Join-Path $PSScriptRoot 'launch-isolated.ps1'
$gate = [ordered]@{}
$cohorts = @('regression','held-out')
if (Test-Path -LiteralPath (Join-Path $root 'fresh/manifest.jsonl')) { $cohorts += 'fresh' }
foreach ($cohort in $cohorts) {
    $corpus = Join-Path $root $cohort
    $limit = @(Get-Content -LiteralPath (Join-Path $corpus 'manifest.jsonl')).Count
    if ($limit -lt 1 -or $limit -gt 100) { throw ('Invalid pilot size: ' + $cohort) }
    $output = Join-Path $results ('measured-' + $cohort)
    & (Join-Path $PSHOME 'pwsh.exe') -NoProfile -File $runner -CorpusRoot $corpus -OutputRoot $output -Limit $limit -Lanes $Lanes -IdleSeconds 5
    if ($LASTEXITCODE -ne 0) { throw ('Recoverability pilot did not complete: ' + $cohort) }
    $receipts = @(Get-Content -LiteralPath (Join-Path $output 'paired.jsonl') | ForEach-Object { $_ | ConvertFrom-Json })
    if ($receipts[0].version -ne 'artifact-paired-v10' -or $receipts[-1].outcomes -ne 3*$limit) { throw 'Invalid pilot integrity' }
    $scores = [ordered]@{}
    foreach ($arm in 'workflow','mcp','sequential') {
        $records = @($receipts | Where-Object { $_.arm -eq $arm })
        if ($records.Count -ne $limit) { throw 'Missing paired pilot records' }
        $scores[$arm] = [ordered]@{ tested=$limit; exact=@($records | Where-Object ok).Count }
    }
    $gate[$cohort] = $scores
    [Console]::WriteLine(($scores | ConvertTo-Json -Compress))
}
$pass = @($gate.Values | ForEach-Object { $_.Values } | Where-Object { $_.exact -ne $_.tested }).Count -eq 0
[ordered]@{ passed=$pass; lanes=$Lanes; cohorts=$gate } | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $results 'pilot-gate.json') -Encoding utf8
if (-not $pass) { exit 2 }
if ($FullResearchCorpus) {
    & (Join-Path $PSHOME 'pwsh.exe') -NoProfile -File $runner -CorpusRoot $FullResearchCorpus -OutputRoot (Join-Path $results 'measured-research-1000') -Limit 1000 -Lanes $Lanes
    exit $LASTEXITCODE
}
