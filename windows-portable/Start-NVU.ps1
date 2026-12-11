$ErrorActionPreference = 'Stop'
$appRoot = Join-Path $PSScriptRoot 'app'
$indexFile = Join-Path $appRoot 'index.html'

if (-not (Test-Path -LiteralPath $indexFile -PathType Leaf)) {
  Write-Host 'Arquivos do NVU nao encontrados. Extraia o ZIP inteiro antes de abrir.' -ForegroundColor Red
  Read-Host 'Pressione ENTER para sair'
  exit 1
}

function Send-Response {
  param(
    [System.Net.Sockets.NetworkStream]$Stream,
    [string]$Status,
    [string]$ContentType,
    [byte[]]$Body,
    [string]$Method
  )
  $crlf = [string][char]13 + [string][char]10
  $headerText = "HTTP/1.1 $Status$crlf" +
    "Content-Type: $ContentType$crlf" +
    "Content-Length: $($Body.Length)$crlf" +
    "Cache-Control: no-store$crlf" +
    "X-Content-Type-Options: nosniff$crlf" +
    "Connection: close$crlf$crlf"
  $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($headerText)
  $Stream.Write($headerBytes, 0, $headerBytes.Length)
  if ($Method -ne 'HEAD' -and $Body.Length -gt 0) {
    $Stream.Write($Body, 0, $Body.Length)
  }
  $Stream.Flush()
}

$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
try {
  $listener.Start()
  $port = ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port
  $url = "http://127.0.0.1:$port/"
  Write-Host ''
  Write-Host 'NVU Windows portatil iniciado.' -ForegroundColor Green
  Write-Host "Endereco local: $url"
  Write-Host 'Mantenha esta janela aberta enquanto usa o NVU.'
  Write-Host 'Para encerrar, feche esta janela.'
  Start-Sleep -Milliseconds 400
  Start-Process $url

  $rootFull = [System.IO.Path]::GetFullPath($appRoot).TrimEnd([System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar
  while ($true) {
    $client = $null
    $reader = $null
    try {
      $client = $listener.AcceptTcpClient()
      $stream = $client.GetStream()
      $reader = [System.IO.StreamReader]::new($stream, [System.Text.Encoding]::ASCII, $false, 1024, $true)
      $requestLine = $reader.ReadLine()
      if ([string]::IsNullOrWhiteSpace($requestLine)) { continue }
      $parts = $requestLine -split ' '
      if ($parts.Count -lt 2) { continue }
      $method = $parts[0].ToUpperInvariant()
      if ($method -notin @('GET', 'HEAD')) {
        $body = [System.Text.Encoding]::UTF8.GetBytes('Method not allowed')
        Send-Response -Stream $stream -Status '405 Method Not Allowed' -ContentType 'text/plain; charset=utf-8' -Body $body -Method $method
        continue
      }

      $uri = [System.Uri]::new("http://127.0.0.1:$port$($parts[1])")
      $relative = [System.Uri]::UnescapeDataString($uri.AbsolutePath.TrimStart('/'))
      if ([string]::IsNullOrWhiteSpace($relative)) { $relative = 'index.html' }
      $relativePath = $relative -replace '/', [System.IO.Path]::DirectorySeparatorChar
      $candidate = [System.IO.Path]::GetFullPath((Join-Path $appRoot $relativePath))
      if (-not $candidate.StartsWith($rootFull, [System.StringComparison]::OrdinalIgnoreCase)) {
        $body = [System.Text.Encoding]::UTF8.GetBytes('Forbidden')
        Send-Response -Stream $stream -Status '403 Forbidden' -ContentType 'text/plain; charset=utf-8' -Body $body -Method $method
        continue
      }

      if (Test-Path -LiteralPath $candidate -PathType Container) {
        $candidate = Join-Path $candidate 'index.html'
      }
      if (-not (Test-Path -LiteralPath $candidate -PathType Leaf)) {
        if ([System.IO.Path]::HasExtension($relative)) {
          $body = [System.Text.Encoding]::UTF8.GetBytes('Not found')
          Send-Response -Stream $stream -Status '404 Not Found' -ContentType 'text/plain; charset=utf-8' -Body $body -Method $method
          continue
        }
        $candidate = $indexFile
      }

      $extension = [System.IO.Path]::GetExtension($candidate).ToLowerInvariant()
      $contentType = switch ($extension) {
        '.html' { 'text/html; charset=utf-8' }
        '.js' { 'text/javascript; charset=utf-8' }
        '.mjs' { 'text/javascript; charset=utf-8' }
        '.css' { 'text/css; charset=utf-8' }
        '.json' { 'application/json; charset=utf-8' }
        '.map' { 'application/json; charset=utf-8' }
        '.svg' { 'image/svg+xml' }
        '.png' { 'image/png' }
        '.jpg' { 'image/jpeg' }
        '.jpeg' { 'image/jpeg' }
        '.webp' { 'image/webp' }
        '.gif' { 'image/gif' }
        '.ico' { 'image/x-icon' }
        '.woff' { 'font/woff' }
        '.woff2' { 'font/woff2' }
        '.ttf' { 'font/ttf' }
        '.wasm' { 'application/wasm' }
        '.gz' { 'application/gzip' }
        '.mp3' { 'audio/mpeg' }
        '.pdf' { 'application/pdf' }
        '.xml' { 'application/xml' }
        '.txt' { 'text/plain; charset=utf-8' }
        default { 'application/octet-stream' }
      }
      $body = [System.IO.File]::ReadAllBytes($candidate)
      Send-Response -Stream $stream -Status '200 OK' -ContentType $contentType -Body $body -Method $method
    }
    catch {
      Write-Host ("Falha ao atender uma solicitacao: " + $_.Exception.Message) -ForegroundColor Yellow
      if ($null -ne $client -and $client.Connected) {
        try {
          $stream = $client.GetStream()
          $body = [System.Text.Encoding]::UTF8.GetBytes('Internal server error')
          Send-Response -Stream $stream -Status '500 Internal Server Error' -ContentType 'text/plain; charset=utf-8' -Body $body -Method 'GET'
        } catch {}
      }
    }
    finally {
      if ($null -ne $reader) { $reader.Dispose() }
      if ($null -ne $client) { $client.Close() }
    }
  }
}
finally {
  $listener.Stop()
}