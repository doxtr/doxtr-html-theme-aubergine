"""Integration tests for doxtr-html-theme-aubergine and build-time search index."""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

from doxtr_theme_core import get_contrast_ratio


def _build_sphinx(srcdir: Path, outdir: Path) -> None:
    subprocess.run(
        [
            sys.executable,
            "-m",
            "sphinx",
            "-b",
            "html",
            "-d",
            str(outdir.parent / "doctrees"),
            str(srcdir),
            str(outdir),
        ],
        check=True,
        capture_output=True,
        text=True,
    )


def test_aubergine_html_theme_build_tokens_modal_and_smart_search(tmp_path: Path) -> None:
    src = tmp_path / "src"
    out = tmp_path / "out"
    src.mkdir()

    (src / "conf.py").write_text(
        """
extensions = ["doxtr_theme_aubergine"]
project = "Aubergine Docs"
""",
        encoding="utf-8",
    )
    (src / "index.rst").write_text(
        """
Aubergine Guide
===============

.. toctree::
   :maxdepth: 2

   brewing
   heritage
""",
        encoding="utf-8",
    )
    (src / "brewing.rst").write_text(
        """
Brewing Traditions
==================

Bavarian Purity
---------------

Craft beer brewed across southern Germany showcases pure ingredients.

Far exports send craft beer through many ports before reaching northern Germany.
""",
        encoding="utf-8",
    )
    (src / "heritage.rst").write_text(
        """
Heritage Notes
==============

König und Straße
----------------

Der König besuchte ein altes Café an der Schlossstraße.

.. stylebox:: custom-aub
   :title: Aubergine Callout
   :tone: info

   Palette in black, blue, orange, and violet.

.. code-block:: python

   # Comment in light and dark mode
   def answer(value: int = 42) -> str:
       return f"aubergine-{value}"
""",
        encoding="utf-8",
    )

    _build_sphinx(src, out)

    index_html = (out / "index.html").read_text(encoding="utf-8")
    heritage_html = (out / "heritage.html").read_text(encoding="utf-8")
    tokens_css = (out / "_static" / "doxtr-tokens.css").read_text(encoding="utf-8")
    aub_css = (out / "_static" / "doxtr-aubergine.css").read_text(encoding="utf-8")
    search_js = out / "_static" / "doxtr-search.js"
    search_json = out / "_static" / "doxtr-search-index.json"

    assert search_js.is_file()
    assert search_json.is_file()
    assert "doxtr-tokens.css" in index_html
    assert "doxtr-core.css" in index_html
    assert "doxtr-aubergine.css" in index_html
    assert index_html.index("doxtr-core.css") < index_html.index("doxtr-aubergine.css")
    assert "--dd-primary: #5B21B6;" in tokens_css
    assert "--dd-secondary: #1D4ED8;" in tokens_css
    accent_m = re.search(r"--dd-accent:\s*(#[0-9A-Fa-f]{6});", tokens_css)
    assert accent_m is not None
    accent_hex = accent_m.group(1)
    for surface_bg in ("#FFFFFF", "#FAF8FC", "#F2ECF9"):
        assert get_contrast_ratio(accent_hex, surface_bg) >= 4.5
    assert "Ubuntu Sans" in tokens_css
    assert "doxtr-search-modal" in index_html
    assert 'closedby="any"' in index_html
    assert 'role="dialog"' not in index_html
    assert "in oklch" not in aub_css
    assert "Aubergine Callout" in heritage_html
    assert "pygments_dark_css" in index_html

    for pyg_name, bg_default in (("pygments.css", "#FAF8FC"), ("pygments_dark.css", "#1A1721")):
        pyg_css = (out / "_static" / pyg_name).read_text(encoding="utf-8")
        assert "var(--dd-code-bg, var(--dd-surface))" in pyg_css
        for sel, body in re.findall(r"([^{}]+)\{([^{}]*)\}", pyg_css):
            if sel.strip() == ".highlight":
                continue
            bg_m = re.search(r"background(?:-color)?:\s*(#[0-9A-Fa-f]{3,6})", body)
            bg = bg_m.group(1) if bg_m else bg_default
            for fg in re.findall(r"(?<![-\w])color:\s*(#[0-9A-Fa-f]{3,6})", body):
                assert get_contrast_ratio(fg, bg) >= 4.5, f"{pyg_name} {sel} {fg} on {bg}"

    modal_match = re.search(r"<dialog\b[^>]*doxtr-search-modal[^>]*>", index_html, re.DOTALL)
    assert modal_match is not None and "aria-modal" not in modal_match.group(0)

    # Verify real build-time positional index with Node engine
    payload = json.loads(search_json.read_text(encoding="utf-8"))
    assert "konig" in payload["postings"]
    assert "koenig" in payload["postings"]
    assert "strasse" not in payload["postings"] or "schlossstrasse" in payload["postings"]
    assert "cafe" in payload["postings"]

    node_script = """
const fs = require("node:fs");
const search = require(process.argv[1]);
const idx = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const r1 = search.searchIndex(idx, "konig");
const r2 = search.searchIndex(idx, "koenig");
const r3 = search.searchIndex(idx, "beer NEAR/5 Germany");
const r4 = search.searchIndex(idx, "cafe AND schlossstrasse");
console.log(JSON.stringify({r1, r2, r3, r4}));
"""
    proc = subprocess.run(
        ["node", "-e", node_script, str(search_js), str(search_json)],
        check=True,
        capture_output=True,
        text=True,
    )
    res = json.loads(proc.stdout)
    assert len(res["r1"]) >= 1 and any("heritage.html" in r["url"] for r in res["r1"])
    assert len(res["r2"]) >= 1 and any("heritage.html" in r["url"] for r in res["r2"])
    assert len(res["r3"]) == 1 and "brewing.html" in res["r3"][0]["url"]
    assert len(res["r4"]) == 1 and "heritage.html" in res["r4"][0]["url"]

    # Incremental rebuild of one page retains unchanged pages in the search index
    (src / "brewing.rst").write_text(
        (src / "brewing.rst").read_text(encoding="utf-8") + "\nUpdated note.\n",
        encoding="utf-8",
    )
    _build_sphinx(src, out)
    payload2 = json.loads(search_json.read_text(encoding="utf-8"))
    urls2 = {d["url"] for d in payload2["docs"]}
    assert any("heritage.html" in u for u in urls2)
    assert any("brewing.html" in u for u in urls2)
    assert "konig" in payload2["postings"]


def test_aubergine_search_keyboard_nav_and_light_dark_images(tmp_path: Path) -> None:
    from PIL import Image

    src = tmp_path / "src"
    out = tmp_path / "out"
    (src / "img").mkdir(parents=True)

    # Grayscale transparent line-art + user-provided dark image + light-dark SVG
    line = Image.new("RGBA", (40, 40), (0, 0, 0, 0))
    for x in range(10, 30):
        for y in range(10, 30):
            line.putpixel((x, y), (10, 10, 10, 255))
    line.save(src / "img" / "aub-line.png")
    Image.new("RGB", (40, 40), (245, 245, 245)).save(src / "img" / "hero.png")
    Image.new("RGB", (40, 40), (45, 10, 60)).save(src / "img" / "hero-dark.png")
    (src / "img" / "vec.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" style="color-scheme: light dark;">'
        '<rect style="fill: light-dark(#FAF8FC, #111015);"/></svg>',
        encoding="utf-8",
    )

    (src / "conf.py").write_text(
        """
extensions = ["doxtr_theme_aubergine"]
project = "Aubergine Nav & Images"
""",
        encoding="utf-8",
    )
    (src / "index.rst").write_text(
        """
Home
====

.. image:: img/aub-line.png

.. image:: img/hero.png

.. image:: img/vec.svg
""",
        encoding="utf-8",
    )

    _build_sphinx(src, out)

    index_html = (out / "index.html").read_text(encoding="utf-8")
    search_html = (out / "search.html").read_text(encoding="utf-8")

    # Search submit buttons must have tabindex="-1" so Tab jumps directly from search bar to results
    assert re.search(r'<button[^>]*class="doxtr-btn doxtr-btn-primary"[^>]*tabindex="-1"', index_html)
    assert re.search(r'<button[^>]*class="doxtr-btn doxtr-btn-primary"[^>]*tabindex="-1"', search_html)

    # Aubergine inherited light/dark image pipeline cleanly
    assert (out / "_images" / "aub-line-dark.png").is_file()
    assert (out / "_images" / "hero-dark.png").is_file()
    assert (out / "_images" / "vec-light.svg").is_file()
    assert (out / "_images" / "vec-dark.svg").is_file()
    assert 'data-doxtr-dark-src="_images/aub-line-dark.png"' in index_html
    assert 'data-doxtr-dark-src="_images/hero-dark.png"' in index_html
    assert 'data-doxtr-dark-src="_images/vec-dark.svg"' in index_html
    assert 'document.querySelectorAll("[data-doxtr-dark-src]")' in index_html


def test_aubergine_top_nav_parts_chapters_and_layout_controls(tmp_path: Path) -> None:
    # Case A: Project configured with latex_toplevel_sectioning = "part"
    src_parts = tmp_path / "parts_src"
    out_parts = tmp_path / "parts_out"
    (src_parts / "part_b").mkdir(parents=True)

    (src_parts / "conf.py").write_text(
        """
extensions = ["doxtr_theme_aubergine"]
project = "Parts Demo"
latex_toplevel_sectioning = "part"
""",
        encoding="utf-8",
    )
    (src_parts / "index.rst").write_text(
        """
Parts Home
==========

.. toctree::
   :maxdepth: 3

   part_a
   part_b/part_b
   part_c
""",
        encoding="utf-8",
    )
    (src_parts / "part_a.rst").write_text("Part Alpha\n==========\n\nAlpha body.\n", encoding="utf-8")
    (src_parts / "part_b" / "part_b.rst").write_text(
        """
Part Beta
=========

.. toctree::
   :maxdepth: 2

   chapter_b1
""",
        encoding="utf-8",
    )
    (src_parts / "part_b" / "chapter_b1.rst").write_text(
        """
Chapter B1
==========

First Subsection
----------------

Sub content.

Second Subsection
-----------------

More content.
""",
        encoding="utf-8",
    )
    (src_parts / "part_c.rst").write_text("Part Gamma\n==========\n\nGamma body.\n", encoding="utf-8")

    _build_sphinx(src_parts, out_parts)

    index_html = (out_parts / "index.html").read_text(encoding="utf-8")
    part_b_html = (out_parts / "part_b" / "part_b.html").read_text(encoding="utf-8")
    chap_html = (out_parts / "part_b" / "chapter_b1.html").read_text(encoding="utf-8")
    search_html = (out_parts / "search.html").read_text(encoding="utf-8")

    assert (out_parts / "_static" / "doxtr-nav.js").is_file()
    assert "doxtr-nav.js" in index_html
    assert 'data-doxtr-nav-kind="part"' in index_html
    assert "data-doxtr-top-nav-more" in index_html
    assert "data-doxtr-top-nav-dropdown" in index_html

    # Verify ordered Home + Parts inside top nav list
    nav_list_m = re.search(
        r'data-doxtr-top-nav-list[^>]*>(.*?)</div>\s*<div class="doxtr-top-nav-more"',
        index_html,
        re.DOTALL,
    )
    assert nav_list_m is not None
    link_labels = re.findall(r"<a\b[^>]*>(.*?)</a>", nav_list_m.group(1), re.DOTALL)
    assert [re.sub(r"\s+", " ", t).strip() for t in link_labels] == [
        "Home",
        "Part Alpha",
        "Part Beta",
        "Part Gamma",
    ]

    # On Part Beta's own page, Part Beta is current; on Chapter B1, Part Beta is active ancestor
    assert re.search(
        r'<a[^>]*class="doxtr-top-nav-item is-active"[^>]*aria-current="page"[^>]*>Part Beta</a>',
        part_b_html,
    )
    assert re.search(
        r'<a[^>]*class="doxtr-top-nav-item is-active"[^>]*href="part_b\.html"[^>]*data-active="true"[^>]*>Part Beta</a>',
        chap_html,
    )

    # Sidebar fold & full-width buttons present cleanly
    assert "data-doxtr-width-toggle" in chap_html
    assert "data-doxtr-toggle-left-sidebar" in chap_html
    assert "data-doxtr-toggle-right-sidebar" in chap_html
    assert 'data-has-left="true" data-has-right="true"' in chap_html
    assert 'data-has-left="true" data-has-right="false"' in search_html
    assert "data-doxtr-toggle-right-sidebar" not in search_html

    # Case B: No latex_toplevel_sectioning -> Chapters become top-level header items
    src_chaps = tmp_path / "chaps_src"
    out_chaps = tmp_path / "chaps_out"
    src_chaps.mkdir()
    (src_chaps / "conf.py").write_text(
        'extensions = ["doxtr_theme_aubergine"]\nproject = "Chapters Demo"\n',
        encoding="utf-8",
    )
    (src_chaps / "index.rst").write_text(
        """
Chapters Home
=============

.. toctree::
   :maxdepth: 2

   ch1
   ch2
   ch3
   ch4
   ch5
""",
        encoding="utf-8",
    )
    for i in range(1, 6):
        (src_chaps / f"ch{i}.rst").write_text(f"Chapter {i}\n=========\n\nBody {i}.\n", encoding="utf-8")

    _build_sphinx(src_chaps, out_chaps)
    chaps_index = (out_chaps / "index.html").read_text(encoding="utf-8")
    assert 'data-doxtr-nav-kind="chapter"' in chaps_index
    chaps_list_m = re.search(
        r'data-doxtr-top-nav-list[^>]*>(.*?)</div>\s*<div class="doxtr-top-nav-more"',
        chaps_index,
        re.DOTALL,
    )
    assert chaps_list_m is not None
    chaps_labels = re.findall(r"<a\b[^>]*>(.*?)</a>", chaps_list_m.group(1), re.DOTALL)
    assert [re.sub(r"\s+", " ", t).strip() for t in chaps_labels] == [
        "Home",
        "Chapter 1",
        "Chapter 2",
        "Chapter 3",
        "Chapter 4",
        "Chapter 5",
    ]

    # Case C: Single-page docs with no toctree -> falls back to top-level sections
    src_single = tmp_path / "single_src"
    out_single = tmp_path / "single_out"
    src_single.mkdir()
    (src_single / "conf.py").write_text(
        'extensions = ["doxtr_theme_aubergine"]\nproject = "Single Page"\n',
        encoding="utf-8",
    )
    (src_single / "index.rst").write_text(
        """
Single Page Docs
================

Overview
--------

Overview body.

Details
-------

Details body.
""",
        encoding="utf-8",
    )
    _build_sphinx(src_single, out_single)
    single_index = (out_single / "index.html").read_text(encoding="utf-8")
    assert 'data-doxtr-nav-kind="chapter"' in single_index
    single_list_m = re.search(
        r'data-doxtr-top-nav-list[^>]*>(.*?)</div>\s*<div class="doxtr-top-nav-more"',
        single_index,
        re.DOTALL,
    )
    assert single_list_m is not None
    single_labels = re.findall(r"<a\b[^>]*>(.*?)</a>", single_list_m.group(1), re.DOTALL)
    assert [re.sub(r"\s+", " ", t).strip() for t in single_labels] == ["Home", "Overview", "Details"]


def test_aubergine_header_document_name_short_name_and_custom_logo(tmp_path: Path) -> None:
    from PIL import Image

    # 1. Default Aubergine shows project name + shared core icon (never "Doxtr Aubergine" or hard-coded "D" badge)
    src1 = tmp_path / "src1"
    out1 = tmp_path / "out1"
    (src1 / "sub").mkdir(parents=True)
    (src1 / "conf.py").write_text(
        """
extensions = ["doxtr_theme_aubergine"]
project = "My Project Docs"
""",
        encoding="utf-8",
    )
    (src1 / "index.rst").write_text(
        """
My Project Docs
===============

.. toctree::

   sub/page
""",
        encoding="utf-8",
    )
    (src1 / "sub" / "page.rst").write_text("Subpage\n=======\n\nNested content.\n", encoding="utf-8")
    _build_sphinx(src1, out1)

    idx1 = (out1 / "index.html").read_text(encoding="utf-8")
    sub1 = (out1 / "sub" / "page.html").read_text(encoding="utf-8")
    header_m1 = re.search(r"<header\b.*?</header>", idx1, re.DOTALL)
    assert header_m1 is not None
    assert '<span class="doxtr-brand-name">My Project Docs</span>' in header_m1.group(0)
    assert "Doxtr Aubergine" not in header_m1.group(0)
    assert '<span id="doxtr-drawer-title" class="doxtr-drawer-title">My Project Docs</span>' in idx1
    assert "doxtr-brand-mark" not in idx1
    assert 'src="_static/doxtr_icon_small-light.png"' in idx1
    assert 'data-doxtr-dark-src="_static/doxtr_icon_small-dark.png"' in idx1
    assert 'src="../_static/doxtr_icon_small-light.png"' in sub1
    assert 'data-doxtr-dark-src="../_static/doxtr_icon_small-dark.png"' in sub1
    assert '<link rel="icon" href="_static/doxtr_icon_small.png"' in idx1

    # 2. Custom short_name + custom logo on root and nested pages
    src2 = tmp_path / "src2"
    out2 = tmp_path / "out2"
    (src2 / "sub").mkdir(parents=True)
    mark = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
    for x in range(8, 40):
        for y in range(8, 40):
            mark.putpixel((x, y), (30, 30, 30, 255))
    mark.save(src2 / "custom_logo.png")
    (src2 / "conf.py").write_text(
        """
extensions = ["doxtr_theme_aubergine"]
project = "Very Comprehensive Engineering Handbook"
html_theme_options = {
    "short_name": "EngDocs",
    "logo": "custom_logo.png",
}
""",
        encoding="utf-8",
    )
    (src2 / "index.rst").write_text(
        """
Home
====

.. toctree::

   sub/guide
""",
        encoding="utf-8",
    )
    (src2 / "sub" / "guide.rst").write_text("Guide\n=====\n\nBody.\n", encoding="utf-8")
    _build_sphinx(src2, out2)

    idx2 = (out2 / "index.html").read_text(encoding="utf-8")
    sub2 = (out2 / "sub" / "guide.html").read_text(encoding="utf-8")
    assert '<span class="doxtr-brand-name">EngDocs</span>' in idx2
    assert 'title="Very Comprehensive Engineering Handbook"' in idx2
    assert 'src="_static/custom_logo-light.png"' in idx2
    assert 'data-doxtr-dark-src="_static/custom_logo-dark.png"' in idx2
    assert 'src="../_static/custom_logo-light.png"' in sub2
    assert 'data-doxtr-dark-src="../_static/custom_logo-dark.png"' in sub2


def test_epub_builder_skips_html_aubergine_hooks() -> None:
    from types import SimpleNamespace
    from doxtr_html_theme_aubergine import _is_html_builder, _on_builder_inited, _on_html_page_context

    class _DummyApp:
        def __init__(self, name: str, fmt: str = "html") -> None:
            self.builder = SimpleNamespace(name=name, format=fmt)
            self.js: list[str] = []

        def add_js_file(self, filename: str, **_kw: object) -> None:
            self.js.append(filename)

    for epub_name in ("epub", "epub3"):
        epub_app = _DummyApp(epub_name, "html")
        assert _is_html_builder(epub_app) is False
        _on_builder_inited(epub_app)
        assert epub_app.js == []
        ctx: dict[str, object] = {}
        _on_html_page_context(epub_app, "index", "page.html", ctx, None)
        assert ctx == {}

    assert _is_html_builder(_DummyApp("html", "html")) is True


def test_aubergine_html_autoload_mix_and_match_and_shared_colors(tmp_path: Path) -> None:
    import importlib.util
    from sphinx.application import Sphinx

    # 1) Zero-extension auto-loading (like pydata_sphinx_theme) across all 3 theme aliases
    for idx, theme_name in enumerate(("doxtr_aubergine", "doxtr_html_theme_aubergine", "aubergine")):
        src = tmp_path / f"auto_{idx}"
        out = tmp_path / f"out_auto_{idx}"
        src.mkdir()
        (src / "conf.py").write_text(
            f"""
project = "Aub Auto"
extensions = []
html_theme = "{theme_name}"
doxtr_dark_mode = True
""",
            encoding="utf-8",
        )
        (src / "index.rst").write_text(
            """
Auto Aubergine
==============

.. stylebox:: note
   :title: Auto Box

   Loaded directly from html_theme.
""",
            encoding="utf-8",
        )
        app = Sphinx(str(src), str(src), str(out), str(tmp_path / f"dt_auto_{idx}"), buildername="html")
        assert "doxtr_html_theme_aubergine" in app.extensions
        assert "doxtr_pdf_theme_aubergine" not in app.extensions
        assert "doxtr_epub_theme_aubergine" not in app.extensions
        app.build()
        html = (out / "index.html").read_text(encoding="utf-8")
        tokens = (out / "_static" / "doxtr-tokens.css").read_text(encoding="utf-8").lower()
        assert "doxtr-aubergine.css" in html
        assert "doxtr-search.js" in html
        assert "doxtr-nav.js" in html
        assert "doxtr-lightbox.js" in html
        assert "doxtr-stylebox" in html
        assert 'meta name="color-scheme" id="doxtr-color-scheme-meta" content="dark"' in html
        assert "#5b21b6" in tokens

    # 2) Mix-and-match: doxtr_theme_aubergine + foreign html_theme leaks zero doxtr HTML assets
    foreign = "pydata_sphinx_theme" if importlib.util.find_spec("pydata_sphinx_theme") else "basic"
    src_m = tmp_path / "mix_foreign"
    out_m = tmp_path / "out_mix_foreign"
    src_m.mkdir()
    (src_m / "conf.py").write_text(
        f"""
project = "Mix Foreign"
extensions = ["doxtr_theme_aubergine"]
html_theme = "{foreign}"
""",
        encoding="utf-8",
    )
    (src_m / "index.rst").write_text("Foreign\n=======\n\nBody.\n", encoding="utf-8")
    _build_sphinx(src_m, out_m)
    html_m = (out_m / "index.html").read_text(encoding="utf-8")
    for forbidden in (
        "doxtr-core.css",
        "doxtr-aubergine.css",
        "doxtr-core.js",
        "doxtr-search.js",
        "doxtr-nav.js",
        "doxtr-lightbox.js",
    ):
        assert forbidden not in html_m

    # 3) Shared Aubergine colors with different HTML layout (doxtr_core)
    src_s = tmp_path / "shared_colors"
    out_s = tmp_path / "out_shared_colors"
    src_s.mkdir()
    (src_s / "conf.py").write_text(
        """
project = "Shared Colors"
extensions = ["doxtr_theme_aubergine"]
html_theme = "doxtr_core"
""",
        encoding="utf-8",
    )
    (src_s / "index.rst").write_text("Shared\n======\n\nBody.\n", encoding="utf-8")
    app_s = Sphinx(str(src_s), str(src_s), str(out_s), str(tmp_path / "dt_shared_s"), buildername="html")
    assert "doxtr_html_theme_core" in app_s.extensions
    assert "doxtr_html_theme_aubergine" not in app_s.extensions
    app_s.build()
    html_s = (out_s / "index.html").read_text(encoding="utf-8")
    tokens_s = (out_s / "_static" / "doxtr-tokens.css").read_text(encoding="utf-8").lower()
    assert "doxtr-core.css" in html_s
    assert "doxtr-aubergine.css" not in html_s
    assert "doxtr-search.js" not in html_s
    assert "#5b21b6" in tokens_s


def test_aubergine_html_with_preloaded_pdf_core_and_cli_brand_override(tmp_path: Path) -> None:
    import importlib.util
    from io import StringIO
    from sphinx.application import Sphinx

    # Case A: Preloaded extension sets stale auto core spec/dark palette at config-inited; lazy Aubergine
    # html_theme must supersede it cleanly without recursion warnings and without pulling in PDF Aubergine.
    src_a = tmp_path / "preloaded_pdf_src"
    out_a = tmp_path / "preloaded_pdf_out"
    src_a.mkdir()
    has_pdf_core = importlib.util.find_spec("doxtr_pdf_theme_core") is not None
    preloaded_exts = ["doxtr_pdf_theme_core"] if has_pdf_core else ["doxtr_theme_core"]
    (src_a / "conf.py").write_text(
        f"""
project = "Preloaded PDF Core"
extensions = {preloaded_exts!r}
html_theme = "doxtr_aubergine"

def _stale_core_dark(app, config):
    config.doxtr_dark_semantic_palette = {{"primary": "#AABBDE", "page": "#242424"}}

def setup(app):
    app.connect("config-inited", _stale_core_dark, priority=900)
""",
        encoding="utf-8",
    )
    (src_a / "index.rst").write_text("Preloaded\n=========\n\nBody.\n", encoding="utf-8")
    warn_a = StringIO()
    app_a = Sphinx(
        str(src_a),
        str(src_a),
        str(out_a),
        str(tmp_path / "dt_preloaded"),
        buildername="html",
        status=None,
        warning=warn_a,
    )
    assert "maximum recursion depth exceeded" not in warn_a.getvalue().lower()
    assert "Could not load renderer" not in warn_a.getvalue()
    assert app_a.config.doxtr_active_brand == "aubergine"
    assert "doxtr_pdf_theme_aubergine" not in app_a.extensions
    app_a.build(force_all=True)
    tokens_a = (out_a / "_static" / "doxtr-tokens.css").read_text(encoding="utf-8").lower()
    assert "#5b21b6" in tokens_a
    assert "#c4b5fd" in tokens_a
    assert "#111015" in tokens_a

    # Case B: CLI override -D doxtr_theme_brand=core respects core brand without recursion
    src_b = tmp_path / "cli_core_src"
    out_b = tmp_path / "cli_core_out"
    src_b.mkdir()
    (src_b / "conf.py").write_text(
        """
project = "CLI Core Brand"
extensions = ["doxtr_theme_aubergine"]
""",
        encoding="utf-8",
    )
    (src_b / "index.rst").write_text("CLI Core\n========\n\nBody.\n", encoding="utf-8")
    warn_b = StringIO()
    app_b = Sphinx(
        str(src_b),
        str(src_b),
        str(out_b),
        str(tmp_path / "dt_cli_core"),
        buildername="html",
        confoverrides={"doxtr_theme_brand": "core"},
        status=None,
        warning=warn_b,
    )
    assert "maximum recursion depth exceeded" not in warn_b.getvalue().lower()
    assert "Could not load renderer" not in warn_b.getvalue()
    assert app_b.config.doxtr_active_brand == "core"


def test_aubergine_wide_image_autofit_and_lightbox(tmp_path: Path) -> None:
    from PIL import Image

    src = tmp_path / "src"
    out = tmp_path / "out"
    (src / "img").mkdir(parents=True)
    Image.new("RGB", (2400, 400), (91, 33, 182)).save(src / "img" / "wide-roadmap.png")

    (src / "conf.py").write_text(
        """
extensions = ["doxtr_theme_aubergine"]
project = "Wide Media Docs"
""",
        encoding="utf-8",
    )
    (src / "index.rst").write_text(
        """
Wide Diagrams
=============

.. figure:: img/wide-roadmap.png
   :width: 2400px
   :alt: Long running roadmap

   Full project timeline

.. raw:: html

   <p class="plantuml">
     <object data="_static/wide.svg" type="image/svg+xml" style="width:2400px;height:500px"></object>
   </p>
""",
        encoding="utf-8",
    )

    _build_sphinx(src, out)

    index_html = (out / "index.html").read_text(encoding="utf-8")
    aub_css = (out / "_static" / "doxtr-aubergine.css").read_text(encoding="utf-8")
    lightbox_js = out / "_static" / "doxtr-lightbox.js"

    assert lightbox_js.is_file()
    assert "doxtr-lightbox.js" in index_html
    assert 'id="doxtr-lightbox"' in index_html
    assert 'closedby="any"' in index_html
    assert 'role="dialog"' not in index_html
    assert "data-doxtr-lightbox-zoom-in" in index_html
    assert "data-doxtr-lightbox-zoom-out" in index_html
    assert "data-doxtr-lightbox-zoom-reset" in index_html
    assert "data-doxtr-lightbox-close" in index_html
    assert "data-doxtr-lightbox-img" in index_html

    lightbox_match = re.search(r"<dialog\b[^>]*doxtr-lightbox[^>]*>", index_html, re.DOTALL)
    assert lightbox_match is not None and "aria-modal" not in lightbox_match.group(0)

    assert "in oklch" not in aub_css
    assert ".doxtr-article img:not(.doxtr-no-autofit)" in aub_css
    assert 'object[type="image/svg+xml"]:not(.doxtr-no-autofit)' in aub_css
    assert "max-width: 100% !important;" in aub_css
    assert "height: auto !important;" in aub_css
    assert not re.search(r"dialog\.doxtr-lightbox\s*\{[^}]*display:\s*flex", aub_css)


def test_aubergine_left_sidebar_expand_modes_and_sync_markup(tmp_path: Path) -> None:
    from io import StringIO
    from sphinx.application import Sphinx

    def _make_site(base: Path, conf_extra: str) -> None:
        (base / "part_a").mkdir(parents=True)
        (base / "part_b").mkdir(parents=True)
        (base / "conf.py").write_text(
            f'extensions = ["doxtr_theme_aubergine"]\nproject = "Sidebar Sync"\n{conf_extra}\n',
            encoding="utf-8",
        )
        (base / "index.rst").write_text(
            """
Home
====

.. toctree::
   :maxdepth: 4

   part_a/index
   part_b/index
""",
            encoding="utf-8",
        )
        (base / "part_a" / "index.rst").write_text(
            "Part A\n======\n\n.. toctree::\n   :maxdepth: 3\n\n   ch1\n   ch2\n",
            encoding="utf-8",
        )
        (base / "part_a" / "ch1.rst").write_text(
            "Chapter 1\n=========\n\nSec 1.1\n-------\n\nSub 1.1.1\n~~~~~~~~~\n\nBody.\n",
            encoding="utf-8",
        )
        (base / "part_a" / "ch2.rst").write_text(
            "Chapter 2\n=========\n\nSec 2.1\n-------\n\nNext body.\n",
            encoding="utf-8",
        )
        (base / "part_b" / "index.rst").write_text(
            "Part B\n======\n\n.. toctree::\n   :maxdepth: 3\n\n   ch3\n",
            encoding="utf-8",
        )
        (base / "part_b" / "ch3.rst").write_text("Chapter 3\n=========\n\nB body.\n", encoding="utf-8")

    # 1. Default mode ("current") + footer pagination sync across chapters
    src_def = tmp_path / "src_def"
    out_def = tmp_path / "out_def"
    _make_site(src_def, "")
    _build_sphinx(src_def, out_def)

    ch1_html = (out_def / "part_a" / "ch1.html").read_text(encoding="utf-8")
    ch2_html = (out_def / "part_a" / "ch2.html").read_text(encoding="utf-8")
    aub_css = (out_def / "_static" / "doxtr-aubergine.css").read_text(encoding="utf-8")

    nav_attrs = re.findall(r'<nav\b[^>]*data-doxtr-sidebar-nav[^>]*data-nav-expand="([^"]+)"', ch1_html)
    assert nav_attrs == ["current", "current"]  # Desktop sidebar + mobile drawer
    assert 'href="#sec-1-1"' in ch1_html and "Sub 1.1.1" in ch1_html and "Part B" in ch1_html
    assert '<a class="current reference internal" href="#">Chapter 1</a>' in ch1_html
    # Following footer Next link from ch1 -> ch2 highlights Chapter 2 as current in left sidebar
    assert re.search(r'<a class="doxtr-page-link doxtr-page-next" href="ch2\.html"', ch1_html)
    assert '<a class="current reference internal" href="#">Chapter 2</a>' in ch2_html
    assert "doxtr-aubergine.css" in ch1_html
    assert '[data-nav-expand="current"] li:not(.current) > ul' in aub_css
    assert '[data-nav-expand="current_subtree"] li.current > a.current ~ ul ul' in aub_css
    assert "in oklch" not in aub_css

    # 2. Option modes: html_theme_options["navigation_expand"], top-level doxtr_navigation_expand, precedence & invalid warning
    for label, conf_extra, expected_mode, expect_warn in (
        ("opt_subtree", 'html_theme_options = {"navigation_expand": "current_subtree"}', "current_subtree", False),
        ("opt_all", 'html_theme_options = {"navigation_expand": "all"}', "all", False),
        ("cfg_alias", 'doxtr_navigation_expand = "subtree"', "current_subtree", False),
        (
            "opt_precedence",
            'doxtr_navigation_expand = "current"\nhtml_theme_options = {"navigation_expand": "all"}',
            "all",
            False,
        ),
        ("invalid_fallback", 'html_theme_options = {"navigation_expand": "bogus"}', "current", True),
    ):
        s_dir = tmp_path / f"src_{label}"
        o_dir = tmp_path / f"out_{label}"
        _make_site(s_dir, conf_extra)
        warn_buf = StringIO()
        app = Sphinx(
            str(s_dir),
            str(s_dir),
            str(o_dir),
            str(tmp_path / f"dt_{label}"),
            buildername="html",
            status=None,
            warning=warn_buf,
        )
        app.build()
        page_html = (o_dir / "part_a" / "ch1.html").read_text(encoding="utf-8")
        modes = re.findall(r'<nav\b[^>]*data-doxtr-sidebar-nav[^>]*data-nav-expand="([^"]+)"', page_html)
        assert modes == [expected_mode, expected_mode]
        if expect_warn:
            assert "Unknown navigation_expand value 'bogus'" in warn_buf.getvalue()
        else:
            assert "Unknown navigation_expand value" not in warn_buf.getvalue()


def test_aubergine_top_left_icon_dark_mode_flip_and_parallel_build(tmp_path: Path) -> None:
    import subprocess
    import sys
    from PIL import Image

    src = tmp_path / "src_icon"
    out = tmp_path / "out_icon"
    (src / "sub").mkdir(parents=True)
    (src / "conf.py").write_text(
        """
project = "Aubergine Dark Icon"
extensions = []
html_theme = "doxtr_aubergine"
doxtr_dark_mode = True
doxtr_html_dark_images = False
doxtr_image_exclude_patterns = ["*.png"]
""",
        encoding="utf-8",
    )
    (src / "index.rst").write_text(
        """
Home
====

.. toctree::

   sub/page
""",
        encoding="utf-8",
    )
    (src / "sub" / "page.rst").write_text("Nested\n======\n\nBody.\n", encoding="utf-8")

    _build_sphinx(src, out)

    dark_icon_path = out / "_static" / "doxtr_icon_small-dark.png"
    assert dark_icon_path.is_file()
    with Image.open(dark_icon_path) as im:
        rgba = im.convert("RGBA")
        pixels = list(rgba.get_flattened_data()) if hasattr(rgba, "get_flattened_data") else list(rgba.getdata())
        transparent = [px for px in pixels if px[3] == 0]
        opaque = [px for px in pixels if px[3] >= 128]
        assert len(transparent) > len(pixels) * 0.5
        assert len(opaque) > 100
        assert all(px[:3] == (255, 255, 255) for px in opaque)

    idx_html = (out / "index.html").read_text(encoding="utf-8")
    sub_html = (out / "sub" / "page.html").read_text(encoding="utf-8")
    core_css = (out / "_static" / "doxtr-core.css").read_text(encoding="utf-8")
    aub_css = (out / "_static" / "doxtr-aubergine.css").read_text(encoding="utf-8")

    # Both header and drawer logos on root and nested pages have light, dark, and auto-invert attrs
    assert idx_html.count('data-doxtr-dark-src="_static/doxtr_icon_small-dark.png"') >= 2
    assert idx_html.count('data-doxtr-auto-invert="true"') >= 2
    assert sub_html.count('data-doxtr-dark-src="../_static/doxtr_icon_small-dark.png"') >= 2
    assert sub_html.count('data-doxtr-auto-invert="true"') >= 2
    assert '.doxtr-brand-logo[data-doxtr-auto-invert="true"]' in core_css
    assert 'role="dialog"' not in idx_html
    assert "in oklch" not in aub_css

    # Parallel -j 2 build with index & search disabled still emits white dark icon & attrs
    src_par = tmp_path / "src_par"
    out_par = tmp_path / "out_par"
    src_par.mkdir()
    (src_par / "conf.py").write_text(
        """
project = "Parallel Icon"
extensions = []
html_theme = "doxtr_aubergine"
html_use_index = False
html_use_search = False
""",
        encoding="utf-8",
    )
    toc = "\n".join(f"   p{i}" for i in range(4))
    (src_par / "index.rst").write_text(f"Parallel\n========\n\n.. toctree::\n\n{toc}\n", encoding="utf-8")
    for i in range(4):
        (src_par / f"p{i}.rst").write_text(f"Page {i}\n======\n\nContent {i}.\n", encoding="utf-8")

    proc = subprocess.run(
        [sys.executable, "-m", "sphinx", "-b", "html", "-j", "2", str(src_par), str(out_par)],
        capture_output=True,
        text=True,
    )
    assert proc.returncode == 0, proc.stderr
    assert (out_par / "_static" / "doxtr_icon_small-dark.png").is_file()
    for page_name in ("index.html", "p0.html", "p3.html"):
        page_html = (out_par / page_name).read_text(encoding="utf-8")
        assert 'data-doxtr-dark-src="_static/doxtr_icon_small-dark.png"' in page_html


def test_aubergine_html_sphinx_needs_tables_and_wcag(tmp_path: Path) -> None:
    src = tmp_path / "src_aub_needs"
    out = tmp_path / "out_aub_needs"
    src.mkdir()
    (src / "conf.py").write_text(
        """
extensions = ["doxtr_theme_aubergine", "sphinx_needs"]
project = "Aubergine Needs"
doxtr_color_scheme = "auto"
""",
        encoding="utf-8",
    )
    (src / "index.rst").write_text(
        """
Aubergine Needs Demo
====================

.. req:: Aubergine Req
   :id: AUB_001
   :status: implemented

   Body text with :need:`AUB_002` link.

.. spec:: Aubergine Spec
   :id: AUB_002
   :status: open

   Open spec item.

.. needtable:: Interactive Needs
   :columns: id, title, status
   :style: datatables
   :style_row: needs_[[copy('status')]]
   :show_filters:

.. needtable:: Static Needs
   :columns: id, title, status
   :style: table
   :style_row: needs_[[copy('status')]]
""",
        encoding="utf-8",
    )
    _build_sphinx(src, out)

    idx_html = (out / "index.html").read_text(encoding="utf-8")
    tokens_css = (out / "_static" / "doxtr-tokens.css").read_text(encoding="utf-8")
    aub_needs_path = out / "_static" / "doxtr-aubergine-needs.css"
    assert aub_needs_path.is_file()
    aub_needs_css = aub_needs_path.read_text(encoding="utf-8")

    # Renderer separation: shared Aubergine CSS must not hardcode Aubergine hexes or Ubuntu font
    low = aub_needs_css.lower()
    for aub_hex in ("#5b21b6", "#772953", "#2c001e", "#111015", "#c4b5fd"):
        assert aub_hex not in low
    assert "ubuntu" not in low
    assert "in oklch" not in low

    # CSS load order: sphinx-needs modern.css < doxtr-needs.css < doxtr-aubergine-needs.css
    assert idx_html.index("modern.css") < idx_html.index("doxtr-needs.css") < idx_html.index("doxtr-aubergine-needs.css")

    root_m = re.search(r":root\s*\{(.*?)\}", tokens_css, re.DOTALL)
    dark_m = re.search(
        r"@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root\s*\{(.*?)\}",
        tokens_css,
        re.DOTALL,
    )
    assert root_m is not None and dark_m is not None
    for mode, block in (("light", root_m.group(1)), ("dark", dark_m.group(1))):
        vmap = {
            k.strip(): v.strip()
            for k, v in re.findall(r"(--dd-[a-z0-9-]+)\s*:\s*([^;]+);", block)
        }
        assert get_contrast_ratio(vmap["--dd-on-primary"], vmap["--dd-primary"]) >= 4.5, mode
        for tint_k in ("--dd-tint-success", "--dd-tint-danger", "--dd-tint-warning", "--dd-tint-info"):
            assert get_contrast_ratio(vmap["--dd-text"], vmap[tint_k]) >= 4.5, f"{mode} {tint_k}"
            assert get_contrast_ratio(vmap["--dd-link"], vmap[tint_k]) >= 4.5, f"{mode} {tint_k}"


def test_aubergine_html_copies_bundled_fonts_and_emits_font_faces(tmp_path: Path) -> None:
    src = tmp_path / "font_src"
    out = tmp_path / "font_out"
    src.mkdir()
    (src / "conf.py").write_text(
        """
project = "Aubergine Font Test"
html_theme = "doxtr_aubergine"
""",
        encoding="utf-8",
    )
    (src / "index.rst").write_text(
        """
Aubergine Web Fonts
===================

Body text with ``inline_code()`` and **bold**.
""",
        encoding="utf-8",
    )
    _build_sphinx(src, out)

    tokens_css = (out / "_static" / "doxtr-tokens.css").read_text(encoding="utf-8")
    assert "@font-face" in tokens_css
    assert "font-family: 'Ubuntu';" in tokens_css
    assert "font-family: 'Ubuntu Mono';" in tokens_css
    for expected in (
        "Ubuntu-Light.ttf",
        "Ubuntu-Regular.ttf",
        "Ubuntu-Medium.ttf",
        "Ubuntu-Bold.ttf",
        "UbuntuMono-Regular.ttf",
        "UbuntuMono-Bold.ttf",
    ):
        assert expected in tokens_css

    urls = re.findall(r"url\('(fonts/[^']+)'\)", tokens_css)
    assert len(urls) == 12
    for rel in urls:
        font_file = out / "_static" / rel
        assert font_file.is_file() and font_file.stat().st_size > 1000, f"Missing {rel}"

