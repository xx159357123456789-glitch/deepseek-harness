# No database or product endpoint is contacted by this check.
param([switch]$Child)
. (Join-Path $PSScriptRoot 'bridge.ps1')
$sampleJson = '{"status":"observed","verdict":"met","finalCount":223452,"secret":"DO_NOT_FORWARD","fieldAvailability":[{"schema":"mimiciv_hosp","table":"admissions","column":null,"available":true},{"schema":"mimiciv_hosp","table":"admissions","column":"admittime","available":true},{"schema":"mimiciv_hosp","table":"admissions","column":"dischtime","available":true}]}'
if ($Child) {
    Start-PocListener 0 3 ('a' * 43) { param($body, $timeout) $sampleJson | ConvertFrom-Json }
    exit 0
}
function Assert-Poc([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}
foreach ($name in @('bridge.ps1', 'test-bridge.ps1')) {
    $tokens = $null; $errors = $null
    $null = [System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot $name), [ref]$tokens, [ref]$errors)
    Assert-Poc ($errors.Count -eq 0) ('syntax: ' + $name)
}
$token = 'a' * 43
$request = [pscustomobject]@{ Method = 'POST'; Target = '/mimic/probe'; Body = '{}'; Headers = @{ 'Content-Type' = 'application/json' } }
$script:calls = 0
$stub = {
    param($body, $timeout)
    $script:calls++
    Assert-Poc ($body -ceq '{"id":"sqtl-cloud-poc-baseline","basePopulation":"hospital","criteria":[]}') 'fixed request'
    Assert-Poc ($timeout -gt 0 -and $timeout -le 30000) 'upstream timeout'
    $sampleJson | ConvertFrom-Json
}
Assert-Poc ((Invoke-PocRequest $request $token $stub 1000).Code -eq 401) 'missing token'
$request.Headers.Authorization = 'Bearer wrong'
Assert-Poc ((Invoke-PocRequest $request $token $stub 1000).Code -eq 401) 'wrong token'
$request.Headers.Authorization = 'Bearer ' + $token
foreach ($path in @('/api/model-key', '/other', '/mimic/probe?sql=select', 'http://example/mimic/probe')) {
    $request.Target = $path
    Assert-Poc ((Invoke-PocRequest $request $token $stub 1000).Code -eq 404) 'forbidden path'
}
$request.Target = '/mimic/probe'; $request.Method = 'GET'
Assert-Poc ((Invoke-PocRequest $request $token $stub 1000).Code -eq 405) 'method'
$request.Method = 'POST'; $request.Body = '{"criteria":[]}'
Assert-Poc ((Invoke-PocRequest $request $token $stub 1000).Code -eq 400) 'input fields'
Assert-Poc ($script:calls -eq 0) 'rejected requests called upstream'
$request.Body = '{}'
$reply = Invoke-PocRequest $request $token $stub 1000
Assert-Poc ($reply.Code -eq 200 -and $script:calls -eq 1) 'valid request'
$value = $reply.Body | ConvertFrom-Json
Assert-Poc ((@($value.PSObject.Properties.Name | Sort-Object) -join ',') -ceq 'fieldAvailability,finalCount,status,verdict') 'response whitelist'
Assert-Poc ($value.finalCount -eq 223452 -and $value.fieldAvailability.Count -eq 3 -and $reply.Body -notmatch 'DO_NOT_FORWARD') 'response projection'
foreach ($mutation in @('duplicate', 'missing', 'unknown', 'type', 'count', 'status')) {
    $bad = $sampleJson | ConvertFrom-Json
    switch ($mutation) {
        duplicate { $bad.fieldAvailability[2] = $bad.fieldAvailability[1] }
        missing { $bad.fieldAvailability = @($bad.fieldAvailability[0]) }
        unknown { $bad.fieldAvailability[2].column = 'secret' }
        type { $bad.fieldAvailability[2].available = 'true' }
        count { $bad.finalCount = '223452' }
        status { $bad.status = 'DO_NOT_FORWARD' }
    }
    $reply = Invoke-PocRequest $request $token { $bad } 1000
    Assert-Poc ($reply.Code -eq 502 -and $reply.Body -ceq '{"error":"upstream_unavailable"}') ('invalid result: ' + $mutation)
}
$reply = Invoke-PocRequest $request $token { throw 'DO_NOT_FORWARD password=secret' } 1000
Assert-Poc ($reply.Body -ceq '{"error":"upstream_unavailable"}') 'error redaction'

$start = New-Object System.Diagnostics.ProcessStartInfo
$start.FileName = Join-Path $PSHOME 'powershell.exe'
$start.Arguments = '-NoProfile -File "' + $PSCommandPath + '" -Child'
$start.UseShellExecute = $false
$start.RedirectStandardOutput = $true; $start.RedirectStandardError = $true
$process = New-Object System.Diagnostics.Process
$process.StartInfo = $start
try {
    $null = $process.Start()
    $ready = $process.StandardOutput.ReadLineAsync()
    Assert-Poc ($ready.Wait(10000)) 'ready timeout'
    Assert-Poc ($ready.Result -match '^MIMIC_POC_READY pid=[0-9]+ endpoint=127\.0\.0\.1:([0-9]+)$') 'ready signal'
    $port = [int]$Matches[1]
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $connect = $client.ConnectAsync('127.0.0.1', $port)
        Assert-Poc ($connect.Wait(5000)) 'connect timeout'
        $stream = $client.GetStream(); $stream.ReadTimeout = 5000; $stream.WriteTimeout = 5000
        $crlf = [string][char]13 + [char]10
        $wire = @('POST /mimic/probe HTTP/1.1', 'Host: localhost', ('Authorization: Bearer ' + $token),
            'Content-Type: application/json', 'Content-Length: 2', '', '{}') -join $crlf
        $bytes = [text.encoding]::ASCII.GetBytes($wire)
        $stream.Write($bytes, 0, $bytes.Length)
        $reader = New-Object System.IO.StreamReader($stream)
        try { $response = $reader.ReadToEnd() } finally { $reader.Dispose() }
        Assert-Poc ($response -match '^HTTP/1.1 200 ' -and $response -notmatch 'DO_NOT_FORWARD') 'wire response'
    } finally { $client.Close() }
    Assert-Poc ($process.WaitForExit(10000)) 'lifetime expiry'
    Assert-Poc ($process.ExitCode -eq 0) 'child exit'
    $probe = New-Object System.Net.Sockets.TcpListener([net.ipaddress]::Loopback, $port)
    try { $probe.Start(); Assert-Poc $true 'released listener' } finally { $probe.Stop() }
} finally {
    if ($process.Id -and -not $process.HasExited) { $process.Kill(); $null = $process.WaitForExit(10000) }
    $process.Dispose()
}
Write-Output 'PASS: syntax, authorization, paths, fixed request, whitelist, redaction, loopback, expiry and cleanup'
