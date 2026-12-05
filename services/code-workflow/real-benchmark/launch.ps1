param(
    [Parameter(Mandatory=$true)][string]$RunRoot,
    [int]$Lanes = 8,
    [string]$Endpoint = 'http://127.0.0.1:11441',
    [string]$Model = 'qwen3.8-flash-next-iq3_s'
)
$ErrorActionPreference = 'Stop'
$env:PYTHONDONTWRITEBYTECODE = '1'
$folder = (Resolve-Path -LiteralPath $RunRoot).Path
$receipts = Join-Path $folder 'paired.jsonl'
$workspace = Join-Path $folder 'workspace'
$manifest = Join-Path $folder 'manifest.jsonl'
$stopFile = Join-Path $folder 'pause.requested'
$python = (Get-Command python -ErrorAction Stop).Source
$node = (Get-Command node -ErrorAction Stop).Source
$oracle = Join-Path $folder 'preflight.json'
if (-not (Test-Path -LiteralPath $oracle)) {
    & $node (Join-Path $PSScriptRoot 'preflight.mjs') --workspace $workspace --manifest $manifest --output $oracle --python $python
    if ($LASTEXITCODE -ne 0) { throw 'No valid oracle: benchmark not started' }
}
& $node (Join-Path $PSScriptRoot 'run.mjs') --workspace $workspace --manifest $manifest --preflight $oracle --output $receipts --lanes $Lanes --python $python --endpoint $Endpoint --model $Model --stop-file $stopFile
if ($LASTEXITCODE -eq 75) { exit 75 }
if ($LASTEXITCODE -ne 0) { throw 'Paired benchmark did not finish; inspect stderr. No report was generated.' }
$summary = Join-Path $PSScriptRoot 'summary.mjs'
$metrics = & $node $summary --receipts $receipts
if ($LASTEXITCODE -ne 0) { throw 'Refusing publication: incomplete or invalid outcomes' }
$report = & $node $summary --receipts $receipts --markdown
if ($LASTEXITCODE -ne 0) { throw 'Report generation failed' }
$metrics | Set-Content -LiteralPath (Join-Path $folder 'comparison.json') -Encoding utf8
$report | Set-Content -LiteralPath (Join-Path $folder 'comparison.md') -Encoding utf8
Write-Output "Reports saved to $folder"
