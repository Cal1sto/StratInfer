param(
    [Parameter(Mandatory=$true)][string]$CorpusRoot,
    [Parameter(Mandatory=$true)][string]$ResultsRoot,
    [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{40}$')][string]$ReviewedCommit,
    [switch]$WaitForCompletion,
    [switch]$Publish
)

$ErrorActionPreference = 'Stop'
$env:GIT_TERMINAL_PROMPT = '0'
$env:GCM_INTERACTIVE = 'Never'
$env:PYTHONDONTWRITEBYTECODE = '1'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$OutputEncoding = [Console]::OutputEncoding
$corpus = (Resolve-Path -LiteralPath $CorpusRoot).Path
$results = (Resolve-Path -LiteralPath $ResultsRoot).Path
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
$summary = Join-Path $results 'domain-comparison.json'
$suiteLock = Join-Path $results 'suite.lock'
$releaseLock = Join-Path $results 'github-release-v12.lock'
$ref = 'refs/heads/codex/deepinfer-sm120'
$paths = @('reports/code-workflow-v12.md', 'reports/data/code-workflow-v12-summary.json', 'reports/data/code-workflow-v12-cases.jsonl.gz')
$lock = [IO.File]::Open($releaseLock, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)

function Assert-ReviewedBase {
    $branch = & git symbolic-ref -q HEAD
    if ($LASTEXITCODE -eq 0 -or $branch) { throw 'Use an isolated detached publication worktree.' }
    $head = & git rev-parse HEAD
    if ($LASTEXITCODE -ne 0 -or $head -ne $ReviewedCommit) { throw 'The reviewed commit was changed.' }
    $changed = @(& git status --porcelain=v1 --untracked-files=normal)
    if ($LASTEXITCODE -ne 0 -or $changed.Count) { throw 'Use a clean detached publication worktree.' }
    $remote = & git remote get-url --push origin
    if ($LASTEXITCODE -ne 0 -or $remote -notin @('https://github.com/Cal1sto/StratInfer.git', 'https://github.com/Cal1sto/StratInfer')) {
        throw 'Unexpected publication destination.'
    }
    $remoteHead = & git ls-remote --exit-code origin $ref
    if ($LASTEXITCODE -ne 0 -or ($remoteHead -split '\s+')[0] -ne $ReviewedCommit) { throw 'The review branch advanced; no automatic push.' }
}

try {
    $identity = [Text.Encoding]::UTF8.GetBytes([string]$PID)
    $lock.Write($identity, 0, $identity.Length)
    $lock.Flush()
    Push-Location -LiteralPath $repo
    try {
        if ($Publish) { Assert-ReviewedBase }
        $deadline = [DateTime]::UtcNow.AddHours(36)
        [Console]::WriteLine('Waiting for seven complete v12 cohorts, measured without mixing protocol versions.')
        while (-not ((Test-Path -LiteralPath $summary) -and -not (Test-Path -LiteralPath $suiteLock))) {
            if (-not $WaitForCompletion -or [DateTime]::UtcNow -gt $deadline) { throw 'No completed v12 suite.' }
            if (-not (Test-Path -LiteralPath $suiteLock)) { throw 'The measurement runner stopped without a completed summary.' }
            $runner = Get-Content -LiteralPath $suiteLock -Raw
            if ($runner -match '^\d+$' -and -not (Get-Process -Id ([int]$runner) -ErrorAction SilentlyContinue)) {
                if (-not (Test-Path -LiteralPath $summary)) { throw 'The measurement runner exited without a completed summary.' }
            }
            Start-Sleep -Seconds 30
        }
        $measured = Get-Content -LiteralPath $summary -Raw | ConvertFrom-Json
        if (-not $measured.complete -or $measured.liveOutcomes -ne 21000 -or $measured.conditions.version -ne 'artifact-paired-v12') {
            throw 'The verified 21,000-outcome v12 suite is required.'
        }
        $fingerprint = & node --input-type=module -e 'import {suiteFingerprint} from "./services/code-workflow/real-benchmark/qualification.mjs"; console.log(await suiteFingerprint());'
        if ($LASTEXITCODE -ne 0 -or $fingerprint -ne $measured.conditions.suiteFingerprint) { throw 'The checked-in code does not match the measured code.' }
        $testOutput = @(& node --test --test-reporter=tap 'services/code-workflow/test/*.test.mjs')
        $testExit = $LASTEXITCODE
        $testOutput | ForEach-Object { [Console]::WriteLine($_) }
        if ($testExit -ne 0 -or $testOutput -notcontains '# skipped 0') { throw 'Code Workflow tests failed or skipped; release withheld.' }
        $destination = Join-Path $results 'github-release-v12'
        & node (Join-Path $PSScriptRoot 'export-domain-release.mjs') --corpus $corpus --results $results --output $destination
        if ($LASTEXITCODE -ne 0) { throw 'Public report and redacted receipts did not validate.' }
        if (-not $Publish) { return }
        Assert-ReviewedBase
        foreach ($path in $paths) {
            $target = Join-Path $repo $path
            if (Test-Path -LiteralPath $target) { throw "Publication target already exists: $path" }
            [IO.File]::Copy((Join-Path $destination $path.Substring('reports/'.Length)), $target, $false)
        }
        & git add -- @paths
        if ($LASTEXITCODE -ne 0) { throw 'Could not stage report files.' }
        $staged = @(& git diff --cached --name-only)
        if ($LASTEXITCODE -ne 0 -or $staged.Count -ne $paths.Count -or @($staged | Where-Object { $_ -notin $paths }).Count) {
            throw 'Unexpected staged files.'
        }
        & git diff --cached --check
        if ($LASTEXITCODE -ne 0) { throw 'Release diff did not pass verification.' }
        & git commit -m 'Publish the verified Code Workflow v12 seven-role benchmark'
        if ($LASTEXITCODE -ne 0) { throw 'Could not commit the benchmark release.' }
        $commit = & git rev-parse HEAD
        & git push origin ('HEAD:' + $ref)
        if ($LASTEXITCODE -ne 0) { throw 'Push failed; the validated release commit is retained locally.' }
        $pushed = & git ls-remote --exit-code origin $ref
        if ($LASTEXITCODE -ne 0 -or ($pushed -split '\s+')[0] -ne $commit) { throw 'Remote verification failed.' }
        $url = 'https://github.com/Cal1sto/StratInfer/blob/' + $commit + '/reports/code-workflow-v12.md'
        @{ commit = $commit; report = $url; branch = $ref } | ConvertTo-Json |
            Set-Content -LiteralPath (Join-Path $results 'github-published-v12.json') -Encoding utf8
        [Console]::WriteLine($url)
    } finally { Pop-Location }
} finally {
    $lock.Dispose()
    Remove-Item -LiteralPath $releaseLock
}
