FROM golang:1.25-bookworm AS build

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    git ca-certificates tzdata build-essential \
    && rm -rf /var/lib/apt/lists/*

# Copy workspace configuration and module dependencies.
COPY go.work go.work.sum* ./
COPY packages/core/go.mod packages/core/go.sum* ./packages/core/
COPY packages/sap/go.mod packages/sap/go.sum* ./packages/sap/
COPY apps/cloud-server/go.mod apps/cloud-server/go.sum* ./apps/cloud-server/
COPY apps/mobile-engine/go.mod apps/mobile-engine/go.sum* ./apps/mobile-engine/
COPY apps/pos-client/go.mod apps/pos-client/go.sum* ./apps/pos-client/
COPY apps/sap-agent/go.mod apps/sap-agent/go.sum* ./apps/sap-agent/
COPY apps/biometric-agent/go.mod apps/biometric-agent/go.sum* ./apps/biometric-agent/

# Download dependencies.
RUN cd packages/core && go mod download || true
RUN cd packages/sap && go mod download || true
RUN cd apps/cloud-server && go mod download || true

# Copy the full monorepo.
COPY . .

WORKDIR /app/apps/cloud-server

# Generate Swagger documentation.
RUN go install github.com/swaggo/swag/cmd/swag@latest
RUN $(go env GOPATH)/bin/swag init \
    -g main.go \
    -d ./,/app/packages/core/handler \
    -o docs/swagger \
    --parseDependency \
    --parseInternal

# Build the API server.
# CGO is required: the biometric engine dlopen()s the vendored FingerJet (glibc) libraries.
RUN mkdir -p /out && \
    CGO_ENABLED=1 GOOS=linux GOARCH=amd64 \
    go build -trimpath -ldflags="-s -w" \
    -o /out/server .

# Build the tenant migration runner.
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 \
    go build -trimpath -ldflags="-s -w" \
    -o /out/migrate-tenants ./cmd/migrate-tenants

# Download Atlas CLI binary.
RUN wget -qO /out/atlas https://release.ariga.io/atlas/atlas-linux-amd64-latest && \
    chmod +x /out/atlas

# Production runtime container.
FROM debian:bookworm-slim

WORKDIR /app

# Use the official PostgreSQL repository so pg_dump supports newer tenant databases.
ARG PG_CLIENT_MAJOR=18
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates tzdata wget \
    && mkdir -p /usr/share/postgresql-common/pgdg \
    && wget -qO /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
        https://www.postgresql.org/media/keys/ACCC4CF8.asc \
    && printf '%s\n' 'deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main' \
        > /etc/apt/sources.list.d/pgdg.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends postgresql-client-${PG_CLIENT_MAJOR} \
    && /usr/lib/postgresql/${PG_CLIENT_MAJOR}/bin/pg_dump --version \
    && rm -rf /var/lib/apt/lists/*

ENV PG_DUMP_PATH=/usr/lib/postgresql/${PG_CLIENT_MAJOR}/bin/pg_dump
ENV NEMBUS_MIGRATIONS_DIR=/app/migrations

# Writable cache dir where the embedded biometric libraries are extracted at runtime.
RUN mkdir -p /var/cache/nembus/Nembus/biometrics/v3.4.0/linux_amd64 && \
    chmod -R 777 /var/cache/nembus && \
    echo "/var/cache/nembus/Nembus/biometrics/v3.4.0/linux_amd64" > /etc/ld.so.conf.d/nembus_biometrics.conf && \
    ldconfig
ENV XDG_CACHE_HOME=/var/cache/nembus
ENV LD_LIBRARY_PATH=/var/cache/nembus/Nembus/biometrics/v3.4.0/linux_amd64

# Application and migration executables.
COPY --from=build /out/server /app/server
COPY --from=build /out/migrate-tenants /app/migrate-tenants
COPY --from=build /out/atlas /usr/local/bin/atlas

# Atlas configuration and migrations.
COPY --from=build /app/packages/core/db/migrations /app/migrations
COPY --from=build /app/atlas.hcl /app/atlas.hcl

RUN mkdir -p /app/images

EXPOSE 3000
EXPOSE 50051

CMD ["/app/server"]
