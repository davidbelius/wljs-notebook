# Running WLJS with Woxi

Woxi can host the notebook server and evaluate ordinary input cells. The
server starts a separate, persistent Woxi worker for each active kernel.
This experimental setup needs neither Wolfram Engine nor Symja.

## Start with Woxi alone

Use the `vibecoded/woxi-integration` branch of WLJS and the
`vibecoded/wljs-integration` branch of the [Woxi fork](https://github.com/davidbelius/Woxi).
With both repositories side by side and Woxi's build dependencies installed,
run these commands from the WLJS repository root.

```sh
(cd ../Woxi && cargo build --locked --bin woxi)
worker="$(cd ../Woxi && pwd)/target/debug/woxi"
"$worker" notebook-worker --help
"$worker" run Scripts/start.wls host 127.0.0.1
```

Wait for the server to print its address. Loading the WLJS extensions and
compiling the templates can take several minutes on the first launch.
The usual options such as `folder`, `http`, `ws`, `jtp`, `ws2` and `AppData`
still apply. Keep the server on loopback and open only trusted notebooks.
Cells can access local files and start processes.

## Verify the session

Open the printed address, normally [localhost](http://127.0.0.1:20560/).
Create a notebook and press Shift+Enter in each of these cells.

```wl
{$Version, 17*23}
```

```wl
probe[t_] := t^3 + 2 t; probe[7]
```

```wl
probe[4]
```

The first result should identify Woxi and show 391. The next two results
should be 357 and 72. If the worker cannot start, the cell reports an error.
WLJS does not retry the code in another engine.

For a live plot, try the following cell. Drag the slider or use its arrow keys.

```wl
Manipulate[Plot[x^k, {x, 0, 1}], {k, 1, 4, 1}]
```

For a dropdown and a slider in the same cell, try the following.

```wl
Manipulate[f[n], {{f, Sqrt, "Function"}, {Sqrt -> "Root", Abs -> "Magnitude", Factorial -> "Factorial"}}, {{n,4}, 1, 6, 1}]
```

## Session behavior

- Each WLJS kernel starts one worker on demand. Notebooks sharing the
  kernel also share definitions and history. Saving preserves notebook
  cells and their outputs. Restarting the kernel clears live definitions.
- Input goes to Woxi as source text. Woxi handles parsing, evaluation,
  messages and SVG graphics. The standalone server also handles plain
  Markdown and LaTeX cells. Extensions that require a linked Wolfram
  kernel, including embedded WLX evaluation in Markdown, are unavailable.
- `Manipulate` supports fixed numeric ranges and lists of choices. Woxi
  redraws text and plots without advancing the input counter. A saved widget
  carries its initial frame. Evaluate the cell again to reconnect after a
  restart. Other control types, arbitrary `Dynamic` expressions and
  host-specific frontend objects do not have live rendering.
- Aborting an active evaluation stops the worker and cancels its queue.
  The next input starts a fresh session. A syntax error leaves the worker
  running. A process exit can lose definitions but never replays pending code.

## Use an existing host

To run the server in a different engine and use Woxi only for ordinary
input cells, choose one of these commands. Symjascript needs WLJS support
and permission to launch a worker. The tested version is 3.3.0-SNAPSHOT.

```sh
symjascript -script Scripts/start.wls backend woxi woxiExecutable "$worker"
wolframscript -file Scripts/start.wls backend woxi woxiExecutable "$worker"
```

Omit `woxiExecutable "$worker"` if `woxi` is on the host's executable search
path. These hosts keep their usual evaluator unless you pass `backend woxi`.

## Regression checks

The Node runner checks sockets, HTTP, WebSockets, template rendering,
the kernel lifecycle, cell evaluation and notebook round trips. Each
check uses an empty executable search path and an isolated home directory.

```sh
node tests/kernel/woxi.cjs "$worker"
```

With Playwright and Chromium installed, the browser test can start an
isolated server, evaluate cells, save a disposable notebook and reopen it.
It also checks graphics, interactive controls and Markdown.

```sh
WLJS_WOXI_EXECUTABLE="$worker" npx playwright test tests/integration/woxi.spec.js
```

To test a server you started separately, leave `WLJS_WOXI_EXECUTABLE`
unset and provide the local URL.

```sh
WLJS_WOXI_TEST_URL=http://127.0.0.1:20560 npx playwright test tests/integration/woxi.spec.js
```
