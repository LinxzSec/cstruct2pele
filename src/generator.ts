import type { CEntity, CField, CRelation, CTypedef, ParseResult } from './types.js';
import type { PeleTheme } from './themes.js';

export type DiagramDirection = 'TB' | 'BT' | 'LR' | 'RL';
export type TypedefMode = 'resolve' | 'annotate' | 'raw';
export type DiagramKind = 'class' | 'er';

export interface GenerateOptions {
  /** Diagram type: 'class' (default) or 'er' (aligned table columns with native Pele zebra stripes) */
  diagram?: DiagramKind;
  /** Layout direction (default: 'LR') */
  direction?: DiagramDirection;
  /** Optional diagram title */
  title?: string;
  /** Include enum entities and enum dependency links (default: true) */
  includeEnums?: boolean;
  /** Include enum dependency arrows `..>` (default: true) */
  enumLinks?: boolean;
  /** Show cardinality annotations on relationships (default: true) */
  cardinality?: boolean;
  /** Show stereotypes <<struct>>, <<union>>, <<enum>> (default: true) */
  stereotypes?: boolean;
  /** Emit color-coded classDef styles for struct/union/enum based on theme (default: true) */
  colorByKind?: boolean;
  /** Theme used for classDef colors when colorByKind is true */
  theme?: PeleTheme;
  /** How to display user-defined typedefs in struct fields (default: 'resolve') */
  typedefMode?: TypedefMode;
  /** Hide primitive scalar fields and show only relationship fields & callbacks (default: false) */
  compact?: boolean;
  /** Group fields inside structs: primitives -> embedded structs -> pointers -> callbacks (default: false) */
  groupFields?: boolean;
  /** Maximum fields per struct/union before truncating (default: 0 = unlimited) */
  maxFields?: number;
  /** Filter to only include entities whose names match these patterns */
  include?: string[];
  /** Exclude entities whose names match these patterns */
  exclude?: string[];
  /** Start at one or more root structure names and traverse outward along relationships */
  root?: string | string[];
  /** Maximum relationship hop depth from root (only used with `root`, default: unlimited) */
  maxDepth?: number;
  /** When using `root`, traverse both outgoing and incoming relationships (default: false, outward only) */
  bidirectional?: boolean;
  /** Maximum enum values to display per enum before truncating (default: 20, 0 = unlimited) */
  maxEnumValues?: number;
}

interface TypeContext {
  entityByName: Map<string, CEntity>;
  typedefMap: Map<string, CTypedef>;
}

function buildTypeContext(result: ParseResult): TypeContext {
  const entityByName = new Map<string, CEntity>();
  for (const entity of result.entities) {
    entityByName.set(entity.name, entity);
    if (entity.tagName) entityByName.set(entity.tagName, entity);
    for (const alias of entity.typedefNames) {
      entityByName.set(alias, entity);
    }
  }
  const typedefMap = new Map<string, CTypedef>();
  for (const td of result.typedefs) {
    typedefMap.set(td.name, td);
  }
  return { entityByName, typedefMap };
}

interface ResolvedFieldType {
  canonicalBase: string;
  totalPointers: number;
  totalArrayDims: string[];
  resolvedFromTypedef: boolean;
  targetEntity?: CEntity;
}

function resolveFieldType(field: CField, ctx: TypeContext): ResolvedFieldType {
  let cur = field.baseType;
  let ptrs = field.pointerDepth;
  const dims = [...field.arrayDims];
  let resolvedFromTypedef = false;
  const visited = new Set<string>();

  while (cur && !visited.has(cur)) {
    visited.add(cur);
    const direct = ctx.entityByName.get(cur);
    if (direct) {
      return {
        canonicalBase: direct.name,
        totalPointers: ptrs,
        totalArrayDims: dims,
        resolvedFromTypedef: resolvedFromTypedef || cur !== direct.name,
        targetEntity: direct,
      };
    }
    const td = ctx.typedefMap.get(cur);
    if (!td || td.isFunctionPointer) break;
    resolvedFromTypedef = true;
    ptrs += td.pointerDepth;
    dims.push(...td.arrayDims);
    cur = td.baseType;
  }

  return {
    canonicalBase: cur || field.baseType,
    totalPointers: ptrs,
    totalArrayDims: dims,
    resolvedFromTypedef,
  };
}

function extractQualifiers(rawType: string): string[] {
  const quals: string[] = [];
  if (/\bconst\b/.test(rawType)) quals.push('const');
  if (/\bvolatile\b/.test(rawType)) quals.push('volatile');
  return quals;
}

function formatResolvedTypeString(
  field: CField,
  resolved: ResolvedFieldType,
  mode: TypedefMode,
): string {
  if (mode === 'raw') {
    return field.type.replace(/\s+(\*+)/g, '$1').replace(/\s+/g, ' ').trim();
  }

  const quals = extractQualifiers(field.type);
  const stars = '*'.repeat(resolved.totalPointers);
  const dims = resolved.totalArrayDims.map((d) => `[${d}]`).join('');

  // If the field references a known entity OR was resolved from a user typedef, format cleanly
  if (resolved.targetEntity || resolved.resolvedFromTypedef) {
    const cleanResolved = `${quals.length > 0 ? quals.join(' ') + ' ' : ''}${resolved.canonicalBase}${stars}${dims}`;
    if (mode === 'annotate' && resolved.resolvedFromTypedef) {
      const rawCompact = field.type.replace(/\s+(\*+)/g, '$1').replace(/\s+/g, ' ').trim();
      if (rawCompact !== cleanResolved) {
        return `${rawCompact} -> ${cleanResolved}`;
      }
    }
    return cleanResolved;
  }

  // Regular primitive / external type: keep qualifiers & compact stars
  return field.type.replace(/\s+(\*+)/g, '$1').replace(/\s+/g, ' ').trim();
}

function formatFieldLine(field: CField, ctx: TypeContext, typedefMode: TypedefMode): string {
  if (field.isFunctionPointer) {
    const ret = (field.fnPtrReturnType ?? 'void').replace(/\s+/g, ' ').trim();
    const params = (field.fnPtrParams ?? '').replace(/\s+/g, ' ').trim();
    const arr = field.arrayDims.length > 0 ? field.arrayDims.map((d) => `[${d}]`).join('') : '';
    return `${field.name}${arr}(${params}) ${ret}`;
  }

  const resolved = resolveFieldType(field, ctx);
  const displayType = formatResolvedTypeString(field, resolved, typedefMode);
  const bitSuffix = field.bitfield ? ` [${field.bitfield}b]` : '';
  return `${displayType} ${field.name}${bitSuffix}`;
}

function fieldSortRank(field: CField, ctx: TypeContext): number {
  if (field.isFunctionPointer) return 3;
  const resolved = resolveFieldType(field, ctx);
  if (!resolved.targetEntity) return 0; // primitive scalar
  if (resolved.targetEntity.kind === 'enum') return 0; // enum scalar
  if (resolved.totalPointers === 0) return 1; // embedded struct/union
  return 2; // pointer to struct/union
}

function matchesPatterns(name: string, patterns: string[]): boolean {
  return patterns.some((pat) => {
    if (pat.includes('*')) {
      const escaped = pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
      return new RegExp(`^${escaped}$`).test(name);
    }
    return name === pat;
  });
}

function findEntityByNameOrAlias(entities: CEntity[], query: string): CEntity | undefined {
  return entities.find(
    (e) => e.name === query || e.tagName === query || e.typedefNames.includes(query),
  );
}

function selectReachableFromRoots(
  entities: CEntity[],
  relations: CRelation[],
  roots: string[],
  maxDepth: number,
  bidirectional: boolean,
): CEntity[] {
  const entityById = new Map(entities.map((e) => [e.id, e]));
  const adj = new Map<string, string[]>();

  for (const rel of relations) {
    if (!adj.has(rel.from)) adj.set(rel.from, []);
    adj.get(rel.from)!.push(rel.to);
    if (bidirectional) {
      if (!adj.has(rel.to)) adj.set(rel.to, []);
      adj.get(rel.to)!.push(rel.from);
    }
  }

  const queue: Array<{ id: string; depth: number }> = [];
  const visited = new Set<string>();
  const orderedIds: string[] = [];

  for (const rootName of roots) {
    const match = findEntityByNameOrAlias(entities, rootName);
    if (!match) {
      const available = entities.map((e) => e.name).join(', ');
      throw new Error(`Root structure "${rootName}" not found. Available: ${available}`);
    }
    if (!visited.has(match.id)) {
      visited.add(match.id);
      orderedIds.push(match.id);
      queue.push({ id: match.id, depth: 0 });
    }
  }

  let head = 0;
  while (head < queue.length) {
    const { id, depth } = queue[head++];
    if (depth >= maxDepth) continue;
    for (const neighbor of adj.get(id) ?? []) {
      if (!visited.has(neighbor) && entityById.has(neighbor)) {
        visited.add(neighbor);
        orderedIds.push(neighbor);
        queue.push({ id: neighbor, depth: depth + 1 });
      }
    }
  }

  return orderedIds.map((id) => entityById.get(id)!);
}

function formatRelationLine(rel: CRelation, showCardinality: boolean): string {
  let arrow: string;
  switch (rel.kind) {
    case 'composition':
      arrow = '*--';
      break;
    case 'pointer':
      arrow = '-->';
      break;
    case 'enum':
      arrow = '..>';
      break;
  }

  const cardPart =
    showCardinality && rel.cardinality && rel.kind !== 'enum'
      ? ` "${rel.cardinality}"`
      : '';
  const labelPart = rel.labels.length > 0 ? ` : ${rel.labels.join(', ')}` : '';
  return `    ${rel.from} ${arrow}${cardPart} ${rel.to}${labelPart}`;
}

function sanitizeErIdent(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9_]/g, '_');
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `f_${cleaned}`;
}

function sanitizeErType(typeStr: string): string {
  // ER attribute types must be a single token (no spaces)
  const stripped = typeStr
    .replace(/\b(const|volatile|struct|union|enum)\s+/g, '')
    .replace(/\s+(\*+)/g, '$1')
    .trim()
    .replace(/\s+/g, '_');
  return stripped || 'int';
}

function escapeErComment(comment: string): string {
  return comment.replace(/"/g, "'");
}

function formatErFieldLine(field: CField, ctx: TypeContext, typedefMode: TypedefMode): string {
  const safeName = sanitizeErIdent(field.name);

  if (field.isFunctionPointer) {
    const ret = (field.fnPtrReturnType ?? 'void').replace(/\s+/g, ' ').trim();
    const params = (field.fnPtrParams ?? '').replace(/\s+/g, ' ').trim();
    const arr = field.arrayDims.length > 0 ? field.arrayDims.map((d) => `[${d}]`).join('') : '';
    const sig = escapeErComment(`(${params}) -> ${ret}`);
    return `        fn_ptr${arr} ${safeName} "${sig}"`;
  }

  const resolved = resolveFieldType(field, ctx);
  const displayType = formatResolvedTypeString(field, resolved, typedefMode);
  const quals = extractQualifiers(field.type);

  const notes: string[] = [];
  if (quals.length > 0) notes.push(quals.join(' '));
  if (field.bitfield) notes.push(`${field.bitfield}b`);
  if (typedefMode === 'annotate' && resolved.resolvedFromTypedef) {
    notes.push(`typedef ${field.baseType}`);
  }
  if (resolved.targetEntity) {
    if (resolved.targetEntity.kind === 'enum') notes.push('enum');
    else if (resolved.totalPointers > 0) notes.push('ptr');
    else notes.push(resolved.targetEntity.kind);
  }

  // For annotate mode, keep the ER type column as the clean single-token resolved type and put typedef note in comment
  const baseForErType =
    typedefMode === 'annotate'
      ? formatResolvedTypeString(field, resolved, 'resolve')
      : displayType;
  const erType = sanitizeErType(baseForErType);
  const commentPart = notes.length > 0 ? ` "${escapeErComment(notes.join(', '))}"` : '';
  return `        ${erType} ${safeName}${commentPart}`;
}

function formatErRelationLine(rel: CRelation): string {
  let connector: string;
  if (rel.kind === 'enum') {
    connector = '}o..||';
  } else if (rel.kind === 'pointer') {
    connector = rel.cardinality === '0..*' ? '||--o{' : '||--o|';
  } else {
    connector = rel.cardinality && rel.cardinality !== '1' ? '||--|{' : '||--||';
  }
  const label = rel.labels.length > 0 ? escapeErComment(rel.labels.join(', ')) : rel.kind;
  return `    ${rel.from} ${connector} ${rel.to} : "${label}"`;
}

function generateErMermaid(
  entities: CEntity[],
  relations: CRelation[],
  ctx: TypeContext,
  options: {
    direction: DiagramDirection;
    title?: string;
    colorByKind: boolean;
    theme?: PeleTheme;
    typedefMode: TypedefMode;
    compact: boolean;
    groupFields: boolean;
    maxFields: number;
    maxEnumValues: number;
  },
): string {
  const {
    direction,
    title,
    colorByKind,
    theme,
    typedefMode,
    compact,
    groupFields,
    maxFields,
    maxEnumValues,
  } = options;

  const lines: string[] = [];

  if (title) {
    lines.push('---');
    lines.push(`title: ${title}`);
    lines.push('---');
  }

  lines.push('erDiagram');
  lines.push(`    direction ${direction}`);

  for (const entity of entities) {
    lines.push('');
    lines.push(`    ${entity.id} {`);

    if (entity.kind === 'enum') {
      const vals =
        maxEnumValues > 0 && entity.enumValues.length > maxEnumValues
          ? entity.enumValues.slice(0, maxEnumValues)
          : entity.enumValues;

      for (const ev of vals) {
        const valComment = ev.value !== undefined ? ` "= ${escapeErComment(ev.value)}"` : '';
        lines.push(`        enum ${sanitizeErIdent(ev.name)}${valComment}`);
      }
      if (maxEnumValues > 0 && entity.enumValues.length > maxEnumValues) {
        const remaining = entity.enumValues.length - maxEnumValues;
        lines.push(`        more _and_${remaining}_more "truncated"`);
      }
    } else {
      let fields = [...entity.fields];
      let hiddenPrimitives = 0;

      if (compact) {
        const kept: CField[] = [];
        for (const f of fields) {
          const isRelOrCallback =
            f.isFunctionPointer || resolveFieldType(f, ctx).targetEntity !== undefined;
          if (isRelOrCallback) kept.push(f);
          else hiddenPrimitives++;
        }
        if (kept.length > 0) {
          fields = kept;
        } else {
          hiddenPrimitives = 0;
        }
      }

      if (groupFields) {
        fields.sort((a, b) => fieldSortRank(a, ctx) - fieldSortRank(b, ctx));
      }

      let truncatedCount = 0;
      if (maxFields > 0 && fields.length > maxFields) {
        truncatedCount = fields.length - maxFields;
        fields = fields.slice(0, maxFields);
      }

      for (const field of fields) {
        lines.push(formatErFieldLine(field, ctx, typedefMode));
      }

      if (truncatedCount > 0) {
        lines.push(`        more _plus_${truncatedCount}_more "truncated"`);
      }
      if (hiddenPrimitives > 0) {
        lines.push(`        scalar _${hiddenPrimitives}_primitives "hidden in compact mode"`);
      }
    }

    lines.push('    }');
  }

  if (relations.length > 0) {
    lines.push('');
    for (const rel of relations) {
      lines.push(formatErRelationLine(rel));
    }
  }

  if (colorByKind && theme?.entityClasses) {
    const structs = entities.filter((e) => e.kind === 'struct').map((e) => e.id);
    const unions = entities.filter((e) => e.kind === 'union').map((e) => e.id);
    const enums = entities.filter((e) => e.kind === 'enum').map((e) => e.id);

    const styleLines: string[] = [];
    const ec = theme.entityClasses;

    if (structs.length > 0 && ec.struct) {
      const parts = [`fill:${ec.struct.fill}`, `stroke:${ec.struct.stroke}`, 'stroke-width:2px'];
      if (ec.struct.color) parts.push(`color:${ec.struct.color}`);
      styleLines.push(`    classDef cStruct ${parts.join(',')}`);
      styleLines.push(`    class ${structs.join(',')} cStruct`);
    }
    if (unions.length > 0 && ec.union) {
      const parts = [`fill:${ec.union.fill}`, `stroke:${ec.union.stroke}`, 'stroke-width:2px'];
      if (ec.union.color) parts.push(`color:${ec.union.color}`);
      styleLines.push(`    classDef cUnion ${parts.join(',')}`);
      styleLines.push(`    class ${unions.join(',')} cUnion`);
    }
    if (enums.length > 0 && ec.enum) {
      const parts = [`fill:${ec.enum.fill}`, `stroke:${ec.enum.stroke}`, 'stroke-width:2px'];
      if (ec.enum.color) parts.push(`color:${ec.enum.color}`);
      styleLines.push(`    classDef cEnum ${parts.join(',')}`);
      styleLines.push(`    class ${enums.join(',')} cEnum`);
    }

    if (styleLines.length > 0) {
      lines.push('');
      lines.push(...styleLines);
    }
  }

  return lines.join('\n') + '\n';
}

/**
 * Generate Mermaid `classDiagram` syntax from a ParseResult.
 */
export function generateMermaid(result: ParseResult, options: GenerateOptions = {}): string {
  const {
    diagram = 'class',
    direction = 'LR',
    title,
    includeEnums = true,
    enumLinks = true,
    cardinality = true,
    stereotypes = true,
    colorByKind = true,
    theme,
    typedefMode = 'resolve',
    compact = false,
    groupFields = false,
    maxFields = 0,
    include,
    exclude,
    root,
    maxDepth,
    bidirectional = false,
    maxEnumValues = 20,
  } = options;

  const ctx = buildTypeContext(result);
  const eligibleRelations = result.relations.filter((r) => enumLinks || r.kind !== 'enum');

  let entities = result.entities.filter((e) => includeEnums || e.kind !== 'enum');

  const rootList = root ? (Array.isArray(root) ? root : [root]) : [];
  if (rootList.length > 0) {
    const depthLimit = maxDepth !== undefined ? maxDepth : Number.POSITIVE_INFINITY;
    entities = selectReachableFromRoots(entities, eligibleRelations, rootList, depthLimit, bidirectional);
  }

  entities = entities.filter((e) => {
    if (include && include.length > 0 && !matchesPatterns(e.name, include)) return false;
    if (exclude && exclude.length > 0 && matchesPatterns(e.name, exclude)) return false;
    return true;
  });

  const activeIds = new Set(entities.map((e) => e.id));
  const relations = eligibleRelations.filter((r) => activeIds.has(r.from) && activeIds.has(r.to));

  if (diagram === 'er') {
    return generateErMermaid(entities, relations, ctx, {
      direction,
      title,
      colorByKind,
      theme,
      typedefMode,
      compact,
      groupFields,
      maxFields,
      maxEnumValues,
    });
  }

  const lines: string[] = [];

  if (title) {
    lines.push('---');
    lines.push(`title: ${title}`);
    lines.push('---');
  }

  lines.push('classDiagram');
  lines.push(`    direction ${direction}`);

  // Emit class definitions
  for (const entity of entities) {
    lines.push('');
    const header =
      entity.name !== entity.id
        ? `    class ${entity.id}["${entity.name}"] {`
        : `    class ${entity.id} {`;
    lines.push(header);

    if (stereotypes) {
      lines.push(`        <<${entity.kind}>>`);
    }

    if (entity.kind === 'enum') {
      const vals =
        maxEnumValues > 0 && entity.enumValues.length > maxEnumValues
          ? entity.enumValues.slice(0, maxEnumValues)
          : entity.enumValues;

      for (const ev of vals) {
        if (ev.value !== undefined) {
          lines.push(`        ${ev.name} = ${ev.value}`);
        } else {
          lines.push(`        ${ev.name}`);
        }
      }
      if (maxEnumValues > 0 && entity.enumValues.length > maxEnumValues) {
        const remaining = entity.enumValues.length - maxEnumValues;
        lines.push(`        ... (+${remaining} more)`);
      }
    } else {
      let fields = [...entity.fields];
      let hiddenPrimitives = 0;

      if (compact) {
        const kept: CField[] = [];
        for (const f of fields) {
          const isRelOrCallback =
            f.isFunctionPointer || resolveFieldType(f, ctx).targetEntity !== undefined;
          if (isRelOrCallback) kept.push(f);
          else hiddenPrimitives++;
        }
        // If a struct has ONLY primitive fields (leaf value struct like Timespec/IPv4Addr), keep them or summarize if > 4
        if (kept.length > 0) {
          fields = kept;
        } else {
          hiddenPrimitives = 0;
        }
      }

      if (groupFields) {
        fields.sort((a, b) => fieldSortRank(a, ctx) - fieldSortRank(b, ctx));
      }

      let truncatedCount = 0;
      if (maxFields > 0 && fields.length > maxFields) {
        truncatedCount = fields.length - maxFields;
        fields = fields.slice(0, maxFields);
      }

      for (const field of fields) {
        lines.push(`        ${formatFieldLine(field, ctx, typedefMode)}`);
      }

      if (truncatedCount > 0) {
        lines.push(`        ... (+${truncatedCount} more fields)`);
      }
      if (hiddenPrimitives > 0) {
        lines.push(`        ... (${hiddenPrimitives} primitive field${hiddenPrimitives === 1 ? '' : 's'})`);
      }
    }

    lines.push('    }');
  }

  // Emit relationships
  if (relations.length > 0) {
    lines.push('');
    for (const rel of relations) {
      lines.push(formatRelationLine(rel, cardinality));
    }
  }

  // Emit kind-based classDef styling if theme provides entityClasses
  if (colorByKind && theme?.entityClasses) {
    const structs = entities.filter((e) => e.kind === 'struct').map((e) => e.id);
    const unions = entities.filter((e) => e.kind === 'union').map((e) => e.id);
    const enums = entities.filter((e) => e.kind === 'enum').map((e) => e.id);

    const styleLines: string[] = [];
    const ec = theme.entityClasses;

    if (structs.length > 0 && ec.struct) {
      const parts = [`fill:${ec.struct.fill}`, `stroke:${ec.struct.stroke}`, 'stroke-width:1.5px'];
      if (ec.struct.color) parts.push(`color:${ec.struct.color}`);
      styleLines.push(`    classDef cStruct ${parts.join(',')}`);
      styleLines.push(`    cssClass "${structs.join(',')}" cStruct`);
    }
    if (unions.length > 0 && ec.union) {
      const parts = [`fill:${ec.union.fill}`, `stroke:${ec.union.stroke}`, 'stroke-width:1.5px'];
      if (ec.union.color) parts.push(`color:${ec.union.color}`);
      styleLines.push(`    classDef cUnion ${parts.join(',')}`);
      styleLines.push(`    cssClass "${unions.join(',')}" cUnion`);
    }
    if (enums.length > 0 && ec.enum) {
      const parts = [`fill:${ec.enum.fill}`, `stroke:${ec.enum.stroke}`, 'stroke-width:1.5px'];
      if (ec.enum.color) parts.push(`color:${ec.enum.color}`);
      styleLines.push(`    classDef cEnum ${parts.join(',')}`);
      styleLines.push(`    cssClass "${enums.join(',')}" cEnum`);
    }

    if (styleLines.length > 0) {
      lines.push('');
      lines.push(...styleLines);
    }
  }

  return lines.join('\n') + '\n';
}

/**
 * Wrap Mermaid diagram syntax in a Markdown fenced code block ready to paste into notes (Obsidian, GitHub, etc.).
 */
export function wrapMermaidMarkdown(mermaid: string): string {
  return '```mermaid\n' + mermaid.trimEnd() + '\n```\n';
}
