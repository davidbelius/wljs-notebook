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

## Alternative math shortcuts

Enable **Alternative math shortcuts (Alt)** in Editor settings to use Alt+/ for fractions, Alt+2 for roots, Alt+- or Alt+_ for subscripts and Alt+6 or Alt+^ for powers (including the Swedish circumflex key). Alt+Up/Down also insert scripts. Standard Ctrl shortcuts remain available. While editing Wolfram Language cells, the alternative bindings take priority over commenting, hiding inputs and moving lines. Browser or OS shortcuts that never reach the editor may need to be disabled separately.

## License

Project is released under the GNU General Public License (GPL).
