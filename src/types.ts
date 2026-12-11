export type EntityKind = 'struct' | 'union' | 'enum';

export interface CField {
  /** Field name (empty for anonymous padding bitfields like `int : 4;`) */
  name: string;
  /** Full C type display string, e.g. `const char *`, `uint8_t[16]`, `int (*)(void *)` */
  type: string;
  /** Base referenced type name (stripped of struct/union/enum/qualifiers/pointers/arrays) */
  baseType: string;
  /** Explicit tag keyword if present in field type (`struct`, `union`, `enum`) */
  tagKind?: EntityKind;
  /** Pointer indirection level (0 = value, 1 = *, 2 = **, etc.) */
  pointerDepth: number;
  /** Array dimensions if any, e.g. ["16"] or ["4", "4"] or [""] for flexible array */
  arrayDims: string[];
  /** Bitfield width expression if present, e.g. "3" */
  bitfield?: string;
  /** True if this field is a function pointer */
  isFunctionPointer: boolean;
  /** Raw parameter list for function pointers, e.g. "struct Context *ctx, int code" */
  fnPtrParams?: string;
  /** Return type for function pointers */
  fnPtrReturnType?: string;
  /** Source file where this field was declared */
  sourceFile?: string;
}

export interface CEnumValue {
  name: string;
  value?: string;
}

export interface CEntity {
  /** Canonical diagram identifier */
  id: string;
  /** Display name (typedef name if present, else tag name) */
  name: string;
  /** Original C tag name if different (e.g., `struct node_s` for typedef `Node`) */
  tagName?: string;
  /** All typedef aliases pointing to this entity */
  typedefNames: string[];
  kind: EntityKind;
  fields: CField[];
  enumValues: CEnumValue[];
  /** Source file path */
  sourceFile?: string;
  /** True if this entity was promoted from a nested anonymous/named struct or union */
  isNested?: boolean;
  /** Parent entity ID if nested */
  parentId?: string;
}

export interface CTypedef {
  name: string;
  targetType: string;
  baseType: string;
  pointerDepth: number;
  arrayDims: string[];
  isFunctionPointer: boolean;
  tagKind?: EntityKind;
  sourceFile?: string;
}

export type RelationKind = 'composition' | 'pointer' | 'enum';

export interface CRelation {
  from: string;
  to: string;
  kind: RelationKind;
  /** Field names that create this relationship */
  labels: string[];
  /** Cardinality hint on the target end, e.g. "1", "0..1", "0..*", "4" */
  cardinality?: string;
}

export interface ParseResult {
  entities: CEntity[];
  typedefs: CTypedef[];
  relations: CRelation[];
  warnings: string[];
}
