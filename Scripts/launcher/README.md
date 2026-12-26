# WLJS browser backend selector

From the WLJS checkout, run `npm run launcher` and open the printed loopback URL. Select Wolfram Engine, Symja or Woxi and click **Start WLJS**. The selector checks installed executables and reports startup progress. Keep the launcher terminal open while using WLJS.

Woxi requires a build with the `notebook-worker` command. See [Running WLJS with Woxi](../Woxi.md) for the integration branches and build command. Symja requires a WLJS-capable Symjascript installation and its Java runtime. Wolfram Engine needs an activated WolframScript installation. If the kernel version probe fails, the selector displays the WolframScript version and checks actual engine startup when you launch. The selector looks through PATH and offers an absolute executable path override for each engine. Use **Check availability** after changing overrides.

Under **Advanced settings**, Wolfram and Symja servers can keep their native evaluation kernels or use a Woxi worker for ordinary cells. The Woxi server always uses a Woxi worker. Select **Remember my selection** to store successful launch preferences in this browser at the launcher URL.

In an open notebook, **Change backend** opens the selector in a new tab. Save any open notebooks in WLJS and wait for the save confirmation before switching. The selector asks for confirmation before restarting, and **Return to notebook** brings you back to the running server. A successful restart reopens the requesting notebook using its saved route and starts a fresh evaluation session. The restart applies to all notebooks served by that launcher.

The selector binds to 127.0.0.1 on port 20558 by default. Set `WLJS_LAUNCHER_PORT` for another port, `WLJS_LAUNCHER_FOLDER` for the notebook browser root, or `WLJS_LAUNCHER_DATA` for the application data directory. Each server engine has its own application data directory under that root. The launcher allocates separate ports for the notebook server. Startup can take several minutes on a fresh Woxi data directory.

Run `node --test tests/kernel/backend-launcher.mjs` for launcher lifecycle tests. Set `WLJS_SELECTOR_TEST_BACKENDS=woxi,wolfram,symja` and run `npx playwright test tests/integration/backend-selector.spec.js` for the browser test against the installed engines. An entry such as `wolfram+woxi` exercises a hybrid configuration.
