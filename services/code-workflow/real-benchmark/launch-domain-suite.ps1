param(
    [Parameter(Mandatory=$true)][string]$CorpusRoot,
    [Parameter(Mandatory=$true)][string]$OutputRoot,
    [int]$Lanes = 8,
    [int]$Limit = 1000,
    [int]$IdleSeconds = 15,
    [string]$Endpoint = 'http://127.0.0.1:11441',
    [string]$Model = 'qwen3.8-flash-next-iq3_s',
    [ValidateSet('full','compact')][string]$CatalogStyle = 'full',
    [ValidateSet('agent','research','analysis','calculation','coding','os','security')][string[]]$Domains = @('agent','research','analysis','calculation','os','security','coding'),
    [switch]$PreflightOnly
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [Console]::OutputEncoding
if ($Limit -lt 1 -or $Limit -gt 1000) { throw 'Limit must be between 1 and 1000' }
$corpus = (Resolve-Path -LiteralPath $CorpusRoot).Path
New-Item -ItemType Directory -Path $OutputRoot -Force | Out-Null
$results = (Resolve-Path -LiteralPath $OutputRoot).Path
$node = (Get-Command node).Source
$runner = Join-Path $PSScriptRoot 'launch-isolated.ps1'
$lockPath = Join-Path $results 'suite.lock'
$lock = [IO.File]::Open($lockPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
try {
    $identity = [Text.Encoding]::UTF8.GetBytes([string]$PID)
    $lock.Write($identity,0,$identity.Length)
    $lock.Flush()
    foreach ($domain in $Domains) {
        $inputRoot = Join-Path $corpus $domain
        $output = Join-Path $results $domain
        New-Item -ItemType Directory -Path $output -Force | Out-Null
        $oracle = Join-Path $output 'preflight.json'
        if (-not (Test-Path -LiteralPath $oracle)) {
            & $node (Join-Path $PSScriptRoot 'preflight.mjs') --workspace (Join-Path $inputRoot 'workspace') --manifest (Join-Path $inputRoot 'manifest.jsonl') --limit $Limit --output $oracle
            if ($LASTEXITCODE -ne 0) { throw ('Reference qualification failed: ' + $domain) }
        }
        $admission = Get-Content -LiteralPath $oracle -Raw | ConvertFrom-Json
        if ($admission.domain -ne $domain -or $admission.cases -ne $Limit -or $admission.faults.Count -gt 0 -or
            $admission.exact.workflow -ne $Limit -or $admission.exact.mcp -ne $Limit -or $admission.exact.sequential -ne $Limit) {
            throw ('Invalid domain qualification: ' + $domain)
        }
    }
    if ($PreflightOnly) { return }
    foreach ($domain in $Domains) {
        if (Test-Path -LiteralPath (Join-Path $results 'pause.requested')) { exit 75 }
        $inputRoot = Join-Path $corpus $domain
        $output = Join-Path $results $domain
        [Console]::WriteLine('START ' + $domain + ' ' + [DateTime]::UtcNow.ToString('o'))
        & (Join-Path $PSHOME 'pwsh.exe') -NoProfile -File $runner -CorpusRoot $inputRoot -OutputRoot $output -Lanes $Lanes -Limit $Limit -IdleSeconds $IdleSeconds -Endpoint $Endpoint -Model $Model -CatalogStyle $CatalogStyle
        if ($LASTEXITCODE -eq 75) { exit 75 }
        if ($LASTEXITCODE -ne 0) { throw ('Isolated benchmark failed: ' + $domain) }
        [Console]::WriteLine('END ' + $domain + ' ' + [DateTime]::UtcNow.ToString('o'))
    }
    if ($Limit -eq 1000 -and $Domains.Count -eq 7) {
        & $node (Join-Path $PSScriptRoot 'summarize-domains.mjs') --directory $results --write
        if ($LASTEXITCODE -ne 0) { throw 'Domain results are incomplete or incomparable' }
    }
} finally {
    $lock.Dispose()
    Remove-Item -LiteralPath $lockPath
}
