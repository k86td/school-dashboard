"""Assemble les maquettes : insère la barre latérale commune dans chaque *.src.html."""
import pathlib, re
here = pathlib.Path(__file__).parent
side = (here / "_side.html").read_text()
for src in here.glob("*.src.html"):
    html = src.read_text()
    def repl(m):
        on = m.group(1)
        out = side
        for k in "scegmipxaw":
            out = out.replace("{{%s}}" % k, "on" if k == on else "")
        return out
    (here / src.name.replace(".src", "")).write_text(re.sub(r"<!--SIDE:(\w)-->", repl, html))
