#!/bin/bash
# Nelabs one-click start: Docker -> Hyperswitch engine -> platform backend -> console UI -> storefront.
# Double-click in Finder, or run: bash ~/Desktop/Nelabs-Start.command

set -u

# Finder-launched .command files do not always inherit the interactive shell PATH.
# Keep the same Node, Docker and Homebrew paths the terminal uses.
export HOME="${HOME:-/Users/vishvaspatel}"
export PATH="$HOME/.local/node/bin:$HOME/.docker/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"

PROJECT="/Users/vishvaspatel/Desktop/Payment_Orchestration_Platform_2026-12/Code/platform"
CONSOLE_URL="http://localhost:8787"
BACKEND_URL="http://localhost:8091"
STOREFRONT_URL="http://127.0.0.1:4310"

pause_on_error() {
  if [ -t 0 ]; then
    echo
    read -r -p "Press Enter to close this window..." _
  fi
}

if [ ! -d "$PROJECT" ]; then
  echo "ERROR: Nelabs project folder was not found:"
  echo "  $PROJECT"
  pause_on_error
  exit 1
fi
cd "$PROJECT" || { echo "ERROR: could not enter $PROJECT"; pause_on_error; exit 1; }

echo "Nelabs startup"
echo "Project: $PROJECT"
echo

# 1) Docker must be running because the Hyperswitch engine and databases use it.
if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: Docker command is not installed or not on PATH."
  pause_on_error
  exit 1
fi

if ! docker info >/dev/null 2>&1; then
  echo "Docker is not running. Starting Docker Desktop..."
  if [ -d "/Applications/Docker.app" ]; then
    open -a Docker
  elif command -v colima >/dev/null 2>&1; then
    colima start || true
  else
    echo "ERROR: Start Docker Desktop manually, then run this file again."
    pause_on_error
    exit 1
  fi

  ready=0
  for _ in $(seq 1 60); do
    if docker info >/dev/null 2>&1; then ready=1; break; fi
    sleep 2
  done
  if [ "$ready" != "1" ]; then
    echo "ERROR: Docker did not become ready within 2 minutes."
    echo "Open Docker Desktop, wait until it says Running, then double-click this file again."
    pause_on_error
    exit 1
  fi
  echo "Docker is ready."
fi

# 2) Build the console UI first so every page has fresh assets after a restart.
if [ -d "$PROJECT/apps/console" ]; then
  echo
  echo "Building console UI..."
  if ! (cd "$PROJECT/apps/console" && npm run build > /tmp/nelabs_console_build.log 2>&1); then
    echo "ERROR: console UI build failed."
    tail -20 /tmp/nelabs_console_build.log 2>/dev/null || true
    pause_on_error
    exit 1
  fi
  echo "Console UI build is ready."
fi

# 3) up.sh starts in the required order: engine -> backend -> console -> storefront.
echo
echo "Starting Nelabs (engine first, then backend, then UI)..."
bash ./up.sh
UP_STATUS=$?
if [ "$UP_STATUS" -ne 0 ]; then
  echo
  echo "ERROR: Nelabs startup failed (exit $UP_STATUS)."
  echo "Read the messages above. Logs: /tmp/platform.log and /tmp/console.log"
  pause_on_error
  exit "$UP_STATUS"
fi

# 4) Confirm backend is ready before opening the UI.
echo
echo "Checking backend readiness..."
backend_ready=0
for _ in $(seq 1 30); do
  if curl -fsS "$BACKEND_URL/ready" >/dev/null 2>&1 && curl -fsS "$CONSOLE_URL/api/health" >/dev/null 2>&1; then
    backend_ready=1
    break
  fi
  sleep 1
done
if [ "$backend_ready" != "1" ]; then
  echo "WARNING: backend/UI health check did not pass yet."
  echo "Try: http://localhost:8787"
  pause_on_error
  exit 1
fi

# 5) Open the console UI only after the backend is healthy.
echo "Backend is ready. Opening Nelabs console UI..."
open "$CONSOLE_URL" >/dev/null 2>&1 || true

echo
echo "Nelabs is ready:"
echo "  Console UI : $CONSOLE_URL"
echo "  Backend    : $BACKEND_URL/health"
echo "  Storefront : $STOREFRONT_URL"
echo
echo "To stop everything later:"
echo "  cd \"$PROJECT\" && bash ./down.sh"
echo
if [ -t 0 ]; then
  read -r -p "Leave this window open if you want to see logs. Press Enter to close..." _
fi
exit 0
