# doxtr-html-theme-aubergine

Default Doxtr Sphinx HTML theme (`doxtr_aubergine` / `doxtr_html_theme_aubergine` / `aubergine`), inheriting `doxtr_core`:

- **Aubergine Design Language**: Deep black ink, cobalt blue, vibrant orange, and rich violet/aubergine in both light and dark modes (`--dd-*` tokens).
- **PyData-Inspired Reading & Navigation**: Sticky header with global navigation & instant search launcher, left section tree, crisp readable prose measure, and right section scrollspy outline.
- **Responsive Diagrams & Zoomable Lightbox**: Wide images and SVG/PlantUML diagrams automatically scale down to fit the middle article column without overlapping sidebars, and clicking any diagram opens a full-screen fit-to-viewport lightbox with zoom in (`+`), zoom out (`-`), reset (`0`), and pan controls (opt out per image with `.no-lightbox` or `data-no-lightbox`).
- **Smart Full-Text Search**: Build-time positional inverted index (`_static/doxtr-search-index.json`) with German/diacritic & orthography folding (`konig` / `koenig` -> `könig`, `strasse` -> `Straße`, `cafe` -> `café`) and DevonTHINK query syntax (`NEAR/n`, `BEFORE/n`, `AFTER/n`, `AND`, `OR`, `NOT`, `-term`, `"exact phrase"`, `*`/`?` wildcards, `title:`/`heading:`/`section:` field prefixes, parentheses).

## Installation

```bash
pip install doxtr-html-theme-aubergine
```

## Quick Start (Auto-Loading Like `pydata_sphinx_theme`)

No entry in `extensions` is needed for HTML builds — simply set `html_theme`:

```python
# conf.py
html_theme = "doxtr_aubergine"  # aliases: "doxtr_html_theme_aubergine", "aubergine"
```

When you also want unified multi-format Aubergine styling for HTML, PDF, and EPUB together, use the orchestrator in `extensions` instead:

```python
# conf.py
extensions = ["doxtr_theme_aubergine"]
```

## Mixing & Matching Themes per Format

You can pair Aubergine HTML with any PDF or EPUB theme — for instance `doxtr-pdf-theme-core` for minimalist PDFs while keeping Aubergine for HTML:

```python
extensions = ["doxtr_pdf_theme_core"]
html_theme = "doxtr_aubergine"
```

Or use a third-party HTML theme (`pydata_sphinx_theme`) together with Aubergine PDF:

```python
extensions = ["doxtr_pdf_theme_aubergine"]
html_theme = "pydata_sphinx_theme"
```

## Sharing One Color Theme Across Different Layout Themes

To render different layout themes across HTML and PDF while sharing a single color palette, set `doxtr_semantic_palette` (or load a shared brand spec such as `doxtr_theme_aubergine`) alongside your chosen renderers:

```python
# Shared Aubergine colors: Core HTML layout + Aubergine PDF layout
extensions = ["doxtr_theme_aubergine"]
html_theme = "doxtr_core"
```

Or drive Aubergine HTML (`doxtr_aubergine`) and Core PDF (`doxtr_pdf_theme_core`) from one custom `doxtr_semantic_palette`:

```python
extensions = ["doxtr_pdf_theme_core"]
html_theme = "doxtr_aubergine"
doxtr_semantic_palette = {
    "primary": "#1E3A8A",
    "secondary": "#0F766E",
    "accent": "#EA580C",
    "dark": {"primary": "#93C5FD", "page": "#0F172A"},
}
```
