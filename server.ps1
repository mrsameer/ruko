# Ruko local server: serves public/ and proxies four Sarvam calls so the key stays off the page.
# Keep this file ASCII only (Windows PowerShell 5.1).
param([int]$port = 5178)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$root = Join-Path $PSScriptRoot 'public'
$utf8 = New-Object Text.UTF8Encoding($false)
$http = New-Object Net.Http.HttpClient
$http.Timeout = [TimeSpan]::FromSeconds(60)
$types = @{ '.html' = 'text/html; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.svg' = 'image/svg+xml' }

# Read on every request, so a key pasted into .env works without a restart.
function Get-Setting([string]$Name, [string]$Default = '') {
  $file = Join-Path $PSScriptRoot '.env'
  if (Test-Path $file) {
    foreach ($line in [IO.File]::ReadAllLines($file)) {
      if ($line -match "^\s*$Name\s*=\s*(.+?)\s*$") { return $Matches[1].Trim('"', "'") }
    }
  }
  $value = [Environment]::GetEnvironmentVariable($Name)
  if ($value) { return $value }
  return $Default
}

function Send-Bytes($Response, [int]$Status, [string]$Type, [byte[]]$Bytes) {
  $Response.StatusCode = $Status
  $Response.ContentType = $Type
  $Response.Headers['Cache-Control'] = 'no-store'
  $Response.ContentLength64 = $Bytes.Length
  if ($script:request.HttpMethod -ne 'HEAD') { $Response.OutputStream.Write($Bytes, 0, $Bytes.Length) }
}

function Send-Json($Response, [int]$Status, $Object) {
  Send-Bytes $Response $Status 'application/json; charset=utf-8' $utf8.GetBytes((ConvertTo-Json $Object -Depth 10 -Compress))
}

function Read-Body($Request) {
  $memory = New-Object IO.MemoryStream
  $Request.InputStream.CopyTo($memory)
  return , $memory.ToArray()
}

function Invoke-Sarvam($Response, [string]$Path, $Content) {
  $message = New-Object Net.Http.HttpRequestMessage([Net.Http.HttpMethod]::Post, "https://api.sarvam.ai$Path")
  $message.Headers.Add('api-subscription-key', (Get-Setting 'SARVAM_API_KEY'))
  $message.Content = $Content
  $watch = [Diagnostics.Stopwatch]::StartNew()
  $reply = $http.SendAsync($message).GetAwaiter().GetResult()
  $bytes = $reply.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
  Write-Host "$Path $([int]$reply.StatusCode) $($watch.ElapsedMilliseconds)ms"
  if (-not $reply.IsSuccessStatusCode) { Write-Host "error: $($utf8.GetString($bytes))" }
  Send-Bytes $Response ([int]$reply.StatusCode) 'application/json; charset=utf-8' $bytes
}

$listener = New-Object Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")
$listener.Start()
Write-Host "Ruko is running at http://localhost:$port"

while ($listener.IsListening) {
  $context = $listener.GetContext()
  $request = $context.Request
  $response = $context.Response
  try {
    $path = $request.Url.AbsolutePath
    if ($path -like '/api/*') {
      # Only this page may spend the key: refuse calls made by other websites.
      $origin = $request.Headers['Origin']
      if ($origin -and $origin -ne "http://localhost:$port") { Send-Json $response 403 @{ error = @{ message = 'Origin not allowed' } }; continue }
      if ($path -eq '/api/health') { Send-Json $response 200 @{ key = [bool](Get-Setting 'SARVAM_API_KEY') }; continue }
      if ($request.HttpMethod -ne 'POST' -or -not $origin) { Send-Json $response 405 @{ error = @{ message = 'POST from the Ruko page only' } }; continue }
      if (-not (Get-Setting 'SARVAM_API_KEY')) { Send-Json $response 503 @{ error = @{ message = 'Add SARVAM_API_KEY to the .env file' } }; continue }

      $body = Read-Body $request
      if ($path -match '^/api/results/([a-z]{2}-IN)$') { # local only: keeps the test results
        [IO.File]::WriteAllBytes((Join-Path $PSScriptRoot "tests\results\$($Matches[1]).json"), $body)
        Send-Json $response 200 @{ saved = $true }
        continue
      }
      if ($path -eq '/api/stt') {
        $type = ($request.ContentType -split ';')[0]
        $form = New-Object Net.Http.MultipartFormDataContent
        $file = New-Object Net.Http.ByteArrayContent(, $body)
        $file.Headers.ContentType = New-Object Net.Http.Headers.MediaTypeHeaderValue($type)
        $form.Add($file, 'file', ('call.' + ($type -split '/')[1]))
        $form.Add((New-Object Net.Http.StringContent('saaras:v4')), 'model')
        $form.Add((New-Object Net.Http.StringContent('codemix')), 'mode')
        $form.Add((New-Object Net.Http.StringContent('unknown')), 'language_code')
        Invoke-Sarvam $response '/speech-to-text' $form
      }
      elseif ($path -eq '/api/chat') {
        Invoke-Sarvam $response '/v2/chat/completions' (New-Object Net.Http.StringContent($utf8.GetString($body), $utf8, 'application/json'))
      }
      elseif ($path -eq '/api/check') {
        Invoke-Sarvam $response '/v2/systemone' (New-Object Net.Http.StringContent($utf8.GetString($body), $utf8, 'application/json'))
      }
      elseif ($path -eq '/api/tts') {
        $json = ConvertFrom-Json $utf8.GetString($body)
        $json | Add-Member -NotePropertyName model -NotePropertyValue (Get-Setting 'TTS_MODEL' 'bulbul:v4-flash') -Force
        Invoke-Sarvam $response '/text-to-speech' (New-Object Net.Http.StringContent((ConvertTo-Json $json -Compress), $utf8, 'application/json'))
      }
      else { Send-Json $response 404 @{ error = @{ message = 'Not found' } } }
      continue
    }

    if ($path -eq '/') { $path = '/index.html' }
    $folder = $root
    if ($path -like '/tests/*') { $folder = Join-Path $PSScriptRoot 'tests'; $path = $path.Substring(6) } # local only: not hosted
    $file = [IO.Path]::GetFullPath((Join-Path $folder $path.TrimStart('/')))
    if ($file.StartsWith($folder + '\') -and (Test-Path $file -PathType Leaf)) {
      $type = $types[[IO.Path]::GetExtension($file)]
      if (-not $type) { $type = 'application/octet-stream' }
      Send-Bytes $response 200 $type ([IO.File]::ReadAllBytes($file))
    }
    else { Send-Json $response 404 @{ error = @{ message = 'Not found' } } }
  }
  catch {
    Write-Host "error: $_"
    try { Send-Json $response 502 @{ error = @{ message = 'Could not reach Sarvam. Check the connection and try again.' } } } catch { }
  }
  finally { try { $response.Close() } catch { } }
}
