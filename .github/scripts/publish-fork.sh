#!/usr/bin/env bash
set -euo pipefail

repo="${GITHUB_REPOSITORY:?}"
source_sha="${GITHUB_SHA:?}"
short="${source_sha:0:12}"
case "${GITHUB_REF_NAME:?}" in
  feat/editor-v3) edition=editor-v3; name="Editor V3" ;;
  feat/spreadsheet-editor-v3) edition=spreadsheet-editor-v3; name="Spreadsheet + Editor V3" ;;
  *) echo "::error::Unsupported release branch"; exit 1 ;;
esac
tag="$edition-$short"
files="${RUNNER_TEMP:?}/installers"
assets="$RUNNER_TEMP/release"
mkdir "$assets"

# Never publish a whole workflow directory. Only accept the expected file
# from each package job, including after a partial GitHub Actions rerun.
collect() {
  local src="$files/installer-$1/AFFiNE-$2"
  if [[ ! -s "$src" || ! -f "$src" || -L "$src" ]]; then
    echo "::error::Missing or invalid package $src"
    exit 1
  fi
  mv "$src" "$assets/"
}

for arch in arm64 x64; do
  collect "macos-$arch" "macOS-$arch.dmg"
  collect "windows-$arch" "Windows-$arch.exe"
  collect "linux-$arch" "Linux-$arch.deb"
  collect "linux-$arch" "Linux-$arch.AppImage"
done
collect android Android-arm64-debug.apk
collect ios-simulator iOS-simulator-arm64.zip
for arch in amd64 arm64 armv7; do
  collect "server-$arch" "Server-$arch.tar.gz"
done

# Use the same image for migrations and the app. A new Compose project
# avoids collisions with an existing checkout of the upstream stack.
sed -e "s|ghcr.io/toeverything/affine:stable|affine-$edition:$source_sha|g" \
    -e "s/^name: affine$/name: affine-$edition/" \
    -e '/^    container_name: /d' \
    -e 's/3010:3010/127.0.0.1:3010:3010/' \
    .docker/selfhost/compose.yml > "$assets/compose.yml"
test "$(grep -c "image: affine-$edition:$source_sha" "$assets/compose.yml")" -eq 2
(cd "$assets" && sha256sum AFFiNE-* compose.yml > SHA256SUMS)

api="repos/$repo"
url="https://github.com/$repo"
download="$url/releases/download/$tag"
notes="$RUNNER_TEMP/release.md"
cat > "$notes" <<EOF
Community build of AFFiNE $name. [Editor guide]($url/blob/$source_sha/docs/editor-v3.md) · [Source]($url/commit/$source_sha) · [Build and tests]($url/actions/runs/$BUILD_RUN) · [SHA-256 checksums]($download/SHA256SUMS)

| System | Download | Installation |
| --- | --- | --- |
| macOS | [Apple Silicon]($download/AFFiNE-macOS-arm64.dmg) · [Intel]($download/AFFiNE-macOS-x64.dmg) | Open the DMG and drag AFFiNE-internal to Applications. |
| Windows | [Intel / AMD]($download/AFFiNE-Windows-x64.exe) · [ARM64]($download/AFFiNE-Windows-arm64.exe) | Run the installer. |
| Debian / Ubuntu | [x64]($download/AFFiNE-Linux-x64.deb) · [ARM64]($download/AFFiNE-Linux-arm64.deb) | Open the package with your software installer. |
| Other Linux | [x64]($download/AFFiNE-Linux-x64.AppImage) · [ARM64]($download/AFFiNE-Linux-arm64.AppImage) | Make the AppImage executable and launch it. |
| Android | [ARM64 debug APK]($download/AFFiNE-Android-arm64-debug.apk) | Test build with a separate app ID. Sync or export your data before replacing it. The debug signing key can change between builds. |
| iOS Simulator | [Apple Silicon simulator]($download/AFFiNE-iOS-simulator-arm64.zip) | Unzip and drop the app into Xcode Simulator. For simulator use only. |

These unofficial desktop builds use the internal channel. Updates are manual. The macOS app is ad hoc signed without Apple notarization. The Windows installer is unsigned.

### Self-hosted server with web, mobile web and admin

Download [compose.yml]($download/compose.yml) and the image for [AMD64]($download/AFFiNE-Server-amd64.tar.gz), [ARM64]($download/AFFiNE-Server-arm64.tar.gz) or [ARMv7]($download/AFFiNE-Server-armv7.tar.gz) into an empty directory. The database and Redis images must also support your host. For a fresh installation with Docker Compose, replace amd64 below with your architecture.

\`\`\`sh
docker load -i AFFiNE-Server-amd64.tar.gz
docker compose up -d
\`\`\`

Open http://localhost:3010 on the host. This example binds to loopback. Back up your database, storage and configuration before upgrading a running instance.
EOF

# Use one release per commit. Resume our own incomplete draft after an
# upload failure, but never replace a file in a published release.
current_head() {
  gh api "$api/git/ref/heads/$GITHUB_REF_NAME" --jq .object.sha
}
head_sha="$(current_head)"
if [[ "$head_sha" != "$source_sha" ]]; then
  echo "The branch advanced during packaging. Skipping this build."
  exit 0
fi
existing="$(gh api --paginate "$api/releases?per_page=100" --jq ".[] | select(.tag_name == \"$tag\") | [.id, .draft, .target_commitish] | @tsv")"
if [[ -n "$existing" ]]; then
  read -r id draft target <<< "$existing"
  if [[ "$draft" == false ]]; then
    echo "Release already published at $url/releases/tag/$tag"
    exit 0
  fi
  test "$target" = "$source_sha"
else
  refs="$(gh api "$api/git/matching-refs/tags/$tag" --jq 'length')"
  test "$refs" = 0
  id="$(gh api "$api/releases" --method POST -f tag_name="$tag" \
    -f target_commitish="$source_sha" -F draft=true \
    -f name="AFFiNE $name · $short" -F body=@"$notes" --jq .id)"
fi

# Upload to the draft only. Check GitHub's SHA-256 for every asset before
# making the release public. No downloaded binaries are executed here.
gh release upload "$tag" "$assets"/* --repo "$repo" --clobber
gh api "$api/releases/$id" > "$RUNNER_TEMP/draft.json"
jq -e --arg sha "$source_sha" --arg tag "$tag" \
  '.draft and .target_commitish == $sha and .tag_name == $tag and all(.assets[]; .state == "uploaded")' \
  "$RUNNER_TEMP/draft.json"
(cd "$assets" && sha256sum *) | LC_ALL=C sort > "$RUNNER_TEMP/local.txt"
jq -r '.assets[] | (.digest | sub("^sha256:"; "")) + "  " + .name' "$RUNNER_TEMP/draft.json" \
  | LC_ALL=C sort > "$RUNNER_TEMP/remote.txt"
diff -u "$RUNNER_TEMP/local.txt" "$RUNNER_TEMP/remote.txt"
test "$(current_head)" = "$source_sha"
gh api "$api/releases/$id" --method PATCH -F draft=false -f make_latest=false --jq .html_url \
  | tee -a "$GITHUB_STEP_SUMMARY"
