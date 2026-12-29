"""Met à jour et affiche TODO.md. Usage : python scripts/todo.py show | set <N°> <non-commence|en-cours|termine> [commit]
Bibliothèque standard uniquement ; lancée via `make todo ARGS="..."` (conteneur Python éphémère)."""
import datetime, pathlib, re, sys

FILE = (
    pathlib.Path(__file__).resolve().parent / "TODO.md"
    if (pathlib.Path(__file__).resolve().parent / "TODO.md").exists()
    else pathlib.Path(__file__).resolve().parents[1] / "TODO.md"
)
LABEL = {"non-commence": "non commencé", "en-cours": "en cours", "termine": "terminé"}


def load():
    return FILE.read_text(encoding="utf-8").split("\n")


def show():
    lines, rows = load(), []
    for l in lines:
        m = re.match(r"\| (\d\d) \| (.*?) \| `.*?` \| (.*?) \|", l)
        if m:
            rows.append(m.groups())
    done = sum(1 for r in rows if r[2] == "terminé")
    for n, title, status in rows:
        print(f"{n}  {status:<14} {title}")
    print(f"\nAvancement : {done}/{len(rows)} étapes terminées")
    cur = [r[0] for r in rows if r[2] == "en cours"]
    print("En cours :", ", ".join(cur) if cur else "aucune")


def set_status(n, key, commit=""):
    if key not in LABEL:
        sys.exit("statut inconnu : " + key)
    status, today = LABEL[key], datetime.date.today().isoformat()
    lines, in_section = load(), False
    if key == "en-cours":
        for l in lines:
            m = re.match(r"\| (\d\d) \| .*? \| `.*?` \| en cours \|", l)
            if m and m.group(1) != n:
                sys.exit(f"l'étape {m.group(1)} est déjà en cours : la terminer d'abord")
    for i, l in enumerate(lines):
        if re.match(rf"\| {n} \|", l):
            c = l.split("|")
            c[4] = f" {status} "
            if key == "en-cours" and not c[5].strip():
                c[5] = f" {today} "
            if key == "termine":
                c[6] = f" {today} "
                if commit:
                    c[7] = f" {commit} "
            lines[i] = "|".join(c)
        if l.startswith("## "):
            in_section = l.startswith(f"## {n} ")
        if in_section and l.startswith("**Statut :"):
            lines[i] = f"**Statut : {status}**"
    FILE.write_text("\n".join(lines), encoding="utf-8")
    show()


if __name__ == "__main__":
    a = sys.argv[1:]
    if not a or a[0] == "show":
        show()
    elif a[0] == "set" and len(a) >= 3:
        set_status(a[1].zfill(2), a[2], a[3] if len(a) > 3 else "")
    else:
        sys.exit(__doc__)
