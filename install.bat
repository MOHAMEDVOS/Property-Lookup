@echo off
rem Each agent double-clicks this once. No admin rights needed.
setlocal

rem Extension ID, derived from "key" in manifest.json.
set "EXT_ID=cikhbfgohlcegpeechjddogembgpoaec"

set "NAME=com.propertylookup.connection"
set "DIR=%LOCALAPPDATA%\PropertyLookup"
set "SELF=%~f0"

set "ORIGINS="chrome-extension://%EXT_ID%/""

if not exist "%DIR%" mkdir "%DIR%"

rem host.exe has no window, so Chrome's checks flash no black window.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference = 'Stop'; $p = (Get-Content -Raw -LiteralPath $env:SELF) -split '(?m)^#(?:PS1|CS)-START\r?\n'; Set-Content -LiteralPath (Join-Path $env:DIR 'host.ps1') -Value $p[1] -Encoding ASCII; $exe = Join-Path $env:DIR 'host.exe'; if (Test-Path -LiteralPath $exe) { Remove-Item -LiteralPath $exe -Force }; Add-Type -TypeDefinition $p[2] -OutputAssembly $exe -OutputType WindowsApplication" || goto failed

if exist "%DIR%\host.bat" del "%DIR%\host.bat"

>"%DIR%\%NAME%.json" echo {"name": "%NAME%", "description": "Property Lookup connection helper", "path": "host.exe", "type": "stdio", "allowed_origins": [%ORIGINS%]}

reg add "HKCU\Software\Google\Chrome\NativeMessagingHosts\%NAME%" /ve /t REG_SZ /d "%DIR%\%NAME%.json" /f >nul || goto failed

powershell -NoProfile -ExecutionPolicy Bypass -File "%DIR%\host.ps1" -Show >nul || goto failed
echo Done. This window closes by itself.
timeout /t 3 >nul
exit /b 0

:failed
echo Install FAILED. Send a photo of this window to your admin.
pause
exit /b 1

#PS1-START
# Answers background.js's connection check.
param([switch]$Show)
$ProgressPreference = 'SilentlyContinue'   # stdout belongs to Chrome

function Get-Connection {
  try {
    # -Physical leaves out VPN and virtual adapters, so a VPN never counts as cable.
    $cards = @(Get-NetAdapter -Physical -ErrorAction Stop | Where-Object { $_.Status -eq 'Up' })
    # With cable and Wi-Fi both on, the lowest total metric is the one carrying the traffic.
    $route = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction Stop |
      Where-Object { @($cards | ForEach-Object { $_.ifIndex }) -contains $_.ifIndex } |
      Sort-Object { $_.RouteMetric + (Get-NetIPInterface -InterfaceIndex $_.ifIndex -AddressFamily IPv4).InterfaceMetric } |
      Select-Object -First 1
    $card = $cards | Where-Object { $_.ifIndex -eq $route.ifIndex }
    if ($card.InterfaceType -eq 71 -or $card.PhysicalMediaType -match '802\.11|Wireless LAN') { return 'Wi-Fi' }
    # Known gap: a phone tethered by USB, or a cable into a Wi-Fi extender, also reads as Cable.
    if ($card.InterfaceType -eq 6 -and $card.PhysicalMediaType -ne 'BlueTooth') { return 'Cable' }
  } catch {}
  return 'Unknown'
}

if ($Show) { "Detected: $(Get-Connection)"; exit 0 }

# Protocol: 4-byte length, then JSON, both ways.
$request = New-Object byte[] 64
$null = [Console]::OpenStandardInput().Read($request, 0, $request.Length)
$reply = [Text.Encoding]::UTF8.GetBytes((@{ connection = Get-Connection } | ConvertTo-Json -Compress))
$out = [Console]::OpenStandardOutput()
$out.Write([BitConverter]::GetBytes([int]$reply.Length), 0, 4)
$out.Write($reply, 0, $reply.Length)
$out.Flush()
#CS-START
using System;
using System.Diagnostics;
class Host {
  static void Main() {
    var info = new ProcessStartInfo("powershell.exe",
      "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File \"" + AppDomain.CurrentDomain.BaseDirectory + "host.ps1\"");
    info.UseShellExecute = false;
    info.CreateNoWindow = true;
    info.RedirectStandardInput = true;
    info.RedirectStandardOutput = true;
    using (var ps = Process.Start(info)) {
      ps.StandardInput.Close();
      ps.StandardOutput.BaseStream.CopyTo(Console.OpenStandardOutput());
      ps.WaitForExit();
    }
  }
}
