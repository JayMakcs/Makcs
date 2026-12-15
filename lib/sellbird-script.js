// Het koppelscript voor Sellbird (Connecties → Sellbird). Wordt per download gemaakt, met de klantenlijst van dat moment.
// Het script verandert drie dingen in de eigen Sellbird-installatie:
//  1. Sellbird mag zich tonen binnen Makcs (alleen dit adres; elke andere website blijft geweigerd).
//  2. Alle Makcs-klanten komen op Sellbirds "niet benaderen"-lijst (compliance.do_not_contact): overslaan en nooit mailen.
//  3. Het scherm van Sellbird in het Nederlands (sellbird/web/nl.js, zie lib/sellbird-nl.js).
import { nlScript } from './sellbird-nl.js';

export function sellbirdScript(list, origin) {
  const nl = Buffer.from(nlScript(), 'utf8').toString('base64');
  const made = new Date().toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam' });
  return String.raw`#!/usr/bin/env python3
# Makcs + Sellbird - gemaakt door Makcs op ${made}
#
# Draai dit in je Sellbird-map, met de Python van Sellbird (de .venv):
#     python makcs-sellbird.txt
# of geef de map mee:
#     python makcs-sellbird.txt /pad/naar/sellbird
#
# Wat het doet:
#  1. Sellbird mag zich tonen binnen ${origin} (Connecties > Sellbird). Andere websites blijven geweigerd.
#  2. Alle klanten uit Makcs (${list.length} domeinen en adressen) komen op de niet-benaderen-lijst van Sellbird:
#     Sellbird slaat die bedrijven over en mailt ze nooit. Draai het script opnieuw als er klanten bij zijn gekomen.
#  3. Sellbird in het Nederlands (het scherm; je mails en gegevens blijven zoals ze zijn).
# Van elk bestand dat verandert, blijft een reservekopie staan (.voor-makcs).
import base64
import shutil
import re
import sys
from pathlib import Path

MAKCS = "${origin}"
KLANTEN = ${JSON.stringify(list, null, 1)}
NL_JS = "${nl}"
MARK = "# makcs: inbedden toegestaan"


def stop(msg):
    print("\n  " + msg + "\n")
    sys.exit(1)


def backup(path):
    b = path.with_name(path.name + ".voor-makcs")
    if not b.exists():
        shutil.copy2(path, b)


def inbedden(root):
    f = root / "sellbird" / "dashboard_auth.py"
    if not f.exists():
        stop("Dit is geen Sellbird-map (sellbird/dashboard_auth.py ontbreekt). Ga eerst naar je Sellbird-map.")
    s = f.read_text(encoding="utf-8")
    if MARK in s:
        old = s[s.index("frame-ancestors "):].split("\"", 1)[0]
        s2 = s.replace(old, "frame-ancestors " + MAKCS)
        if s2 != s:
            f.write_text(s2, encoding="utf-8")
            print("  1. Sellbird mag nu getoond worden in " + MAKCS + ".")
        else:
            print("  1. Sellbird mag al getoond worden in Makcs.")
        return False
    changes = [
        ('    (b"x-frame-options", b"DENY"),\n', "    " + MARK + "\n"),
        ("frame-ancestors 'none'", "frame-ancestors " + MAKCS),
        ('and headers.get("sec-fetch-dest", [""])[0] == "document")',
         'and headers.get("sec-fetch-dest", [""])[0] in ("document", "iframe"))'),
    ]
    for old, _ in changes:
        if s.count(old) != 1:
            stop("Deze Sellbird-versie wijkt af; het script kan hem niet veilig aanpassen. Vraag in Makcs om een nieuw script.")
    for old, new in changes:
        s = s.replace(old, new)
    backup(f)
    f.write_text(s, encoding="utf-8")
    print("  1. Sellbird mag nu getoond worden in " + MAKCS + ".")
    return True


def add_entries(text, new):
    # Alleen de lijst compliance > do_not_contact aanvullen; de rest van het bestand (en de uitleg erin) blijft staan.
    lines = text.split("\n")
    items = ["    - \"" + k + "\"" for k in new]
    comp = next((i for i, l in enumerate(lines) if l.rstrip() == "compliance:"), None)
    if comp is None:
        return text.rstrip("\n") + "\ncompliance:\n  do_not_contact:\n" + "\n".join(items) + "\n"
    end = next((i for i in range(comp + 1, len(lines)) if lines[i].strip() and not lines[i].startswith((" ", "#"))), len(lines))
    key = next((i for i in range(comp + 1, end) if lines[i].lstrip().startswith("do_not_contact:") and not lines[i].lstrip().startswith("#")), None)
    if key is None:
        return "\n".join(lines[:comp + 1] + ["  do_not_contact:"] + items + lines[comp + 1:])
    indent = lines[key][:len(lines[key]) - len(lines[key].lstrip())]
    rest = lines[key].split(":", 1)[1].strip()
    if rest and rest != "[]":
        import yaml
        old = yaml.safe_load(rest) or []
        old = [old] if isinstance(old, str) else list(old)
        block = [indent + "do_not_contact:"] + [indent + "  - \"" + str(x) + "\"" for x in old]
        return "\n".join(lines[:key] + block + [indent + "  - \"" + k + "\"" for k in new] + lines[key + 1:])
    last = key
    for i in range(key + 1, end):
        st = lines[i].strip()
        if st.startswith("- "):
            last = i
        elif st and not st.startswith("#"):
            break
    lines[key] = indent + "do_not_contact:"
    return "\n".join(lines[:last + 1] + [indent + "  - \"" + k + "\"" for k in new] + lines[last + 1:])


def klanten(root):
    try:
        import yaml
        sys.path.insert(0, str(root))
        from sellbird.gate import do_not_contact_entries
    except Exception:
        stop("Start dit met de Python van Sellbird (eerst: source .venv/bin/activate, of op Windows .venv\\Scripts\\activate).")
    path = None
    try:
        from sellbird.config import _find_config_file
        path = Path(_find_config_file())
    except Exception:
        for name in ("sellbird.local.yaml", "sellbird.yaml"):
            if (root / name).exists():
                path = root / name
                break
    if path is None or not path.exists():
        stop("Geen sellbird.yaml gevonden. Draai eerst: sellbird setup")
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    comp = data.get("compliance") or {}
    cur = comp.get("do_not_contact") or []
    if isinstance(cur, str):
        cur = [cur]
    have = set(str(x).strip().lower() for x in cur)
    new = []
    for k in KLANTEN:
        if k in have:
            continue
        try:
            if do_not_contact_entries(k):
                new.append(k)
        except Exception:
            pass
    if not new:
        print("  2. Alle " + str(len(KLANTEN)) + " klanten stonden al op de niet-benaderen-lijst (" + path.name + ").")
        return
    text = path.read_text(encoding="utf-8")
    out = add_entries(text, new)
    check = (yaml.safe_load(out) or {}).get("compliance") or {}
    if not set(new) <= set(check.get("do_not_contact") or []):
        stop("Kon " + path.name + " niet veilig aanpassen. Zet de klanten met de hand onder compliance > do_not_contact.")
    backup(path)
    path.write_text(out, encoding="utf-8")
    print("  2. " + str(len(new)) + (" klant" if len(new) == 1 else " klanten") + " erbij gezet op de niet-benaderen-lijst (" + path.name + "). Sellbird slaat ze over.")


def vertalen(root):
    web = root / "sellbird" / "web"
    index = web / "index.html"
    app = web / "app.js"
    if not index.exists():
        print("  3. Vertalen overgeslagen (sellbird/web/index.html niet gevonden).")
        return
    (web / "nl.js").write_text(base64.b64decode(NL_JS).decode("utf-8"), encoding="utf-8")
    s = index.read_text(encoding="utf-8")
    tag = '<script src="/static/nl.js"></script>'
    if tag not in s:
        anchor = '<script src="/static/app.js"></script>'
        if s.count(anchor) != 1:
            print("  3. Vertalen lukte niet: deze Sellbird-versie wijkt af.")
            return
        backup(index)
        s = s.replace(anchor, tag + "\n" + anchor).replace('<html lang="en"', '<html lang="nl"')
        index.write_text(s, encoding="utf-8")
    if app.exists():
        a = app.read_text(encoding="utf-8")
        b = a.replace("'en-US'", "'nl-NL'")
        b = re.sub(r"(toLocale(?:Date|Time)?String)\((undefined)?(?=[,)])", lambda m: m.group(1) + "('nl-NL'", b)
        if b != a:
            backup(app)
            app.write_text(b, encoding="utf-8")
    print("  3. Sellbird staat in het Nederlands (ververs de pagina in Makcs).")


def main():
    root = Path(sys.argv[1]).expanduser().resolve() if len(sys.argv) > 1 else Path.cwd()
    print("\n  Makcs + Sellbird (" + str(root) + ")")
    changed = inbedden(root)
    klanten(root)
    vertalen(root)
    if changed:
        print("\n  Klaar. Start Sellbird opnieuw (stop 'sellbird dashboard' met Ctrl+C en start het weer),")
        print("  open dan in Makcs: Connecties > Sellbird.\n")
    else:
        print("\n  Klaar. Open in Makcs: Connecties > Sellbird.\n")


main()
`;
}
