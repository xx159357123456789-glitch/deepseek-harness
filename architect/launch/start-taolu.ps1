<#
.SYNOPSIS
  Launch the taolu (presales solution agent) product from this checkout.

.DESCRIPTION
  Runs the `taolu` profile against a Harness home that belongs to this product
  instead of the developer's own, so a product run neither reads nor writes the
  real ~/.dsh. The GBD workbook, the six research modules' deployment inputs,
  and the model credential are supplied as environment variables, and the Web
  surface is left for the caller to open (--no-open).
#>
[CmdletBinding()]
param(
  # TCP port the Web surface binds. The bind address comes from the taolu-web
  # patch's webserver row (0.0.0.0, the single-port LAN delivery).
  [int]$Port = 3180,
  # Harness home for this product: sessions, settings, credentials, profiles.
  [string]$HarnessHome = 'D:\sqtl\.dsh-taolu-home',
  # GBD classification workbook the taolu_gbd_feasibility tool reads.
  [string]$WorkbookPath = 'D:\claude\taolu\assets\GBD\GBD.xlsx',
  # Root the agent-preset roster discovers the product's entry presets from.
  # The bundle patch reads `TAOLU_PRESET_ROOT` and falls back to no roots at all,
  # while its `agent-presets` row still names a default preset id; an unset root
  # therefore leaves the registry empty and every `session/create` fails with
  # `agent-preset/not-found`. Name it here so the deployment that starts the
  # surface is the deployment that supplies the roster.
  [string]$PresetRoot = 'D:\sqtl\packages\bundle\taolu-web\presets',
  # qa-service checkout the taolu_qa_host row imports its functions from.
  [string]$QaServiceRoot = 'D:\fady\qa-service',
  # Read-only network-pharmacology asset root the taolu_network_pharmacology_feasibility tool reads in place.
  [string]$NetPharmDataRoot = 'D:\claude\taolu\assets\网络药理学',
  # Contact address NCBI asks every GEO request to carry (the GEO row's ncbiEmail).
  # A deployment replaces the placeholder with its own address via -NcbiEmail.
  [string]$NcbiEmail = 'taolu-presales@example.com',
  # ICD code list the taolu_mimic_cohort_feasibility tool reads in place.
  [string]$MimicIcdCodesPath = 'D:\claude\taolu\assets\mimic\icd_codes.json',
  # Directory of the SQL query templates the MIMIC tool hashes per call.
  [string]$MimicSqlTemplateDir = 'D:\claude\taolu\assets\SQL代码',
  # Directory holding the three MR outcome catalogs the taolu_mr_catalog_search tool reads in place.
  [string]$MrCatalogDir = 'D:\claude\taolu\assets\孟德尔随机化',
  # Directory holding the CHARLS/CLHLS dictionaries the taolu_cohort_variable_search tool reads in place.
  [string]$CohortDictDir = 'D:\claude\taolu\assets\CLHLS-CHARLS',
  # Built JSONL Geo dataset index the taolu_geo_dataset_search tool reads in place.
  [string]$GeoLibraryPath = 'D:\claude\taolu\assets\GEO\geo-datasets.jsonl',
  # Manifest of the reviewed scheme templates the scheme-generate tool and the
  # session-owned scheme-task host row read.
  [string]$SchemeManifestPath = 'D:\sqtl\assets\scheme\manifest.json',
  # Directory of the reviewed .docx scheme templates.
  [string]$SchemeTemplatesDir = 'D:\sqtl\assets\scheme\templates',
  # Directory generated scheme documents are written to; the product home keeps
  # them out of the repository tree.
  [string]$SchemeOutputDir = 'D:\sqtl\.dsh-taolu-home\scheme-output'
)

$ErrorActionPreference = 'Stop'

# DSH_HOME must never be empty. dsh resolves an empty/unset home to the user's
# own ~/.dsh, which would load that person's sessions, settings, and credentials
# into a product demo and write this product's sessions back into their live
# state. Fail loud here rather than launch into the wrong home.
if ([string]::IsNullOrWhiteSpace($HarnessHome)) {
  throw 'start-taolu: the Harness home is empty; refusing to launch, because dsh would fall back to the user''s own ~/.dsh.'
}
if (-not [System.IO.Path]::IsPathRooted($HarnessHome)) {
  $HarnessHome = Join-Path (Get-Location).Path $HarnessHome
}
$env:DSH_HOME = $HarnessHome
if ([string]::IsNullOrWhiteSpace($env:DSH_HOME)) {
  throw 'start-taolu: DSH_HOME is empty after assignment; refusing to launch.'
}

# The entry presets' taolu-gbd row reads this when a session composes.
$env:TAOLU_GBD_DATA_PATH = $WorkbookPath
if (-not (Test-Path -LiteralPath $env:TAOLU_GBD_DATA_PATH)) {
  Write-Warning "start-taolu: no workbook at $($env:TAOLU_GBD_DATA_PATH); that row will fail activation."
}

# The research-module rows read these when a session composes (REQ-W3-005
# shares them with every entry). A preset row validates its input at session
# creation, so a missing path fails that session, not the surface; warn here so
# the operator sees it before the first session does.
$env:TAOLU_NETPHARM_DATA_ROOT = $NetPharmDataRoot
if (-not (Test-Path -LiteralPath $env:TAOLU_NETPHARM_DATA_ROOT)) {
  Write-Warning "start-taolu: no network-pharmacology root at $($env:TAOLU_NETPHARM_DATA_ROOT); that row will fail at session creation."
}
$env:NCBI_CONTACT_EMAIL = $NcbiEmail
if ($env:NCBI_CONTACT_EMAIL -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$') {
  Write-Warning "start-taolu: NCBI_CONTACT_EMAIL is not a contact address ($($env:NCBI_CONTACT_EMAIL)); the GEO row will fail at session creation."
}
$env:TAOLU_MIMIC_ICD_CODES_PATH = $MimicIcdCodesPath
if (-not (Test-Path -LiteralPath $env:TAOLU_MIMIC_ICD_CODES_PATH)) {
  Write-Warning "start-taolu: no ICD code list at $($env:TAOLU_MIMIC_ICD_CODES_PATH); the MIMIC row will fail at session creation."
}
$env:TAOLU_MIMIC_SQL_TEMPLATE_DIR = $MimicSqlTemplateDir
if (-not (Test-Path -LiteralPath $env:TAOLU_MIMIC_SQL_TEMPLATE_DIR)) {
  Write-Warning "start-taolu: no SQL template directory at $($env:TAOLU_MIMIC_SQL_TEMPLATE_DIR); the MIMIC row will fail at session creation."
}
$env:TAOLU_MR_CATALOG_DIR = $MrCatalogDir
if (-not (Test-Path -LiteralPath $env:TAOLU_MR_CATALOG_DIR)) {
  Write-Warning "start-taolu: no MR catalog directory at $($env:TAOLU_MR_CATALOG_DIR); that row will fail at session creation."
}
$env:TAOLU_COHORT_DICT_DIR = $CohortDictDir
if (-not (Test-Path -LiteralPath $env:TAOLU_COHORT_DICT_DIR)) {
  Write-Warning "start-taolu: no cohort dictionary directory at $($env:TAOLU_COHORT_DICT_DIR); that row will fail at session creation."
}
$env:TAOLU_GEO_LIBRARY_PATH = $GeoLibraryPath
if (-not (Test-Path -LiteralPath $env:TAOLU_GEO_LIBRARY_PATH)) {
  Write-Warning "start-taolu: no GEO dataset index at $($env:TAOLU_GEO_LIBRARY_PATH); that row will fail at session creation."
}
$env:TAOLU_SCHEME_MANIFEST_PATH = $SchemeManifestPath
if (-not (Test-Path -LiteralPath $env:TAOLU_SCHEME_MANIFEST_PATH)) {
  Write-Warning "start-taolu: no scheme manifest at $($env:TAOLU_SCHEME_MANIFEST_PATH); the scheme-task row fails at load and scheme generation fails at session creation."
}
$env:TAOLU_SCHEME_TEMPLATES_DIR = $SchemeTemplatesDir
if (-not (Test-Path -LiteralPath $env:TAOLU_SCHEME_TEMPLATES_DIR)) {
  Write-Warning "start-taolu: no scheme templates at $($env:TAOLU_SCHEME_TEMPLATES_DIR); scheme generation fails at session creation."
}
$env:TAOLU_SCHEME_OUTPUT_DIR = $SchemeOutputDir
if (-not (Test-Path -LiteralPath $env:TAOLU_SCHEME_OUTPUT_DIR)) {
  New-Item -ItemType Directory -Path $env:TAOLU_SCHEME_OUTPUT_DIR -Force | Out-Null
}

# The MIMIC and FAERS rows read their PostgreSQL credentials from the process
# environment at call time under these prefixes. They are deployment secrets,
# so this launcher never invents them; it warns because a session that calls
# those tools without them fails with CONFIGURATION naming the variable.
if ([string]::IsNullOrWhiteSpace($env:MIMIC_PG_HOST)) {
  Write-Warning 'start-taolu: MIMIC_PG_* is unset; MIMIC calls fail with CONFIGURATION until MIMIC_PG_HOST/PORT/USER/PASSWORD/DATABASE are exported.'
}
if ([string]::IsNullOrWhiteSpace($env:FAERS_PG_HOST)) {
  Write-Warning 'start-taolu: FAERS_PG_* is unset; FAERS calls fail with CONFIGURATION until FAERS_PG_HOST/PORT/USER/PASSWORD/DATABASE are exported.'
}

# The agent-preset roster resolves its roots from this variable. Leaving it unset
# is not "no presets of my own": the patch then contributes no root, the registry
# stays empty, and the default preset id it names cannot resolve — so the product
# starts but no Session can be created. Fail loud on a path that does not hold the
# roster instead of launching into that state.
if (-not [string]::IsNullOrWhiteSpace($PresetRoot)) {
  $env:TAOLU_PRESET_ROOT = $PresetRoot
  if (-not (Test-Path -LiteralPath $env:TAOLU_PRESET_ROOT)) {
    throw "start-taolu: no preset root at $($env:TAOLU_PRESET_ROOT); the agent-preset roster would be empty and every session/create would fail."
  }
}
elseif ([string]::IsNullOrWhiteSpace($env:TAOLU_PRESET_ROOT)) {
  Write-Warning 'start-taolu: TAOLU_PRESET_ROOT is unset; the agent-preset roster stays empty and session creation will fail.'
}

# The QA row imports its functions from this checkout.
if (-not [string]::IsNullOrWhiteSpace($QaServiceRoot)) { $env:TAOLU_QA_SERVICE_ROOT = $QaServiceRoot }
if ([string]::IsNullOrWhiteSpace($env:TAOLU_QA_SERVICE_ROOT)) {
  Write-Warning 'start-taolu: TAOLU_QA_SERVICE_ROOT is unset; the scheme-answer row will fail activation.'
}

# The per-entry skill-filesystem layers add this root as a custom skill dir. Skills
# missing from the catalog degrade answers, so warn instead of failing the launch.
if ([string]::IsNullOrWhiteSpace($env:TAOLU_SKILL_ROOT)) {
  $env:TAOLU_SKILL_ROOT = Join-Path (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path 'assets\taolu\skills'
}
if (-not (Test-Path -LiteralPath $env:TAOLU_SKILL_ROOT)) {
  Write-Warning "start-taolu: TAOLU_SKILL_ROOT does not exist; business skills stay out of every entry's skill catalog."
}

# The default model route resolves this credential per request. A missing key
# does not stop the surface from starting, so warn instead of blocking.
if ([string]::IsNullOrWhiteSpace($env:ZHIPU_API_KEY)) {
  Write-Warning 'start-taolu: ZHIPU_API_KEY is unset; the default model route will reject every request until it is exported.'
}

# `pnpm dsh` resolves the workspace CLI from the repository root.
Set-Location -LiteralPath (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path

Write-Host "start-taolu: DSH_HOME=$env:DSH_HOME"
Write-Host "start-taolu: TAOLU_GBD_DATA_PATH=$env:TAOLU_GBD_DATA_PATH"
Write-Host "start-taolu: TAOLU_NETPHARM_DATA_ROOT=$env:TAOLU_NETPHARM_DATA_ROOT"
Write-Host "start-taolu: TAOLU_MIMIC_ICD_CODES_PATH=$env:TAOLU_MIMIC_ICD_CODES_PATH"
Write-Host "start-taolu: TAOLU_MIMIC_SQL_TEMPLATE_DIR=$env:TAOLU_MIMIC_SQL_TEMPLATE_DIR"
Write-Host "start-taolu: TAOLU_MR_CATALOG_DIR=$env:TAOLU_MR_CATALOG_DIR"
Write-Host "start-taolu: TAOLU_COHORT_DICT_DIR=$env:TAOLU_COHORT_DICT_DIR"
Write-Host "start-taolu: TAOLU_GEO_LIBRARY_PATH=$env:TAOLU_GEO_LIBRARY_PATH"
Write-Host "start-taolu: TAOLU_SCHEME_MANIFEST_PATH=$env:TAOLU_SCHEME_MANIFEST_PATH"
Write-Host "start-taolu: NCBI_CONTACT_EMAIL=$env:NCBI_CONTACT_EMAIL"
Write-Host "start-taolu: TAOLU_PRESET_ROOT=$env:TAOLU_PRESET_ROOT"
Write-Host "start-taolu: port=$Port"

pnpm dsh --profile taolu --port $Port --no-open
exit $LASTEXITCODE
