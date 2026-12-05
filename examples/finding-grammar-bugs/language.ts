/**
 * A toy task-runner language with three planted bugs, one per kind of check langium-fuzz runs, and their fixes.
 *
 * - The grammar in `tasks.langium` cannot tell a command's last argument from the variable of the next step.
 * - `checkNeedsBuggy` reads a reference without checking that it resolved.
 * - `collapseWhitespace` joins a `#` comment with the line after it, so the comment swallows tokens.
 *
 * A real project would call the `createXServices` function that `langium generate` writes; here the services come
 * straight from the grammar file, so the example needs no generated code.
 */
import { readFile } from 'node:fs/promises';
import type { AstNode, Reference, ValidationAcceptor } from 'langium';
import { createServicesForGrammar } from 'langium/grammar';
import type { LangiumServices } from 'langium/lsp';

/** The AST node a `Task` rule produces (normally generated into `ast.ts`). */
interface Task extends AstNode {
  readonly name: string;
  readonly needs: readonly Reference<Task>[];
}

function isTask(node: AstNode): node is Task {
  return node.$type === 'Task';
}

/** Warns about a task that needs itself. Bug: `ref` is undefined when the name does not resolve. */
export function checkNeedsBuggy(node: AstNode, accept: ValidationAcceptor): void {
  if (!isTask(node)) return;
  for (const need of node.needs) {
    // The planted bug: the non-null assertion is wrong for a reference to a task that does not exist.
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    if (need.ref!.name === node.name) accept('warning', `${node.name} needs itself`, { node });
  }
}

/** The same check, comparing nodes: an unresolved reference is simply not the task itself. */
export function checkNeeds(node: AstNode, accept: ValidationAcceptor): void {
  if (!isTask(node)) return;
  for (const need of node.needs) {
    if (need.ref === node) accept('warning', `${node.name} needs itself`, { node });
  }
}

/** Puts the document on one line. Bug: a `#` comment then runs to the end of the document. */
export function collapseWhitespace(text: string): string {
  return text.trim().replaceAll(/\s+/g, ' ');
}

/** Collapses whitespace outside strings, and ends every comment with a line break. */
export function formatTasks(text: string): string {
  return text
    .trim()
    .replaceAll(/("[^"]*")|(#[^\n\r]*)\s*|\s+/g, (_match, string?: string, comment?: string) => string ?? (comment === undefined ? ' ' : `${comment}\n`));
}

export type Validator = typeof checkNeeds;

/** Services for the grammar in `file` (next to this module), with `validator` registered on tasks. */
export async function createTasksServices(file: 'tasks.langium' | 'tasks-fixed.langium', validator: Validator): Promise<LangiumServices> {
  // `file` is one of the two grammar files next to this module.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  const grammar = await readFile(new URL(file, import.meta.url), 'utf8');
  const services = await createServicesForGrammar({ grammar });
  services.validation.ValidationRegistry.register({ Task: validator });
  return services;
}
