#!/usr/bin/env bash
# Proof that the boundary is mutual, not one-way.
#   1. client with a valid cert  → handshake succeeds, server sees the client CN
#   2. server cert verifies against the CA
#   3. client with no cert       → handshake refused by the server
set -uo pipefail
cd "$(dirname "$0")/.."
C=certs
[ -f "$C/ca.crt" ] || { echo "  FAIL run gen_certs.sh first"; exit 1; }
fail=0

echo -n "  server cert chains to CA: "; openssl verify -CAfile "$C/ca.crt" "$C/engine-server.crt" >/dev/null 2>&1 && echo ok || { echo FAIL; fail=1; }
echo -n "  client cert chains to CA: "; openssl verify -CAfile "$C/ca.crt" "$C/platform-client.crt" >/dev/null 2>&1 && echo ok || { echo FAIL; fail=1; }

python3 - "$C" <<'PY'
import ssl, socket, threading, sys, os
C = sys.argv[1]
srv_ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
srv_ctx.load_cert_chain(f"{C}/engine-server.crt", f"{C}/engine-server.key")
srv_ctx.load_verify_locations(f"{C}/ca.crt")
srv_ctx.verify_mode = ssl.CERT_REQUIRED          # the server demands a client cert
srv_ctx.check_hostname = False

seen = {}
def serve(sock, once):
    try:
        conn, _ = sock.accept()
        tls = srv_ctx.wrap_socket(conn, server_side=True)
        seen["cn"] = dict(x[0] for x in tls.getpeercert()["subject"]).get("commonName")
        tls.send(b"hello")
        tls.close()
    except Exception as e:
        seen["err"] = type(e).__name__
    if once:
        sock.close()

def run(client_cert):
    s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(("127.0.0.1", 0)); s.listen(1); port = s.getsockname()[1]
    t = threading.Thread(target=serve, args=(s, True)); t.start()
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.load_verify_locations(f"{C}/ca.crt")
    ctx.check_hostname = False
    if client_cert:
        ctx.load_cert_chain(f"{C}/platform-client.crt", f"{C}/platform-client.key")
    result = None
    try:
        c = ctx.wrap_socket(socket.create_connection(("127.0.0.1", port), timeout=5), server_hostname="engine.internal")
        result = c.recv(16).decode(); c.close()
    except Exception as e:
        result = f"refused:{type(e).__name__}"
    t.join(5)
    return result, seen.get("cn"), seen.get("err")

r1, cn, _ = run(True)
print(f"  platform→engine with client cert: {'ok' if r1 == 'hello' else r1} · server saw CN={cn}")
r2, _, err2 = run(False)
print(f"  platform→engine without client cert: {'REFUSED (correct)' if 'refused' in str(r2) else 'ACCEPTED — WRONG'}")
sys.exit(0 if (r1 == "hello" and cn == "platform.internal" and "refused" in str(r2)) else 1)
PY
rc=$?; [ $rc -ne 0 ] && fail=1

[ $fail -eq 0 ] && echo "  mTLS verified in both directions" || echo "  mTLS FAILED"
exit $fail
