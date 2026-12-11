import type {
  CEntity,
  CEnumValue,
  CField,
  CRelation,
  CTypedef,
  EntityKind,
  ParseResult,
  RelationKind,
} from './types.js';

interface Token {
  type: 'ident' | 'number' | 'string' | 'punct';
  value: string;
  line: number;
}

const STORAGE_AND_QUALIFIERS = new Set([
  'const',
  'volatile',
  'restrict',
  '__restrict',
  '__restrict__',
  'static',
  'extern',
  'register',
  'auto',
  'inline',
  '__inline',
  '__inline__',
  '_Atomic',
  '__extension__',
]);

const DISPLAY_QUALIFIERS = new Set(['const', 'volatile']);

const PRIMITIVE_MODIFIERS = new Set([
  'signed',
  'unsigned',
  'short',
  'long',
]);

/**
 * Strip C comments and preprocessor directives while preserving line numbers.
 */
export function preprocessC(source: string): string {
  const len = source.length;
  let out = '';
  let i = 0;
  let atLineStart = true;

  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : '';

    // Line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') i++;
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len) {
        if (source[i] === '*' && i + 1 < len && source[i + 1] === '/') {
          i += 2;
          break;
        }
        if (source[i] === '\n') out += '\n';
        i++;
      }
      out += ' ';
      continue;
    }

    // Preprocessor directive at start of line
    if (atLineStart && ch === '#') {
      i++;
      while (i < len) {
        if (source[i] === '\\' && i + 1 < len && (source[i + 1] === '\n' || source[i + 1] === '\r')) {
          if (source[i + 1] === '\r' && i + 2 < len && source[i + 2] === '\n') {
            i += 3;
          } else {
            i += 2;
          }
          out += '\n';
          continue;
        }
        if (source[i] === '\n') {
          out += '\n';
          i++;
          break;
        }
        i++;
      }
      atLineStart = true;
      continue;
    }

    // String or char literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      out += ch;
      i++;
      while (i < len) {
        const c = source[i];
        out += c;
        i++;
        if (c === '\\' && i < len) {
          out += source[i];
          i++;
        } else if (c === quote) {
          break;
        }
      }
      atLineStart = false;
      continue;
    }

    if (ch === '\n') {
      out += '\n';
      atLineStart = true;
    } else if (ch === ' ' || ch === '\t' || ch === '\r') {
      out += ch;
    } else {
      out += ch;
      atLineStart = false;
    }
    i++;
  }

  return out;
}

/**
 * Tokenize preprocessed C source code.
 */
export function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const len = source.length;
  let i = 0;
  let line = 1;

  while (i < len) {
    const ch = source[i];

    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\f' || ch === '\v') {
      i++;
      continue;
    }

    // String / char literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let val = ch;
      i++;
      while (i < len) {
        const c = source[i];
        if (c === '\n') line++;
        val += c;
        i++;
        if (c === '\\' && i < len) {
          if (source[i] === '\n') line++;
          val += source[i];
          i++;
        } else if (c === quote) {
          break;
        }
      }
      tokens.push({ type: 'string', value: val, line });
      continue;
    }

    // Identifier
    if (/[A-Za-z_$]/.test(ch)) {
      let val = ch;
      i++;
      while (i < len && /[A-Za-z0-9_$]/.test(source[i])) {
        val += source[i];
        i++;
      }
      tokens.push({ type: 'ident', value: val, line });
      continue;
    }

    // Number (hex, binary, oct, float, int with suffixes)
    if (/[0-9]/.test(ch)) {
      let val = ch;
      i++;
      while (i < len && /[A-Za-z0-9_.]/.test(source[i])) {
        val += source[i];
        i++;
      }
      tokens.push({ type: 'number', value: val, line });
      continue;
    }

    // Multi-char operators we may see in expressions (e.g. <<, >>, ->, ::, <=, >=, ==, !=)
    const two = source.slice(i, i + 2);
    if (['<<', '>>', '->', '::', '<=', '>=', '==', '!=', '&&', '||'].includes(two)) {
      tokens.push({ type: 'punct', value: two, line });
      i += 2;
      continue;
    }

    tokens.push({ type: 'punct', value: ch, line });
    i++;
  }

  return tokens;
}

class TokenStream {
  private pos = 0;

  constructor(private readonly tokens: Token[]) {}

  eof(): boolean {
    return this.pos >= this.tokens.length;
  }

  peek(offset = 0): Token | undefined {
    return this.tokens[this.pos + offset];
  }

  next(): Token | undefined {
    return this.tokens[this.pos++];
  }

  index(): number {
    return this.pos;
  }

  seek(idx: number): void {
    this.pos = idx;
  }

  match(value: string): boolean {
    if (this.peek()?.value === value) {
      this.pos++;
      return true;
    }
    return false;
  }

  /** Skip compiler attributes like `__attribute__((...))`, `_Alignas(...)`, `__declspec(...)`. */
  skipAttributes(): void {
    while (!this.eof()) {
      const tok = this.peek();
      if (!tok || tok.type !== 'ident') break;
      if (
        tok.value === '__attribute__' ||
        tok.value === '__attribute' ||
        tok.value === '__declspec' ||
        tok.value === '_Alignas' ||
        tok.value === 'alignas' ||
        tok.value === '__aligned'
      ) {
        this.next();
        if (this.peek()?.value === '(') {
          this.consumeBalanced('(', ')');
        }
        continue;
      }
      if (
        tok.value === '__packed' ||
        tok.value === '__extension__' ||
        tok.value === 'PACKED'
      ) {
        this.next();
        continue;
      }
      break;
    }
  }

  /** Consume tokens from an opening delimiter through its matching closing delimiter. */
  consumeBalanced(open: string, close: string): Token[] {
    const result: Token[] = [];
    if (this.peek()?.value !== open) return result;
    let depth = 0;
    while (!this.eof()) {
      const tok = this.next()!;
      result.push(tok);
      if (tok.value === open) depth++;
      else if (tok.value === close) {
        depth--;
        if (depth === 0) break;
      }
    }
    return result;
  }

  /** Collect tokens until a top-level `;` (respecting nested parens/braces/brackets). */
  consumeUntilSemicolon(): Token[] {
    const result: Token[] = [];
    let braceDepth = 0;
    let parenDepth = 0;
    let bracketDepth = 0;

    while (!this.eof()) {
      const tok = this.next()!;
      if (tok.value === ';' && braceDepth === 0 && parenDepth === 0 && bracketDepth === 0) {
        break;
      }
      if (tok.value === '{') braceDepth++;
      else if (tok.value === '}') braceDepth = Math.max(0, braceDepth - 1);
      else if (tok.value === '(') parenDepth++;
      else if (tok.value === ')') parenDepth = Math.max(0, parenDepth - 1);
      else if (tok.value === '[') bracketDepth++;
      else if (tok.value === ']') bracketDepth = Math.max(0, bracketDepth - 1);
      result.push(tok);
    }
    return result;
  }
}

/**
 * Format a slice of tokens back into clean C syntax.
 */
function formatTokens(tokens: Token[]): string {
  let out = '';
  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i].value;
    const prev = i > 0 ? tokens[i - 1].value : '';
    if (i === 0) {
      out += cur;
      continue;
    }
    const noSpaceBefore =
      cur === ',' ||
      cur === ';' ||
      cur === ')' ||
      cur === ']' ||
      cur === '[' ||
      cur === '->' ||
      cur === '.' ||
      (cur === '(' && (prev === '(' || prev === '*'));
    const noSpaceAfter =
      prev === '(' ||
      prev === '[' ||
      prev === '->' ||
      prev === '.' ||
      (prev === '*' && cur === '*') ||
      (prev === '*' && /^[A-Za-z_$)]/.test(cur));

    if (noSpaceBefore || noSpaceAfter) {
      out += cur;
    } else {
      out += ' ' + cur;
    }
  }
  return out.trim();
}

/**
 * Split tokens by top-level comma (respecting parens, brackets, braces).
 */
function splitByTopLevelComma(tokens: Token[]): Token[][] {
  const parts: Token[][] = [];
  let current: Token[] = [];
  let p = 0;
  let b = 0;
  let c = 0;

  for (const tok of tokens) {
    if (tok.value === '(') p++;
    else if (tok.value === ')') p = Math.max(0, p - 1);
    else if (tok.value === '[') b++;
    else if (tok.value === ']') b = Math.max(0, b - 1);
    else if (tok.value === '{') c++;
    else if (tok.value === '}') c = Math.max(0, c - 1);

    if (tok.value === ',' && p === 0 && b === 0 && c === 0) {
      parts.push(current);
      current = [];
    } else {
      current.push(tok);
    }
  }
  if (current.length > 0) parts.push(current);
  return parts;
}

/**
 * Strip compiler attributes from a flat token array.
 */
function stripAttributesFromTokens(tokens: Token[]): Token[] {
  const s = new TokenStream(tokens);
  const out: Token[] = [];
  while (!s.eof()) {
    s.skipAttributes();
    const tok = s.next();
    if (tok) out.push(tok);
  }
  return out;
}

interface ParsedDeclarator {
  name: string;
  pointerDepth: number;
  arrayDims: string[];
  bitfield?: string;
  isFunctionPointer: boolean;
  fnPtrParams?: string;
}

/**
 * Parse a single declarator (e.g. `*next`, `data[16]`, `flags : 3`, `(*cb)(int a, int b)`).
 */
function parseDeclarator(rawTokens: Token[]): ParsedDeclarator | null {
  const tokens = stripAttributesFromTokens(rawTokens);
  if (tokens.length === 0) return null;

  // Check for bitfield `:` at top level
  let bitfield: string | undefined;
  let mainTokens = tokens;
  let p = 0;
  let b = 0;
  for (let i = 0; i < tokens.length; i++) {
    const v = tokens[i].value;
    if (v === '(') p++;
    else if (v === ')') p = Math.max(0, p - 1);
    else if (v === '[') b++;
    else if (v === ']') b = Math.max(0, b - 1);
    else if (v === ':' && p === 0 && b === 0) {
      mainTokens = tokens.slice(0, i);
      bitfield = formatTokens(tokens.slice(i + 1));
      break;
    }
  }

  // Anonymous padding bitfield: e.g. `unsigned : 4;`
  if (mainTokens.length === 0 && bitfield !== undefined) {
    return {
      name: '',
      pointerDepth: 0,
      arrayDims: [],
      bitfield,
      isFunctionPointer: false,
    };
  }

  // Check for function pointer: leading `*`s optional, then `(` containing `*` and ident, followed by `(` params `)`
  let idx = 0;
  let leadingStars = 0;
  while (
    idx < mainTokens.length &&
    (mainTokens[idx].value === '*' || STORAGE_AND_QUALIFIERS.has(mainTokens[idx].value))
  ) {
    if (mainTokens[idx].value === '*') leadingStars++;
    idx++;
  }

  if (idx < mainTokens.length && mainTokens[idx].value === '(') {
    // Find matching ')'
    let depth = 0;
    let closeIdx = -1;
    for (let i = idx; i < mainTokens.length; i++) {
      if (mainTokens[i].value === '(') depth++;
      else if (mainTokens[i].value === ')') {
        depth--;
        if (depth === 0) {
          closeIdx = i;
          break;
        }
      }
    }

    if (closeIdx !== -1 && closeIdx + 1 < mainTokens.length && mainTokens[closeIdx + 1].value === '(') {
      const inner = mainTokens.slice(idx + 1, closeIdx);
      const hasStar = inner.some((t) => t.value === '*');
      if (hasStar) {
        // Extract name and array dims inside `(*name[8])`
        let fnName = '';
        const fnArrayDims: string[] = [];
        let j = 0;
        let innerStars = 0;
        while (j < inner.length) {
          if (inner[j].value === '*') {
            innerStars++;
            j++;
          } else if (STORAGE_AND_QUALIFIERS.has(inner[j].value)) {
            j++;
          } else if (inner[j].type === 'ident' && !fnName) {
            fnName = inner[j].value;
            j++;
          } else if (inner[j].value === '[') {
            let bDepth = 0;
            const dimToks: Token[] = [];
            while (j < inner.length) {
              if (inner[j].value === '[') {
                if (bDepth > 0) dimToks.push(inner[j]);
                bDepth++;
              } else if (inner[j].value === ']') {
                bDepth--;
                if (bDepth === 0) {
                  j++;
                  break;
                }
                dimToks.push(inner[j]);
              } else {
                dimToks.push(inner[j]);
              }
              j++;
            }
            fnArrayDims.push(formatTokens(dimToks));
          } else {
            j++;
          }
        }

        // Extract parameter list from `(...)`
        let pDepth = 0;
        const paramToks: Token[] = [];
        for (let k = closeIdx + 1; k < mainTokens.length; k++) {
          const v = mainTokens[k].value;
          if (v === '(') {
            if (pDepth > 0) paramToks.push(mainTokens[k]);
            pDepth++;
          } else if (v === ')') {
            pDepth--;
            if (pDepth === 0) break;
            paramToks.push(mainTokens[k]);
          } else {
            paramToks.push(mainTokens[k]);
          }
        }

        return {
          name: fnName,
          pointerDepth: Math.max(1, innerStars + leadingStars),
          arrayDims: fnArrayDims,
          isFunctionPointer: true,
          fnPtrParams: formatTokens(paramToks),
        };
      }
    }
  }

  // Standard declarator: optional `*`/qualifiers, then ident, then optional `[dim]...`
  let name = '';
  const arrayDims: string[] = [];
  if (idx < mainTokens.length && mainTokens[idx].type === 'ident') {
    name = mainTokens[idx].value;
    idx++;
  }

  while (idx < mainTokens.length && mainTokens[idx].value === '[') {
    let bDepth = 0;
    const dimToks: Token[] = [];
    while (idx < mainTokens.length) {
      const tok = mainTokens[idx];
      if (tok.value === '[') {
        if (bDepth > 0) dimToks.push(tok);
        bDepth++;
      } else if (tok.value === ']') {
        bDepth--;
        if (bDepth === 0) {
          idx++;
          break;
        }
        dimToks.push(tok);
      } else {
        dimToks.push(tok);
      }
      idx++;
    }
    arrayDims.push(formatTokens(dimToks));
  }

  if (!name && bitfield === undefined) return null;

  return {
    name,
    pointerDepth: leadingStars,
    arrayDims,
    bitfield,
    isFunctionPointer: false,
  };
}

interface ParsedTypeSpec {
  displayBase: string;
  baseType: string;
  tagKind?: EntityKind;
}

/**
 * Extract the base type spec from declaration specifier tokens (e.g. `const struct Node`, `unsigned long int`).
 */
function parseTypeSpec(specTokens: Token[]): ParsedTypeSpec {
  const cleaned = stripAttributesFromTokens(specTokens);
  let tagKind: EntityKind | undefined;
  const qualifiers: string[] = [];
  const typeParts: string[] = [];

  for (const tok of cleaned) {
    if (tok.value === 'struct' || tok.value === 'union' || tok.value === 'enum') {
      tagKind = tok.value;
      continue;
    }
    if (STORAGE_AND_QUALIFIERS.has(tok.value)) {
      if (DISPLAY_QUALIFIERS.has(tok.value) && !qualifiers.includes(tok.value)) {
        qualifiers.push(tok.value);
      }
      continue;
    }
    typeParts.push(tok.value);
  }

  const baseType = typeParts.length > 0 ? typeParts[typeParts.length - 1] : '';
  const displayParts: string[] = [...qualifiers];
  if (tagKind) displayParts.push(tagKind);
  displayParts.push(...typeParts);

  return {
    displayBase: displayParts.join(' ').trim() || 'int',
    baseType,
    tagKind,
  };
}

/**
 * Split a C declaration (without trailing `;`) into [typeSpecTokens, declaratorTokenLists].
 * Example: `const struct Node *next, *prev` ->
 *   spec: `[const, struct, Node]`
 *   declarators: `[[*, next], [*, prev]]`
 */
function splitSpecAndDeclarators(declTokens: Token[]): {
  specTokens: Token[];
  declarators: Token[][];
} | null {
  const parts = splitByTopLevelComma(declTokens);
  if (parts.length === 0 || parts[0].length === 0) return null;

  const first = parts[0];

  // Check if first contains a function pointer `(*...)` — everything before that `(` (minus leading `*`s belonging to return type? No, return type `*`s stay with spec!)
  let fnParenIdx = -1;
  for (let i = 0; i < first.length; i++) {
    if (first[i].value === '(') {
      // Find matching ')'
      let depth = 0;
      let closeIdx = -1;
      for (let j = i; j < first.length; j++) {
        if (first[j].value === '(') depth++;
        else if (first[j].value === ')') {
          depth--;
          if (depth === 0) {
            closeIdx = j;
            break;
          }
        }
      }
      if (closeIdx !== -1 && closeIdx + 1 < first.length && first[closeIdx + 1].value === '(') {
        const inner = first.slice(i + 1, closeIdx);
        if (inner.some((t) => t.value === '*')) {
          fnParenIdx = i;
          break;
        }
      }
    }
  }

  if (fnParenIdx !== -1) {
    const specTokens = first.slice(0, fnParenIdx);
    const firstDecl = first.slice(fnParenIdx);
    return {
      specTokens,
      declarators: [firstDecl, ...parts.slice(1)],
    };
  }

  // Find the boundary in `first` where the declarator starts:
  // Scan before any `[` or `:`: the declarator starts at the first `*`, or at the last identifier if it's not a primitive modifier/qualifier/tag keyword.
  let endBeforeSuffix = first.length;
  for (let i = 0; i < first.length; i++) {
    if (first[i].value === '[' || first[i].value === ':') {
      endBeforeSuffix = i;
      break;
    }
  }

  // If there is a `*` before endBeforeSuffix, the declarator starts at the first `*`
  let firstStar = -1;
  for (let i = 0; i < endBeforeSuffix; i++) {
    if (first[i].value === '*') {
      firstStar = i;
      break;
    }
  }

  let splitIdx = endBeforeSuffix;
  if (firstStar !== -1) {
    splitIdx = firstStar;
  } else if (endBeforeSuffix > 1) {
    // Anonymous bitfield like `unsigned int : 4` -> splitIdx stays endBeforeSuffix
    const lastTok = first[endBeforeSuffix - 1];
    const hasBitfieldColon = endBeforeSuffix < first.length && first[endBeforeSuffix].value === ':';
    const isModifierOrPrimitive =
      PRIMITIVE_MODIFIERS.has(lastTok.value) ||
      STORAGE_AND_QUALIFIERS.has(lastTok.value) ||
      lastTok.value === 'int' ||
      lastTok.value === 'char' ||
      lastTok.value === 'void' ||
      lastTok.value === 'float' ||
      lastTok.value === 'double';

    if (lastTok.type === 'ident' && !(hasBitfieldColon && isModifierOrPrimitive)) {
      splitIdx = endBeforeSuffix - 1;
    }
  }

  const specTokens = first.slice(0, splitIdx);
  const firstDecl = first.slice(splitIdx);
  return {
    specTokens,
    declarators: [firstDecl, ...parts.slice(1)],
  };
}

function buildFieldTypeString(
  spec: ParsedTypeSpec,
  decl: ParsedDeclarator,
  rawReturnSpec?: Token[],
): string {
  if (decl.isFunctionPointer) {
    const retStr = rawReturnSpec ? formatTokens(stripAttributesFromTokens(rawReturnSpec)) : spec.displayBase;
    const arr = decl.arrayDims.map((d) => `[${d}]`).join('');
    return `${retStr} (*${arr})(${decl.fnPtrParams ?? ''})`;
  }
  const stars = decl.pointerDepth > 0 ? ' ' + '*'.repeat(decl.pointerDepth) : '';
  const dims = decl.arrayDims.map((d) => `[${d}]`).join('');
  return `${spec.displayBase}${stars}${dims}`.trim();
}

export class CHeaderParser {
  private entities: CEntity[] = [];
  private entityById = new Map<string, CEntity>();
  private entityByTag = new Map<string, CEntity>();
  private typedefs: CTypedef[] = [];
  private warnings: string[] = [];
  private anonCounter = 0;

  parseSource(source: string, sourceFile?: string): void {
    const cleaned = preprocessC(source);
    const tokens = tokenize(cleaned);
    const stream = new TokenStream(tokens);
    this.parseTopLevel(stream, sourceFile);
  }

  finalize(): ParseResult {
    const relations = this.resolveRelationships();
    return {
      entities: this.entities,
      typedefs: this.typedefs,
      relations,
      warnings: this.warnings,
    };
  }

  private uniqueId(base: string): string {
    const sanitized = base.replace(/[^A-Za-z0-9_]/g, '_') || `Anon_${++this.anonCounter}`;
    if (!this.entityById.has(sanitized)) return sanitized;
    let n = 2;
    while (this.entityById.has(`${sanitized}_${n}`)) n++;
    return `${sanitized}_${n}`;
  }

  private registerEntity(entity: CEntity): CEntity {
    // If an entity with same tagName & kind already exists and has no fields (forward decl), upgrade it
    if (entity.tagName) {
      const key = `${entity.kind}:${entity.tagName}`;
      const existing = this.entityByTag.get(key);
      if (existing) {
        if (existing.fields.length === 0 && existing.enumValues.length === 0) {
          existing.fields = entity.fields;
          existing.enumValues = entity.enumValues;
          if (entity.name && existing.name === existing.tagName) {
            existing.name = entity.name;
          }
          for (const td of entity.typedefNames) {
            if (!existing.typedefNames.includes(td)) existing.typedefNames.push(td);
          }
          return existing;
        }
      }
    }

    this.entities.push(entity);
    this.entityById.set(entity.id, entity);
    if (entity.tagName) {
      this.entityByTag.set(`${entity.kind}:${entity.tagName}`, entity);
    }
    return entity;
  }

  private parseTopLevel(stream: TokenStream, sourceFile?: string): void {
    while (!stream.eof()) {
      stream.skipAttributes();
      const tok = stream.peek();
      if (!tok) break;

      if (tok.value === ';') {
        stream.next();
        continue;
      }

      // Unwrap `extern "C" { ... }`
      if (tok.value === 'extern' && stream.peek(1)?.type === 'string' && stream.peek(2)?.value === '{') {
        stream.next(); // extern
        stream.next(); // "C"
        const body = stream.consumeBalanced('{', '}');
        const inner = body.slice(1, -1);
        this.parseTopLevel(new TokenStream(inner), sourceFile);
        continue;
      }

      // `typedef ... ;`
      if (tok.value === 'typedef') {
        stream.next();
        this.parseTypedef(stream, sourceFile);
        continue;
      }

      // Top-level `struct` / `union` / `enum`
      if (tok.value === 'struct' || tok.value === 'union' || tok.value === 'enum') {
        const saved = stream.index();
        const kind = tok.value as EntityKind;
        stream.next();
        stream.skipAttributes();

        let tagName: string | undefined;
        if (stream.peek()?.type === 'ident') {
          tagName = stream.next()!.value;
          stream.skipAttributes();
        }

        if (stream.peek()?.value === '{') {
          const bodyToks = stream.consumeBalanced('{', '}');
          stream.consumeUntilSemicolon();
          if (tagName) {
            this.buildAndRegisterEntity(kind, tagName, tagName, [], bodyToks.slice(1, -1), sourceFile);
          }
          continue;
        } else {
          // Not a definition (e.g. forward decl `struct Foo;` or function returning `struct Foo`)
          stream.seek(saved);
          this.skipStatementOrFunction(stream);
          continue;
        }
      }

      // Anything else (function decl/def, global var, etc.)
      this.skipStatementOrFunction(stream);
    }
  }

  private skipStatementOrFunction(stream: TokenStream): void {
    let parenDepth = 0;
    let bracketDepth = 0;
    while (!stream.eof()) {
      const tok = stream.next()!;
      if (tok.value === '(') parenDepth++;
      else if (tok.value === ')') parenDepth = Math.max(0, parenDepth - 1);
      else if (tok.value === '[') bracketDepth++;
      else if (tok.value === ']') bracketDepth = Math.max(0, bracketDepth - 1);
      else if (tok.value === '{' && parenDepth === 0 && bracketDepth === 0) {
        // Consume function body or block
        let depth = 1;
        while (!stream.eof() && depth > 0) {
          const t = stream.next()!;
          if (t.value === '{') depth++;
          else if (t.value === '}') depth--;
        }
        return;
      } else if (tok.value === ';' && parenDepth === 0 && bracketDepth === 0) {
        return;
      }
    }
  }

  private parseTypedef(stream: TokenStream, sourceFile?: string): void {
    stream.skipAttributes();
    const tok = stream.peek();
    if (!tok) return;

    // Check for `typedef struct/union/enum [Tag] { ... } Alias1, *Alias2;`
    if (tok.value === 'struct' || tok.value === 'union' || tok.value === 'enum') {
      const saved = stream.index();
      const kind = tok.value as EntityKind;
      stream.next();
      stream.skipAttributes();

      let tagName: string | undefined;
      if (stream.peek()?.type === 'ident') {
        tagName = stream.next()!.value;
        stream.skipAttributes();
      }

      if (stream.peek()?.value === '{') {
        const bodyToks = stream.consumeBalanced('{', '}');
        const tailToks = stream.consumeUntilSemicolon();
        const aliasDecls = splitByTopLevelComma(tailToks)
          .map((t) => parseDeclarator(t))
          .filter((d): d is ParsedDeclarator => d !== null && d.name.length > 0);

        const directAliases = aliasDecls
          .filter((d) => d.pointerDepth === 0 && d.arrayDims.length === 0 && !d.isFunctionPointer)
          .map((d) => d.name);

        const primaryName = directAliases[0] ?? tagName ?? `Anon_${kind}_${++this.anonCounter}`;
        const entity = this.buildAndRegisterEntity(
          kind,
          primaryName,
          tagName,
          directAliases,
          bodyToks.slice(1, -1),
          sourceFile,
        );

        // Register pointer/array/secondary aliases as typedefs pointing to this entity
        for (const decl of aliasDecls) {
          if (decl.name === entity.name && decl.pointerDepth === 0 && decl.arrayDims.length === 0) {
            continue;
          }
          this.typedefs.push({
            name: decl.name,
            targetType: `${kind} ${entity.name}${decl.pointerDepth > 0 ? ' ' + '*'.repeat(decl.pointerDepth) : ''}`,
            baseType: entity.name,
            pointerDepth: decl.pointerDepth,
            arrayDims: decl.arrayDims,
            isFunctionPointer: decl.isFunctionPointer,
            tagKind: kind,
            sourceFile,
          });
        }
        return;
      }

      // Otherwise rewind and parse as a regular typedef alias (e.g. `typedef struct Node *NodePtr;`)
      stream.seek(saved);
    }

    // General typedef: `typedef <type> <decl1>, <decl2>;`
    const stmtToks = stream.consumeUntilSemicolon();
    if (stmtToks.length < 2) return;

    const split = splitSpecAndDeclarators(stmtToks);
    if (!split) return;
    const spec = parseTypeSpec(split.specTokens);

    for (const declToks of split.declarators) {
      const decl = parseDeclarator(declToks);
      if (!decl || !decl.name) continue;
      this.typedefs.push({
        name: decl.name,
        targetType: buildFieldTypeString(spec, decl, split.specTokens),
        baseType: spec.baseType,
        pointerDepth: decl.pointerDepth,
        arrayDims: decl.arrayDims,
        isFunctionPointer: decl.isFunctionPointer,
        tagKind: spec.tagKind,
        sourceFile,
      });

      // If `typedef struct Foo Bar;` (direct non-pointer alias) and Foo already exists, add Bar to its typedefNames
      if (decl.pointerDepth === 0 && decl.arrayDims.length === 0 && !decl.isFunctionPointer && spec.tagKind) {
        const existing = this.entityByTag.get(`${spec.tagKind}:${spec.baseType}`);
        if (existing && !existing.typedefNames.includes(decl.name)) {
          existing.typedefNames.push(decl.name);
        }
      }
    }
  }

  private buildAndRegisterEntity(
    kind: EntityKind,
    primaryName: string,
    tagName: string | undefined,
    typedefNames: string[],
    bodyTokens: Token[],
    sourceFile?: string,
    isNested = false,
    parentId?: string,
  ): CEntity {
    const id = this.uniqueId(primaryName);
    const entity: CEntity = {
      id,
      name: primaryName,
      tagName: tagName && tagName !== primaryName ? tagName : tagName,
      typedefNames: Array.from(new Set(typedefNames)),
      kind,
      fields: [],
      enumValues: [],
      sourceFile,
      isNested,
      parentId,
    };

    // Register before parsing body so nested entities have a stable parentId
    const registered = this.registerEntity(entity);

    if (kind === 'enum') {
      registered.enumValues = this.parseEnumBody(bodyTokens);
    } else {
      registered.fields = this.parseStructOrUnionBody(bodyTokens, registered, sourceFile);
    }

    return registered;
  }

  private parseEnumBody(bodyTokens: Token[]): CEnumValue[] {
    const values: CEnumValue[] = [];
    const items = splitByTopLevelComma(bodyTokens);
    for (const item of items) {
      const cleaned = stripAttributesFromTokens(item);
      if (cleaned.length === 0) continue;
      const nameTok = cleaned[0];
      if (nameTok.type !== 'ident') continue;

      const eqIdx = cleaned.findIndex((t) => t.value === '=');
      if (eqIdx !== -1 && eqIdx + 1 < cleaned.length) {
        const expr = formatTokens(cleaned.slice(eqIdx + 1));
        values.push({ name: nameTok.value, value: expr });
      } else {
        values.push({ name: nameTok.value });
      }
    }
    return values;
  }

  private parseStructOrUnionBody(
    bodyTokens: Token[],
    parent: CEntity,
    sourceFile?: string,
  ): CField[] {
    const fields: CField[] = [];
    const stream = new TokenStream(bodyTokens);
    let anonMemberIndex = 0;

    while (!stream.eof()) {
      stream.skipAttributes();
      const tok = stream.peek();
      if (!tok) break;
      if (tok.value === ';') {
        stream.next();
        continue;
      }

      // Check for nested `struct` / `union` / `enum` definition inside body
      const saved = stream.index();
      const leadingQuals: string[] = [];
      while (!stream.eof() && STORAGE_AND_QUALIFIERS.has(stream.peek()!.value)) {
        const q = stream.next()!.value;
        if (DISPLAY_QUALIFIERS.has(q)) leadingQuals.push(q);
      }

      const maybeKind = stream.peek();
      if (
        maybeKind &&
        (maybeKind.value === 'struct' || maybeKind.value === 'union' || maybeKind.value === 'enum')
      ) {
        const kind = maybeKind.value as EntityKind;
        stream.next();
        stream.skipAttributes();

        let nestedTag: string | undefined;
        if (stream.peek()?.type === 'ident') {
          nestedTag = stream.next()!.value;
          stream.skipAttributes();
        }

        if (stream.peek()?.value === '{') {
          const nestedBody = stream.consumeBalanced('{', '}');
          const tailToks = stream.consumeUntilSemicolon();
          const decls = splitByTopLevelComma(tailToks)
            .map((t) => parseDeclarator(t))
            .filter((d): d is ParsedDeclarator => d !== null && d.name.length > 0);

          if (decls.length > 0) {
            const firstFieldName = decls[0].name;
            const nestedName = nestedTag ?? `${parent.name}_${firstFieldName}`;
            const nestedEntity = this.buildAndRegisterEntity(
              kind,
              nestedName,
              nestedTag,
              [],
              nestedBody.slice(1, -1),
              sourceFile,
              true,
              parent.id,
            );

            const spec: ParsedTypeSpec = {
              displayBase: [...leadingQuals, kind, nestedEntity.name].join(' ').trim(),
              baseType: nestedEntity.name,
              tagKind: kind,
            };

            for (const decl of decls) {
              fields.push({
                name: decl.name,
                type: buildFieldTypeString(spec, decl),
                baseType: nestedEntity.name,
                tagKind: kind,
                pointerDepth: decl.pointerDepth,
                arrayDims: decl.arrayDims,
                bitfield: decl.bitfield,
                isFunctionPointer: decl.isFunctionPointer,
                fnPtrParams: decl.fnPtrParams,
                sourceFile,
              });
            }
          } else {
            // C11 anonymous unnamed struct/union member, e.g. `union { int i; float f; };`
            anonMemberIndex++;
            const suffix = anonMemberIndex === 1 ? kind : `${kind}${anonMemberIndex}`;
            const nestedName = nestedTag ?? `${parent.name}_${suffix}`;
            const nestedEntity = this.buildAndRegisterEntity(
              kind,
              nestedName,
              nestedTag,
              [],
              nestedBody.slice(1, -1),
              sourceFile,
              true,
              parent.id,
            );

            fields.push({
              name: `(anon ${kind})`,
              type: `${kind} ${nestedEntity.name}`,
              baseType: nestedEntity.name,
              tagKind: kind,
              pointerDepth: 0,
              arrayDims: [],
              isFunctionPointer: false,
              sourceFile,
            });
          }
          continue;
        }
      }

      // Not a nested `{ ... }` definition — rewind and parse standard field declaration
      stream.seek(saved);
      const declStmt = stream.consumeUntilSemicolon();
      if (declStmt.length === 0) continue;

      const split = splitSpecAndDeclarators(declStmt);
      if (!split) continue;

      const spec = parseTypeSpec(split.specTokens);
      for (const declToks of split.declarators) {
        const decl = parseDeclarator(declToks);
        if (!decl) continue;

        const fieldName = decl.name || (decl.bitfield ? '_pad' : '');
        if (!fieldName) continue;

        fields.push({
          name: fieldName,
          type: buildFieldTypeString(spec, decl, split.specTokens),
          baseType: spec.baseType,
          tagKind: spec.tagKind,
          pointerDepth: decl.pointerDepth,
          arrayDims: decl.arrayDims,
          bitfield: decl.bitfield,
          isFunctionPointer: decl.isFunctionPointer,
          fnPtrParams: decl.fnPtrParams,
          fnPtrReturnType: decl.isFunctionPointer
            ? formatTokens(stripAttributesFromTokens(split.specTokens))
            : undefined,
          sourceFile,
        });
      }
    }

    return fields;
  }

  private resolveRelationships(): CRelation[] {
    const byName = new Map<string, CEntity>();
    const typedefMap = new Map<string, CTypedef>();

    for (const td of this.typedefs) {
      typedefMap.set(td.name, td);
    }

    for (const entity of this.entities) {
      byName.set(entity.name, entity);
      if (entity.tagName) byName.set(entity.tagName, entity);
      for (const alias of entity.typedefNames) {
        byName.set(alias, entity);
      }
    }

    const resolveTarget = (
      typeName: string,
      initialPointerDepth: number,
      initialArrayDims: string[],
    ): { entity: CEntity; pointerDepth: number; arrayDims: string[] } | null => {
      let cur = typeName;
      let ptrDepth = initialPointerDepth;
      const dims = [...initialArrayDims];
      const visited = new Set<string>();

      while (cur && !visited.has(cur)) {
        visited.add(cur);
        const direct = byName.get(cur);
        if (direct) {
          return { entity: direct, pointerDepth: ptrDepth, arrayDims: dims };
        }
        const td = typedefMap.get(cur);
        if (!td || td.isFunctionPointer) return null;
        ptrDepth += td.pointerDepth;
        dims.push(...td.arrayDims);
        cur = td.baseType;
      }
      return null;
    };

    // Group edges by (from, to, kind)
    const relationMap = new Map<string, CRelation>();

    for (const entity of this.entities) {
      if (entity.kind === 'enum') continue;

      for (const field of entity.fields) {
        if (field.isFunctionPointer) continue;

        const resolved = resolveTarget(field.baseType, field.pointerDepth, field.arrayDims);
        if (!resolved) continue;

        const target = resolved.entity;
        let kind: RelationKind;
        let cardinality: string | undefined;

        if (target.kind === 'enum') {
          kind = 'enum';
        } else if (resolved.pointerDepth > 0) {
          kind = 'pointer';
          if (resolved.pointerDepth >= 2 || resolved.arrayDims.length > 0) {
            cardinality = '0..*';
          } else {
            cardinality = '0..1';
          }
        } else {
          kind = 'composition';
          if (resolved.arrayDims.length > 0) {
            const firstDim = resolved.arrayDims[0];
            cardinality = firstDim === '' ? '*' : firstDim;
          } else {
            cardinality = '1';
          }
        }

        const key = `${entity.id}->${target.id}:${kind}`;
        const existing = relationMap.get(key);
        const label =
          field.arrayDims.length > 0 && kind !== 'enum'
            ? `${field.name}[]`
            : field.name;

        if (existing) {
          if (!existing.labels.includes(label)) {
            existing.labels.push(label);
          }
          // If multiple fields share the same edge, generalize cardinality if they differ
          if (existing.cardinality !== cardinality) {
            existing.cardinality = kind === 'pointer' ? '0..*' : undefined;
          }
        } else {
          relationMap.set(key, {
            from: entity.id,
            to: target.id,
            kind,
            labels: [label],
            cardinality,
          });
        }
      }
    }

    return Array.from(relationMap.values());
  }
}

/**
 * Parse one or more C source strings into a unified ParseResult.
 */
export function parseCFiles(files: Array<{ path?: string; content: string }>): ParseResult {
  const parser = new CHeaderParser();
  for (const file of files) {
    parser.parseSource(file.content, file.path);
  }
  return parser.finalize();
}

/**
 * Convenience wrapper to parse a single C source string.
 */
export function parseC(source: string, sourceFile?: string): ParseResult {
  return parseCFiles([{ path: sourceFile, content: source }]);
}
