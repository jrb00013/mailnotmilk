<#
.SYNOPSIS
  Type text into ONE named Windows Terminal tab, from the Windows side.

.DESCRIPTION
  Finds Windows Terminal tabs whose title contains -TabName, requires exactly one
  match, selects it, confirms it is selected AND that its window is the foreground
  window, and only then sends the keystrokes. Any failed check exits without typing.

  Exit codes: 0 ok / dry-run, 2 no match, 3 more than one match, 4 tab not
  selected, 5 window not in the foreground, 6 bad arguments.

.PARAMETER TabName    Substring of the tab title (case-insensitive). Required.
.PARAMETER Text       Text to type. Required unless -ListOnly.
.PARAMETER NoEnter    Do not press Enter after the text.
.PARAMETER DryRun     Report the match and what would be typed; select nothing, type nothing.
.PARAMETER ListOnly   Print every Windows Terminal tab title and exit.
.PARAMETER WindowClass  UI Automation class of the terminal window. Default is Windows Terminal.
#>
param(
  [string]$TabName,
  [string]$Text,
  [switch]$NoEnter,
  [switch]$DryRun,
  [switch]$ListOnly,
  [string]$WindowClass = 'CASCADIA_HOSTING_WINDOW_CLASS'
)

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System; using System.Runtime.InteropServices;
public class WtFg {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
}
"@

$AE = [System.Windows.Automation.AutomationElement]
$root = $AE::RootElement
$winCond = New-Object System.Windows.Automation.PropertyCondition($AE::ClassNameProperty, $WindowClass)
$tabCond = New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty, [System.Windows.Automation.ControlType]::TabItem)
$windows = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $winCond)

$all = @()
foreach ($w in $windows) {
  foreach ($t in $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, $tabCond)) {
    $all += [pscustomobject]@{ Window = $w; Tab = $t; Title = $t.Current.Name }
  }
}

if ($ListOnly) { $all | ForEach-Object { $_.Title }; exit 0 }
if (-not $TabName -or ([string]::IsNullOrEmpty($Text))) { Write-Error 'Need -TabName and -Text (or -ListOnly).'; exit 6 }

$hits = @($all | Where-Object { $_.Title.IndexOf($TabName, [StringComparison]::OrdinalIgnoreCase) -ge 0 })
if ($hits.Count -eq 0) { Write-Output "NO MATCH for tab '$TabName'. Tabs seen: $($all.Count)"; exit 2 }
if ($hits.Count -gt 1) { Write-Output "AMBIGUOUS: $($hits.Count) tabs match. Be more specific:"; $hits | ForEach-Object { "  $($_.Title)" }; exit 3 }

$hit = $hits[0]
Write-Output "match: $($hit.Title)"
if ($DryRun) { Write-Output "dry run: would type $($Text.Length) characters$(if (-not $NoEnter) { ' + Enter' })"; exit 0 }

# 1) select the tab and confirm
$sel = $hit.Tab.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
$sel.Select(); Start-Sleep -Milliseconds 700
if (-not $sel.Current.IsSelected) { Write-Output 'ABORT: tab is not selected; nothing typed.'; exit 4 }

# 2) put the window in front and confirm it really is the foreground window
$hwnd = [IntPtr]$hit.Window.Current.NativeWindowHandle
[WtFg]::ShowWindow($hwnd, 9) | Out-Null   # SW_RESTORE
[WtFg]::SetForegroundWindow($hwnd) | Out-Null
Start-Sleep -Milliseconds 700
if ([WtFg]::GetForegroundWindow() -ne $hwnd) { Write-Output 'ABORT: window is not in the foreground (screen locked or focus stolen); nothing typed.'; exit 5 }

# 3) type. SendKeys treats + ^ % ~ ( ) { } [ ] as special, so escape them.
$esc = [regex]::Replace($Text, '[\+\^%~\(\)\{\}\[\]]', { param($m) '{' + $m.Value + '}' })
[System.Windows.Forms.SendKeys]::SendWait($esc)
if (-not $NoEnter) { Start-Sleep -Milliseconds 400; [System.Windows.Forms.SendKeys]::SendWait('{ENTER}') }
Write-Output "sent $($Text.Length) characters$(if (-not $NoEnter) { ' + Enter' })"
exit 0
