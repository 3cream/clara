#!/bin/bash
# Updates Clara to the newest version from GitHub and starts her.
# Keeps your .env (your keys) and data/ (what Clara remembers about each student).
# Run it from Clara's prototype folder:  npm run update
# Everything is inside main() so bash reads the whole script before running any of it.

main() {
  set -e
  if ! grep -q '"name": "clara-tutor-prototype"' package.json 2>/dev/null; then
    echo "✗ This isn't Clara's folder. In Terminal, type cd and a space, drag the"
    echo "  prototype folder (the one with your .env) into the window, press Enter, then try again."
    exit 1
  fi
  if [ ! -f .env ]; then
    echo "✗ No .env here. Run this in the prototype folder that has your keys in .env."
    exit 1
  fi

  local tmp
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT

  echo "→ Downloading the newest Clara…"
  curl -fsSL https://github.com/3cream/clara/archive/refs/heads/main.zip -o "$tmp/clara.zip"
  unzip -q "$tmp/clara.zip" -d "$tmp"
  local src="$tmp/clara-main/prototype"
  if [ ! -f "$src/package.json" ]; then
    echo "✗ The download didn't look right. Nothing was changed."
    exit 1
  fi

  echo "→ Copying it in (your .env and student memory stay as they are)…"
  cp .env "$tmp/env-backup"
  rsync -a --exclude .env --exclude data --exclude node_modules "$src/" ./
  cp "$tmp/env-backup" .env

  echo "→ Installing…"
  npm install --no-fund --no-audit

  if grep -q '^CLARA_VOICE=anam' .env; then
    echo "→ Her voice is already linked to her face."
  else
    echo "→ Linking her voice to her face…"
    npm run link-voice || echo "  (Linking didn't work. Clara still runs; send Claude the message above.)"
  fi

  echo
  echo "✓ Updated. Starting Clara. Open http://localhost:5173 in your browser."
  echo "  To stop her later, press Ctrl+C in this window."
  echo
  npm run dev
}

main "$@"
