BeginPackage["CoffeeLiqueur`Notebook`ScriptEvaluator`", {
  "CoffeeLiqueur`Misc`Async`", "CoffeeLiqueur`Misc`Events`",
  "CoffeeLiqueur`UObjects`"
}];

ScriptKernel;
RegisterEvaluator;

Begin["`Private`"];

Needs["CoffeeLiqueur`Notebook`Evaluator`" -> "eval`"];
Needs["CoffeeLiqueur`Notebook`Kernel`" -> "kernel`"];
Needs["CoffeeLiqueur`Notebook`" -> "nb`"];

CreateUType[ScriptKernel, kernel`Kernel, {
  "UsesKernelLink" -> False, "ReadyQ" -> False, "ContainerReadyQ" -> False,
  "State" -> "Undefined", "Queue" -> {}, "Generation" -> None
}];

stop[k_, reason_, state_] := Module[{process = k["Process"], directory = k["Mailbox"], pending = k["Queue"]},
  k["Generation"] = None;
  k["ReadyQ"] = False;
  k["ContainerReadyQ"] = False;
  k["Dead"] = True;
  k["Queue"] = {};
  k["State"] = state;
  k["Error"] = reason;
  If[StringQ[directory] && DirectoryQ[directory], Quiet[DeleteDirectory[directory, DeleteContents -> True]]];
  (* Idle workers exit when their mailbox disappears. Give their launcher a
     moment to collect the exit before forcing a stop. *)
  If[MatchQ[process, _ProcessObject] && ProcessStatus[process] === "Running",
    With[{child = process},
      SetTimeout[If[ProcessStatus[child] === "Running", Quiet[KillProcess[child]]], 350]
    ]
  ];
  Scan[Function[t, EventFire[t, "Error", reason]], pending];
  EventFire[k, "State", state];
];

send[k_] := Module[{t, book, path, directory, temporary, target},
  If[k["Queue"] === {}, Return[]];
  t = First[k["Queue"]];
  book = nb`HashMap[Lookup[t["EvaluationContext"], "Notebook", ""]];
  path = book["Path"];
  directory = k["Mailbox"];
  temporary = FileNameJoin[{directory, "request.tmp"}];
  target = FileNameJoin[{directory, "request.json"}];
  If[!StringQ[Quiet[Export[temporary, <|"id" -> t["Hash"], "code" -> t["Data"],
      "directory" -> If[StringQ[path], DirectoryName[path], Null],
      "workingDirectory" -> Replace[book["WorkingDirectory"], Except[_String] -> Null]|>, "RawJSON"]]] ||
     !StringQ[Quiet[RenameFile[temporary, target]]],
    stop[k, "Cannot send the cell to the evaluator.", "Failed"]
  ];
];

poll[k_, generation_, deadline_] := Module[{file, reply, t, expected},
  If[k["Generation"] =!= generation, Return[]];
  file = FileNameJoin[{k["Mailbox"], "response.json"}];
  If[FileExistsQ[file],
    reply = Quiet[Import[file, "RawJSON"]];
    DeleteFile[file];
    If[k["State"] === "Starting",
      expected = If[k["Backend"] === "symja", "Symja", "for "];
      If[!AssociationQ[reply] || !StringQ[reply["version"]] || !StringContainsQ[reply["version"], expected],
        stop[k, "Unexpected evaluator version.", "Failed"]; Return[]
      ];
      k["ReadyQ"] = True;
      EventFire[k, "Connected", True],
      If[!AssociationQ[reply] || k["Queue"] === {} || reply["id"] =!= First[k["Queue"]]["Hash"] ||
          !ListQ[reply["outputs"]],
        stop[k, "Invalid response from evaluator.", "Failed"]; Return[]
      ];
      t = First[k["Queue"]];
      k["Queue"] = Rest[k["Queue"]];
      send[k];
      Scan[Function[out, If[out["kind"] === "text",
        EventFire[t, "Result", <|"Data" -> out["data"]|>],
        EventFire[t, "Result", <|"Data" -> out["data"], "Meta" -> Sequence["Display" -> "shell"]|>]
      ]], reply["outputs"]];
      EventFire[t, "Finished", True]
    ]
  ];
  If[ProcessStatus[k["Process"]] =!= "Running" || (k["State"] === "Starting" && AbsoluteTime[] > deadline),
    stop[k, "Evaluator exited or failed to start. Check the executable and its runtime.", "Failed"]; Return[]
  ];
  If[k["Generation"] === generation, SetTimeout[poll[k, generation, deadline], 100]];
];

ScriptKernel /: kernel`Start[k_ScriptKernel] := Module[{directory, generation = CreateUUID[], process},
  directory = Quiet[CreateDirectory[FileNameJoin[{
    Replace[Environment["WLJS_EVALUATOR_TEMP"], Except[_String] -> $TemporaryDirectory], "wljs-evaluator-" <> generation}]]];
  If[!StringQ[directory], stop[k, "Cannot create an evaluator mailbox.", "Failed"]; Return[]];
  k["Mailbox"] = directory;
  If[$OperatingSystem =!= "Windows" && Quiet[RunProcess[{"chmod", "700", directory}, "ExitCode"]] =!= 0,
    stop[k, "Cannot protect the evaluator mailbox.", "Failed"]; Return[]
  ];
  k["Generation"] = generation;
  k["Dead"] = False;
  k["State"] = "Starting";
  EventFire[k, "State", "Starting"];
  process = Quiet[StartProcess[{k["Executable"], If[k["Backend"] === "symja", "-script", "-file"],
    FileNameJoin[{Directory[], "Scripts", "evaluator-worker.wls"}], directory}]];
  k["Process"] = process;
  If[!MatchQ[process, _ProcessObject], stop[k, "Cannot launch evaluator executable.", "Failed"]; Return[]];
  poll[k, generation, AbsoluteTime[] + 90];
];

ScriptKernel /: kernel`Restart[k_ScriptKernel] := (stop[k, "Evaluator restarted.", "Stopped"]; kernel`Start[k]);
ScriptKernel /: kernel`AbortEvaluation[k_ScriptKernel] := kernel`Restart[k];
ScriptKernel /: kernel`Unlink[k_ScriptKernel] := (stop[k, "Evaluator shut down.", "Stopped"]; EventFire[k, "Exit", True]);

RegisterEvaluator[] := Module[{e},
  e = eval`StandardEvaluator["Name" -> "External evaluator", "Priority" -> 998,
    "RequiresKernelLink" -> False, "SupportsKernel" -> (Head[#] === ScriptKernel &)];
  eval`ReadyQ[e, k_] := TrueQ[k["ReadyQ"]];
  eval`EvaluateTransaction[e, k_, t_] := (
    k["Queue"] = Append[k["Queue"], t];
    If[Length[k["Queue"]] === 1, send[k]]
  );
  eval`TerminateTransactions[e, token_, k_, book_] := If[k["Queue"] =!= {}, token[]];
];

End[];
EndPackage[];
