#!/usr/bin/env bash
# Service certificates for the platform→engine boundary.
# mTLS in both directions: each side presents a certificate, each side verifies
# the other against the same CA. Generated locally, never committed.
set -euo pipefail
cd "$(dirname "$0")/.."
DIR="certs"; mkdir -p "$DIR"; cd "$DIR"

[ -f ca.crt ] && { echo "  certs already present — delete infra/certs to regenerate"; exit 0; }

DAYS="${DAYS:-365}"
openssl req -x509 -newkey rsa:4096 -sha256 -days "$DAYS" -nodes \
  -keyout ca.key -out ca.crt -subj "/CN=nelabs-platform-ca" \
  -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" 2>/dev/null

issue() { # name, CN, client|server
  openssl req -newkey rsa:2048 -sha256 -nodes -keyout "$1.key" -out "$1.csr" -subj "/CN=$2" 2>/dev/null
  printf 'subjectAltName=DNS:%s\nextendedKeyUsage=%s\nkeyUsage=critical,digitalSignature,keyEncipherment\n' \
    "$2" "$([ "$3" = server ] && echo serverAuth || echo clientAuth)" > "$1.ext"
  openssl x509 -req -in "$1.csr" -CA ca.crt -CAkey ca.key -CAcreateserial \
    -out "$1.crt" -days "$DAYS" -sha256 -extfile "$1.ext" 2>/dev/null
  rm -f "$1.csr" "$1.ext"
}

issue engine-server engine.internal server
issue platform-client platform.internal client

chmod 600 ./*.key
echo "  issued: ca.crt · engine-server.crt · platform-client.crt (keys mode 600)"
