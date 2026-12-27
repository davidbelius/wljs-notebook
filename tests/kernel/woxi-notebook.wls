(* Run from the repository root with woxi run tests/kernel/woxi-notebook.wls.
   With another WL host, supply the Woxi executable as a script argument. *)
Internal`WoxiQ = StringStartsQ[$Version, "Woxi"];
Internal`SymjaQ = StringStartsQ[$Version, "Symja"];
Internal`WolframQ = !Internal`WoxiQ && !Internal`SymjaQ;
PacletDirectoryLoad[Directory[]];
PacletDirectoryLoad[FileNameJoin[{Directory[], "Packages"}]];
Needs["CoffeeLiqueur`Notebook`Kernel`" -> "kernel`"];
Needs["CoffeeLiqueur`Notebook`Cells`" -> "cell`"];
Needs["CoffeeLiqueur`Notebook`" -> "nb`"];
Needs["CoffeeLiqueur`Misc`Events`"];
Needs["CoffeeLiqueur`Notebook`KernelUtils`" -> "utils`", FileNameJoin[{Directory[], "Frontend", "KernelUtils.wl"}]];
Get[FileNameJoin[{Directory[], "Frontend", "Woxi.wl"}]];

saved = FileNameJoin[{$TemporaryDirectory, CreateUUID[] <> ".wln"}];
cleanup[] := (
  kernel`Unlink[worker];
  If[FileExistsQ[saved], DeleteFile[saved]]
);
check[ok_, stage_] := If[!TrueQ[ok], Print["FAIL: ", stage]; cleanup[]; Exit[1]];
executable = If[Length[$ScriptCommandLine] > 1, Last[$ScriptCommandLine], First[$CommandLine]];
worker = CoffeeLiqueur`Notebook`Woxi`WorkerKernel[];
listenerID = CreateUUID[];
check[Check[
    EventRemove[listenerID, "absent"];
    EventRemove[listenerID];
    EventHandler[listenerID, {"present" -> Identity}];
    EventRemove[listenerID];
    EventRemove[listenerID];
    Head[CoffeeLiqueur`Misc`Events`Private`EventHandlers[listenerID]] === CoffeeLiqueur`Misc`Events`Private`EventHandlers,
    False
], "removing a listener is idempotent"];
check[CoffeeLiqueur`Notebook`Woxi`RegisterEvaluator[executable], "registration"];
EventHandler[EventClone[worker], {"Connected" -> Function[Null, utils`initializeKernel[<||>][worker]]}];
kernel`Start[worker];
startupDeadline = SessionTime[] + 15;
While[!TrueQ[worker["ContainerReadyQ"]] && SessionTime[] < startupDeadline, MicrotasksRun[]; Pause[0.01]];
check[worker["ContainerReadyQ"], "kernel startup"];

book = nb`LoadFromFile[FileNameJoin[{Directory[], "tests", "integration", "notebook.wln"}]];
check[Head[book] === nb`NotebookObj && Length[book["Cells"]] === 1, "open legacy notebook"];
input = First[book["Cells"]];
check[input["Notebook"] === book && input["Type"] === "Input", "input ownership"];
EventHandler[EventClone[book], {"CellError" -> Function[err, Print["Cell error: ", Last[err]]]}];

submit[code_] := Module[{t, deadline},
  input["Data"] = code;
  t = cell`ToTransaction[input];
  worker["Container"][t, <|"Ref" -> input["Hash"], "Notebook" -> book["Hash"]|>];
  deadline = SessionTime[] + 40;
  While[input["State"] === "Evaluation" && SessionTime[] < deadline,
    MicrotasksRun[]; Pause[0.01]
  ];
  check[input["State"] === "Idle", "finished input"];
  check[Length[book["Cells"]] === 2 && Last[book["Cells"]]["Type"] === "Output", "output placement"];
  Last[book["Cells"]]["Data"]
];

check[StringStartsQ[submit["$Version"], "Woxi"], "worker identity"];
check[submit["probe[t_] := t^3 + 2 t; probe[7]"] === "357", "definition"];
check[submit["probe[4]"] === "72", "persistent definitions and output replacement"];
stream = OpenWrite[saved, DOSTextFormat -> False];
nb`SerializeToStream[stream, book];
Close[stream];
reopened = nb`LoadFromFile[saved];
check[Head[reopened] === nb`NotebookObj && Length[reopened["Cells"]] === 2, "reopen saved notebook"];
check[First[reopened["Cells"]]["Data"] === "probe[4]" && Last[reopened["Cells"]]["Data"] === "72", "saved cells"];
cleanup[];
Print["Woxi notebook round trip passed"];
