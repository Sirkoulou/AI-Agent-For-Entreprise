#!/bin/sh
# Télécharge Inter (une seule fois, hors exécution) et place les fichiers web dans app/static/fonts.
set -eu
DEST="app/static/fonts"; mkdir -p "$DEST"
TMP="$(mktemp -d)"
curl -fsSL -o "$TMP/inter.zip" "https://github.com/rsms/inter/releases/download/v4.0/Inter-4.0.zip"
unzip -q -o "$TMP/inter.zip" -d "$TMP/inter"
for w in Regular Medium SemiBold; do
  f="$(find "$TMP/inter" -name "Inter-$w.woff2" | head -n1)"
  [ -n "$f" ] && cp "$f" "$DEST/" || echo "Fichier Inter-$w.woff2 introuvable : vérifier l'archive."
done
rm -rf "$TMP"; ls -l "$DEST"
