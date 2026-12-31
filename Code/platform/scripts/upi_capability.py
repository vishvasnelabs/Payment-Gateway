#!/usr/bin/env python3
"""P7 7.1 — UPI capability matrix, three sources, one row per connector.

Source-scanning alone is not trustworthy: Paytm and PhonePe serve UPI through the
Unified Connector Service, so their connector modules contain no UPI code and a
naive grep reports "absent" for a flow the engine declares. This asks the engine
what it supports, checks the connector configs, and records where the code lives.

Requires a running engine and an API key:
    ENGINE_KEY=snd_... python3 scripts/upi_capability.py
Exits non-zero rather than writing a partial matrix it could not verify.
"""
import csv
import json
import os
import re
import sys
import urllib.request

ENGINE = os.environ.get("ENGINE_DIR", os.path.expanduser("~/hyperswitch"))
URL = os.environ.get("ENGINE_URL", "http://localhost:8080") + "/feature_matrix"
KEY = os.environ.get("ENGINE_KEY", "")
OUT = os.environ.get("OUT_CSV", "docs/UPI_CAPABILITY_MATRIX.csv")
TOMLS = ["sandbox", "production", "development"]


def fetch_matrix():
    if not KEY:
        sys.stderr.write("ENGINE_KEY is required — refusing to guess a capability matrix\n")
        sys.exit(2)
    req = urllib.request.Request(URL, headers={"api-key": KEY})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.load(r)
    except Exception as e:  # noqa: BLE001
        sys.stderr.write(f"could not read {URL}: {e}\n")
        sys.exit(2)


def configured_flows():
    """What crates/connector_configs/toml says, per connector, per UPI flow."""
    out = {}
    for name in TOMLS:
        path = os.path.join(ENGINE, "crates/connector_configs/toml", f"{name}.toml")
        if not os.path.exists(path):
            continue
        section = None
        for line in open(path, encoding="utf-8", errors="ignore"):
            m = re.match(r"^\[([a-z0-9_]+)(?:\.|])", line.strip())
            if m:
                section = m.group(1) if not line.strip().startswith("[[") else section
            if line.strip().startswith("[") and not line.strip().startswith("[["):
                mm = re.match(r"^\[([a-z0-9_]+)\]", line.strip())
                if mm:
                    section = mm.group(1)
            if 'payment_method_type = "upi_' in line and section:
                flow = line.split('"')[1].replace("upi_", "")
                out.setdefault(section, set()).add(flow)
    return out


def _read(path):
    try:
        return open(path, encoding="utf-8", errors="ignore").read()
    except OSError:
        return ""


def transformer_source(connector):
    """ONLY the request transformers. A `SUPPORTED_PAYMENT_METHODS` block in the
    module file is a declaration, not an implementation — counting it is how a
    connector with no UPI code gets reported as supporting UPI."""
    d = os.path.join(ENGINE, "crates/hyperswitch_connectors/src/connectors", connector)
    if not os.path.isdir(d):
        return ""
    blob = ""
    for root, _dirs, files in os.walk(d):
        for f in files:
            if f.endswith(".rs"):
                blob += _read(os.path.join(root, f))
    return blob


def implementation(connector):
    """Per-flow: handled | refused | none, judged from transformer code only."""
    blob = transformer_source(connector)
    out = {}
    for flow, token in (("collect", "UpiCollect"), ("intent", "UpiIntent"), ("qr", "UpiQr")):
        state = "none"
        for m in re.finditer(token, blob):
            window = blob[max(0, m.start() - 400):m.start() + 400]
            if "NotImplemented" in window:
                state = "refused" if state == "none" else state
            else:
                state = "handled"
                break
        out[flow] = state
    if all(v == "none" for v in out.values()):
        # No transformer code at all. If the engine still declares UPI, the flow is
        # served elsewhere — in this build, the Unified Connector Service.
        module = _read(os.path.join(ENGINE, "crates/hyperswitch_connectors/src/connectors", connector + ".rs"))
        declares = "UpiCollect" in module or "UpiIntent" in module
        out = {f: ("ucs" if declares else "none") for f in out}
    return out


def main():
    matrix = fetch_matrix()
    items = matrix if isinstance(matrix, list) else matrix.get("connectors") or matrix.get("data") or []
    configured = configured_flows()

    rows = []
    for c in items:
        name = (c.get("name") or "").lower()
        if not name:
            continue
        flows = {p.get("payment_method_type") for p in (c.get("supported_payment_methods") or [])
                 if p.get("payment_method") == "upi"}
        cfg = configured.get(name, set())
        if not flows and not cfg:
            continue
        impl = implementation(name)
        row = {"connector": name}
        for flow in ("collect", "intent", "qr"):
            row[f"{flow}_matrix"] = "yes" if f"upi_{flow}" in flows else "no"
            row[f"{flow}_config"] = "yes" if flow in cfg else "no"
            # Code can exist for a flow the engine will not accept (iatapay maps
            # UpiQr data, but upi_qr is declared nowhere). Say so rather than
            # implying the flow is reachable.
            exposed = row[f"{flow}_matrix"] == "yes" or row[f"{flow}_config"] == "yes"
            soft = impl[flow] in ("handled", "ucs")
            row[f"{flow}_impl"] = impl[flow] if exposed or not soft else f"{impl[flow]}-unexposed"
        rows.append(row)

    if not rows:
        sys.stderr.write("engine returned no UPI-capable connectors — refusing to write an empty matrix\n")
        sys.exit(2)

    fields = ["connector",
              "collect_matrix", "collect_config", "collect_impl",
              "intent_matrix", "intent_config", "intent_impl",
              "qr_matrix", "qr_config", "qr_impl"]
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)

    print(f"connectors with any UPI claim : {len(rows)}")
    for flow in ("collect", "intent", "qr"):
        declared = [r["connector"] for r in rows if r[f"{flow}_matrix"] == "yes"]
        print(f"  upi_{flow:8} declared in matrix: {', '.join(declared) or 'NONE'}")
    print()
    for r in rows:
        print(f"  {r['connector']:12} "
              f"collect={r['collect_matrix']}/{r['collect_config']}/{r['collect_impl']:8} "
              f"intent={r['intent_matrix']}/{r['intent_config']}/{r['intent_impl']:8} "
              f"qr={r['qr_matrix']}/{r['qr_config']}/{r['qr_impl']}")
    print(f"\nmatrix -> {OUT}")


if __name__ == "__main__":
    main()
