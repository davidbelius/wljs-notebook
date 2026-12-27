(* Exercise the WLJS kernel lifecycle without WSTP or a browser. Run from
   the repository root with woxi run tests/kernel/woxi-host.wls. *)
Internal`WoxiQ = StringStartsQ[$Version, "Woxi"];
Internal`SymjaQ = StringStartsQ[$Version, "Symja"];
Internal`WolframQ = !Internal`WoxiQ && !Internal`SymjaQ;
PacletDirectoryLoad[Directory[]];
PacletDirectoryLoad[FileNameJoin[{Directory[], "Packages"}]];
Needs["CoffeeLiqueur`Notebook`Kernel`" -> "kernel`"];
Needs["CoffeeLiqueur`Notebook`LocalKernel`" -> "local`"];
Needs["CoffeeLiqueur`Notebook`Evaluator`" -> "eval`"];
Needs["CoffeeLiqueur`Misc`Events`"];
Needs["CoffeeLiqueur`Notebook`KernelUtils`" -> "utils`", FileNameJoin[{Directory[], "Frontend", "KernelUtils.wl"}]];
Needs["CoffeeLiqueur`Notebook`KernelAutolaunch`" -> "auto`", FileNameJoin[{Directory[], "Frontend", "Autolaunch.wl"}]];
Get[FileNameJoin[{Directory[], "Frontend", "Woxi.wl"}]];
Get[FileNameJoin[{Directory[], "modules", "wljs-markdown-support", "src", "Frontend.wl"}]];

check[ok_, name_] := If[!TrueQ[ok], Print["FAIL: ", name]; Exit[1]];
linked = False;
eval`StandardEvaluator["Name" -> "Needs a link", "InitKernel" -> Function[k, linked = True]];
check[CoffeeLiqueur`Notebook`Woxi`RegisterEvaluator[First[$CommandLine]], "registration"];
local`$LocalKernelType = CoffeeLiqueur`Notebook`Woxi`WorkerKernel;
worker = local`LocalKernel["Name" -> "worker"];
check[Head[worker] === CoffeeLiqueur`Notebook`Woxi`WorkerKernel, "local factory"];
check[StringQ[worker["Hash"]] && worker["UsesKernelLink"] === False, "worker properties"];
available = {};
auto`autostart[worker, Hold[available], utils`initializeKernel[<||>], utils`deinitializeKernel];
check[available === {worker}, "available kernels"];
ready[] := worker["State"] === "Initialized" && TrueQ[worker["ReadyQ"]] &&
    TrueQ[worker["ContainerReadyQ"]] && worker["Container"]["Kernel"] === worker;
awaitReady[] := Module[{deadline = SessionTime[] + 15},
    While[!TrueQ[ready[]] && SessionTime[] < deadline, MicrotasksRun[]; Pause[0.01]]
];
awaitReady[];
check[ready[], "transaction container"];
check[linked === False, "linked extensions must stay inactive"];
checkMarkup[code_, kind_, text_] := Module[{t, result, finished = False},
  t = CoffeeLiqueur`Notebook`Transactions`Transaction["Data" -> code];
  EventHandler[t, {
    "Result" -> Function[data, result = {data["Data"], Association[{data["Meta"]}]["Display"]}],
    "Finished" -> Function[Null, finished = True]
  }];
  worker["Container"][t];
  check[finished && result === {text, kind}, kind]
];
checkMarkup[".md\n# Example", "markdown", "# Example"];
checkMarkup[".latex\na+b", "latex", "a+b"];
kernel`Restart[worker];
awaitReady[];
check[ready[] && available === {worker}, "restart"];
kernel`Unlink[worker];
check[worker["State"] === "Stopped" && TrueQ[worker["Dead"]] && available === {}, "close"];
Print["Woxi host kernel passed"];
