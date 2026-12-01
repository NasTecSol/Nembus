<#
.SYNOPSIS
    Generates TypeScript API contract types for apps/frontend from apps/cloud-server Swagger/OpenAPI spec.
.DESCRIPTION
    1. Runs swag init (if available) or uses existing apps/cloud-server/docs/swagger/swagger.json.
    2. Converts Swagger 2.0 -> OpenAPI 3 / TypeScript definitions via openapi-typescript into
       apps/frontend/src/app/core/api/generated-types.ts.
#>
param(
    [switch]$SkipSwagInit
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$SwaggerJson = Join-Path $RepoRoot "apps/cloud-server/docs/swagger/swagger.json"
$OutputDir = Join-Path $RepoRoot "apps/frontend/src/app/core/api"
$OutputFile = Join-Path $OutputDir "generated-types.ts"

if (-not $SkipSwagInit -and (Get-Command swag -ErrorAction SilentlyContinue)) {
    Write-Host "==> Regenerating Swagger spec from Go handlers..."
    Push-Location (Join-Path $RepoRoot "apps/cloud-server")
    try {
        swag init -g main.go --dir ./,../../packages/core/handler -o docs/swagger -p camelcase --parseInternal --parseDependency
    } finally {
        Pop-Location
    }
}

if (-not (Test-Path $SwaggerJson)) {
    throw "Swagger spec not found at $SwaggerJson. Run 'make swagger' first."
}

New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null

Write-Host "==> Generating TypeScript types at $OutputFile..."
# Swagger 2.0 specs are converted automatically via swagger2openapi + openapi-typescript
npx --yes openapi-typescript $SwaggerJson -o $OutputFile
if ($LASTEXITCODE -ne 0) {
    throw "openapi-typescript failed with exit code $LASTEXITCODE"
}

Write-Host "==> Generated $OutputFile successfully."
