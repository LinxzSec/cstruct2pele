import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseC, generateMermaid, wrapMermaidMarkdown, renderPeleSvg, THEMES, getTheme } from '../index.js';

describe('C Header Parser', () => {
  it('parses structs, typedefs, pointer typedefs, and multi-declarators', () => {
    const src = `
      typedef struct node_s {
          int value;
          struct node_s *next, *prev;
      } Node, *NodePtr;

      typedef struct List {
          NodePtr head;
          Node *tail;
          size_t count;
      } List;
    `;

    const res = parseC(src);
    assert.equal(res.entities.length, 2);

    const node = res.entities.find((e) => e.name === 'Node');
    assert.ok(node);
    assert.equal(node.kind, 'struct');
    assert.equal(node.tagName, 'node_s');
    assert.equal(node.fields.length, 3);

    const list = res.entities.find((e) => e.name === 'List');
    assert.ok(list);

    // Self-referential pointer on Node (merged next, prev)
    const selfRel = res.relations.find((r) => r.from === 'Node' && r.to === 'Node');
    assert.ok(selfRel);
    assert.equal(selfRel.kind, 'pointer');
    assert.deepEqual(selfRel.labels, ['next', 'prev']);

    // List -> Node via NodePtr typedef AND Node*
    const listRel = res.relations.find((r) => r.from === 'List' && r.to === 'Node');
    assert.ok(listRel);
    assert.equal(listRel.kind, 'pointer');
    assert.deepEqual(listRel.labels, ['head', 'tail']);
  });

  it('parses bitfields including anonymous padding bitfields', () => {
    const src = `
      struct Flags {
          unsigned int readable : 1;
          unsigned int writable : 1;
          unsigned int : 6;
          uint8_t mode : 4, priority : 4;
      };
    `;

    const res = parseC(src);
    assert.equal(res.entities.length, 1);
    const fields = res.entities[0].fields;
    assert.equal(fields.length, 5);
    assert.equal(fields[0].name, 'readable');
    assert.equal(fields[0].bitfield, '1');
    assert.equal(fields[2].name, '_pad');
    assert.equal(fields[2].bitfield, '6');
    assert.equal(fields[3].name, 'mode');
    assert.equal(fields[3].bitfield, '4');
    assert.equal(fields[4].name, 'priority');
    assert.equal(fields[4].bitfield, '4');
  });

  it('parses function pointer fields and arrays of function pointers', () => {
    const src = `
      typedef struct VTable {
          int (*read)(void *ctx, uint8_t *buf, size_t len);
          void (*handlers[4])(int code);
      } VTable;
    `;

    const res = parseC(src);
    assert.equal(res.entities.length, 1);
    const [readField, handlersField] = res.entities[0].fields;
    assert.equal(readField.isFunctionPointer, true);
    assert.equal(readField.name, 'read');
    assert.equal(readField.fnPtrReturnType, 'int');
    assert.equal(handlersField.isFunctionPointer, true);
    assert.equal(handlersField.name, 'handlers');
    assert.deepEqual(handlersField.arrayDims, ['4']);
  });

  it('parses nested structs, nested unions, and C11 anonymous union members', () => {
    const src = `
      typedef struct Value {
          int tag;
          union {
              int64_t i;
              double f;
              struct {
                  const char *ptr;
                  size_t len;
              } str;
          };
      } Value;
    `;

    const res = parseC(src);
    const names = res.entities.map((e) => e.name);
    assert.ok(names.includes('Value'));
    assert.ok(names.includes('Value_union'));
    assert.ok(names.includes('Value_union_str'));

    const comp1 = res.relations.find((r) => r.from === 'Value' && r.to === 'Value_union');
    assert.ok(comp1);
    assert.equal(comp1.kind, 'composition');

    const comp2 = res.relations.find((r) => r.from === 'Value_union' && r.to === 'Value_union_str');
    assert.ok(comp2);
    assert.equal(comp2.kind, 'composition');
  });

  it('parses enums with explicit and implicit values and links enum fields', () => {
    const src = `
      typedef enum Color {
          COLOR_RED = 0,
          COLOR_GREEN = 1 << 0,
          COLOR_BLUE
      } Color;

      struct Pixel {
          Color color;
          uint8_t alpha;
      };
    `;

    const res = parseC(src);
    const color = res.entities.find((e) => e.name === 'Color');
    assert.ok(color);
    assert.equal(color.kind, 'enum');
    assert.equal(color.enumValues.length, 3);
    assert.equal(color.enumValues[0].value, '0');
    assert.equal(color.enumValues[1].value, '1 << 0');
    assert.equal(color.enumValues[2].value, undefined);

    const enumRel = res.relations.find((r) => r.from === 'Pixel' && r.to === 'Color');
    assert.ok(enumRel);
    assert.equal(enumRel.kind, 'enum');
  });
});

describe('Mermaid Generator & Pele SVG Renderer', () => {
  it('generates valid Mermaid classDiagram and renders SVG with Pele on examples/network.h', () => {
    const samplePath = resolve(process.cwd(), 'examples/network.h');
    const src = readFileSync(samplePath, 'utf8');
    const parsed = parseC(src, samplePath);

    assert.ok(parsed.entities.length >= 6);
    assert.ok(parsed.relations.length >= 5);

    const theme = getTheme('flexoki-light');
    const mermaid = generateMermaid(parsed, {
      direction: 'LR',
      title: 'Network Stack Structures',
      theme,
    });

    assert.ok(mermaid.includes('classDiagram'));
    assert.ok(mermaid.includes('<<struct>>'));
    assert.ok(mermaid.includes('<<union>>'));
    assert.ok(mermaid.includes('<<enum>>'));
    assert.ok(mermaid.includes('*--'));
    assert.ok(mermaid.includes('-->'));
    assert.ok(mermaid.includes('..>'));

    const rendered = renderPeleSvg(mermaid, { theme });
    assert.ok(rendered.svg.startsWith('<svg'));
    assert.ok(rendered.svg.includes('class="pele pele-class"'));
    assert.ok(rendered.svg.includes('--pele-bg: #fffcf0'));
    assert.ok(rendered.width > 100);
    assert.ok(rendered.height > 100);
  });

  it('renders cleanly across all built-in Pele themes', () => {
    const parsed = parseC(`
      typedef enum Kind { A = 1, B = 2 } Kind;
      typedef union Data { int i; float f; } Data;
      typedef struct Entry { Kind kind; Data data; struct Entry *next; } Entry;
    `);

    for (const themeName of Object.keys(THEMES)) {
      const theme = getTheme(themeName);
      const mmd = generateMermaid(parsed, { theme });
      const { svg } = renderPeleSvg(mmd, { theme });
      assert.ok(svg.includes('<svg'), `Theme ${themeName} should produce SVG`);
      assert.ok(svg.includes(theme.variables.bg), `Theme ${themeName} should embed bg variable`);
    }
  });

  it('wraps Mermaid syntax in a Markdown fenced block for pasting into notes', () => {
    const parsed = parseC(`typedef struct Point { int x; int y; } Point;`);
    const mmd = generateMermaid(parsed, { colorByKind: false });
    const md = wrapMermaidMarkdown(mmd);
    assert.ok(md.startsWith('```mermaid\n'));
    assert.ok(md.includes('class Point'));
    assert.ok(md.endsWith('\n```\n'));
  });

  it('maps relationships outward from a specified root structure with optional depth', () => {
    const parsed = parseC(`
      typedef enum Role { ROLE_USER = 0, ROLE_ADMIN = 1 } Role;
      typedef struct Address { char city[32]; } Address;
      typedef struct Profile { Address addr; Role role; } Profile;
      typedef struct test_user { uint64_t id; Profile *profile; } test_user;
      typedef struct AuditLog { test_user *actor; } AuditLog;
      typedef struct Unrelated { int x; } Unrelated;
    `);

    // Outward from test_user (unlimited depth): test_user -> Profile -> Address, Role
    // Should exclude AuditLog (incoming only) and Unrelated
    const outward = generateMermaid(parsed, { root: 'test_user', colorByKind: false });
    assert.ok(outward.includes('class test_user'));
    assert.ok(outward.includes('class Profile'));
    assert.ok(outward.includes('class Address'));
    assert.ok(outward.includes('class Role'));
    assert.ok(!outward.includes('class AuditLog'));
    assert.ok(!outward.includes('class Unrelated'));
    // Root appears first in output
    assert.ok(outward.indexOf('class test_user') < outward.indexOf('class Profile'));

    // Depth 1 from test_user: test_user -> Profile only (stops before Address & Role)
    const depth1 = generateMermaid(parsed, { root: 'test_user', maxDepth: 1, colorByKind: false });
    assert.ok(depth1.includes('class test_user'));
    assert.ok(depth1.includes('class Profile'));
    assert.ok(!depth1.includes('class Address'));
    assert.ok(!depth1.includes('class Role'));

    // Bidirectional from test_user: includes AuditLog too, still excludes Unrelated
    const bidir = generateMermaid(parsed, {
      root: 'test_user',
      bidirectional: true,
      colorByKind: false,
    });
    assert.ok(bidir.includes('class AuditLog'));
    assert.ok(!bidir.includes('class Unrelated'));

    // Unknown root throws a clear error
    assert.throws(() => generateMermaid(parsed, { root: 'nonexistent_struct' }), /Root structure "nonexistent_struct" not found/);
  });

  it('resolves or annotates typedefs, supports compact mode, and syntax-highlights Pele SVGs', () => {
    const parsed = parseC(`
      typedef struct Device Device, *DevicePtr;
      struct Device {
          uint32_t id;
          const char *name;
      };
      typedef struct Controller {
          uint32_t flags : 4;
          uint64_t ticks;
          DevicePtr primary;
          Device *backup;
      } Controller;
    `);

    // Default resolve mode turns DevicePtr -> Device*
    const resolvedMmd = generateMermaid(parsed, { typedefMode: 'resolve', colorByKind: false });
    assert.ok(resolvedMmd.includes('Device* primary'));
    assert.ok(resolvedMmd.includes('Device* backup'));
    assert.ok(!resolvedMmd.includes('DevicePtr primary'));

    // Annotate mode shows both alias and resolved type
    const annotatedMmd = generateMermaid(parsed, { typedefMode: 'annotate', colorByKind: false });
    assert.ok(annotatedMmd.includes('DevicePtr -> Device* primary'));

    // Raw mode keeps original typedef spelling
    const rawMmd = generateMermaid(parsed, { typedefMode: 'raw', colorByKind: false });
    assert.ok(rawMmd.includes('DevicePtr primary'));

    // Compact mode hides primitive scalars on Controller and summarizes them
    const compactMmd = generateMermaid(parsed, { compact: true, colorByKind: false });
    assert.ok(compactMmd.includes('Device* primary'));
    assert.ok(compactMmd.includes('... (2 primitive fields)'));
    assert.ok(!compactMmd.includes('uint64_t ticks'));

    // SVG renderer applies C syntax highlighting classes and zebra striping
    const { svg } = renderPeleSvg(resolvedMmd, { theme: 'flexoki-light' });
    assert.ok(svg.includes('class="c2p-prim"'));
    assert.ok(svg.includes('class="c2p-type"'));
    assert.ok(svg.includes('class="c2p-field"'));
    assert.ok(svg.includes('class="c2p-ptr"'));
    assert.ok(svg.includes('class="c2p-zebra"'));
  });

  it('generates valid Mermaid erDiagram with aligned columns and native Pele zebra stripes', () => {
    const samplePath = resolve(process.cwd(), 'examples/kernel_fs.h');
    const src = readFileSync(samplePath, 'utf8');
    const parsed = parseC(src, samplePath);

    const erMmd = generateMermaid(parsed, {
      diagram: 'er',
      root: 'Journal',
      maxDepth: 2,
      direction: 'LR',
      theme: getTheme('flexoki-light'),
    });

    assert.ok(erMmd.includes('erDiagram'));
    assert.ok(erMmd.includes('BlockDevice* log_dev "ptr"'));
    assert.ok(erMmd.includes('||--o|'));
    assert.ok(erMmd.includes('||--||'));

    const rendered = renderPeleSvg(erMmd, { theme: 'flexoki-light' });
    assert.ok(rendered.svg.includes('class="pele pele-er"'));
    assert.ok(rendered.svg.includes('class="pele-er-stripes"'));
    assert.ok(rendered.svg.includes('class="pele-er-type"'));
    assert.ok(rendered.width > 200);
    assert.ok(rendered.height > 200);
  });
});
