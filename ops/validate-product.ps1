[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$WorkerPath = Join-Path $RepoRoot "src\worker.tsx"
$DomainPath = Join-Path $RepoRoot "src\domain\listings.ts"
$MigrationPath = Join-Path $RepoRoot "migrations\0001_listings.sql"
$AppPath = Join-Path $RepoRoot "public\app.js"
$BoardPath = Join-Path $RepoRoot "public\board.js"
$ListingPath = Join-Path $RepoRoot "public\listing.js"
$StylesPath = Join-Path $RepoRoot "public\styles.css"
$WranglerPath = Join-Path $RepoRoot "wrangler.jsonc"
$PublicDirectory = Join-Path $RepoRoot "public"

$RequiredFiles = @(
    "DECISIONS.md", "EXPERIMENT.md", "METRICS.md", "PRIVACY.md", "README.md", "SECURITY.md", "STACK.md",
    ".github\workflows\ci.yml", "migrations\0001_listings.sql", "public\app.js", "public\board.js",
    "public\listing.js", "public\favicon.svg", "public\manifest.webmanifest", "public\styles.css",
    "public\og.svg", "public\robots.txt", "src\domain\listings.ts", "src\worker.tsx"
)
foreach ($RelativePath in $RequiredFiles) {
    if (-not (Test-Path -LiteralPath (Join-Path $RepoRoot $RelativePath))) { throw "Missing required release file: $RelativePath" }
}

$Worker = Get-Content -Raw -LiteralPath $WorkerPath
$Domain = Get-Content -Raw -LiteralPath $DomainPath
$Migration = Get-Content -Raw -LiteralPath $MigrationPath
$App = Get-Content -Raw -LiteralPath $AppPath
$Board = Get-Content -Raw -LiteralPath $BoardPath
$Listing = Get-Content -Raw -LiteralPath $ListingPath
$Styles = Get-Content -Raw -LiteralPath $StylesPath
$Wrangler = Get-Content -Raw -LiteralPath $WranglerPath
$ProductSurface = @($Worker, $App, $Board, $Listing) -join "`n"

if (-not $Worker.Contains('class="factor-visual"') -or
    -not $Worker.Contains('class="id-plate"') -or
    -not $Worker.Contains('class="lineage-map"') -or
    -not $Worker.Contains('class="freshness-rail"') -or
    -not $Listing.Contains('"detail-console"')) {
    throw "Expected the 9-digit, factor-node, lineage, and freshness visual system"
}
if ($ProductSurface -match '(?i)public validation|success criteria|experiment|仮説|成功条件|市場スコア|移行候補|収益性') { throw "Research copy must not appear on the product surface" }
if ($Styles -match '(?s)h1\s*\{[^}]*font-size:\s*(?:[4-9]\d|[1-9]\d{2})px') { throw "Primary heading is too large" }
if ($Styles -match '(?i)gradient') { throw "Product CSS must not use gradients" }
if (@($App, $Board, $Listing) -join "`n" -match '(?i)innerHTML|eval\(|new Function') { throw "User content must not be interpreted as markup or code" }
if (-not $Listing.Contains("location.hash")) { throw "Capability keys must be read from URL fragments" }
if (-not $Worker.Contains("manager_token_hash") -or -not $Worker.Contains("await sha256(token)")) { throw "Capability URLs must store only key hashes" }
if (-not $Worker.Contains("constantTimeEqual") -or -not $Worker.Contains("enforceSameOrigin") -or -not $Worker.Contains("create_rate_limited") -or -not $Worker.Contains("trainer_id_already_listed")) { throw "Expected capability, origin, rate, and duplicate-ID boundaries" }
if (-not $Worker.Contains("current + 7 * 86400") -or -not $Worker.Contains("current - 7 * 86400") -or -not $Worker.Contains("current - 35 * 86400") -or -not $Migration.Contains("ON DELETE CASCADE")) { throw "Expected bounded listing, signal, report, and event retention" }
if ($Migration -match '(?i)email|phone_number|telephone|real_name|photo|gender|birthday|payment|account_id|message_thread|game_token|password') { throw "Identity, contact, payment, account, chat, and authentication data do not belong in this release" }
if (-not $Migration.Contains("PRIMARY KEY(listing_id, session_id, kind)") -or -not $Migration.Contains("PRIMARY KEY(listing_id, session_id)") -or -not $Migration.Contains("CREATE TABLE content_reports")) { throw "Expected duplicate-signal and duplicate-report constraints" }
if (-not $Worker.Contains("reportReasons") -or -not $Worker.Contains("(count?.count ?? 0) >= 3") -or -not $Worker.Contains("trainer_id = '000000000'")) { throw "Expected bounded reporting and ID removal" }
if ($ProductSurface -match '(?i)better-auth|betterAuth') { throw "Account authentication is not needed for the capability-based release" }
if ($Wrangler.Contains("TO_BE_CREATED")) { throw "The production D1 database ID has not been configured" }
if ((Get-Item -LiteralPath (Join-Path $PublicDirectory "og.svg")).Length -lt 2500) { throw "Expected a product-specific OG SVG larger than 2.5 KB" }

$KeyFiles = @(Get-ChildItem -LiteralPath $PublicDirectory -File | Where-Object { $_.Name -match "^[a-zA-Z0-9-]{8,128}\.txt$" })
if ($KeyFiles.Count -ne 1) { throw "Expected exactly one generated IndexNow key file, found $($KeyFiles.Count)" }
$Key = (Get-Content -Raw -LiteralPath $KeyFiles[0].FullName).Trim()
if ($Key -ne $KeyFiles[0].BaseName) { throw "IndexNow key file name and content do not match" }

Write-Output "Product release contract is satisfied"
