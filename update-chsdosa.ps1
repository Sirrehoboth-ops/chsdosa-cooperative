param(
    [Parameter(Mandatory=$true, Position=0)]
    [string]$Message
)

Set-Location $PSScriptRoot

$branch = git branch --show-current
if ($branch -ne "main") {
    Write-Host "ERROR: Switch to main before updating." -ForegroundColor Red
    exit 1
}

git add -A
if ($LASTEXITCODE -ne 0) { exit 1 }

git diff --cached --quiet
if ($LASTEXITCODE -eq 0) {
    Write-Host "No changes to upload." -ForegroundColor Yellow
    exit 0
}

git commit -m $Message
if ($LASTEXITCODE -ne 0) { exit 1 }

git push origin main
if ($LASTEXITCODE -ne 0) {
    Write-Host "Push failed. Your commit is still saved locally." -ForegroundColor Red
    exit 1
}

Write-Host "CHSDOSA update successfully pushed to GitHub main!" -ForegroundColor Green
