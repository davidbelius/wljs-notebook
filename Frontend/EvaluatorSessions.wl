BeginPackage["CoffeeLiqueur`Notebook`EvaluatorSessions`", {
  "CoffeeLiqueur`Misc`Async`", "CoffeeLiqueur`Misc`Events`"
}];

Configure;
NewSession;
WaitForSession;
DefaultSession;
AvailableBackends;
UnavailableBackends;
BackendName;
Remember;
Owners;

Begin["`Private`"];

Needs["CoffeeLiqueur`Notebook`Kernel`" -> "kernel`"];
Needs["CoffeeLiqueur`Notebook`" -> "nb`"];
Needs["CoffeeLiqueur`Notebook`AppExtensions`" -> "app`"];
Needs["CoffeeLiqueur`Notebook`KernelUtils`" -> "utils`"];
Needs["CoffeeLiqueur`Notebook`KernelAutolaunch`" -> "launch`"];
Needs["CoffeeLiqueur`Notebook`Woxi`" -> "woxi`"];
Needs["CoffeeLiqueur`Notebook`ScriptEvaluator`" -> "script`"];

names = <|"wolfram" -> "Wolfram Engine", "symja" -> "Symja", "woxi" -> "Woxi"|>;
BackendName[id_] := Lookup[names, id, "Kernel"];
commands = <|"wolfram" -> "wolframscript", "symja" -> "symjascript", "woxi" -> "woxi"|>;

find[id_, options_] := Module[{command, path, directories, candidate, suffix},
  If[KeyExistsQ[options, "launcherOrigin"],
    command = Lookup[options, id <> "Executable", None];
    Return[If[StringQ[command] && FileExistsQ[command], command, None]]
  ];
  command = Lookup[options, id <> "Executable", Environment["WLJS_" <> ToUpperCase[id] <> "_EXECUTABLE"]];
  If[StringQ[command] && command =!= "",
    If[FileExistsQ[command], Return[ExpandFileName[command]]];
    Return[None]
  ];
  path = Environment["PATH"];
  suffix = If[$OperatingSystem === "Windows", ".exe", ""];
  directories = If[StringQ[path], StringSplit[path, If[suffix === "", ":", ";"]], {}];
  candidate = SelectFirst[FileNameJoin[{#, commands[id] <> suffix}] & /@ directories, FileExistsQ, None];
  candidate
];

Configure[options_, host_] := Module[{worker},
  env = options;
  idleSeconds = Lookup[options, "evaluatorIdleSeconds", 0];
  default = If[Lookup[options, "backend", ""] === "woxi", "woxi", host];
  binaries = Association[Map[Function[id, id -> find[id, options]], Keys[names]]];
  worker = binaries["woxi"];
  If[!KeyExistsQ[options, "launcherOrigin"] && !StringQ[worker] && host === "woxi", worker = Internal`WoxiExecutable];
  If[!KeyExistsQ[options, "launcherOrigin"] && !StringQ[worker] && default === "woxi", worker = Lookup[options, "woxiExecutable", "woxi"]];
  binaries["woxi"] = worker;
  If[StringQ[worker], woxi`RegisterEvaluator[worker]];
  script`RegisterEvaluator[];
  preferenceFile = FileNameJoin[{app`AppDataDir, "evaluator-preferences.json"}];
  preferences = If[FileExistsQ[preferenceFile], Quiet[Import[preferenceFile, "RawJSON"]], <||>];
  If[!AssociationQ[preferences], preferences = <||>];
];

AvailableBackends[] := Select[Keys[names], StringQ[binaries[#]] &];
UnavailableBackends[] := Complement[Keys[names], AvailableBackends[]];

NewSession[id_, events_] := Module[{k, label},
  If[!MemberQ[AvailableBackends[], id], Return[$Failed]];
  label = BackendName[id] <> " " <> StringTake[CreateUUID[], 6];
  (* Additional linked kernels would contend for the configured secondary
     WebSocket port, so new sessions use the isolated worker transports. *)
  k = If[id === "woxi", woxi`WorkerKernel["Name" -> label],
    script`ScriptKernel["Name" -> label, "Backend" -> id, "Executable" -> binaries[id]]
  ];
  launch`autostart[k, Hold[app`KernelList], utils`initializeKernel[<|"env" -> env|>], utils`deinitializeKernel];
  If[StringQ[events], EventFire[events, "AppendKernel", k]];
  If[IntegerQ[idleSeconds] && idleSeconds > 0, expireIdle[k, AbsoluteTime[]]];
  k
];

WaitForSession[k_, success_, failure_] := wait[k, success, failure, AbsoluteTime[] + 100];
wait[k_, success_, failure_, deadline_] := Which[
  k === $Failed, failure["Evaluator executable is unavailable."],
  TrueQ[k["ContainerReadyQ"]] && !TrueQ[k["Dead"]], success[k],
  MemberQ[{"Failed", "Stopped", "Link failed!"}, k["State"]] || AbsoluteTime[] > deadline,
    failure[Replace[k["Error"], Except[_String] -> "Evaluator initialization failed or timed out."]],
  True, SetTimeout[wait[k, success, failure, deadline], 150]
];

attached[k_] := Select[Values[nb`HashMap], #["Evaluator"]["Kernel"] === k &];
Owners[k_] := Select[attached[k], TrueQ[#["Opened"]] &];

expireIdle[k_, since_] := Module[{active, lastActive = since},
  If[!MemberQ[app`KernelList, k], Return[]];
  active = k["State"] === "Starting" || AnyTrue[attached[k], Function[n,
    TrueQ[n["Opened"]] || AnyTrue[n["Cells"], #["State"] =!= "Idle" &]
  ]];
  If[active, lastActive = AbsoluteTime[]];
  If[!active && AbsoluteTime[] - lastActive >= idleSeconds,
    kernel`Unlink[k],
    With[{stamp = lastActive}, SetTimeout[expireIdle[k, stamp], 1000 Min[10, idleSeconds]]]
  ];
];

pathKey[book_] := If[StringQ[book["Path"]] && book["Path"] =!= "", ExpandFileName[book["Path"]], None];

Remember[book_, id_] := Module[{key = pathKey[book], temporary},
  If[!StringQ[key] || !MemberQ[Keys[names], id], Return[]];
  preferences[key] = id;
  temporary = preferenceFile <> ".tmp";
  If[StringQ[Quiet[Export[temporary, preferences, "RawJSON"]]],
    If[$OperatingSystem === "Windows",
      Quiet[RenameFile[temporary, preferenceFile, OverwriteTarget -> True]],
      Quiet[RunProcess[{"mv", "-f", "--", temporary, preferenceFile}, "ExitCode"]]
    ]
  ];
];

DefaultSession[book_, events_] := Module[{id = Lookup[preferences, pathKey[book], default], first},
  first = SelectFirst[app`KernelList, Function[k,
    k["Backend"] === id && TrueQ[k["StartupSession"]] && !TrueQ[k["Claimed"]] &&
    !MemberQ[{"Failed", "Stopped", "Link failed!"}, k["State"]]], None];
  If[first === None, NewSession[id, events], first["Claimed"] = True; first]
];

End[];
EndPackage[];
