# doxtr-html-theme-aubergine

Default Doxtr Sphinx HTML theme (`doxtr_aubergine`), inheriting `doxtr_core`:

- **Aubergine Design Language**: Deep black ink, cobalt blue, vibrant orange, and rich violet/aubergine in both light and dark modes (`--dd-*` tokens).
- **PyData-Inspired Reading & Navigation**: Sticky header with global navigation & instant search launcher, left section tree, crisp readable prose measure, and right section scrollspy outline.
- **Smart Full-Text Search**: Build-time positional inverted index (`_static/doxtr-search-index.json`) with German/diacritic & orthography folding (`konig` / `koenig` -> `könig`, `strasse` -> `Straße`, `cafe` -> `café`) and DevonTHINK query syntax (`NEAR/n`, `BEFORE/n`, `AFTER/n`, `AND`, `OR`, `NOT`, `-term`, `"exact phrase"`, `*`/`?` wildcards, `title:`/`heading:`/`section:` field prefixes, parentheses).
