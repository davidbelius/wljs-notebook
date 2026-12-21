// Keep the marker independent of the source file's character encoding.
export const ESCAPE_MARKER = String.fromCodePoint(0x28ff);

export function escapeSequence(state) {
  const { main, ranges } = state.selection;
  if (state.readOnly || ranges.length !== 1 || !main.empty) return null;
  const to = main.head;
  const line = state.doc.lineAt(to);
  const match = /\u28ff([a-zA-Z]+)$/.exec(state.sliceDoc(line.from, to));
  return match && { from: to - match[0].length, to, name: match[1] };
}
