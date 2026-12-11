#!/usr/bin/env node
import { readFileSync, writeFileSync, statSync, readdirSync, mkdirSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { parseCFiles } from './parser.js';
import {
  generateMermaid,
  wrapMermaidMarkdown,
  type DiagramDirection,
  type DiagramKind,
  type TypedefMode,
} from './generator.js';
import { renderPeleSvg } from './renderer.js';
import { THEMES, getTheme } from './themes.js';

const VERSION = '0.2.1';
const C_EXTENSIONS = new Set(['.h', '.c', '.hpp', '.hh', '.hxx', '.cpp', '.cc', '.cxx']);

function printHelp(): void {
  const themeNames = Object.keys(THEMES).join(', ');
  console.log(`cstruct2pele v${VERSION}
Turn C structure definitions into Mermaid class diagrams and Pele-rendered SVGs.

Usage:
  cstruct2pele <files-or-dirs...> [options]
  cstruct2pele header.h --copy                  # Copy fenced \`\`\`mermaid block to clipboard
  cstruct2pele header.h --format md --stdout    # Print fenced \`\`\`mermaid block for notes
  cat header.h | cstruct2pele - --format svg --stdout

Options:
  -o, --out <path>          Output file path (.svg, .mmd, .md, or base path for --format both)
  -f, --format <fmt>        Output format: svg | mmd | md | both (default: inferred from -o, else both)
                            (md wraps syntax in a \`\`\`mermaid fenced block ready for notes)
      --diagram <kind>      Diagram syntax: class (default) | er (aligned table columns + zebra stripes)
  -c, --copy                Copy output directly to the system clipboard (defaults to md format)
  -t, --theme <name>        Pele theme (default: flexoki-light)
                            Available: ${themeNames}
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
  -h, --help                Show this help message
  -v, --version             Show version
`);
}

function collectInputFiles(inputs: string[]): string[] {
  const files: string[] = [];

  const walk = (target: string) => {
    const abs = resolve(target);
    const st = statSync(abs);
    if (st.isDirectory()) {
      const entries = readdirSync(abs).sort();
      for (const entry of entries) {
        if (entry.startsWith('.')) continue;
        walk(join(abs, entry));
      }
    } else if (st.isFile()) {
      files.push(abs);
    }
  };

  for (const input of inputs) {
    const abs = resolve(input);
    const st = statSync(abs);
    if (st.isDirectory()) {
      const dirFiles: string[] = [];
      const scanDir = (d: string) => {
        for (const entry of readdirSync(d).sort()) {
          if (entry.startsWith('.')) continue;
          const full = join(d, entry);
          const s = statSync(full);
          if (s.isDirectory()) scanDir(full);
          else if (s.isFile() && C_EXTENSIONS.has(extname(full).toLowerCase())) {
            dirFiles.push(full);
          }
        }
      };
      scanDir(abs);
      files.push(...dirFiles);
    } else {
      walk(abs);
    }
  }

  return files;
}

function readStdin(): string {
  return readFileSync(0, 'utf8');
}

function copyToClipboard(text: string): boolean {
  const candidates: Array<[string, string[]]> =
    process.platform === 'darwin'
      ? [['pbcopy', []]]
      : process.platform === 'win32'
        ? [['clip', []]]
        : [
            ['wl-copy', []],
            ['xclip', ['-selection', 'clipboard']],
            ['xsel', ['--clipboard', '--input']],
          ];

  for (const [cmd, args] of candidates) {
    const res = spawnSync(cmd, args, { input: text, encoding: 'utf8' });
    if (!res.error && res.status === 0) {
      return true;
    }
  }
  return false;
}

function main(): void {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        out: { type: 'string', short: 'o' },
        format: { type: 'string', short: 'f' },
        diagram: { type: 'string', default: 'class' },
        copy: { type: 'boolean', short: 'c', default: false },
        theme: { type: 'string', short: 't', default: 'flexoki-light' },
        'theme-css': { type: 'string' },
        'list-themes': { type: 'boolean', default: false },
        direction: { type: 'string', short: 'd', default: 'LR' },
        title: { type: 'string' },
        'no-enums': { type: 'boolean', default: false },
        'no-enum-links': { type: 'boolean', default: false },
        'no-cardinality': { type: 'boolean', default: false },
        'no-stereotypes': { type: 'boolean', default: false },
        'no-color-by-kind': { type: 'boolean', default: false },
        'no-embed-css': { type: 'boolean', default: false },
        'no-highlight': { type: 'boolean', default: false },
        typedefs: { type: 'string', default: 'resolve' },
        compact: { type: 'boolean', default: false },
        'group-fields': { type: 'boolean', default: false },
        'max-fields': { type: 'string' },
        include: { type: 'string', multiple: true },
        exclude: { type: 'string', multiple: true },
        root: { type: 'string', short: 'r', multiple: true },
        depth: { type: 'string' },
        bidirectional: { type: 'boolean', default: false },
        'font-size': { type: 'string' },
        padding: { type: 'string' },
        stdout: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
        version: { type: 'boolean', short: 'v', default: false },
      },
    });
  } catch (err) {
    console.error(`Error: ${(err as Error).message}`);
    console.error('Run with --help for usage.');
    process.exit(1);
  }

  const { values, positionals } = parsed;

  if (values.help) {
    printHelp();
    return;
  }

  if (values.version) {
    console.log(VERSION);
    return;
  }

  if (values['list-themes']) {
    console.log('Available Pele themes:\n');
    for (const theme of Object.values(THEMES)) {
      console.log(`  ${theme.name.padEnd(16)} ${theme.description}`);
    }
    return;
  }

  if (positionals.length === 0) {
    console.error('Error: Please provide at least one C file, directory, or "-" for stdin.');
    console.error('Run with --help for usage.');
    process.exit(1);
  }

  const direction = (values.direction ?? 'LR').toUpperCase() as DiagramDirection;
  if (!['LR', 'RL', 'TB', 'BT'].includes(direction)) {
    console.error(`Error: Invalid direction "${values.direction}". Use LR, RL, TB, or BT.`);
    process.exit(1);
  }

  const diagram = (values.diagram ?? 'class').toLowerCase() as DiagramKind;
  if (!['class', 'er'].includes(diagram)) {
    console.error(`Error: Invalid --diagram "${values.diagram}". Use class or er.`);
    process.exit(1);
  }

  const theme = getTheme(values.theme ?? 'flexoki-light');
  const extraCss = values['theme-css'] ? readFileSync(resolve(values['theme-css']), 'utf8') : undefined;
  const fontSize = values['font-size'] ? Number(values['font-size']) : 14;
  const padding = values.padding ? Number(values.padding) : 24;
  const typedefMode = (values.typedefs ?? 'resolve').toLowerCase() as TypedefMode;
  if (!['resolve', 'annotate', 'raw'].includes(typedefMode)) {
    console.error(`Error: Invalid --typedefs "${values.typedefs}". Use resolve, annotate, or raw.`);
    process.exit(1);
  }
  const maxFields = values['max-fields'] ? Number(values['max-fields']) : 0;
  if (!Number.isInteger(maxFields) || maxFields < 0) {
    console.error(`Error: Invalid --max-fields "${values['max-fields']}". Must be a non-negative integer.`);
    process.exit(1);
  }
  let maxDepth: number | undefined;
  if (values.depth !== undefined) {
    maxDepth = Number(values.depth);
    if (!Number.isInteger(maxDepth) || maxDepth < 0) {
      console.error(`Error: Invalid --depth "${values.depth}". Must be a non-negative integer.`);
      process.exit(1);
    }
  }

  // Read inputs
  const sources: Array<{ path?: string; content: string }> = [];
  if (positionals.length === 1 && positionals[0] === '-') {
    sources.push({ path: '<stdin>', content: readStdin() });
  } else {
    const filePaths = collectInputFiles(positionals);
    if (filePaths.length === 0) {
      console.error('Error: No C/C++ files found in the specified input paths.');
      process.exit(1);
    }
    for (const fp of filePaths) {
      sources.push({ path: fp, content: readFileSync(fp, 'utf8') });
    }
  }

  const parseResult = parseCFiles(sources);
  if (parseResult.entities.length === 0) {
    console.error('Warning: No struct, union, or enum definitions found.');
    process.exit(1);
  }

  let mermaid: string;
  try {
    mermaid = generateMermaid(parseResult, {
      diagram,
      direction,
      title: values.title,
      includeEnums: !values['no-enums'],
      enumLinks: !values['no-enum-links'],
      cardinality: !values['no-cardinality'],
      stereotypes: !values['no-stereotypes'],
      colorByKind: !values['no-color-by-kind'],
      theme,
      typedefMode,
      compact: values.compact,
      groupFields: values['group-fields'],
      maxFields,
      include: values.include,
      exclude: values.exclude,
      root: values.root,
      maxDepth,
      bidirectional: values.bidirectional,
    });
  } catch (err) {
    console.error(`Error: ${(err as Error).message}`);
    process.exit(1);
  }

  // Determine output format
  let format = values.format?.toLowerCase();
  if (!format && values.out) {
    const ext = extname(values.out).toLowerCase();
    if (ext === '.svg') format = 'svg';
    else if (ext === '.mmd' || ext === '.mermaid') format = 'mmd';
    else if (ext === '.md' || ext === '.markdown') format = 'md';
    else format = 'both';
  }
  if (!format) {
    if (values.copy) format = 'md';
    else if (values.stdout) format = 'mmd';
    else format = 'both';
  }
  if (!['svg', 'mmd', 'md', 'both'].includes(format)) {
    console.error(`Error: Invalid format "${format}". Use svg, mmd, md, or both.`);
    process.exit(1);
  }

  const markdown = wrapMermaidMarkdown(mermaid);

  if (values.copy) {
    const clipboardContent =
      format === 'mmd'
        ? mermaid
        : format === 'svg'
          ? renderPeleSvg(mermaid, {
              theme,
              extraCss,
              fontSize,
              padding,
              embedThemeCss: !values['no-embed-css'],
              syntaxHighlight: !values['no-highlight'],
            }).svg
          : markdown;

    if (!copyToClipboard(clipboardContent)) {
      console.error('Error: Failed to copy to clipboard (no supported clipboard tool found).');
      process.exit(1);
    }

    const structCount = parseResult.entities.filter((e) => e.kind === 'struct').length;
    const unionCount = parseResult.entities.filter((e) => e.kind === 'union').length;
    const enumCount = parseResult.entities.filter((e) => e.kind === 'enum').length;
    const label = format === 'mmd' ? 'Mermaid syntax' : format === 'svg' ? 'Pele SVG' : 'Markdown ```mermaid block';
    console.error(
      `Copied ${label} to clipboard (${structCount} struct(s), ${unionCount} union(s), ${enumCount} enum(s), ${parseResult.relations.length} relationship(s)).`,
    );
    // If neither --out nor --stdout was requested, we're done after copying
    if (!values.out && !values.stdout) {
      return;
    }
  }

  if (values.stdout) {
    if (format === 'mmd') {
      process.stdout.write(mermaid);
    } else if (format === 'md') {
      process.stdout.write(markdown);
    } else if (format === 'svg') {
      const { svg } = renderPeleSvg(mermaid, {
        theme,
        extraCss,
        fontSize,
        padding,
        embedThemeCss: !values['no-embed-css'],
        syntaxHighlight: !values['no-highlight'],
      });
      process.stdout.write(svg + '\n');
    } else {
      console.error('Error: --stdout requires --format mmd, md, or svg (not both).');
      process.exit(1);
    }
    return;
  }

  // Determine output file paths
  let baseOut: string;
  if (values.out) {
    const ext = extname(values.out).toLowerCase();
    baseOut = ext === '.svg' || ext === '.mmd' || ext === '.mermaid' || ext === '.md' || ext === '.markdown'
      ? values.out.slice(0, -ext.length)
      : values.out;
  } else if (positionals[0] === '-') {
    baseOut = 'diagram';
  } else {
    const first = resolve(positionals[0]);
    const name = basename(first, extname(first));
    baseOut = join(process.cwd(), name);
  }

  const mmdPath =
    format === 'mmd' && values.out && extname(values.out)
      ? resolve(values.out)
      : resolve(`${baseOut}.mmd`);
  const mdPath =
    format === 'md' && values.out && extname(values.out)
      ? resolve(values.out)
      : resolve(`${baseOut}.md`);
  const svgPath =
    format === 'svg' && values.out && extname(values.out)
      ? resolve(values.out)
      : resolve(`${baseOut}.svg`);

  const written: string[] = [];

  if (format === 'mmd' || format === 'both') {
    mkdirSync(dirname(mmdPath), { recursive: true });
    writeFileSync(mmdPath, mermaid, 'utf8');
    written.push(mmdPath);
  }

  if (format === 'md') {
    mkdirSync(dirname(mdPath), { recursive: true });
    writeFileSync(mdPath, markdown, 'utf8');
    written.push(mdPath);
  }

  if (format === 'svg' || format === 'both') {
    const rendered = renderPeleSvg(mermaid, {
      theme,
      extraCss,
      fontSize,
      padding,
      embedThemeCss: !values['no-embed-css'],
      syntaxHighlight: !values['no-highlight'],
    });
    mkdirSync(dirname(svgPath), { recursive: true });
    writeFileSync(svgPath, rendered.svg, 'utf8');
    written.push(`${svgPath} (${Math.round(rendered.width)}x${Math.round(rendered.height)})`);
  }

  const structCount = parseResult.entities.filter((e) => e.kind === 'struct').length;
  const unionCount = parseResult.entities.filter((e) => e.kind === 'union').length;
  const enumCount = parseResult.entities.filter((e) => e.kind === 'enum').length;
  console.log(
    `Parsed ${structCount} struct(s), ${unionCount} union(s), ${enumCount} enum(s), ${parseResult.relations.length} relationship(s).`,
  );
  for (const w of written) {
    console.log(`  -> ${w}`);
  }
}

main();
