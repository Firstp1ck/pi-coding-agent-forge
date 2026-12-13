"""Optional offline browser test. Set UI_COMPARISON_CHROMIUM to a Chromium executable."""

import itertools
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from test_render import PIXEL, ROOT


@unittest.skipUnless(os.getenv("UI_COMPARISON_CHROMIUM"), "No headless Chromium selected")
class ViewerTest(unittest.TestCase):
    def test_matching_pairs(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "pixel.png").write_bytes(PIXEL)
            captures = [
                dict(app=app, page="Review", size=size, theme=theme, variant=variant,
                     before="pixel.png", after="pixel.png", frames=[[0, 0, 100, 10]])
                for app, size, theme, variant in itertools.product(
                    ["Reference", "Dispatch"], ["Phone", "Desktop"],
                    ["Light", "Dark"], ["Standard", "Compact"]
                ) if app == "Reference" or theme == "Light"
            ]
            manifest = root / "input.json"
            manifest.write_text(json.dumps({"captures": captures}), encoding="utf-8")
            report = root / "report.html"
            subprocess.run(
                [sys.executable, ROOT / "scripts/render.py", manifest, report],
                check=True, timeout=10,
            )
            # Execute the controls in the generated document, including its embedded data.
            html = report.read_text(encoding="utf-8").replace("</body>", """
            <script>
              function pick(id, value) {
                const control = document.getElementById(id);
                control.value = value;
                if (control.value !== value || control.hidden) throw Error(id);
                control.dispatchEvent(new Event("change"));
              }
              function expectImages(...parts) {
                const images = document.querySelectorAll("#grid img");
                if (images.length !== parts.length ||
                    parts.some((part, i) => !images[i].alt.includes(part))) throw Error(parts);
              }
              function expectDetail(app, revision, position) {
                const alt = document.querySelector("#detail img").alt;
                if (!document.querySelector("dialog").open || !alt.startsWith(app + " · ") ||
                    !alt.endsWith(" · " + revision) ||
                    document.getElementById("position").textContent !== position)
                  throw Error(alt);
              }
              function arrow(key, shiftKey = false) {
                document.querySelector("dialog").dispatchEvent(
                  new KeyboardEvent("keydown", {key, shiftKey, cancelable: true}));
              }
              expectImages("Reference", "Dispatch");
              document.querySelector("#grid .shot").click();
              expectDetail("Reference", "New", "1 / 2");
              document.querySelector('[aria-label="Previous image"]').click();
              expectDetail("Dispatch", "New", "2 / 2");
              arrow("ArrowLeft", true);
              document.querySelector('[aria-label="Next image"]').click();
              expectDetail("Reference", "Old", "1 / 2");
              arrow("ArrowRight");
              expectDetail("Dispatch", "Old", "2 / 2");
              document.querySelector("#detail .shot").click();
              arrow("ArrowLeft");
              expectDetail("Dispatch", "Old", "2 / 2");
              document.querySelector(".close").click();
              pick("mode", "history");
              document.querySelectorAll("#grid .shot")[2].click();
              expectDetail("Dispatch", "Old", "2 / 2");
              arrow("ArrowLeft");
              expectDetail("Reference", "Old", "1 / 2");
              document.querySelector(".close").click();
              pick("app", "Dispatch");
              expectImages("Old", "New");
              document.querySelector("#grid .shot").click();
              if (document.querySelector("#next").getClientRects().length) throw Error("Single pair");
              arrow("ArrowRight");
              expectDetail("Dispatch", "New", "1 / 1");
              document.querySelector(".close").click();
              pick("mode", "app");
              pick("left", "Dispatch");
              expectImages("Dispatch", "Reference");
              document.querySelector("#grid .shot").click();
              arrow("ArrowRight");
              expectDetail("Reference", "New", "2 / 2");
              document.querySelector(".close").click();
              pick("revision", "Old");
              expectImages("Old", "Old");
              pick("mode", "size");
              expectImages("Phone", "Desktop");
              pick("mode", "variant");
              expectImages("Standard", "Compact");
              pick("mode", "theme");
              expectImages("Reference · Review · Phone · Light", "Reference · Review · Phone · Dark");
              document.body.dataset.checked = "yes";
            </script></body>""")
            report.write_text(html, encoding="utf-8")
            result = subprocess.run(
                [os.environ["UI_COMPARISON_CHROMIUM"], "--headless", "--no-first-run",
                 "--disable-background-networking", f"--user-data-dir={root / 'profile'}",
                 "--dump-dom", report.as_uri()],
                capture_output=True, text=True, check=True, timeout=25,
            )
            self.assertIn('data-checked="yes"', result.stdout, result.stderr[-500:])
