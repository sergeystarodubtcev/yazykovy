param([Parameter(Mandatory=$true)][string]$Folder, [switch]$Remove)
$ErrorActionPreference='Stop'
$taskName='Yazykovy-ATDB'
if($Remove){
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  return
}
$source=(Resolve-Path -LiteralPath $Folder).Path
$base=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$exe=(Get-Command node.exe).Source
$sync=Join-Path $base 'scripts\sync.mjs'
$user=[System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$action=New-ScheduledTaskAction -Execute $exe -Argument ('"'+$sync+'" "'+$source+'"') -WorkingDirectory $base
$clock=New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 3)
$login=New-ScheduledTaskTrigger -AtLogOn -User $user
$account=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 2) -MultipleInstances IgnoreNew -StartWhenAvailable
$prior=Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if($prior -and $prior.Actions.Arguments -ne $action.Arguments){throw 'Task name in use'}
Register-ScheduledTask -TaskName $taskName -Description 'Import updated genealogy from the family ATDB into the GitHub Pages archive' -Action $action -Trigger @($clock,$login) -Settings $settings -Principal $account -Force
