#!/usr/bin/env bash
set -euo pipefail

# Reproducible gomobile bind script for Nembus Mobile Engine.
# Builds:
#   - iOS XCFramework -> apps/pos-mobile/ios/App/Frameworks/NembusMobileEngine.xcframework
#   - Android AAR     -> apps/pos-mobile/android/app/libs/nembus-mobile-engine.aar
#
# Usage:
#   ./apps/mobile-engine/scripts/build-mobile-engine.sh [all|ios|android]

TARGET="${1:-all}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENGINE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
REPO_ROOT="$(cd "${ENGINE_DIR}/../.." && pwd)"

PKG_PATH="github.com/NasTecSol/nembus-mobile-engine"
IOS_OUT_DIR="${REPO_ROOT}/apps/pos-mobile/ios/App/Frameworks"
ANDROID_OUT_DIR="${REPO_ROOT}/apps/pos-mobile/android/app/libs"

IOS_ARTIFACT="${IOS_OUT_DIR}/NembusMobileEngine.xcframework"
ANDROID_ARTIFACT="${ANDROID_OUT_DIR}/nembus-mobile-engine.aar"

# Optional build-time OpenTelemetry injection (matches pos-client release builds).
# Defaults to the Grafana Cloud OTLP gateway; set OTEL_ENDPOINT=none to disable.
OTEL_ENDPOINT="${OTEL_ENDPOINT:-https://otlp-gateway-prod-us-west-0.grafana.net/otlp}"
if [[ "${OTEL_ENDPOINT}" == "none" ]]; then
    OTEL_ENDPOINT=""
fi
OTEL_INGEST_TOKEN="${OTEL_INGEST_TOKEN:-Authorization=Basic%20MTkyNDg0OTpnbGNfZXlKdklqb2lNVGs1TWpBNE9DSXNJbTRpT2lKemRHRmpheTB4T1RJME9EUTVMVzkwYkhBdGQzSnBkR1V0Ylc5aUxYUnZhMlZ1SWl3aWF5STZJbmN6WTFORlRISmhhVEUxTVRWUVJURTFTelJJTlRaYWVTSXNJbTBpT25zaWNpSTZJbkJ5YjJRdGRYTXRkMlZ6ZEMwd0luMTk=}"
SERVICE_VERSION="${SERVICE_VERSION:-dev}"
SERVICE_ENV="${SERVICE_ENV:-production}"

LDFLAGS="-s -w"
LDFLAGS="${LDFLAGS} -X ${PKG_PATH}.serviceVersion=${SERVICE_VERSION}"
LDFLAGS="${LDFLAGS} -X ${PKG_PATH}.serviceEnvironment=${SERVICE_ENV}"
if [[ -n "${OTEL_ENDPOINT}" ]]; then
    LDFLAGS="${LDFLAGS} -X ${PKG_PATH}.otelEndpoint=${OTEL_ENDPOINT}"
fi
if [[ -n "${OTEL_INGEST_TOKEN}" ]]; then
    LDFLAGS="${LDFLAGS} -X ${PKG_PATH}.otelToken=${OTEL_INGEST_TOKEN}"
elif [[ -n "${OTEL_ENDPOINT}" && "${OTEL_ENDPOINT}" == https://* ]]; then
    echo "[mobile-engine] WARNING: OTEL_ENDPOINT=${OTEL_ENDPOINT} is set, but OTEL_INGEST_TOKEN is empty!" >&2
    echo "[mobile-engine] WARNING: Telemetry exports will be rejected with HTTP 401 and will NOT appear in Grafana." >&2
    echo "[mobile-engine] WARNING: Export OTEL_INGEST_TOKEN=<token> before building, or set OTEL_ENDPOINT=none to disable." >&2
fi

require_cmd() {
    if ! command -v "$1" >/dev/null 2>&1; then
        echo "[mobile-engine] ERROR: required command '$1' not found in PATH." >&2
        exit 1
    fi
}

require_cmd go
require_cmd gomobile

build_ios() {
    if [[ "$(uname -s)" != "Darwin" ]]; then
        echo "[mobile-engine] ERROR: iOS XCFramework build requires macOS with Xcode." >&2
        exit 1
    fi
    require_cmd xcodebuild

    mkdir -p "${IOS_OUT_DIR}"
    rm -rf "${IOS_ARTIFACT}"

    echo "[mobile-engine] Building iOS XCFramework -> ${IOS_ARTIFACT}"
    (
        cd "${ENGINE_DIR}"
        GOWORK=off gomobile bind \
            -v \
            -target=ios \
            -iosversion=14.0 \
            -prefix=Nembus \
            -ldflags="${LDFLAGS}" \
            -o "${IOS_ARTIFACT}" \
            "${PKG_PATH}"
    )
    echo "[mobile-engine] iOS XCFramework built successfully."
}

build_android() {
    if [[ -z "${ANDROID_HOME:-}" && -z "${ANDROID_SDK_ROOT:-}" ]]; then
        echo "[mobile-engine] ERROR: ANDROID_HOME or ANDROID_SDK_ROOT must be set for Android AAR build." >&2
        exit 1
    fi

    mkdir -p "${ANDROID_OUT_DIR}"
    rm -f "${ANDROID_ARTIFACT}"

    echo "[mobile-engine] Building Android AAR -> ${ANDROID_ARTIFACT}"
    (
        cd "${ENGINE_DIR}"
        GOWORK=off gomobile bind \
            -v \
            -target=android \
            -androidapi=24 \
            -javapkg=com.nembus.mobileengine \
            -ldflags="${LDFLAGS}" \
            -o "${ANDROID_ARTIFACT}" \
            "${PKG_PATH}"
    )
    echo "[mobile-engine] Android AAR built successfully."
}

case "${TARGET}" in
    ios)
        build_ios
        ;;
    android)
        build_android
        ;;
    all)
        build_ios
        build_android
        ;;
    *)
        echo "Usage: $0 [all|ios|android]" >&2
        exit 1
        ;;
esac
