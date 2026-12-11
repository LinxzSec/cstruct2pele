# Changelog

## 0.2.1

- **Fix**: Set executable permissions (`0755`) on `dist/cli.js` automatically during `npm run build` and add a `prepare` script so `npm install -g .` / `npm link` works without `permission denied` errors.

## 0.2.0

- **ER Table Diagram Mode (`--diagram er`)**: Emits standard Mermaid `erDiagram` syntax with aligned `type | field | annotation` columns and native Pele zebra-striped rows — ideal for pasting raw Mermaid into notes.
- **Obsidian CSS Snippet (`obsidian/pele-c-structs.css`)**: Optional Light/Dark snippet for syntax-colored ER columns in Obsidian.
- **C Syntax Highlighting & Zebra Stripes in SVGs**: Per-token `<tspan>` highlighting (keywords, primitives, user types, pointers/arrays, bitfields, callbacks, enum values) and alternating row shading for structs with 4+ fields across all 8 Pele themes.
- **Automatic `typedef` Resolution (`--typedefs resolve|annotate|raw`)**: Resolves confusing user typedefs (e.g. `BlockDevicePtr` → `BlockDevice*`) and strips redundant `struct `/`union ` prefixes by default.
- **Root-Based Outward Traversal (`--root`, `--depth`, `--bidirectional`)**: Start at one or more specific structures and map relationships outward.
- **Large-Struct Readability Controls**: Removed noisy `+` prefixes; added `--compact`, `--group-fields`, and `--max-fields <n>`.
- **Note-Ready Output (`--format md`, `--copy`)**: Emit fenced ```` ```mermaid ```` blocks and copy directly to the system clipboard.

## 0.1.0

- Initial release: pure C parser (`struct`, `union`, `enum`, `typedef`, bitfields, function pointers, nested/anonymous structs & unions), Mermaid `classDiagram` generator, and Pele SVG renderer with 8 built-in themes.
