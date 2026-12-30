# Runs the backend test files side by side, then the frontend checks. Uses temporary databases only.
$root = Split-Path $PSScriptRoot -Parent
$failed = $false
$jobs = Get-ChildItem "$root\backend\tests\test_*.py" | ForEach-Object {
    Start-Job -Name $_.BaseName -ArgumentList "$root\backend", $_.FullName -ScriptBlock {
        param($folder, $file)
        Set-Location $folder
        $output = .venv\Scripts\python -m pytest -vv $file | Out-String
        [pscustomobject]@{ Code = $LASTEXITCODE; Passed = ([regex]::Matches($output, ' PASSED')).Count; Output = $output }
    }
}
foreach ($job in $jobs) {
    $result = $job | Wait-Job | Receive-Job
    if ($result.Code -eq 0 -and $result.Passed -gt 0) { Write-Host "ok      $($job.Name): $($result.Passed) passed" }
    else { $failed = $true; Write-Host "FAILED  $($job.Name)"; Write-Host $result.Output }
}
$jobs | Remove-Job
Push-Location "$root\frontend"
npm run typecheck; if ($LASTEXITCODE -ne 0) { $failed = $true }
npm test; if ($LASTEXITCODE -ne 0) { $failed = $true }
Pop-Location
if ($failed) { Write-Host 'Some checks failed.'; exit 1 }
Write-Host 'All checks passed.'
