#!/bin/sh
# Schem Studio installer for macOS and Linux:
#   curl -fsSL https://raw.githubusercontent.com/mathiassol/schemstudio/main/install.sh | sh
# On Windows (Git Bash) it hands over to install.ps1. Installs the latest release; later updates come from the app.
set -e
REPO=mathiassol/schemstudio
echo "Schem Studio: looking up the latest release..."
JSON=$(curl -fsSL -H "User-Agent: schemstudio-install" "https://api.github.com/repos/$REPO/releases/latest")
TAG=$(printf '%s' "$JSON" | grep -o '"tag_name": *"[^"]*"' | head -1 | sed 's/.*"\([^"]*\)"$/\1/')
pick() { printf '%s' "$JSON" | grep -o '"browser_download_url": *"[^"]*'"$1"'"' | head -1 | sed 's/.*"\(https[^"]*\)"$/\1/'; }

case "$(uname -s)" in
  Darwin)
    URL=$(pick '\.app\.tar\.gz')
    [ -n "$URL" ] || { echo "No macOS build in $TAG"; exit 1; }
    DEST="$HOME/Applications"; mkdir -p "$DEST"
    TMP=$(mktemp -d)
    echo "Downloading $TAG..."
    curl -fL --progress-bar "$URL" -o "$TMP/app.tar.gz"
    tar -xzf "$TMP/app.tar.gz" -C "$TMP"
    rm -rf "$DEST/Schem Studio.app"
    mv "$TMP/Schem Studio.app" "$DEST/"
    xattr -dr com.apple.quarantine "$DEST/Schem Studio.app" 2>/dev/null || true
    rm -rf "$TMP"
    echo "Installed Schem Studio $TAG to $DEST. Starting it..."
    open "$DEST/Schem Studio.app"
    ;;
  Linux)
    URL=$(pick '\.AppImage')
    [ -n "$URL" ] || { echo "No Linux build in $TAG"; exit 1; }
    mkdir -p "$HOME/.local/bin" "$HOME/.local/share/applications"
    echo "Downloading $TAG..."
    curl -fL --progress-bar "$URL" -o "$HOME/.local/bin/schem-studio.AppImage"
    chmod +x "$HOME/.local/bin/schem-studio.AppImage"
    cat > "$HOME/.local/share/applications/schem-studio.desktop" <<EOF
[Desktop Entry]
Name=Schem Studio
Comment=Blockout schematic maker for Create
Exec=$HOME/.local/bin/schem-studio.AppImage
Terminal=false
Type=Application
Categories=Graphics;3DGraphics;
EOF
    echo "Installed Schem Studio $TAG to ~/.local/bin/schem-studio.AppImage (also in your app menu)."
    ;;
  MINGW*|MSYS*|CYGWIN*)
    powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/$REPO/main/install.ps1 | iex"
    ;;
  *) echo "Unsupported system: $(uname -s)"; exit 1 ;;
esac
