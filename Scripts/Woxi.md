# Using Woxi for WLJS input cells

WLJS can run ordinary input cells in a persistent Woxi process. The notebook
server and its UI services still run on a host with WLJS support. You can use
Symjascript for a setup without Wolfram, or use Wolfram Engine as the host.

## Start the server

Use a build of Woxi with the `notebook-worker` command. With this repository
and the [Woxi fork](https://github.com/davidbelius/Woxi) checked out side by
side, run the following commands from the WLJS repository.

```sh
(cd ../Woxi && cargo build --locked --bin woxi)
worker="$(cd ../Woxi && pwd)/target/debug/woxi"
"$worker" notebook-worker --help
symjascript -script Scripts/start.wls backend woxi woxiExecutable "$worker"
```

The Symjascript host needs support for WLJS, including launching its
evaluation process. The integration tests use Symjascript 3.3.0-SNAPSHOT.
For Wolfram Engine, use the following launch command instead.

```sh
wolframscript -file Scripts/start.wls backend woxi woxiExecutable "$worker"
```

If `woxi` is already on the host's executable search path, omit the last
two arguments, `woxiExecutable "$worker"`. Existing server options such as `folder`,
`http`, `ws`, `jtp`, `ws2` and `AppData` still apply. Keep this server on
loopback and open only trusted notebooks. A cell can access local files.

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
  messages and SVG graphics. Special cells such as Markdown retain their
  own evaluators.
- `Manipulate` supports fixed numeric ranges and lists of choices. Woxi
  redraws text and plots without advancing the input counter. A saved widget
  carries its initial frame. Evaluate the cell again to reconnect after a
  restart. Other control types, arbitrary `Dynamic` expressions and
  host-specific frontend objects do not have live rendering.
- Aborting an active evaluation stops the worker and cancels its queue.
  The next input starts a fresh session. A syntax error leaves the worker
  running. A process exit can lose definitions but never replays pending code.
- Starting the application without `backend woxi` keeps the usual evaluator.
  Running the entire notebook server under Woxi itself is experimental.

## Regression checks

The kernel test launches its own worker. The browser test expects a running
local WLJS server with the Woxi backend, the repository's Playwright
dependencies and Chromium. It uses a disposable notebook.

```sh
symjascript -script tests/kernel/woxi-evaluator.wls "$worker"
WLJS_WOXI_TEST_URL=http://127.0.0.1:20560 npx playwright test tests/integration/woxi.spec.js
```
