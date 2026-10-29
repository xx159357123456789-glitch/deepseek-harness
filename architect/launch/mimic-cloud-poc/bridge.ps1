# Windows PowerShell 5.1. Dot-source exposes helpers without opening a listener.
param([ValidateRange(1, 900)][int]$LifetimeSeconds = 600)
Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'

function ConvertTo-PocResult($Value) {
    if ($null -eq $Value -or $Value -isnot [pscustomobject]) { throw 'invalid result' }
    if ($Value.status -cne 'observed' -or $Value.verdict -cnotin @('met', 'not_met')) { throw 'invalid status' }
    $count = $Value.finalCount
    if (($count -isnot [int] -and $count -isnot [long]) -or $count -lt 0 -or $count -gt 9007199254740991) {
        throw 'invalid count'
    }
    if ($Value.fieldAvailability -isnot [array] -or $Value.fieldAvailability.Count -ne 3) { throw 'invalid fields' }
    $fields = @{}
    foreach ($field in $Value.fieldAvailability) {
        if ($field -isnot [pscustomobject] -or $field.schema -cne 'mimiciv_hosp' -or
            $field.table -cne 'admissions' -or $field.available -isnot [bool]) { throw 'invalid field' }
        $column = $field.column
        if ($null -ne $column -and ($column -isnot [string] -or $column -cnotin @('admittime', 'dischtime'))) {
            throw 'invalid column'
        }
        $key = if ($null -eq $column) { 'table' } else { $column }
        if ($fields.ContainsKey($key)) { throw 'duplicate field' }
        $fields[$key] = [ordered]@{ schema = 'mimiciv_hosp'; table = 'admissions'; column = $column; available = $field.available }
    }
    if (-not $fields.ContainsKey('table') -or -not $fields.ContainsKey('admittime') -or
        -not $fields.ContainsKey('dischtime')) { throw 'missing field' }
    return [ordered]@{
        status = 'observed'; verdict = $Value.verdict; finalCount = $count
        fieldAvailability = @($fields.table, $fields.admittime, $fields.dischtime)
    }
}

function Invoke-PocUpstream([string]$Body, [int]$TimeoutMs) {
    $request = [System.Net.HttpWebRequest]::Create('http://127.0.0.1:3180/api/mimic/check')
    $request.Proxy = $null
    $request.AllowAutoRedirect = $false
    $request.Method = 'POST'
    $request.ContentType = 'application/json'
    $request.Timeout = $TimeoutMs
    $request.ReadWriteTimeout = $TimeoutMs
    $deadline = [datetime]::UtcNow.AddMilliseconds($TimeoutMs)
    $response = $null
    try {
        $bytes = [text.encoding]::UTF8.GetBytes($Body)
        $request.ContentLength = $bytes.Length
        $pending = $request.GetRequestStreamAsync()
        if (-not $pending.Wait($TimeoutMs)) { throw 'upstream timeout' }
        $out = $pending.GetAwaiter().GetResult()
        try {
            $remaining = [int]($deadline - [datetime]::UtcNow).TotalMilliseconds
            if ($remaining -le 0) { throw 'upstream timeout' }
            $out.WriteTimeout = $remaining
            $out.Write($bytes, 0, $bytes.Length)
        } finally { $out.Dispose() }
        $remaining = [int]($deadline - [datetime]::UtcNow).TotalMilliseconds
        if ($remaining -le 0) { throw 'upstream timeout' }
        $pending = $request.GetResponseAsync()
        if (-not $pending.Wait($remaining)) { throw 'upstream timeout' }
        $response = $pending.GetAwaiter().GetResult()
        if ([int]$response.StatusCode -ne 200) { throw 'upstream failure' }
        $stream = $response.GetResponseStream()
        $buffer = New-Object byte[] 4096
        $memory = New-Object System.IO.MemoryStream
        try {
            while ($true) {
                $remaining = [int]($deadline - [datetime]::UtcNow).TotalMilliseconds
                if ($remaining -le 0) { throw 'upstream timeout' }
                $stream.ReadTimeout = $remaining
                $n = $stream.Read($buffer, 0, $buffer.Length)
                if ($n -eq 0) { break }
                if ($memory.Length + $n -gt 65536) { throw 'upstream too large' }
                $memory.Write($buffer, 0, $n)
            }
            return ([text.encoding]::UTF8.GetString($memory.ToArray()) | ConvertFrom-Json)
        } finally { $memory.Dispose(); $stream.Dispose() }
    } finally {
        if ($null -ne $response) { $response.Dispose() }
        $request.Abort()
    }
}

function Invoke-PocRequest($Request, [string]$Token, [scriptblock]$Upstream, [int]$TimeoutMs) {
    $code = 400
    $result = @{ error = 'request_rejected' }
    if ($Request.Headers['Authorization'] -cne ('Bearer ' + $Token)) { $code = 401 }
    elseif ($Request.Target -cne '/mimic/probe') { $code = 404 }
    elseif ($Request.Method -cne 'POST') { $code = 405 }
    elseif ($Request.Body -cmatch '^\s*\{\s*\}\s*$' -and
        $Request.Headers['Content-Type'] -match '^application/json(?:;\s*charset=utf-8)?$') {
        try {
            $fixedBody = '{"id":"sqtl-cloud-poc-baseline","basePopulation":"hospital","criteria":[]}'
            $result = ConvertTo-PocResult (& $Upstream $fixedBody $TimeoutMs)
            $code = 200
        } catch { $code = 502; $result = @{ error = 'upstream_unavailable' } }
    }
    return [pscustomobject]@{ Code = $code; Body = ($result | ConvertTo-Json -Depth 5 -Compress) }
}

function Read-PocRequest($Stream, [datetime]$Deadline) {
    $header = New-Object 'System.Collections.Generic.List[byte]'
    while ($true) {
        $remaining = [int]($Deadline - [datetime]::UtcNow).TotalMilliseconds
        if ($remaining -le 0 -or $header.Count -ge 4096) { throw 'request limit' }
        $Stream.ReadTimeout = $remaining
        $b = $Stream.ReadByte()
        if ($b -lt 0 -or $b -gt 126 -or ($b -lt 32 -and $b -notin @(13, 10))) { throw 'invalid header' }
        $header.Add([byte]$b)
        $n = $header.Count
        if ($n -ge 4 -and $header[$n-4] -eq 13 -and $header[$n-3] -eq 10 -and
            $header[$n-2] -eq 13 -and $header[$n-1] -eq 10) { break }
    }
    $lines = [text.encoding]::ASCII.GetString($header.ToArray()) -split "\r\n"
    if ($lines[0] -cnotmatch '^([A-Z]+) ([^ ]+) HTTP/1\.1$') { throw 'invalid request line' }
    $method = $Matches[1]; $target = $Matches[2]; $headers = @{}
    foreach ($line in $lines[1..($lines.Count-3)]) {
        if ($line -notmatch '^([A-Za-z0-9-]+): *([^\r\n]*)$') { throw 'invalid header' }
        $name = $Matches[1]; $value = $Matches[2]
        if ($headers.ContainsKey($name)) { throw 'duplicate header' }
        $headers[$name] = $value
    }
    if ($headers.ContainsKey('Transfer-Encoding') -or $headers.ContainsKey('Expect') -or
        -not $headers.ContainsKey('Host') -or $headers['Content-Length'] -notmatch '^[0-9]{1,4}$') { throw 'invalid framing' }
    $length = [int]$headers['Content-Length']
    if ($length -gt 1024) { throw 'body limit' }
    $body = New-Object byte[] $length
    $offset = 0
    while ($offset -lt $length) {
        $remaining = [int]($Deadline - [datetime]::UtcNow).TotalMilliseconds
        if ($remaining -le 0) { throw 'request timeout' }
        $Stream.ReadTimeout = $remaining
        $n = $Stream.Read($body, $offset, $length - $offset)
        if ($n -eq 0) { throw 'incomplete body' }
        $offset += $n
    }
    return [pscustomobject]@{ Method = $method; Target = $target; Headers = $headers; Body = [text.encoding]::UTF8.GetString($body) }
}

# Internal listener seam permits port 0 and a fake upstream only when explicitly dot-sourced.
function Start-PocListener([int]$Port, [int]$Lifetime, [string]$Token, [scriptblock]$Upstream) {
    if ($Token -cnotmatch '^[A-Za-z0-9_-]{43,256}$') { throw 'invalid token' }
    $listener = New-Object System.Net.Sockets.TcpListener([net.ipaddress]::Loopback, $Port)
    $listener.Server.ExclusiveAddressUse = $true
    $deadline = [datetime]::UtcNow.AddSeconds($Lifetime)
    try {
        $listener.Start(1)
        [console]::WriteLine(('MIMIC_POC_READY pid={0} endpoint=127.0.0.1:{1}' -f $PID, $listener.LocalEndpoint.Port))
        while ([datetime]::UtcNow -lt $deadline) {
            $accept = $listener.BeginAcceptTcpClient($null, $null)
            try {
                $remaining = [int][math]::Max(1, ($deadline - [datetime]::UtcNow).TotalMilliseconds)
                if (-not $accept.AsyncWaitHandle.WaitOne($remaining)) { break }
                $client = $listener.EndAcceptTcpClient($accept)
            } finally { $accept.AsyncWaitHandle.Close() }
            try {
                $stream = $client.GetStream()
                try {
                    $readDeadline = [datetime]::UtcNow.AddSeconds(5)
                    if ($readDeadline -gt $deadline) { $readDeadline = $deadline }
                    try {
                        $request = Read-PocRequest $stream $readDeadline
                        $remaining = [int][math]::Min(30000, ($deadline - [datetime]::UtcNow).TotalMilliseconds)
                        if ($remaining -le 0) { throw 'expired' }
                        $reply = Invoke-PocRequest $request $Token $Upstream $remaining
                    } catch { $reply = [pscustomobject]@{ Code = 400; Body = '{"error":"request_rejected"}' } }
                    $remaining = [int][math]::Min(5000, ($deadline - [datetime]::UtcNow).TotalMilliseconds)
                    if ($remaining -le 0) { continue }
                    $stream.WriteTimeout = $remaining
                    $payload = [text.encoding]::UTF8.GetBytes($reply.Body)
                    $crlf = [string][char]13 + [char]10
                    $head = 'HTTP/1.1 ' + $reply.Code + ' Result' + $crlf + 'Content-Type: application/json' + $crlf +
                        'Connection: close' + $crlf + 'Cache-Control: no-store' + $crlf + 'Content-Length: ' + $payload.Length + $crlf + $crlf
                    $bytes = [text.encoding]::ASCII.GetBytes($head)
                    $stream.Write($bytes, 0, $bytes.Length)
                    $stream.Write($payload, 0, $payload.Length)
                } catch {
                    # Disconnected or expired clients receive no further data.
                } finally { $stream.Dispose() }
            } finally { $client.Close() }
        }
    } finally { $listener.Stop() }
}

if ($MyInvocation.InvocationName -ne '.') {
    try {
        Start-PocListener 43181 $LifetimeSeconds $env:SQTL_MIMIC_POC_TOKEN ${function:Invoke-PocUpstream}
    } catch {
        [console]::Error.WriteLine('MIMIC_POC_START_FAILED')
        exit 1
    }
}
