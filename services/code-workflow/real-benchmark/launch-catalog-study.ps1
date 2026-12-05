param(
    [Parameter(Mandatory=$true)][string]$CorpusRoot,
    [Parameter(Mandatory=$true)][string]$V12Root,
    [Parameter(Mandatory=$true)][string]$OutputRoot,
    [switch]$PilotOnly
)

$ErrorActionPreference = 'Stop'
$env:PYTHONDONTWRITEBYTECODE = '1'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$OutputEncoding = [Console]::OutputEncoding
$corpus = (Resolve-Path -LiteralPath $CorpusRoot).Path
$v12 = (Resolve-Path -LiteralPath $V12Root).Path
$output = (Resolve-Path -LiteralPath $OutputRoot).Path
$shell = Join-Path $PSHOME 'pwsh.exe'
$meter = Get-Content -LiteralPath (Join-Path $output 'catalog-prompt-meter.json') -Raw | ConvertFrom-Json
$baseline = Join-Path $v12 'seven-domain/publication-worktree/reports/data'
$baseSummary = Get-Content -LiteralPath (Join-Path $baseline 'code-workflow-v12-summary.json') -Raw | ConvertFrom-Json
if ($meter.model -ne $baseSummary.conditions.model -or $meter.styles.full.systemSha256 -ne $baseSummary.conditions.promptFingerprint -or
    $meter.pairs -lt 7 -or $meter.savedInput -le 0) { throw 'The local prompt meter does not match the v12 comparison protocol.' }
$selection = Get-Content -LiteralPath (Join-Path $v12 'selection.json') -Raw | ConvertFrom-Json
$guardPath = Join-Path $output 'study.lock'
$guard = [IO.File]::Open($guardPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)

function Read-WorkflowReceipts($directory, $version, $hash, $count) {
    $rows = @(Get-Content -LiteralPath (Join-Path $directory 'workflow.jsonl') | ForEach-Object { $_ | ConvertFrom-Json })
    if ($rows[0].version -ne $version -or $rows[0].promptFingerprint -ne $hash -or
        $rows[0].model -ne $meter.model -or $rows[0].lanes -ne 8 -or $rows[0].workflowCache -or
        $rows[-1].type -ne 'finish' -or $rows[-1].outcomes -ne $count -or $rows.Count -ne ($count + 2)) {
        throw 'Invalid pilot receipt set.'
    }
    return @{ header=$rows[0]; rows=@($rows | Where-Object { $_.arm -eq 'workflow' -and $_.id } | Sort-Object id) }
}

try {
    $bytes = [Text.Encoding]::UTF8.GetBytes([string]$PID)
    $guard.Write($bytes,0,$bytes.Length)
    $guard.Flush()
    $pilot = [ordered]@{}
    foreach ($cohort in 'os','calculation','unseen-os','agent','analysis','security','research','coding') {
        if (Test-Path -LiteralPath (Join-Path $output 'pause.requested')) { exit 75 }
        $count = $selection.$cohort.cases
        if ($count -lt 1 -or $count -gt 100) { throw 'Invalid pilot workload.' }
        $input = if ($cohort -eq 'unseen-os') { Join-Path $v12 $cohort } else { Join-Path $corpus $cohort }
        $distinct = Join-Path $output ('pilot-' + $cohort)
        & $shell -NoProfile -File (Join-Path $PSScriptRoot 'launch-isolated.ps1') -CorpusRoot $input -Manifest (Join-Path $v12 "$cohort/manifest.jsonl") -OutputRoot $distinct -Lanes 8 -Limit $count -IdleSeconds 5 -CatalogStyle compact -WorkflowOnly
        if ($LASTEXITCODE -eq 75) { exit 75 }
        if ($LASTEXITCODE -ne 0) { throw "Pilot failed to execute: $cohort" }
        $full = Read-WorkflowReceipts (Join-Path $v12 ('measured-' + $cohort)) 'artifact-paired-v12' $meter.styles.full.systemSha256 $count
        $compact = Read-WorkflowReceipts $distinct 'artifact-paired-v13' $meter.styles.compact.systemSha256 $count
        if ($full.header.manifestHash -ne $compact.header.manifestHash -or $full.header.selectionHash -ne $compact.header.selectionHash -or
            $full.rows.Count -ne $count -or $compact.rows.Count -ne $count) { throw "Pilot inputs not comparable: $cohort" }
        $both = 0
        for ($index=0; $index -lt $count; $index++) {
            $before = $full.rows[$index]
            $after = $compact.rows[$index]
            if ($before.id -ne $after.id -or $before.family -ne $after.family -or $before.source -ne $after.source -or
                $before.referenceSteps -ne $after.referenceSteps) { throw "Pilot case mismatch: $cohort" }
            if ($before.ok -and $after.ok -and $before.modelCalls -eq $before.meteredCalls -and $after.modelCalls -eq $after.meteredCalls) { $both++ }
        }
        $pilot[$cohort] = [ordered]@{ tested=$count; fullExact=@($full.rows | Where-Object ok).Count;
            compactExact=@($compact.rows | Where-Object ok).Count; bothExactMetered=$both;
            fullInput=($full.rows|Measure-Object -Property prompt -Sum).Sum; compactInput=($compact.rows|Measure-Object -Property prompt -Sum).Sum;
            fullOutput=($full.rows|Measure-Object -Property completion -Sum).Sum; compactOutput=($compact.rows|Measure-Object -Property completion -Sum).Sum;
            failures=@($compact.rows | Where-Object { !$_.ok } | ForEach-Object { @{id=$_.id;error=$_.error} }) }
        [ordered]@{ pilot=$pilot; complete=$pilot.Count -eq 8 } | ConvertTo-Json -Depth 8 |
            Set-Content -LiteralPath (Join-Path $output 'pilot-status.json') -Encoding utf8
        [Console]::WriteLine("$cohort : $($pilot[$cohort].compactExact)/$count exact")
    }
    if ($PilotOnly) { return }
    if (@($pilot.Values | Where-Object { $_.compactExact -ne $_.tested -or $_.bothExactMetered -ne $_.tested }).Count) {
        throw 'At least one pilot case regressed or lacks metering. Full comparison not admitted.'
    }
    $results = Join-Path $output 'measured-v13'
    & $shell -NoProfile -File (Join-Path $PSScriptRoot 'launch-domain-suite.ps1') -CorpusRoot $corpus -OutputRoot $results -CatalogStyle compact
    if ($LASTEXITCODE -eq 75) { exit 75 }
    if ($LASTEXITCODE -ne 0) { throw 'Incomplete v13 live measurement.' }
    $release = Join-Path $output 'verified-report'
    & node (Join-Path $PSScriptRoot 'export-domain-release.mjs') --corpus $corpus --results $results --output $release
    if ($LASTEXITCODE -ne 0) { throw 'V13 evidence validation failed.' }
    & node (Join-Path $PSScriptRoot 'compare-catalog-releases.mjs') --before $baseline --after (Join-Path $release 'data') --probe (Join-Path $output 'catalog-prompt-meter.json') --report (Join-Path $release 'code-workflow-v13-catalog-ablation.md')
    if ($LASTEXITCODE -ne 0) { throw 'The v12/v13 catalog ablation could not be verified.' }
} finally {
    $guard.Dispose()
    Remove-Item -LiteralPath $guardPath
}
