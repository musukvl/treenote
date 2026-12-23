#!/bin/bash
# Purpose: Build TreeNote from scratch - installs dependencies and creates executable
# Usage: ./build.sh

set -euo pipefail

# Skip code signing (no certificate configured)
export CSC_IDENTITY_AUTO_DISCOVERY=false

echo "=== TreeNote Build Script ==="

echo "Installing dependencies..."
npm ci

echo "Building..."
npm run build

echo "Packaging..."
case "$(uname -s)" in
  Linux) target=(--linux AppImage) ;;
  Darwin) target=(--mac dmg --universal) ;;
  *) target=(--win) ;;
esac
npx electron-builder "${target[@]}" --config electron-builder.yml --publish never

echo "=== Build complete ==="
