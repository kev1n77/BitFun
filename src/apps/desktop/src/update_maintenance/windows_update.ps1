$ErrorActionPreference = 'Stop'
$stage = $env:OBF_UPDATE_STAGE
$target = $env:OBF_UPDATE_TARGET
$backup = Join-Path $stage 'previous'
$staged = Join-Path $stage 'OpenBitFun'
$receipt = $env:OBF_UPDATE_RECEIPT
$restartArguments = $env:OBF_UPDATE_ARGUMENTS
$result = @{version = $env:OBF_UPDATE_VERSION; success = $false; error = $null}
$parent = Get-Process -Id ([int]$env:OBF_UPDATE_PARENT)
# Acquire the process handle before asking the application to exit.
$null = $parent.Handle
[System.IO.File]::WriteAllText((Join-Path $stage 'ready'), 'ready')
$lock = $null
try {
    if (-not $parent.WaitForExit(60000)) {
        throw 'The application did not exit. The update can be retried.'
    }
    $lockPath = Join-Path ([System.IO.Path]::GetDirectoryName($target)) (
        '.' + [System.IO.Path]::GetFileName($target) + '.update.lock')
    $lock = [System.IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None')
    $installed = Get-Content -LiteralPath (Join-Path $target 'openbitfun-package.json') -Raw | ConvertFrom-Json
    if ($installed.version -ne $env:OBF_UPDATE_CURRENT) {
        throw 'The installed version changed before the update could be applied.'
    }
    [System.IO.Directory]::Move($target, $backup)
    try {
        [System.IO.Directory]::Move($staged, $target)
        $launch = @{
            FilePath = (Join-Path $target 'openbitfun-desktop.exe')
            WorkingDirectory = $target
        }
        if ($restartArguments) { $launch.ArgumentList = $restartArguments }
        $app = Start-Process @launch -PassThru
        if ($app.WaitForExit(2000) -and $app.ExitCode -ne 0) {
            throw "The updated application exited with code $($app.ExitCode)."
        }
        $result.success = $true
    } catch {
        if ([System.IO.Directory]::Exists($target)) {
            [System.IO.Directory]::Move($target, $staged)
        }
        [System.IO.Directory]::Move($backup, $target)
        throw
    }
} catch {
    $result.error = $_.Exception.Message
    if ([System.IO.Directory]::Exists($backup)) {
        $result.error += "; recovery copy retained at $backup"
    }
} finally {
    if ($lock) { $lock.Dispose() }
    $receiptTemp = $receipt + '.' + $PID + '.tmp'
    try {
        [System.IO.File]::WriteAllText($receiptTemp, ($result | ConvertTo-Json -Compress),
            (New-Object System.Text.UTF8Encoding($false)))
        if ([System.IO.File]::Exists($receipt)) {
            [System.IO.File]::Replace($receiptTemp, $receipt, $null)
        } else {
            [System.IO.File]::Move($receiptTemp, $receipt)
        }
    } catch {
        # A missing receipt must not prevent a recovered app from relaunching.
    } finally {
        if ($result.success -or -not [System.IO.Directory]::Exists($backup)) {
            Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}
if (-not $result.success -and $parent.HasExited -and -not [System.IO.Directory]::Exists($backup)) {
    $runner = Join-Path $target 'openbitfun-desktop.exe'
    if ([System.IO.File]::Exists($runner)) {
        $launch = @{FilePath = $runner; WorkingDirectory = $target}
        if ($restartArguments) { $launch.ArgumentList = $restartArguments }
        Start-Process @launch
    }
}
