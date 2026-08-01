[CmdletBinding()]
param(
    [switch]$Local
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$SqlPath = Join-Path $PSScriptRoot "product-metrics.sql"
$Wrangler = Join-Path $RepoRoot "node_modules\.bin\wrangler.cmd"
$Target = if ($Local) { "--local" } else { "--remote" }
$Sql = (Get-Content $SqlPath) -join " "

$Output = & $Wrangler d1 execute inshi-fuda $Target --json --command $Sql
if ($LASTEXITCODE -ne 0) { throw "D1 metrics query failed with exit code $LASTEXITCODE" }
$Payload = ($Output -join [Environment]::NewLine) | ConvertFrom-Json
$Row = $Payload[0].results[0]
if (-not $Row) { throw "D1 metrics query returned no result" }

function Get-Percent {
    param([int]$Numerator, [int]$Denominator)
    if ($Denominator -eq 0) { return $null }
    return [Math]::Round(($Numerator / $Denominator) * 100, 1)
}

$Users = [int]$Row.users
$Creators = [int]$Row.creators
$Copiers = [int]$Row.copiers
$Followers = [int]$Row.followers

[ordered]@{
    generated_at = (Get-Date).ToUniversalTime().ToString("o")
    service = "inshi-fuda"
    environment = if ($Local) { "local" } else { "production" }
    funnel = [ordered]@{
        users = $Users
        creators = $Creators
        copiers = $Copiers
        listings_copied = [int]$Row.listings_copied
        followers = $Followers
        listings_followed = [int]$Row.listings_followed
        filters = [int]$Row.filters
        managers = [int]$Row.managers
        returned = [int]$Row.returned
        created_7d = [int]$Row.created_7d
        copiers_7d = [int]$Row.copiers_7d
        qa_rows = [int]$Row.qa_rows
    }
    live_state = [ordered]@{
        active_listings = [int]$Row.active_listings
        full_listings = [int]$Row.full_listings
        closed_listings = [int]$Row.closed_listings
        hidden_listings = [int]$Row.hidden_listings
        followed_signals = [int]$Row.followed_signals
        full_signals = [int]$Row.full_signals
        reports = [int]$Row.reports
    }
    rates = [ordered]@{
        creator_percent = Get-Percent $Creators $Users
        copier_percent = Get-Percent $Copiers $Users
        follower_percent = Get-Percent $Followers $Copiers
        return_percent = Get-Percent ([int]$Row.returned) $Users
    }
} | ConvertTo-Json -Depth 4
