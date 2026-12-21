import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";

// A stream tokenizer does not expose expression nodes. Track balanced groups
// on the current line and treat WLJS's atomic decorations as complete operands.
export function previousOperand(view, position) {
  const { state } = view;
  const line = state.doc.lineAt(position);
  // An operand inside a multi-line string or comment is ambiguous.
  const firstToken = syntaxTree(state).resolveInner(line.from, 1);
  if (firstToken.from < line.from && /comment|string/i.test(firstToken.name)) return position;
  const atoms = new Map();
  for (const ranges of state.facet(EditorView.atomicRanges)) {
    ranges(view).between(line.from, position, (from, to) => {
      if (from >= line.from && to <= position) atoms.set(from, Math.max(atoms.get(from) || 0, to));
    });
  }
  const source = state.sliceDoc(line.from, position);
  const token = /"(?:\\.|[^"\\])*"|\\\[\w+\]|[\p{L}$][\p{L}\p{M}\d$`]*|(?:\d+\.?\d*|\.\d+)(?:`\d*\.?\d*)?(?:\*\^[+-]?\d+)?|\s+|./uy;
  const pairs = { "(": ")", "[": "]", "{": "}" };
  const groups = [];
  let start = null;
  while (token.lastIndex < source.length) {
    const index = token.lastIndex;
    const atomEnd = atoms.get(line.from + index);
    if (atomEnd !== undefined) {
      token.lastIndex = atomEnd - line.from;
      start = index;
      continue;
    }
    if (source.startsWith("(*", index)) {
      const delimiters = /\(\*|\*\)/g;
      delimiters.lastIndex = index + 2;
      let depth = 1;
      while (depth) {
        const delimiter = delimiters.exec(source);
        if (!delimiter) return position;
        depth += delimiter[0] === "(*" ? 1 : -1;
      }
      token.lastIndex = delimiters.lastIndex;
      start = null;
      continue;
    }
    const match = token.exec(source);
    if (!match) return position;
    const value = match[0];
    if (value === '"' || (value === "\\" && source[index + 1] === "[")) return position;
    if (pairs[value]) {
      groups.push({ close: pairs[value], start: value === "[" && start !== null ? start : index });
      start = null;
    } else if (value === groups.at(-1)?.close) {
      start = groups.pop().start;
    } else if (/^(?:[\p{L}\d$"]|\\\[|\.\d)/u.test(value)) {
      start = index;
    } else {
      start = null;
    }
  }
  return start === null ? position : line.from + start;
}

export function insertScript(view, plugin, tag, head) {
  const { state } = view;
  if (state.readOnly) return false;
  let hasBase = false;
  const changes = state.changeByRange(range => {
    let { from, to } = range;
    // Multiple cursors may point at the same operand. Preserve the regular
    // template insertion for these selections to avoid overlapping changes.
    if (range.empty && state.selection.ranges.length === 1) from = previousOperand(view, from);
    const base = state.sliceDoc(from, to);
    if (range === state.selection.main) hasBase = base.length > 0;
    const insert = `(*${tag}[*)${head}[${base || "_"}(*|*),(*|*)_](*]${tag}*)`;
    return { changes: { from, to, insert }, range: EditorSelection.cursor(from) };
  });
  view.dispatch({ ...changes, scrollIntoView: true, userEvent: "input" });
  if (state.selection.ranges.length !== 1) return true;

  const position = view.state.selection.main.head;
  view.plugin(plugin)?.placeholder.between(position, position, (from, to, decoration) => {
    if (from !== position) return;
    const widget = decoration.widget?.DOMElement?.EditorWidget;
    const editor = hasBase ? widget?.bottomEditor : widget?.topEditor;
    if (editor && !editor.passiveMode) {
      editor.dispatch({ selection: { anchor: 0, head: editor.state.doc.length } });
      editor.focus();
    }
  });
  return true;
}
