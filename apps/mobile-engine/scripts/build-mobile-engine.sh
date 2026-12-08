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
            -ldflags="-s -w" \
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
            -ldflags="-s -w" \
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
