param(
    [string]$DeviceUuid = $env:DEVICE_UUID,
    [string]$ApiBaseUrl = $env:API_BASE_URL,
    [string]$OnlyPrefix = $env:ONLY_PREFIX,
    [switch]$SkipExistingTitle
)

$RootDir = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$BackendDir = Join-Path $RootDir "backend"
$PythonBin = Join-Path $BackendDir ".venv\\Scripts\\python.exe"

if (-not (Test-Path $PythonBin)) {
    $pythonCmd = Get-Command python -ErrorAction SilentlyContinue
    if ($pythonCmd) {
        $PythonBin = $pythonCmd.Source
    } else {
        throw "Python not found. Please install Python or create backend/.venv first."
    }
}

$ScriptPath = Join-Path $BackendDir "scripts\\import_rag_test_docs.py"
$ArgsList = @($ScriptPath)

if ($DeviceUuid) {
    $ArgsList += @("--device-uuid", $DeviceUuid)
}
if ($ApiBaseUrl) {
    $ArgsList += @("--api-base-url", $ApiBaseUrl)
}
if ($OnlyPrefix) {
    $ArgsList += @("--only-prefix", $OnlyPrefix)
}
if ($SkipExistingTitle.IsPresent) {
    $ArgsList += "--skip-existing-title"
}

& $PythonBin @ArgsList
exit $LASTEXITCODE
