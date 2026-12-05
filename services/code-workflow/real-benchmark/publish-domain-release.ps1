param(
    [Parameter(Mandatory=$true)][string]$CorpusRoot,
    [Parameter(Mandatory=$true)][string]$ResultsRoot,
    [switch]$WaitForCompletion,
    [switch]$Publish
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [Console]::OutputEncoding
$env:GIT_TERMINAL_PROMPT = '0'
$env:GCM_INTERACTIVE = 'Never'
$root = (Resolve-Path -LiteralPath $CorpusRoot).Path
$results = (Resolve-Path -LiteralPath $ResultsRoot).Path
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
$node = (Get-Command node).Source
$exporter = Join-Path $PSScriptRoot 'export-domain-release.mjs'
$final = Join-Path $results 'domain-comparison.json'
$docs = @('docs/code-workflow.md','docs/code-workflow-coverage.md','docs/code-workflow-domains.md','docs/code-workflow-test-protocol.md')
$reportPaths = @('reports/code-workflow-v6.md','reports/data/code-workflow-v6-summary.json','reports/data/code-workflow-v6-cases.jsonl.gz')
$branch = 'codex/deepinfer-sm120'
$ref = 'refs/heads/' + $branch
$guardPath = Join-Path $results 'github-release.lock'
$guard = [IO.File]::Open($guardPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)

function Require-CleanIndex {
    & git -C $repo diff --cached --quiet --
    if ($LASTEXITCODE -ne 0) { throw 'Unrelated or pre-existing staged changes: publication stopped without modifying the index.' }
}

function Require-UnchangedTarget($expected) {
    $current = & git -C $repo branch --show-current
    if ($LASTEXITCODE -ne 0 -or $current -ne $branch) { throw 'The benchmark branch is not checked out.' }
    $head = & git -C $repo rev-parse HEAD
    if ($LASTEXITCODE -ne 0 -or $head -ne $expected) { throw 'Local HEAD changed after the release was prepared.' }
    $remote = & git -C $repo remote get-url --push origin
    if ($LASTEXITCODE -ne 0 -or $remote -notin @('https://github.com/Cal1sto/StratInfer.git','https://github.com/Cal1sto/StratInfer')) { throw 'Unexpected GitHub destination.' }
    $line = & git -C $repo ls-remote --exit-code origin $ref
    if ($LASTEXITCODE -ne 0 -or ($line -split '\s+')[0] -ne $expected) { throw 'Remote branch changed; publication requires a reviewed rebase or merge.' }
}

try {
    $pidBytes = [Text.Encoding]::UTF8.GetBytes([string]$PID)
    $guard.Write($pidBytes,0,$pidBytes.Length)
    $guard.Flush()
    if ($Publish) {
        Require-CleanIndex
        $head = & git -C $repo rev-parse HEAD
        if ($LASTEXITCODE -ne 0 -or $head -notmatch '^[a-f0-9]{40}$') { throw 'Cannot establish the publication base.' }
        Require-UnchangedTarget $head
        $changed = @(& git -C $repo ls-files --modified --others --exclude-standard -- 'services/code-workflow' @docs)
        if ($LASTEXITCODE -ne 0 -or $changed.Count -eq 0) { throw 'No release files found.' }
        $scope = @($changed | Sort-Object -Unique)
        $sealed = [ordered]@{}
        foreach ($path in $scope) {
            if ($path -notin $docs -and $path -notmatch '^services/code-workflow/(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_-]+(?:\.test)?\.(?:mjs|py|ps1|md|json)$') {
                throw ('Unapproved publication path: ' + $path)
            }
            $target = Join-Path $repo $path
            $file = Get-Item -LiteralPath $target
            if ($file.PSIsContainer -or $file.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint) -or $file.Length -gt 1MB) {
                throw ('Unexpected file type or size: ' + $path)
            }
            $sealed[$path] = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash
        }
        foreach ($path in $reportPaths) {
            if (Test-Path -LiteralPath (Join-Path $repo $path)) { throw ('Existing report would be overwritten: ' + $path) }
        }
        [ordered]@{ head=$head; branch=$branch; files=$sealed; reports=$reportPaths } | ConvertTo-Json -Depth 4 |
            Set-Content -LiteralPath (Join-Path $results 'github-release-plan.json') -Encoding utf8
    }
    if (-not (Test-Path -LiteralPath $final) -and -not $WaitForCompletion) { throw 'The complete 21,000-outcome report does not exist.' }
    [Console]::WriteLine('Waiting for verified completion of all seven domains.')
    while (-not ((Test-Path -LiteralPath $final) -and -not (Test-Path -LiteralPath (Join-Path $results 'suite.lock')))) {
        if (-not $WaitForCompletion) { throw 'The suite is still running.' }
        Start-Sleep -Seconds 120
    }
    $export = Join-Path $results 'github-release'
    & $node $exporter --corpus $root --results $results --output $export
    if ($LASTEXITCODE -ne 0) { throw 'Publication validation failed; no Git changes made.' }
    if (-not $Publish) { return }
    Require-CleanIndex
    Require-UnchangedTarget $head
    foreach ($path in $scope) {
        if ((Get-FileHash -LiteralPath (Join-Path $repo $path) -Algorithm SHA256).Hash -ne $sealed[$path]) {
            throw ('A release source changed after review: ' + $path)
        }
    }
    Push-Location -LiteralPath $repo
    try {
        $recorded = (Get-Content -LiteralPath $final -Raw | ConvertFrom-Json).conditions.suiteFingerprint
        $local = & $node --input-type=module -e 'import { suiteFingerprint } from "./services/code-workflow/real-benchmark/qualification.mjs"; console.log(await suiteFingerprint());'
        if ($LASTEXITCODE -ne 0 -or $local -ne $recorded) { throw 'The code to be published no longer matches the measured suite.' }
        $testOutput = @(& $node --test --test-reporter=tap 'services/code-workflow/test/*.test.mjs')
        $testExit = $LASTEXITCODE
        $testOutput | ForEach-Object { [Console]::WriteLine($_) }
        if ($testExit -ne 0 -or $testOutput -notcontains '# skipped 0') { throw 'Code Workflow tests failed or were skipped; publication stopped.' }
        foreach ($path in $reportPaths) {
            $destination = Join-Path $repo $path
            if (Test-Path -LiteralPath $destination) { throw ('Existing report would be overwritten: ' + $path) }
            $source = Join-Path $export $path.Substring('reports/'.Length)
            [IO.File]::Copy($source,$destination,$false)
        }
        Require-CleanIndex
        Require-UnchangedTarget $head
        $approved = @($scope) + $reportPaths
        & git add -- @approved
        if ($LASTEXITCODE -ne 0) { throw 'Could not stage the approved release paths.' }
        $staged = @(& git diff --cached --name-only)
        if ($LASTEXITCODE -ne 0 -or @($staged | Where-Object { $_ -notin $approved }).Count -gt 0) {
            throw 'Unexpected staged paths; release not committed.'
        }
        & git diff --cached --check
        if ($LASTEXITCODE -ne 0) { throw 'Staged release diff did not pass verification.' }
        & git commit --only -m 'Publish Code Workflow v6 seven-domain benchmark and test protocol' -- @approved
        if ($LASTEXITCODE -ne 0) { throw 'Release commit failed.' }
        $commit = & git rev-parse HEAD
        if ($LASTEXITCODE -ne 0 -or $commit -notmatch '^[a-f0-9]{40}$') { throw 'Cannot identify the release commit.' }
        & git push origin ('HEAD:' + $ref)
        if ($LASTEXITCODE -ne 0) { throw 'Push failed; the local release commit is retained.' }
        $remote = & git ls-remote --exit-code origin $ref
        if ($LASTEXITCODE -ne 0 -or ($remote -split '\s+')[0] -ne $commit) { throw 'Remote verification did not match the release commit.' }
        $url = 'https://github.com/Cal1sto/StratInfer/blob/' + $commit + '/reports/code-workflow-v6.md'
        [ordered]@{ commit=$commit; branch=$branch; report=$url } | ConvertTo-Json |
            Set-Content -LiteralPath (Join-Path $results 'github-published.json') -Encoding utf8
        [Console]::WriteLine($url)
    } finally { Pop-Location }
} finally {
    $guard.Dispose()
    Remove-Item -LiteralPath $guardPath
}
