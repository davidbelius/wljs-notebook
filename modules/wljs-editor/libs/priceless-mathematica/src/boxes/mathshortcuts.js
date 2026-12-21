import { Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";

// Keep the standard Ctrl bindings and allow an optional Alt layout for browsers.
export function mathShortcut(key, matches, command) {
  return [
    keymap.of([{ key, run: command }]),
    Prec.highest(EditorView.domEventHandlers({
      keydown(event, view) {
        const alternative = document.querySelector('meta[name="wljs-alternative-math-shortcuts"]')?.content === "true";
        if (!alternative || view.state.readOnly || event.isComposing ||
            event.metaKey || event.ctrlKey === event.altKey || event.getModifierState("AltGraph") ||
            !matches(event)) return false;
        if (!command(view)) return false;
        event.stopPropagation();
        return true;
      }
    }))
  ];
}
