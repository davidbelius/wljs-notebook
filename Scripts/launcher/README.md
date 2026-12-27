# WLJS backend selector

From the WLJS checkout, run `npm run launcher` and open the printed loopback URL. Select Wolfram Engine, Symja or Woxi and click **Start WLJS**. The selector checks installed executables and reports startup progress. Keep the launcher terminal open while using WLJS.

Woxi requires a build with the `notebook-worker` command. See [Running WLJS with Woxi](../Woxi.md) for the integration branches and build command. Symja requires a WLJS-capable Symjascript installation and its Java runtime. Wolfram Engine needs an activated WolframScript installation. If the kernel version probe fails, the selector displays the WolframScript version and checks actual engine startup when you launch. The selector looks through PATH and offers an absolute executable path override for each engine. Use **Check availability** after changing overrides.

Under **Advanced settings**, **Default notebook evaluator** sets the initial evaluator for notebooks without a saved preference. With Wolfram or Symja as the WLJS backend, you can choose its native evaluator or Woxi. The Woxi server always uses a Woxi worker. Select **Remember my selection** to store successful launch preferences in this browser at the launcher URL.

In an open notebook, **Change WLJS backend** opens the selector in a new tab. Save any open notebooks in WLJS and wait for the save confirmation before switching. The selector asks for confirmation before restarting, and **Return to notebook** brings you back to the running server. A successful restart reopens the requesting notebook using its saved route and starts a fresh evaluation session. The restart applies to all notebooks served by that launcher.

The selector binds to 127.0.0.1 on port 20558 by default. Set `WLJS_LAUNCHER_PORT` for another port, `WLJS_LAUNCHER_FOLDER` for the notebook browser root, or `WLJS_LAUNCHER_DATA` for the application data directory. Each server engine has its own application data directory under that root. The launcher allocates separate ports for the notebook server. Startup can take several minutes on a fresh Woxi data directory.

Run `node --test tests/kernel/backend-launcher.mjs` for launcher lifecycle tests. Set `WLJS_SELECTOR_TEST_BACKENDS=woxi,wolfram,symja` and run `npx playwright test tests/integration/backend-selector.spec.js` for the browser test against the installed engines. An entry such as `wolfram+woxi` exercises a hybrid configuration.

## Provisioned server

The os_setup WLJS role sets `WLJS_LAUNCHER_HOSTED=1` and provides the
selector and notebook HTTPS origins, engine executable paths, and Java
environment. Hosted mode binds the selector to loopback port 20558 and
uses fixed notebook ports 4000–4003. Caddy handles client authentication.
Start idle and use the selector to choose an installed engine. The status
endpoint accepts the selector Host without Origin for internal health
checks. Mutations require the exact selector Origin and a JSON body.
WLJS backend changes require the session shown in the browser to be current.

For the Playwright selector test through a disposable authenticated Caddy
site, set WLJS_SELECTOR_TEST_URL and WLJS_SELECTOR_TEST_NOTEBOOK_ORIGIN
to the two HTTPS origins. Set WLJS_SELECTOR_TEST_CERT and
WLJS_SELECTOR_TEST_KEY to a disposable client certificate and key. Set
TMPDIR to a writable path shared with the test service.

## Notebook evaluators

Use the evaluator button above the notebook to connect to a running session or
start a new one. Opening an existing session shares its definitions between
attached notebooks. Starting a new session gives the notebook independent
state. The switch preserves cell edits and outputs. Saving or reopening the
notebook does not serialize its running session. The application remembers the
chosen engine by notebook path in its application data directory.

The launcher chooses the WLJS backend and the default notebook evaluator. The
server's startup session retains native integration when it uses Wolfram or
Symja. Additional Wolfram and Symja sessions run ordinary language cells in
separate persistent processes. These sessions return text and printed output.
Kernel-side interactive controls require a native linked session or a supported
Woxi control. Shutting down a shared session affects every notebook attached to
that session. Detached sessions remain available by default. Pass
`evaluatorIdleSeconds` with a positive value to expire unused worker sessions
after that many seconds.

For direct startup, put the evaluators on PATH or pass `wolframExecutable`,
`symjaExecutable`, and `woxiExecutable` as absolute executable paths to
`Scripts/start.wls`. The equivalent environment variables are
`WLJS_WOLFRAM_EXECUTABLE`, `WLJS_SYMJA_EXECUTABLE`, and `WLJS_WOXI_EXECUTABLE`.
Set `JAVA_HOME` for installations that require it. The extra worker transports
use local files or loopback sockets and need no new browser-facing ports.

With all three runtimes installed, set `WLJS_TEST_NOTEBOOK_EVALUATORS=1` and run
`npx playwright test tests/integration/notebook-evaluators.spec.js`.

For the hosted notebook test, use an idle disposable launcher with the same
certificate settings as the selector test and set WLJS_LAUNCHER_DATA to its
shared test data directory. Hosted sessions use only the executables that
passed discovery. Woxi workers need only the primary WebSocket. Native linked
evaluators also use the secondary WebSocket.
