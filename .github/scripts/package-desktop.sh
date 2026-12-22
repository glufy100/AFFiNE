#!/usr/bin/env bash
# Use the exact Electron package produced by the desktop job.
set -euo pipefail

platform="$1"
arch="$2"
product="AFFiNE-${BUILD_TYPE:?}"
out="packages/frontend/apps/electron/out/$BUILD_TYPE"
mkdir -p installers

case "$platform" in
  macos)
    app="$out/$product-darwin-$arch/$product.app"
    test -s "$app/Contents/Resources/app.asar"
    cpu=arm64
    if [[ "$arch" == x64 ]]; then cpu=x86_64; fi
    lipo "$app/Contents/MacOS/$product" -verify_arch "$cpu"

    # Ad hoc signing keeps the bundle consistent on Apple Silicon. It does
    # not provide a Developer ID or Apple notarization.
    codesign --force --deep --sign - --timestamp=none "$app"
    codesign --verify --deep --strict "$app"
    stage="$(mktemp -d)"
    ditto "$app" "$stage/$product.app"
    ln -s /Applications "$stage/Applications"
    image="installers/AFFiNE-macOS-$arch.dmg"
    hdiutil create -volname "AFFiNE ${GITHUB_REF_NAME#feat/}" -srcfolder "$stage" -format UDZO "$image"
    hdiutil verify "$image"
    ;;
  windows)
    test -s "$out/$product-win32-$arch/resources/app.asar"
    yarn affine @affine/electron make-nsis --platform=win32 --arch="$arch"
    # Fail even if the builder logged an error without a non-zero exit.
    cp "$out/make/nsis.windows/$arch/"*.exe "installers/AFFiNE-Windows-$arch.exe"
    test -s "installers/AFFiNE-Windows-$arch.exe"
    ;;
  linux)
    test -s "$out/$product-linux-$arch/resources/app.asar"
    # The existing x64 CI job already runs all Linux makers.
    if [[ "$arch" == arm64 ]]; then
      sudo apt-get update
      sudo apt-get install -y --no-install-recommends elfutils fakeroot squashfs-tools
      yarn affine @affine/electron make --skip-package --platform=linux --arch=arm64 \
        --targets=@electron-forge/maker-deb,@reforged/maker-appimage
    fi
    shopt -s globstar
    cp "$out/make"/**/*.deb "installers/AFFiNE-Linux-$arch.deb"
    cp "$out/make"/**/*.AppImage "installers/AFFiNE-Linux-$arch.AppImage"
    dpkg-deb --info "installers/AFFiNE-Linux-$arch.deb"
    test -s "installers/AFFiNE-Linux-$arch.AppImage"
    ;;
  *) echo "Unsupported platform $platform" >&2; exit 1 ;;
esac
