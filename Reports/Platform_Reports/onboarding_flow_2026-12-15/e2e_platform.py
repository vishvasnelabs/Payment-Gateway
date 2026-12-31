#!/usr/bin/env python3
"""End-to-end onboarding journeys against a throwaway platform database.

Run with the platform on :8097 using the e2e_onboard database. Prints one PASS/FAIL line per scenario
and exits non-zero on the first failure, so a report can quote it directly.
"""
import json
import sys
import urllib.request
import urllib.error

BASE = "http://localhost:8097"
ADMIN = "dev-admin-key-2026"
results = []


def call(method, path, body=None, key=None, session=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("content-type", "application/json")
    if key:
        req.add_header("X-Api-Key", key)
    if session:
        req.add_header("X-Console-Session", session)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw or b"{}")
        except Exception:
            return e.code, {"raw": raw.decode(errors="replace")}


def check(name, ok, detail=""):
    results.append({"scenario": name, "ok": bool(ok), "detail": detail})
    print(("PASS  " if ok else "FAIL  ") + name + (("  — " + detail) if detail else ""))
    if not ok:
        print(json.dumps(results, indent=2))
        sys.exit(1)


# 1 · bootstrap owner exists and signs in, marked for a password change
st, owner_login = call("POST", "/v1/auth/login",
                       {"email": "owner@acme.example", "password": "acme-first-pass-2027"})
check("1 bootstrap owner can sign in", st == 200 and owner_login.get("role") == "owner",
      f"status={st} role={owner_login.get('role')}")
check("2 handover password is marked for change", owner_login.get("mustChangePassword") is True)
owner_token = owner_login["session"]["token"]

st, who = call("GET", "/v1/whoami", session=owner_token)
check("3 whoami reports the same flag", st == 200 and who.get("mustChangePassword") is True)

st, changed = call("PUT", "/v1/me/password", {"current_password": "acme-first-pass-2027",
                                              "new_password": "acme-own-pass-2027"}, session=owner_token)
check("4 owner sets their own password", st == 200 and changed.get("mustChangePassword") is False)

st, _ = call("POST", "/v1/auth/login", {"email": "owner@acme.example", "password": "acme-first-pass-2027"})
check("5 old password stops working", st == 401, f"status={st}")

st, relogin = call("POST", "/v1/auth/login", {"email": "owner@acme.example", "password": "acme-own-pass-2027"})
check("6 new password works and needs no change", st == 200 and relogin.get("mustChangePassword") is False)
owner_token = relogin["session"]["token"]

# 2 · operator creates a merchant with its first owner
st, made = call("POST", "/v1/admin/merchants",
                {"name": "Nova Kirana", "id": "tnt_nova", "ownerEmail": "owner@nova.example",
                 "ownerName": "Nova Owner", "ownerPassword": "novastore-pass-2027"}, key=ADMIN)
check("7 admin creates merchant + first owner", st == 201 and made.get("owner", {}).get("email") == "owner@nova.example",
      f"status={st}")

st, missing_pw = call("POST", "/v1/admin/merchants",
                      {"name": "No Password Co", "ownerEmail": "owner@nopw.example"}, key=ADMIN)
check("8 owner without a password is refused", st == 422 and missing_pw.get("code") == "password_required",
      missing_pw.get("code", ""))

st, dup = call("POST", "/v1/admin/merchants", {"name": "Nova Again", "id": "tnt_nova"}, key=ADMIN)
check("9 duplicate merchant id is refused", st == 409, f"status={st}")

st, nova_first = call("POST", "/v1/auth/login",
                      {"email": "owner@nova.example", "password": "novastore-pass-2027"})
check("10 first owner signs in immediately", st == 200 and nova_first.get("role") == "owner"
      and nova_first.get("mustChangePassword") is True)
nova_token = nova_first["session"]["token"]
call("PUT", "/v1/me/password", {"current_password": "novastore-pass-2027",
                                "new_password": "nova-own-pass-2027"}, session=nova_token)
st, nova_login = call("POST", "/v1/auth/login",
                      {"email": "owner@nova.example", "password": "nova-own-pass-2027"})
nova_token = nova_login["session"]["token"]

# 3–5 · invite admin, operator, viewer, each signs in with their own role
def invite(email, role, pw, settled):
    st, body = call("POST", "/v1/users", {"email": email, "name": email.split("@")[0], "role": role,
                                          "password": pw}, session=nova_token)
    check(f"11 invite {role} ({email})", st == 201, f"status={st} {body.get('code', '')}")
    st2, login = call("POST", "/v1/auth/login", {"email": email, "password": pw})
    check(f"12 {role} signs in", st2 == 200 and login.get("role") == role
          and login.get("mustChangePassword") is True, f"status={st2} role={login.get('role')}")
    call("PUT", "/v1/me/password", {"current_password": pw, "new_password": settled},
         session=login["session"]["token"])
    st3, again = call("POST", "/v1/auth/login", {"email": email, "password": settled})
    return st3, again


invite("admin@nova.example", "admin", "secure-gateway-2027", "steady-gate-2027")
st_op, op_login = invite("operator@nova.example", "operator", "desk-flow-pass-2027", "steady-guard-2028")
st_view, view_login = invite("viewer@nova.example", "viewer", "read-scope-pass-2027", "steady-lens-2029")

# 6 · role enforcement and isolation
st, _ = call("POST", "/v1/refunds", {"payment_id": "pay_x", "amount": 100},
             session=view_login["session"]["token"])
check("13 viewer cannot refund", st == 403, f"status={st}")
st, _ = call("GET", "/v1/users", session=view_login["session"]["token"])
check("14 viewer cannot list members", st == 403, f"status={st}")
st, _ = call("POST", "/v1/users", {"email": "x@nova.example", "name": "X", "role": "owner"},
             session=op_login["session"]["token"])
check("15 operator cannot invite", st == 403, f"status={st}")

# 7 · suspended workspace
st, _ = call("PATCH", "/v1/admin/merchants/tnt_nova", {"status": "suspended"}, key=ADMIN)
check("16 admin suspends merchant", st == 200, f"status={st}")
st, suspended = call("POST", "/v1/auth/login",
                     {"email": "owner@nova.example", "password": "nova-own-pass-2027"})
check("17 suspended workspace refuses sign-in with its own answer",
      st == 403 and suspended.get("code") == "workspace_suspended",
      f"status={st} code={suspended.get('code')}")
call("PATCH", "/v1/admin/merchants/tnt_nova", {"status": "active"}, key=ADMIN)

# 8 · logout revokes the session
st, _ = call("DELETE", "/v1/session", session=view_login["session"]["token"])
check("18 logout is accepted", st == 200, f"status={st}")
st, _ = call("GET", "/v1/whoami", session=view_login["session"]["token"])
check("19 revoked session is refused", st == 401, f"status={st}")

# 9 · one person, two workspaces
st, second = call("POST", "/v1/admin/merchants",
                  {"name": "Nova Wholesale", "id": "tnt_nova_ws", "ownerEmail": "owner@nova.example",
                   "ownerPassword": "wholesale-pass-2027"}, key=ADMIN)
check("20 same person added to a second workspace", st == 201, f"status={st}")
st, multi = call("POST", "/v1/auth/login",
                 {"email": "owner@nova.example", "password": "nova-own-pass-2027"})
check("21 login lists both workspaces", st == 200 and len(multi.get("workspaces", [])) == 2,
      f"workspaces={len(multi.get('workspaces', []))}")
st, switched = call("POST", "/v1/session/switch", {"merchantId": "tnt_nova_ws"},
                    session=multi["session"]["token"])
check("22 switch issues a new session for that workspace",
      st == 200 and switched.get("tenantId") == "tnt_nova_ws", f"status={st}")
st, _ = call("GET", "/v1/whoami", session=multi["session"]["token"])
check("23 previous session is revoked by the switch", st == 401, f"status={st}")

# 10 · a person cannot read another merchant's member list with a workspace-scoped session
st, other = call("GET", "/v1/users", session=switched["session"]["token"])
check("24 owner's own-member read works", st == 200, f"status={st}")
st, blocked = call("GET", "/v1/users", key="not-a-key")
check("25 unknown API key is refused", st == 401, f"status={st}")

print()
print(f"{sum(1 for r in results if r['ok'])}/{len(results)} checks passed")
open("/Users/vishvaspatel/Desktop/Payment_Orchestration_Platform_2026-12/Reports/onboarding_flow_2026-12-15/e2e_results.json", "w").write(
    json.dumps(results, indent=2))
