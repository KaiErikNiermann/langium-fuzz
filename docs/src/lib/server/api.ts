/**
 * The API reference, generated from the library itself: TypeDoc's JSON
 * (`pnpm run api`) for every function, class, interface and type alias,
 * read at build time. Pages get plain data with HTML already rendered.
 */

import {marked} from 'marked';
import type {JSONOutput} from 'typedoc';

import typedocJson from '../api/typedoc.json';
import {highlight} from '../../../highlight.ts';
import {signatureText, typeParameters, typeText} from './types.ts';
import {anchorFor} from '../anchors.ts';
import type {ApiEntry, ApiMember, ApiModule, ApiReference} from '../api.ts';

const project = typedocJson as unknown as JSONOutput.ProjectReflection;

if (!project.schemaVersion) {
  throw new Error('typedoc.json is not what it seems');
}

/** TypeDoc reflection kinds this page reads (typedoc's ReflectionKind). */
const Kind = {
  Variable: 32,
  Function: 64,
  Class: 128,
  Interface: 256,
  Property: 1024,
  Method: 2048,
  Accessor: 262_144,
  TypeAlias: 2_097_152,
} as const;

const markdown = (text: string | undefined): string =>
  text ? marked.parse(text, {async: false, gfm: true}) : '';

const commentText = (comment: JSONOutput.Comment | undefined): string =>
  (comment?.summary ?? []).map((part) => part.text).join('');

/** A TypeDoc comment as HTML: its summary, then any `@example` blocks. */
function commentHtml(comment: JSONOutput.Comment | undefined): string {
  const examples = (comment?.blockTags ?? [])
    .filter((tag) => tag.tag === '@example')
    .map((tag) => tag.content.map((part) => part.text).join(''));
  return markdown([commentText(comment), ...examples].join('\n\n'));
}

const code = async (source: string) =>
  highlight(source, 'ts', {meta: 'notwoslash', copy: false});

/* ---------------------------------------------------------------- modules */

/** The import specifier a TypeDoc module is published under. */
const SPECIFIERS: Readonly<Record<string, string>> = {
  index: 'langium-fuzz',
  vitest: 'langium-fuzz/vitest',
};

async function interfaceMembers(
  declaration: JSONOutput.DeclarationReflection
): Promise<ApiMember[]> {
  return Promise.all(
    (declaration.children ?? []).map(async (child) => {
      const optional = child.flags.isOptional ? '?' : '';
      const readonly = child.flags.isReadonly ? 'readonly ' : '';
      const type = child.type ? typeText(child.type) : 'unknown';
      return {
        name: child.name,
        anchor: anchorFor(`${declaration.name}-`, child.name),
        signature: await code(`${readonly}${child.name}${optional}: ${type}`),
        description: commentHtml(child.comment),
      };
    })
  );
}

const propertyText = (child: JSONOutput.DeclarationReflection): string => {
  const readonly = child.flags.isReadonly ? 'readonly ' : '';
  const type = child.type ? typeText(child.type) : 'unknown';
  return `${readonly}${child.name}: ${type}`;
};

/** A class's public properties and methods (the constructor is skipped). */
async function classMembers(
  declaration: JSONOutput.DeclarationReflection
): Promise<ApiMember[]> {
  const scope = `${declaration.name}-`;
  return Promise.all(
    (declaration.children ?? [])
      .filter(
        (child) => child.kind === Kind.Property || child.kind === Kind.Method
      )
      .map(async (child) => {
        const [signature] = child.signatures ?? [];
        const text = signature
          ? `${child.name}${signatureText(signature, ': ')}`
          : propertyText(child);
        return {
          name: child.name,
          anchor: anchorFor(scope, child.name),
          signature: await code(text),
          description: commentHtml(signature?.comment ?? child.comment),
        };
      })
  );
}

async function entry(
  declaration: JSONOutput.DeclarationReflection
): Promise<ApiEntry | undefined> {
  const {name} = declaration;
  const source = declaration.sources?.[0]?.url;
  // The symbol's own name, case and all: `/api#INinjaAction`.
  const base = {name, anchor: name, source: source ?? ''};

  switch (declaration.kind) {
    case Kind.Function: {
      const [signature] = declaration.signatures ?? [];
      if (!signature) return undefined;
      return {
        ...base,
        kind: 'function',
        signature: await code(
          `function ${name}${signatureText(signature, ': ')}`
        ),
        description: commentHtml(signature.comment),
        members: [],
      };
    }
    case Kind.Variable: {
      const type = declaration.type ? typeText(declaration.type) : 'unknown';
      return {
        ...base,
        kind: 'const',
        signature: await code(`const ${name}: ${type}`),
        description: commentHtml(declaration.comment),
        members: [],
      };
    }
    case Kind.Interface: {
      const generics = typeParameters(declaration.typeParameters);
      return {
        ...base,
        kind: 'interface',
        signature: await code(`interface ${name}${generics}`),
        description: commentHtml(declaration.comment),
        members: await interfaceMembers(declaration),
      };
    }
    case Kind.TypeAlias: {
      const type = declaration.type ? typeText(declaration.type) : 'unknown';
      return {
        ...base,
        kind: 'type',
        signature: await code(`type ${name} = ${type}`),
        description: commentHtml(declaration.comment),
        members: [],
      };
    }
    case Kind.Class: {
      return {
        ...base,
        kind: 'class',
        signature: await code(`class ${name}`),
        description: commentHtml(declaration.comment),
        members: await classMembers(declaration),
      };
    }
    default: {
      return undefined;
    }
  }
}

async function modules(): Promise<ApiModule[]> {
  return Promise.all(
    (project.children ?? []).map(async (module) => {
      const specifier = SPECIFIERS[module.name];
      if (!specifier) {
        throw new Error(
          `no import specifier for TypeDoc module ${module.name}`
        );
      }
      const entries = await Promise.all(
        (module.children ?? []).map((child) => entry(child))
      );
      return {
        specifier,
        entries: entries.filter((e): e is ApiEntry => e !== undefined),
      };
    })
  );
}

async function build(): Promise<ApiReference> {
  const all = await modules();
  // The main entry first.
  all.sort((a, b) => a.specifier.length - b.specifier.length);
  return {modules: all};
}

/** The whole reference, built once per build. */
export const apiReference = (() => {
  let built: Promise<ApiReference> | undefined;
  return () => (built ??= build());
})();
