param(
  [string]$StoreUrl = "https://moaselect-consignment-os.pages.dev",
  [string]$AdminUrl = "https://moaselect-consignment-os.pages.dev/admin"
)

$ego = "C:\Program Files\Citro Labs\ego lite\Application\ego.exe"
Write-Host "[MOASELECT] Opening in ego (lite)..."

if (Test-Path $ego) {
  Start-Process -FilePath $ego -ArgumentList @($StoreUrl, $AdminUrl)
  Start-Sleep -Milliseconds 1200
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class EgoForeground {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
}
"@
  Get-Process ego -ErrorAction SilentlyContinue |
    Where-Object { $_.MainWindowHandle -ne 0 } |
    ForEach-Object {
      [EgoForeground]::ShowWindow($_.MainWindowHandle, 9) | Out-Null
      [EgoForeground]::SetForegroundWindow($_.MainWindowHandle) | Out-Null
    }
} else {
  Start-Process $StoreUrl
  Start-Process $AdminUrl
}

Write-Host "Store: $StoreUrl"
Write-Host "Admin: $AdminUrl"
