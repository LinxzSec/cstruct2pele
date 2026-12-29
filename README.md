# cstruct2pele

A fast, zero-DOM CLI tool that turns pure C structure definitions (`struct`, `union`, `enum`, `typedef`) into Mermaid `classDiagram` syntax and **Pele**-rendered, themeable SVGs.

## Features

- **Pure C Parser**: Handles `struct`, `union`, `enum`, `typedef` (including pointer typedefs like `typedef struct Packet *PacketPtr;`), nested & C11 anonymous structs/unions, bitfields (named & padding), function pointer fields & arrays, flexible array members, multi-declarator lines, `extern "C"` blocks, and compiler attributes (`__attribute__((packed))`, `_Alignas`, etc.).
- **Smart Relationships**:
  - Composition (`*--`) for direct by-value struct/union members and nested definitions, with array cardinality (`1`, `4`, `*`).
  - Association (`-->`) for pointer fields (including through `typedef` aliases and self-referential pointers), automatically merging multiple fields between the same types.
  - Dependency (`..>`) for `enum` fields.
- **Root-Based Outward Traversal**: Start at a specific structure (`--root <name>`) and map all its relationships outward, with optional `--depth <n>` and `--bidirectional` flags.
- **Note-Ready & Syntax-Highlighted Output**: Export raw Mermaid (`.mmd`), Markdown fenced ```` ```mermaid ```` blocks (`.md` or `--stdout`), copy straight to your clipboard (`--copy`), or render standalone themed SVGs via [`pele`](https://pele.run) with **C syntax highlighting**, **zebra-striped rows** for large structs, and **automatic typedef resolution** (`BlockDevicePtr` → `BlockDevice*`).

---

## Example diagram

[![Kernel filesystem diagram showing relationships between C structs, unions, and enums](examples/kernel_fs.svg)](examples/kernel_fs.svg)

The diagram comes from [`examples/kernel_fs.h`](examples/kernel_fs.h) and shows 25 types and 50 relationships. Select the image to open the full-size SVG.

## Setup on a New Machine

### Prerequisites

- **Node.js 20 or later** (`node -v` to check) and **npm**

### 1. Extract the Package

```bash
tar -xzf cstruct2pele-0.2.1.tar.gz
cd cstruct2pele
```

### 2. Install Dependencies & Build

```bash
npm install
npm run build
```

### 3. Verify Installation

```bash
npm test
```

### 4. (Optional) Install Globally in Your PATH

To run `cstruct2pele` from any directory:

```bash
npm install -g .
# or for an editable symlink:
npm link
```

Verify:

```bash
cstruct2pele --help
```

*(If you skip global installation, invoke it as `node /path/to/cstruct2pele/dist/cli.js ...`.)*

---

## Usage

### Paste Directly Into Notes (Obsidian, Notion, GitHub, Markdown)

```bash
# Copy an aligned, zebra-striped ER diagram (best for large structs in Obsidian / notes!)
cstruct2pele header.h --diagram er --copy --no-color-by-kind

# Optional Obsidian CSS snippet for colorized ER columns in light & dark mode:
# Copy obsidian/pele-c-structs.css into <vault>/.obsidian/snippets/ and enable it in Settings -> Appearance

# Copy a fenced ```mermaid classDiagram block directly to your clipboard
cstruct2pele header.h --copy

# Same, but omit classDef colors so Obsidian/Pele uses your note app's theme
cstruct2pele header.h --copy --no-color-by-kind

# Print a fenced ```mermaid block to stdout
cstruct2pele header.h --format md --stdout

# Save as a Markdown file (.md auto-selects fenced ```mermaid format)
cstruct2pele header.h -o notes/structs.md

# Print raw Mermaid syntax without ``` fences
cstruct2pele header.h --format mmd --stdout
```

### Start at a Specific Structure (`--root`)

```bash
# Map everything reachable outward from `test_user` and copy to clipboard
cstruct2pele include/ --root test_user --copy

# Limit traversal to 2 hops outward from `Superblock`
cstruct2pele examples/kernel_fs.h --root Superblock --depth 2 -o superblock.svg

# Include both outgoing and incoming references around `PageFrame`
cstruct2pele examples/kernel_fs.h --root PageFrame --depth 1 --bidirectional --copy
```

### Render Themed Pele SVGs

```bash
# Generate both .mmd and .svg (default theme: flexoki-light)
cstruct2pele examples/network.h -o examples/network --title "Network Stack"

# Render a directory of C headers with a dark theme
cstruct2pele include/ -o docs/structs.svg --theme catppuccin --direction TB

# Pipe from stdin
cat header.h | cstruct2pele - --format svg --theme nord --stdout > diagram.svg

# Filter entities by glob pattern
cstruct2pele include/ --include "Packet*" --exclude "*_internal" -o packets.svg
```

### Built-in Pele Themes

Run `cstruct2pele --list-themes` to see all built-in themes:

| Theme | Description |
| :--- | :--- |
| `flexoki-light` | Warm paper light theme inspired by Flexoki / Obsidian *(default)* |
| `flexoki-dark` | Warm ink dark theme inspired by Flexoki / Obsidian |
| `github-light` | Clean technical light theme |
| `github-dark` | Clean technical dark theme |
| `nord` | Arctic bluish dark palette |
| `catppuccin` | Catppuccin Mocha pastel dark theme |
| `tokyo-night` | Deep indigo night theme |
| `minimal` | Monochrome print-friendly theme |

Use `--theme-css <file>` to append custom CSS variables (`--pele-bg`, `--pele-fg`, `--pele-accent`, etc.), or `--no-embed-css` to emit a raw Pele SVG styled externally.

---

## CLI Options Reference

```text
  -o, --out <path>          Output file path (.svg, .mmd, .md, or base path for --format both)
  -f, --format <fmt>        Output format: svg | mmd | md | both (default: inferred from -o, else both)
      --diagram <kind>      Diagram syntax: class (default) | er (aligned table columns + zebra stripes)
  -c, --copy                Copy output directly to the system clipboard (defaults to md format)
  -t, --theme <name>        Pele theme (default: flexoki-light)
      --theme-css <file>    Path to custom CSS file to append to SVG styles
      --list-themes         List available themes with descriptions
  -d, --direction <dir>     Layout direction: LR (default), TB, BT, RL
      --title <text>        Diagram title
      --no-enums            Omit enum definitions
      --no-enum-links       Omit enum dependency arrows (..>)
      --no-cardinality      Omit cardinality labels on relationships
      --no-stereotypes      Omit <<struct>> / <<union>> / <<enum>> stereotypes
      --no-color-by-kind    Use uniform Pele surface colors instead of kind-coded fills
      --no-embed-css        Emit raw Pele SVG without embedded <style> theme block
      --no-highlight        Disable C syntax highlighting & zebra row striping in SVGs
      --typedefs <mode>     How to display user typedefs: resolve (default), annotate, raw
      --compact             Hide primitive scalar fields on structs that have relationships
      --group-fields        Group fields: primitives -> embedded structs -> pointers -> callbacks
      --max-fields <n>      Truncate structs with more than N fields (0 = unlimited)
      --include <pattern>   Only include matching entity names (supports *, repeatable)
      --exclude <pattern>   Exclude matching entity names (supports *, repeatable)
  -r, --root <name>         Start at a specific struct/union and map relationships outward (repeatable)
      --depth <n>           Max relationship hops from --root (default: unlimited)
      --bidirectional       When using --root, also follow incoming relationships
      --font-size <px>      Base font size in pixels (default: 14)
      --padding <px>        Outer diagram padding in pixels (default: 24)
      --stdout              Write diagram to stdout instead of writing files
  -h, --help                Show help
  -v, --version             Show version
```
