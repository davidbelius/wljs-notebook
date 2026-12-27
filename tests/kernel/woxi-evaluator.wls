(* Run with woxi run tests/kernel/woxi-evaluator.wls,
   symjascript -script tests/kernel/woxi-evaluator.wls /path/to/woxi
   or wolframscript -file tests/kernel/woxi-evaluator.wls /path/to/woxi. *)
Internal`SymjaQ = StringStartsQ[$Version, "Symja"];
Internal`WoxiQ = StringStartsQ[$Version, "Woxi"];
Internal`WolframQ = !Internal`SymjaQ && !Internal`WoxiQ;
PacletDirectoryLoad[Directory[]];
PacletDirectoryLoad[FileNameJoin[{Directory[], "Packages"}]];
Needs["CoffeeLiqueur`Notebook`Kernel`"];
Needs["CoffeeLiqueur`Notebook`Evaluator`"];
Needs["CoffeeLiqueur`Notebook`Transactions`"];
Needs["CoffeeLiqueur`Misc`Events`"];
Get[FileNameJoin[{Directory[], "Frontend", "Woxi.wl"}]];

check[ok_, name_] := If[!TrueQ[ok], Print["FAIL: ", name]; Exit[1]];
executable = If[Internal`WoxiQ && Length[$ScriptCommandLine] == 1, First[$CommandLine], Last[$ScriptCommandLine]];
check[CoffeeLiqueur`Notebook`Woxi`RegisterEvaluator[executable], "registration"];
kernel = CoffeeLiqueur`Notebook`Woxi`WorkerKernel["ReadyQ" -> True];
container = CoffeeLiqueur`Notebook`Evaluator`Container[kernel];
finished = {}; failures = {};
submit[n_, input_] := With[{t = CoffeeLiqueur`Notebook`Transactions`Transaction["Data" -> input]},
  results[n] = {};
  EventHandler[t, {
    "Result" -> Function[data, AppendTo[results[n], data["Data"]]],
    "Finished" -> Function[Null, AppendTo[finished, n]],
    "Error" -> Function[err, Print["Error on ", n, ": ", err]; AppendTo[failures, n]]
  }];
  container[t]
];
await[count_] := Module[{deadline = SessionTime[] + 30},
  While[Length[finished] + Length[failures] < count && SessionTime[] < deadline,
    MicrotasksRun[]; Pause[0.01]
  ];
  check[Length[finished] + Length[failures] === count, "completion " <> ToString[count]]
];

(* The two script readers use different default source encodings. *)
letter = FromCharacterCode[955];
submit[1, "$Version"];
submit[2, "probe[t_] := t^3 + 2 t;"];
submit[3, "probe[7]"];
submit[4, "1 + ["];
submit[5, "Print[\"" <> letter <> "\"]; probe[4]"];
submit[6, "Plot[x^2, {x, -1, 1}]"];
await[6];
check[finished === {1, 2, 3, 5, 6} && failures === {4}, "queue and syntax error recovery"];
check[StringStartsQ[First[results[1]], "Woxi"], "worker identity"];
check[results[2] === {} && results[3] === {"357"}, "state and suppression"];
check[StringTrim[First[results[5]]] === letter && Last[results[5]] === "72", "UTF-8 print and value"];
check[StringContainsQ[First[results[6]], "data:image/svg+xml;base64,"], "graphics"];
container[$Aborted];
CoffeeLiqueur`Notebook`Kernel`Unlink[kernel];
kernel["ReadyQ"] = True;
submit[7, "Length[DownValues[probe]]"];
await[7];
check[results[7] === {"0"}, "fresh session after restart"];
submit[8, "2 + 2\nprobe[u_] := u - 3;\nprobe[9]"];
await[8];
check[results[8] === {"4", "6"}, "multiple outputs and a suppressed definition"];
submit[9, "Pause[5]; 42"];
submit[10, "probe[123]"];
container[$Aborted];
await[10];
check[failures === {4, 9, 10}, "abort cancels in-flight and queued work"];
submit[11, "Exit[3]"];
await[11];
check[failures === {4, 9, 10, 11}, "unexpected worker exit"];
submit[12, "$Line"];
await[12];
check[results[12] === {"1"}, "recovery starts a new worker"];
submit[13, "StringRepeat[\"" <> letter <> "\", 40000]"];
submit[14, "StringLength[%]"];
await[14];
check[results[13] === {StringRepeat[letter, 40000]}, "large UTF-8 response"];
check[results[14] === {"40000"}, "output history"];
CoffeeLiqueur`Notebook`Kernel`Unlink[kernel];
Print["Woxi evaluator passed"];
