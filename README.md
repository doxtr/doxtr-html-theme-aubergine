# doxtr-html-theme-aubergine

Default Doxtr Sphinx HTML theme (`doxtr_aubergine` / `doxtr_html_theme_aubergine` / `aubergine`), inheriting `doxtr_core`:

- **Aubergine Design Language**: Deep black ink, cobalt blue, vibrant orange, and rich violet/aubergine in both light and dark modes (`--dd-*` tokens).
- **PyData-Inspired Reading & Navigation**: Sticky header with global navigation & instant search launcher, viewport-synced left section tree with configurable expansion (`current`, `current_subtree`, `all`), crisp readable prose measure, and right section scrollspy outline.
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

## Left Sidebar Sync & Tree Expansion Options

The left navigation sidebar stays synchronized with the middle viewport when scrolling through subsections or navigating via the footer `Previous` / `Next` links, automatically highlighting the active entry and scrolling it into view inside the sidebar. You can control how much of the part/chapter tree stays expanded using `html_theme_options["navigation_expand"]` (or top-level `doxtr_navigation_expand`):

- `"current"` *(default)*: Compacts other parts and sibling chapters, expanding only the active ancestor path and current chapter/section branch as you read or scroll.
- `"current_subtree"`: Compacts other parts and sibling chapters, while expanding everything beneath the currently selected part/chapter (`alias: "subtree"`).
- `"all"`: Keeps the full part/chapter tree expanded up to `navigation_depth` (`aliases: "full"`, `"expanded"`).

```python
# conf.py
html_theme = "doxtr_aubergine"
html_theme_options = {
    "navigation_expand": "current_subtree",  # "current" (default) | "current_subtree" | "all"
}
# Or as a top-level conf.py flag:
# doxtr_navigation_expand = "all"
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

## Preview

Rendered from [doxamples](https://github.com/doxtr/doxamples).

| Light Mode | Dark Mode |
| --- | --- |
| ![Aubergine HTML Light](previews/doxamples-html-aubergine-light.png) | ![Aubergine HTML Dark](previews/doxamples-html-aubergine-dark.png) |

