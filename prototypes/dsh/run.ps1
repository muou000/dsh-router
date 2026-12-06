$ErrorActionPreference = 'Stop'
if (-not $env:DSH_NODE_EXECUTABLE) { throw 'Run from a DSH Desktop shell with DSH_NODE_EXECUTABLE and DSH_INSTALL_DIR.' }
$info = [Diagnostics.ProcessStartInfo]::new($env:DSH_NODE_EXECUTABLE)
$info.UseShellExecute = $false
$info.Environment['ELECTRON_RUN_AS_NODE'] = '1'
$info.ArgumentList.Add((Join-Path $PSScriptRoot 'run.cjs'))
$info.RedirectStandardOutput = $true
$info.RedirectStandardError = $true
$probe = [Diagnostics.Process]::Start($info)
$stderr = $probe.StandardError.ReadToEndAsync()
$stdout = $probe.StandardOutput.ReadToEnd()
$probe.WaitForExit()
[Console]::Write($stdout)
[Console]::Error.Write($stderr.Result)
exit $probe.ExitCode
