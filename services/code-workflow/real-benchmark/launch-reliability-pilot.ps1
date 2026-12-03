param(
    [Parameter(Mandatory=$true)][string]$CorpusRoot,
    [Parameter(Mandatory=$true)][string]$PilotRoot,
    [int]$Lanes = 8,
    [switch]$RepeatEligible
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$corpus = (Resolve-Path -LiteralPath $CorpusRoot).Path
$root = (Resolve-Path -LiteralPath $PilotRoot).Path
$selection = Get-Content -LiteralPath (Join-Path $root 'selection.json') -Raw | ConvertFrom-Json
$runner = Join-Path $PSScriptRoot 'launch-isolated.ps1'
$gates = [ordered]@{}
foreach ($cohort in 'os','calculation','unseen-os','agent','analysis','security','research','coding') {
    if (Test-Path -LiteralPath (Join-Path $root 'pause.requested')) { exit 75 }
    $count = $selection.$cohort.cases
    if ($count -lt 1 -or $count -gt 100) { throw 'Invalid pilot size' }
    $input = if ($cohort -eq 'unseen-os') { Join-Path $root $cohort } else { Join-Path $corpus $cohort }
    $out = Join-Path $root ('measured-' + $cohort)
    [Console]::WriteLine("START $cohort with $count cases per mode")
    & (Join-Path $PSHOME 'pwsh.exe') -NoProfile -File $runner -CorpusRoot $input -Manifest (Join-Path $root "$cohort/manifest.jsonl") -OutputRoot $out -Lanes $Lanes -Limit $count -IdleSeconds 5
    if ($LASTEXITCODE -eq 75) { exit 75 }
    if ($LASTEXITCODE -ne 0) { throw ('Pilot measurement failed: ' + $cohort) }
    $rows = @(Get-Content -LiteralPath (Join-Path $out 'paired.jsonl') | ForEach-Object { $_ | ConvertFrom-Json })
    if ($rows[0].version -ne 'artifact-paired-v12' -or $rows[-1].outcomes -ne 3*$count) { throw 'Invalid live cohort' }
    $arms = [ordered]@{}
    foreach ($arm in 'workflow','mcp','sequential') {
        $evaluated = @($rows | Where-Object { $_.arm -eq $arm })
        if ($evaluated.Count -ne $count) { throw 'Missing model outcomes' }
        $arms[$arm] = [ordered]@{ tested=$count; exact=@($evaluated | Where-Object ok).Count }
    }
    $passed = @($arms.Values | Where-Object { $_.exact -ne $_.tested }).Count -eq 0
    $gates[$cohort] = [ordered]@{ passed=$passed; arms=$arms }
    [ordered]@{ lanes=$Lanes; cohorts=$gates } | ConvertTo-Json -Depth 7 |
        Set-Content -LiteralPath (Join-Path $root 'pilot-status.json') -Encoding utf8
    [Console]::WriteLine("END $cohort; all three exact: $passed")
}
if (-not $RepeatEligible) { return }
foreach ($domain in 'os','calculation') {
    if (-not $gates[$domain].passed -or ($domain -eq 'os' -and -not $gates['unseen-os'].passed)) { continue }
    if (Test-Path -LiteralPath (Join-Path $root 'pause.requested')) { exit 75 }
    [Console]::WriteLine("START full $domain after its qualification gate")
    & (Join-Path $PSHOME 'pwsh.exe') -NoProfile -File $runner -CorpusRoot (Join-Path $corpus $domain) -OutputRoot (Join-Path $root "full-$domain") -Lanes $Lanes -Limit 1000
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
