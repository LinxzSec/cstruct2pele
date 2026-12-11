import { render as peleRender, type RenderOptions } from 'pele';
import { buildThemeCss, getTheme, type PeleTheme } from './themes.js';

export interface SvgRenderOptions {
  /** Theme name or PeleTheme object (default: 'flexoki-light') */
  theme?: string | PeleTheme;
  /** Additional custom CSS to inject into the SVG */
  extraCss?: string;
  /** Font size in px (default: 14) */
  fontSize?: number;
  /** Outer diagram padding in px (default: 24) */
  padding?: number;
  /** Render class members in monospace font (default: true) */
  monospaceMembers?: boolean;
  /** Embed theme CSS directly inside the SVG so standalone SVG files look styled (default: true) */
  embedThemeCss?: boolean;
  /** Apply C syntax highlighting and alternating row stripes to struct members (default: true) */
  syntaxHighlight?: boolean;
}

export interface SvgRenderResult {
  svg: string;
  width: number;
  height: number;
}

const C_KEYWORDS = new Set([
  'const',
  'volatile',
  'restrict',
  'struct',
  'union',
  'enum',
  'signed',
  'unsigned',
  'short',
  'long',
]);

const C_PRIMITIVES = new Set([
  'void',
  'bool',
  '_Bool',
  'char',
  'int',
  'float',
  'double',
  'size_t',
  'ssize_t',
  'ptrdiff_t',
  'intptr_t',
  'uintptr_t',
  'int8_t',
  'int16_t',
  'int32_t',
  'int64_t',
  'uint8_t',
  'uint16_t',
  'uint32_t',
  'uint64_t',
  'intmax_t',
  'uintmax_t',
  'wchar_t',
  'time_t',
  'off_t',
  'pid_t',
  'uid_t',
  'gid_t',
  'mode_t',
  'dev_t',
  'ino_t',
]);

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function unescapeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function tspan(cls: string, text: string): string {
  return `<tspan class="${cls}">${escapeXml(text)}</tspan>`;
}

/**
 * Highlight a C type expression such as `const BlockDevice*`, `uint8_t[64]`, `PageFrame*[16]`.
 */
function highlightTypeExpr(typeExpr: string): string {
  // Split into tokens while preserving whitespace
  const tokenRe = /(\s+|->|\*+|\[[^\]]*\]|[A-Za-z_][A-Za-z0-9_]*|.)/g;
  let out = '';
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(typeExpr)) !== null) {
    const tok = match[0];
    if (/^\s+$/.test(tok)) {
      out += tok;
    } else if (tok === '->') {
      out += tspan('c2p-muted', tok);
    } else if (tok.startsWith('*') || tok.startsWith('[')) {
      out += tspan('c2p-ptr', tok);
    } else if (C_KEYWORDS.has(tok)) {
      out += tspan('c2p-kw', tok);
    } else if (C_PRIMITIVES.has(tok)) {
      out += tspan('c2p-prim', tok);
    } else if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(tok)) {
      out += tspan('c2p-type', tok);
    } else {
      out += escapeXml(tok);
    }
  }
  return out;
}

/**
 * Highlight a C function-pointer parameter list like `BlockDevice *bdev, const Packet *pkt`.
 */
function highlightParamList(params: string): string {
  if (!params.trim()) return '';
  return params
    .split(',')
    .map((param) => {
      const trimmed = param.trim();
      if (!trimmed) return '';
      if (trimmed === 'void' || trimmed === '...') {
        return trimmed === 'void' ? tspan('c2p-prim', 'void') : tspan('c2p-muted', '...');
      }
      // Split into type + trailing param name if present
      const m = trimmed.match(/^(.*?)([A-Za-z_][A-Za-z0-9_]*)$/);
      if (m && m[1].trim().length > 0 && !C_KEYWORDS.has(m[2]) && !C_PRIMITIVES.has(m[2])) {
        return highlightTypeExpr(m[1]) + tspan('c2p-field', m[2]);
      }
      return highlightTypeExpr(trimmed);
    })
    .join(tspan('c2p-muted', ', '));
}

/**
 * Convert a single Pele class member text string into syntax-highlighted SVG `<tspan>`s.
 */
function highlightMemberText(rawText: string, isMethod: boolean, isEnumNode: boolean): string {
  const text = unescapeXml(rawText).trim();
  if (!text) return escapeXml(rawText);

  // Truncation / summary lines like `... (+5 more fields)` or `... (4 primitive fields)`
  if (text.startsWith('...')) {
    return tspan('c2p-muted', text);
  }

  // Enum entry: `PKT_DATA = 0` or bare `COLOR_BLUE`
  const enumEq = text.match(/^([A-Za-z_][A-Za-z0-9_]*)(\s*=\s*)(.+)$/);
  if (enumEq) {
    return tspan('c2p-field', enumEq[1]) + tspan('c2p-muted', enumEq[2]) + tspan('c2p-num', enumEq[3]);
  }
  if (isEnumNode && /^[A-Za-z_][A-Za-z0-9_]*$/.test(text)) {
    return tspan('c2p-field', text);
  }

  // Function pointer / method: `on_recv(Connection *conn, const Packet *pkt) int` or `filters[4](...) int`
  const methodMatch = text.match(/^([+\-#~]?)([A-Za-z_][A-Za-z0-9_]*)(\[[^\]]*\])?\(([^)]*)\)(?:\s*(.*))?$/);
  if (isMethod || methodMatch) {
    if (methodMatch) {
      const [, vis, name, arr, params, ret] = methodMatch;
      let out = '';
      if (vis) out += tspan('c2p-muted', vis);
      out += tspan('c2p-method', name);
      if (arr) out += tspan('c2p-ptr', arr);
      out += tspan('c2p-muted', '(');
      out += highlightParamList(params);
      out += tspan('c2p-muted', ')');
      if (ret && ret.trim()) {
        out += ' ' + highlightTypeExpr(ret.trim());
      }
      return out;
    }
  }

  // Standard struct/union field: `[vis]<type> <name>[ [Nb]]`
  let rest = text;
  let visPrefix = '';
  if (/^[+\-#~]/.test(rest)) {
    visPrefix = rest[0];
    rest = rest.slice(1);
  }

  let bitfieldSuffix = '';
  const bitMatch = rest.match(/^(.*?)(\s+\[[^\]]+b\])$/);
  if (bitMatch) {
    rest = bitMatch[1];
    bitfieldSuffix = bitMatch[2];
  }

  // Split type and trailing field name (including `(anon union)` style)
  const anonMatch = rest.match(/^(.*\s)(\(anon [a-z]+\))$/);
  if (anonMatch) {
    return (
      (visPrefix ? tspan('c2p-muted', visPrefix) : '') +
      highlightTypeExpr(anonMatch[1]) +
      tspan('c2p-muted', anonMatch[2])
    );
  }

  const fieldMatch = rest.match(/^(.*\s)([A-Za-z_][A-Za-z0-9_]*)$/);
  if (fieldMatch) {
    const [, typePart, fieldName] = fieldMatch;
    return (
      (visPrefix ? tspan('c2p-muted', visPrefix) : '') +
      highlightTypeExpr(typePart) +
      tspan('c2p-field', fieldName) +
      (bitfieldSuffix ? tspan('c2p-num', bitfieldSuffix) : '')
    );
  }

  return highlightTypeExpr(text);
}

/**
 * Post-process Pele's SVG to add C syntax highlighting and alternating row backgrounds
 * inside class/struct member compartments.
 */
function enhancePeleSvg(svg: string): string {
  // Match each Pele class node group `<g class="pele-node pele-class ...">...</g></g>`
  // Pele outputs `<g class="pele-node pele-class ..."><rect x="..." y="..." width="..." height="..." .../>...<g class="pele-members" ...>...</g></g>`
  return svg.replace(
    /<g class="pele-node pele-class([^"]*)"([^>]*)><rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"([\s\S]*?)<g class="pele-members"([^>]*)>([\s\S]*?)<\/g><\/g>/g,
    (
      _full,
      classExtra: string,
      nodeAttrs: string,
      rectXStr: string,
      rectYStr: string,
      rectWStr: string,
      rectHStr: string,
      between: string,
      membersAttrs: string,
      membersInner: string,
    ) => {
      const isEnumNode = classExtra.includes('cEnum');
      const rectX = Number(rectXStr);
      const rectW = Number(rectWStr);

      const rowYs: number[] = [];
      const highlightedInner = membersInner.replace(
        /<text class="pele-member (pele-attribute|pele-method)"([^>]*)>([\s\S]*?)<\/text>/g,
        (_m, kindCls: string, textAttrs: string, innerText: string) => {
          const yMatch = textAttrs.match(/\by="([^"]+)"/);
          if (yMatch) rowYs.push(Number(yMatch[1]));

          // Strip inline `style="fill:...;"` so CSS syntax token classes control fill cleanly
          const cleanedAttrs = textAttrs.replace(/\s*style="fill:[^"]*;"/, '');
          const isMethod = kindCls === 'pele-method';
          const tspans = highlightMemberText(innerText, isMethod, isEnumNode);
          return `<text class="pele-member ${kindCls}"${cleanedAttrs}>${tspans}</text>`;
        },
      );

      // Add subtle alternating zebra stripes when a struct/union/enum has >= 4 rows
      let zebraRects = '';
      if (rowYs.length >= 4 && Number.isFinite(rectX) && Number.isFinite(rectW)) {
        const stripeX = (rectX + 1.5).toFixed(2);
        const stripeW = Math.max(0, rectW - 3).toFixed(2);
        // Estimate row height from adjacent y coordinates (default 18px)
        const rowH =
          rowYs.length >= 2 && rowYs[1] > rowYs[0] && rowYs[1] - rowYs[0] <= 28
            ? rowYs[1] - rowYs[0]
            : 18;
        for (let i = 1; i < rowYs.length; i += 2) {
          const stripeY = (rowYs[i] - rowH * 0.72).toFixed(2);
          zebraRects += `<rect class="c2p-zebra" x="${stripeX}" y="${stripeY}" width="${stripeW}" height="${rowH.toFixed(2)}" fill="var(--c2p-row-alt)" stroke="none"/>`;
        }
      }

      return `<g class="pele-node pele-class${classExtra}"${nodeAttrs}><rect x="${rectXStr}" y="${rectYStr}" width="${rectWStr}" height="${rectHStr}"${between}<g class="pele-members"${membersAttrs}>${zebraRects}${highlightedInner}</g></g>`;
    },
  );
}

/**
 * Inject a `<style>` block and background rect into a Pele-rendered SVG so it looks
 * identical when opened standalone in browsers, editors, or image viewers.
 */
function injectThemeIntoSvg(svg: string, theme: PeleTheme, extraCss?: string): string {
  const css = buildThemeCss(theme, extraCss);
  const styleTag = `<style>\n${css}\n</style>`;

  const openTagEnd = svg.indexOf('>');
  if (openTagEnd === -1) return svg;

  const head = svg.slice(0, openTagEnd + 1);
  const rest = svg.slice(openTagEnd + 1);

  const bgRect = `<rect width="100%" height="100%" fill="var(--pele-bg, ${theme.variables.bg})"/>`;
  return `${head}\n${styleTag}\n${bgRect}\n${rest}`;
}

/**
 * Render Mermaid syntax to a themed, syntax-highlighted SVG string using Pele.
 */
export function renderPeleSvg(mermaidSource: string, options: SvgRenderOptions = {}): SvgRenderResult {
  const theme =
    typeof options.theme === 'string'
      ? getTheme(options.theme)
      : options.theme ?? getTheme('flexoki-light');

  const peleOptions: RenderOptions = {
    fontFamily: theme.variables.font,
    fontFamilyMono: theme.variables.fontMono,
    fontSize: options.fontSize ?? 14,
    padding: options.padding ?? 24,
    monospace: options.monospaceMembers !== false ? ['members', 'attributes'] : [],
  };

  const rendered = peleRender(mermaidSource, peleOptions);
  let svg = options.syntaxHighlight !== false ? enhancePeleSvg(rendered.svg) : rendered.svg;
  svg =
    options.embedThemeCss !== false
      ? injectThemeIntoSvg(svg, theme, options.extraCss)
      : svg;

  return {
    svg,
    width: rendered.width,
    height: rendered.height,
  };
}
