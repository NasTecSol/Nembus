.PHONY: sync-core generate-core generate-client build-server build-client build-agent build-agent-cli build-agent-all build-biometric-agent dev-server dev-client dev-agent dev-agent-cli dev-biometric-agent dev-web dev-web-staging dev-pos-ui dev-backend-docker build-web build-pos-ui lint-frontend test-frontend generate-api-types tidy swagger db-diff db-migrate db-status db-hash db-lint sqlc verify test

# Database / Atlas Commands
db-diff:
	@echo "==> Generating migration diff from db/schema/..."
	@atlas migrate diff $(name) --env local

db-migrate:
	@echo "==> Running Atlas migrations on master and tenant databases..."
	@cd apps/cloud-server && go run cmd/migrate-tenants/main.go

db-status:
	@echo "==> Checking Atlas migration status..."
	@atlas migrate status --env local

db-hash:
	@echo "==> Re-calculating Atlas migration directory hash..."
	@atlas migrate hash --dir "file://packages/core/db/migrations"

db-lint:
	@echo "==> Linting Atlas migrations against dev database..."
	@atlas migrate lint --env local --latest 1

# SQLC Code Generation
sqlc: generate-core

generate-core:
	@echo "==> Running sqlc generate in packages/core..."
	@cd packages/core && sqlc generate

sync-core:
	@echo "==> Syncing core schema & migrations..."
	@powershell -ExecutionPolicy Bypass -File scripts/sync_migrations.ps1

# Build & Run Commands
build-server:
	@echo "==> Building cloud server..."
	@cd apps/cloud-server && go build -o bin/nembus-server main.go

build-client:
	@echo "==> Building POS client (Wails)..."
	@cd apps/pos-client && wails build

build-agent:
	@echo "==> Building SAP agent..."
	@powershell -ExecutionPolicy Bypass -File scripts/build_sap_agent.ps1 -Target agent

build-biometric-agent:
	@echo "==> Building Biometric agent..."
	@cd apps/biometric-agent && go build -o bin/nembus-biometric-agent.exe .

dev-server:
	@cd apps/cloud-server && go run main.go dev

dev-client:
	@cd apps/pos-client && wails dev

dev-agent:
	@cd apps/sap-agent && go run cmd/agent/main.go

dev-agent-cli:
	@cd apps/sap-agent && go run cmd/main.go daemon

dev-biometric-agent:
	@cd apps/biometric-agent && go run . --setup

# Unified Frontend (Cloud Web & POS UI) Commands
dev-web:
	@echo "==> Starting Cloud Web dev server (proxy -> localhost:3000)..."
	@cd apps/frontend && npm run start:cloud:local

dev-web-staging:
	@echo "==> Starting Cloud Web dev server (proxy -> staging)..."
	@cd apps/frontend && npm run start:cloud:staging

dev-pos-ui:
	@echo "==> Starting POS UI dev server (browser mode)..."
	@cd apps/frontend && npm run start:pos

dev-backend-docker:
	@echo "==> Starting local Postgres + Cloud Server via Docker Compose..."
	@docker compose -f docker-compose.dev.yml up --build

build-web:
	@echo "==> Building Cloud Web bundle (apps/frontend/dist-cloud)..."
	@cd apps/frontend && npm run build:cloud

build-pos-ui:
	@echo "==> Building POS UI bundle (apps/pos-client/frontend/dist)..."
	@cd apps/frontend && npm run build:pos

lint-frontend:
	@echo "==> Checking frontend architecture boundaries..."
	@cd apps/frontend && npm run lint

test-frontend:
	@echo "==> Running frontend unit test suites..."
	@cd apps/frontend && npm run test:zatca-setup && npm run test:approval-requests && npm run test:product-import

generate-api-types:
	@echo "==> Generating TypeScript API types from Go Swagger spec..."
	@powershell -ExecutionPolicy Bypass -File scripts/generate_api_types.ps1

sync-notebook:
	@echo "==> Bundling NotebookLM context sources..."
	@powershell -ExecutionPolicy Bypass -File scripts/build_notebook_sources.ps1

tidy:
	@go work sync
	@cd packages/core && go mod tidy
	@cd apps/cloud-server && go mod tidy
	@cd apps/pos-client && go mod tidy
	@cd apps/sap-agent && go mod tidy
	@cd apps/biometric-agent && go mod tidy

swagger:
	@echo "==> Generating Swagger documentation..."
	@cd apps/cloud-server && swag init -g main.go --dir ./,../../packages/core/handler -o docs/swagger -p camelcase --parseInternal --parseDependency
	@cd apps/pos-client && swag init -g main.go --dir ./,../../packages/core/handler -o docs/swagger -p camelcase --parseInternal --parseDependency

test:
	@echo "==> Running tests across packages..."
	@cd packages/core && go test ./...
	@cd apps/cloud-server && go test ./...
	@cd apps/biometric-agent && go test ./...

db-validate:
	@echo "==> Validating Atlas migration integrity..."
	@atlas migrate validate --dir "file://packages/core/db/migrations"

verify: db-validate sqlc test
	@echo "==> All schema, migration, sqlc, and build verifications passed!"
