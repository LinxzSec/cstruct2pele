export interface PeleTheme {
  name: string;
  description: string;
  variables: {
    bg: string;
    fg: string;
    fgOnLight: string;
    fgOnDark: string;
    muted: string;
    line: string;
    surface: string;
    surfaceAlt: string;
    border: string;
    accent: string;
    radius: string;
    font: string;
    fontMono: string;
  };
  /** Optional classDef fill/stroke palette for structs, unions, enums */
  entityClasses?: {
    struct?: { fill: string; stroke: string; color?: string };
    union?: { fill: string; stroke: string; color?: string };
    enum?: { fill: string; stroke: string; color?: string };
  };
  /** Syntax highlighting palette for C fields, types, pointers, bitfields, and methods in SVG */
  syntax: {
    keyword: string;
    primitive: string;
    userType: string;
    field: string;
    method: string;
    pointer: string;
    number: string;
    muted: string;
    rowAlt: string;
  };
}

const SANS_FONT = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
const MONO_FONT = '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Menlo, monospace';

export const THEMES: Record<string, PeleTheme> = {
  'flexoki-light': {
    name: 'flexoki-light',
    description: 'Warm paper light theme inspired by Flexoki / Obsidian',
    variables: {
      bg: '#fffcf0',
      fg: '#100f0f',
      fgOnLight: '#100f0f',
      fgOnDark: '#fffcf0',
      muted: '#6f6e69',
      line: '#575653',
      surface: '#f2f0e5',
      surfaceAlt: '#e6e4d9',
      border: '#cecdc3',
      accent: '#205ea6',
      radius: '6px',
      font: SANS_FONT,
      fontMono: MONO_FONT,
    },
    entityClasses: {
      struct: { fill: '#f2f0e5', stroke: '#205ea6', color: '#100f0f' },
      union: { fill: '#f7ece1', stroke: '#bc5215', color: '#100f0f' },
      enum: { fill: '#edf3e8', stroke: '#66800b', color: '#100f0f' },
    },
    syntax: {
      keyword: '#5e409d',
      primitive: '#24837b',
      userType: '#205ea6',
      field: '#100f0f',
      method: '#bc5215',
      pointer: '#af3029',
      number: '#66800b',
      muted: '#6f6e69',
      rowAlt: 'rgba(16, 15, 15, 0.04)',
    },
  },
  'flexoki-dark': {
    name: 'flexoki-dark',
    description: 'Warm ink dark theme inspired by Flexoki / Obsidian',
    variables: {
      bg: '#100f0f',
      fg: '#cecdc3',
      fgOnLight: '#100f0f',
      fgOnDark: '#cecdc3',
      muted: '#878580',
      line: '#878580',
      surface: '#1c1b1a',
      surfaceAlt: '#282726',
      border: '#403e3c',
      accent: '#4385be',
      radius: '6px',
      font: SANS_FONT,
      fontMono: MONO_FONT,
    },
    entityClasses: {
      struct: { fill: '#1c1b1a', stroke: '#4385be', color: '#cecdc3' },
      union: { fill: '#261b15', stroke: '#da702c', color: '#cecdc3' },
      enum: { fill: '#1c2216', stroke: '#879a39', color: '#cecdc3' },
    },
    syntax: {
      keyword: '#8b7ec8',
      primitive: '#3aa99f',
      userType: '#4385be',
      field: '#e6e4d9',
      method: '#da702c',
      pointer: '#d14d41',
      number: '#879a39',
      muted: '#878580',
      rowAlt: 'rgba(255, 252, 240, 0.045)',
    },
  },
  'github-light': {
    name: 'github-light',
    description: 'Clean technical light theme',
    variables: {
      bg: '#ffffff',
      fg: '#1f2328',
      fgOnLight: '#1f2328',
      fgOnDark: '#ffffff',
      muted: '#656d76',
      line: '#57606a',
      surface: '#f6f8fa',
      surfaceAlt: '#eaeef2',
      border: '#d0d7de',
      accent: '#0969da',
      radius: '6px',
      font: SANS_FONT,
      fontMono: MONO_FONT,
    },
    entityClasses: {
      struct: { fill: '#f6f8fa', stroke: '#0969da', color: '#1f2328' },
      union: { fill: '#fff8c5', stroke: '#9a6700', color: '#1f2328' },
      enum: { fill: '#dafbe1', stroke: '#1a7f37', color: '#1f2328' },
    },
    syntax: {
      keyword: '#8250df',
      primitive: '#0550ae',
      userType: '#0969da',
      field: '#1f2328',
      method: '#953800',
      pointer: '#cf222e',
      number: '#116329',
      muted: '#656d76',
      rowAlt: 'rgba(31, 35, 40, 0.04)',
    },
  },
  'github-dark': {
    name: 'github-dark',
    description: 'Clean technical dark theme',
    variables: {
      bg: '#0d1117',
      fg: '#e6edf3',
      fgOnLight: '#1f2328',
      fgOnDark: '#e6edf3',
      muted: '#8b949e',
      line: '#8b949e',
      surface: '#161b22',
      surfaceAlt: '#21262d',
      border: '#30363d',
      accent: '#58a6ff',
      radius: '6px',
      font: SANS_FONT,
      fontMono: MONO_FONT,
    },
    entityClasses: {
      struct: { fill: '#161b22', stroke: '#58a6ff', color: '#e6edf3' },
      union: { fill: '#272115', stroke: '#d29922', color: '#e6edf3' },
      enum: { fill: '#12261e', stroke: '#3fb950', color: '#e6edf3' },
    },
    syntax: {
      keyword: '#d2a8ff',
      primitive: '#79c0ff',
      userType: '#58a6ff',
      field: '#f0f6fc',
      method: '#ffa657',
      pointer: '#ff7b72',
      number: '#7ee787',
      muted: '#8b949e',
      rowAlt: 'rgba(240, 246, 252, 0.045)',
    },
  },
  nord: {
    name: 'nord',
    description: 'Arctic bluish dark palette',
    variables: {
      bg: '#2e3440',
      fg: '#eceff4',
      fgOnLight: '#2e3440',
      fgOnDark: '#eceff4',
      muted: '#9aa5b8',
      line: '#81a1c1',
      surface: '#3b4252',
      surfaceAlt: '#434c5e',
      border: '#4c566a',
      accent: '#88c0d0',
      radius: '6px',
      font: SANS_FONT,
      fontMono: MONO_FONT,
    },
    entityClasses: {
      struct: { fill: '#3b4252', stroke: '#88c0d0', color: '#eceff4' },
      union: { fill: '#433d42', stroke: '#d08770', color: '#eceff4' },
      enum: { fill: '#384644', stroke: '#a3be8c', color: '#eceff4' },
    },
    syntax: {
      keyword: '#b48ead',
      primitive: '#8fbcbb',
      userType: '#88c0d0',
      field: '#eceff4',
      method: '#ebcb8b',
      pointer: '#d08770',
      number: '#a3be8c',
      muted: '#9aa5b8',
      rowAlt: 'rgba(236, 239, 244, 0.05)',
    },
  },
  catppuccin: {
    name: 'catppuccin',
    description: 'Catppuccin Mocha pastel dark theme',
    variables: {
      bg: '#1e1e2e',
      fg: '#cdd6f4',
      fgOnLight: '#1e1e2e',
      fgOnDark: '#cdd6f4',
      muted: '#a6adc8',
      line: '#9399b2',
      surface: '#313244',
      surfaceAlt: '#45475a',
      border: '#585b70',
      accent: '#89b4fa',
      radius: '8px',
      font: SANS_FONT,
      fontMono: MONO_FONT,
    },
    entityClasses: {
      struct: { fill: '#313244', stroke: '#89b4fa', color: '#cdd6f4' },
      union: { fill: '#3a2f39', stroke: '#fab387', color: '#cdd6f4' },
      enum: { fill: '#2c3a37', stroke: '#a6e3a1', color: '#cdd6f4' },
    },
    syntax: {
      keyword: '#cba6f7',
      primitive: '#94e2d5',
      userType: '#89b4fa',
      field: '#cdd6f4',
      method: '#f9e2af',
      pointer: '#fab387',
      number: '#a6e3a1',
      muted: '#a6adc8',
      rowAlt: 'rgba(205, 214, 244, 0.05)',
    },
  },
  'tokyo-night': {
    name: 'tokyo-night',
    description: 'Deep indigo night theme',
    variables: {
      bg: '#1a1b26',
      fg: '#c0caf5',
      fgOnLight: '#1a1b26',
      fgOnDark: '#c0caf5',
      muted: '#7aa2f7',
      line: '#565f89',
      surface: '#24283b',
      surfaceAlt: '#292e42',
      border: '#414868',
      accent: '#7aa2f7',
      radius: '6px',
      font: SANS_FONT,
      fontMono: MONO_FONT,
    },
    entityClasses: {
      struct: { fill: '#24283b', stroke: '#7aa2f7', color: '#c0caf5' },
      union: { fill: '#2f262a', stroke: '#ff9e64', color: '#c0caf5' },
      enum: { fill: '#222d2b', stroke: '#9ece6a', color: '#c0caf5' },
    },
    syntax: {
      keyword: '#bb9af7',
      primitive: '#7dcfff',
      userType: '#7aa2f7',
      field: '#c0caf5',
      method: '#e0af68',
      pointer: '#ff9e64',
      number: '#9ece6a',
      muted: '#787c99',
      rowAlt: 'rgba(192, 202, 245, 0.05)',
    },
  },
  minimal: {
    name: 'minimal',
    description: 'Monochrome print-friendly theme',
    variables: {
      bg: '#ffffff',
      fg: '#111111',
      fgOnLight: '#111111',
      fgOnDark: '#ffffff',
      muted: '#555555',
      line: '#222222',
      surface: '#fafafa',
      surfaceAlt: '#f0f0f0',
      border: '#333333',
      accent: '#111111',
      radius: '3px',
      font: SANS_FONT,
      fontMono: MONO_FONT,
    },
    syntax: {
      keyword: '#555555',
      primitive: '#444444',
      userType: '#111111',
      field: '#111111',
      method: '#222222',
      pointer: '#444444',
      number: '#555555',
      muted: '#777777',
      rowAlt: 'rgba(0, 0, 0, 0.035)',
    },
  },
};

export function getTheme(name: string): PeleTheme {
  const theme = THEMES[name];
  if (!theme) {
    const available = Object.keys(THEMES).join(', ');
    throw new Error(`Unknown theme "${name}". Available themes: ${available}`);
  }
  return theme;
}

export function buildThemeCss(theme: PeleTheme, extraCss?: string): string {
  const v = theme.variables;
  const s = theme.syntax;
  const base = `.pele {
  background: ${v.bg};
  --pele-bg: ${v.bg};
  --pele-fg: ${v.fg};
  --pele-fg-on-light: ${v.fgOnLight};
  --pele-fg-on-dark: ${v.fgOnDark};
  --pele-muted: ${v.muted};
  --pele-line: ${v.line};
  --pele-surface: ${v.surface};
  --pele-surface-alt: ${v.surfaceAlt};
  --pele-border: ${v.border};
  --pele-accent: ${v.accent};
  --pele-radius: ${v.radius};
  --pele-font: ${v.font};
  --pele-font-mono: ${v.fontMono};
  --c2p-kw: ${s.keyword};
  --c2p-prim: ${s.primitive};
  --c2p-type: ${s.userType};
  --c2p-field: ${s.field};
  --c2p-method: ${s.method};
  --c2p-ptr: ${s.pointer};
  --c2p-num: ${s.number};
  --c2p-muted: ${s.muted};
  --c2p-row-alt: ${s.rowAlt};
}
.c2p-kw { fill: var(--c2p-kw); font-style: italic; }
.c2p-prim { fill: var(--c2p-prim); }
.c2p-type { fill: var(--c2p-type); font-weight: 600; }
.c2p-field { fill: var(--c2p-field); font-weight: 500; }
.c2p-method { fill: var(--c2p-method); font-weight: 600; }
.c2p-ptr { fill: var(--c2p-ptr); font-weight: 600; }
.c2p-num { fill: var(--c2p-num); }
.c2p-muted { fill: var(--c2p-muted); }
.pele-er .pele-er-type { fill: var(--c2p-prim); }
.pele-er .pele-er-name { fill: var(--c2p-field); font-weight: 600; }
.pele-er .pele-er-comment { fill: var(--c2p-method); font-style: italic; }`;
  return extraCss ? `${base}\n${extraCss}` : base;
}
