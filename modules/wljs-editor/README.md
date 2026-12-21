# WLJS-Editor
**A cell editor & supporting packages for wolfram-frontend project written in JS with Codemirror 6. Support mathematical expressions rendered inline, Mathematica's boxes and many more...**

__This is a core component of [Wolfram JS Frontend](https://github.com/JerryI/wolfram-js-frontend) project__

However, one can an editor it separately. Please check for it 

```
npm i
npm run demo
```

It does not need to have Wolfram Kernel.

Check out **[live demo](https://jerryi.github.io/wljs-editor/)** on github pages

## Attaching scripts

Ctrl+- and Ctrl+6 attach a subscript or power to the selected text or the preceding operand. A complete function call, bracketed expression, number, symbol or existing math widget is treated as one operand. If there is no operand, the shortcut inserts a blank template. Typing fills the selected placeholder; use the right arrow to leave the script.

## License

Project is released under the GNU General Public License (GPL).
