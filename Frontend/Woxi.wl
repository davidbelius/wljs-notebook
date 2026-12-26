BeginPackage["CoffeeLiqueur`Notebook`Woxi`", {
  "CoffeeLiqueur`Misc`Async`",
  "CoffeeLiqueur`Misc`Events`",
  "CoffeeLiqueur`Notebook`Transactions`"
}]

RegisterEvaluator::usage = "RegisterEvaluator[executable] uses a persistent Woxi worker for ordinary input cells.";

Begin["`Private`"]

Needs["CoffeeLiqueur`Notebook`Evaluator`" -> "eval`"];
Needs["CoffeeLiqueur`Notebook`" -> "nb`"];

(* Kernel identities survive a restart. Each worker has its own session ID
   so that late events can never complete a new kernel's transactions. *)
stop[key_, reason_] := Module[{id = session[key], pending},
  If[!StringQ[id], Return[]];
  session[key] =.;
  pending = queue[id];
  If[MatchQ[listener[id], _SocketListener], Quiet[DeleteObject[listener[id]]]];
  If[MatchQ[client[id], _SocketObject], Quiet[Close[client[id]]]];
  If[MatchQ[server[id], _SocketObject], Quiet[Close[server[id]]]];
  If[MatchQ[process[id], _ProcessObject] && ProcessStatus[process[id]] === "Running",
    Quiet[KillProcess[process[id]]]
  ];
  listener[id] =.; server[id] =.; process[id] =.; queue[id] =.; client[id] =.; buffer[id] =.;
  Scan[Function[t, EventFire[t, "Error", reason]], pending];
];

directories[t_] := Module[{uid = Lookup[t["EvaluationContext"], "Notebook", None], book, path, working},
  If[!StringQ[uid], Return[<||>]];
  book = nb`HashMap[uid];
  path = book["Path"];
  working = book["WorkingDirectory"];
  <|"directory" -> If[StringQ[path], DirectoryName[path], Null],
    "workingDirectory" -> If[StringQ[working] && working =!= "", working, Null]|>
];

(* Only the first transaction in the queue is in flight. A lost connection
   must never replay a cell that could already have had side effects. *)
sendNext[key_, id_] := Module[{t, frame},
  If[session[key] =!= id || queue[id] === {} || client[id] === None, Return[]];
  t = First[queue[id]];
  frame = ExportString[Join[<|"id" -> t["Hash"], "code" -> t["Data"]|>, directories[t]],
    "RawJSON", "Compact" -> True];
  If[!StringQ[frame] || BinaryWrite[client[id], ByteArray[ToCharacterCode[frame <> "\n"]]] === $Failed,
    stop[key, "Could not send the cell to Woxi."]
  ]
];

displayOutput[t_, output_] := With[{data = output["data"]},
  Switch[output["kind"],
    "print" | "message",
      EventFire[t, "Result", <|"Data" -> data, "Meta" -> Sequence["Display" -> "shell"]|>],
    "svg",
      (* Use an image document, never inline markup from the evaluation. *)
      EventFire[t, "Result", <|"Data" -> StringJoin[
        "<img alt=\"Woxi graphic\" style=\"max-width:100%\" src=\"data:image/svg+xml;base64,",
        BaseEncode[ByteArray[ToCharacterCode[data, "UTF-8"]]], "\"/>"],
        "Meta" -> Sequence["Display" -> "html"]|>],
    "text", EventFire[t, "Result", <|"Data" -> data|>]
  ]
];

display[t_, reply_] := Which[
  StringQ[reply["error"]], EventFire[t, "Error", reply["error"]],
  ListQ[reply["outputs"]],
    Scan[displayOutput[t, #] &, reply["outputs"]];
    EventFire[t, "Finished", True],
  True, EventFire[t, "Error", "Invalid response from the Woxi notebook worker."]
];

receive[key_, id_, packet_] := Module[{source, bytes, reply, t},
  If[session[key] =!= id, Return[]];
  source = packet["SourceSocket"];
  If[client[id] =!= None && client[id] =!= source, Close[source]; Return[]];
  (* TCP can split a character or a line anywhere. RawJSON imports and
     exports byte strings, so decode only the complete frame. *)
  bytes = buffer[id] <> FromCharacterCode[Normal[packet["DataByteArray"]]];
  If[!StringEndsQ[bytes, "\n"], buffer[id] = bytes; Return[]];
  buffer[id] = "";
  reply = Quiet[ImportString[bytes, "RawJSON"]];
  If[client[id] === None,
    If[AssociationQ[reply] && reply["session"] === id,
      client[id] = source; sendNext[key, id],
      Close[source]
    ];
    Return[]
  ];
  If[!AssociationQ[reply] || queue[id] === {} || reply["id"] =!= First[queue[id]]["Hash"],
    stop[key, "Invalid response from Woxi."]; Return[]
  ];
  t = First[queue[id]];
  queue[id] = Rest[queue[id]];
  sendNext[key, id];
  display[t, reply]
];

checkWorker[key_, id_] := If[session[key] === id,
  If[ProcessStatus[process[id]] === "Running",
    SetTimeout[checkWorker[key, id], 1000],
    stop[key, "Woxi exited. The next cell will start a new session."]
  ]
];

launch[key_, t_, executable_] := Module[{id = CreateUUID[], port},
  session[key] = id;
  queue[id] = {t}; client[id] = None; buffer[id] = "";
  server[id] = SocketOpen[{"127.0.0.1", 0}];
  port = server[id]["DestinationPort"];
  If[!IntegerQ[port] || port <= 0, stop[key, "Cannot open a loopback socket for Woxi."]; Return[]];
  With[{sid = id},
    listener[id] = SocketListen[server[id], Function[packet, receive[key, sid, packet]]];
    If[!MatchQ[listener[id], _SocketListener], stop[key, "Cannot listen for Woxi."]; Return[]];
    process[id] = Quiet[StartProcess[{executable, "notebook-worker", "--connect", ToString[port], "--session", sid}]];
    If[!MatchQ[process[id], _ProcessObject], stop[key, "Cannot start Woxi. Check the configured executable."]; Return[]];
    SetTimeout[checkWorker[key, sid], 1000];
    SetTimeout[
      If[session[key] === sid && client[sid] === None,
        stop[key, "Woxi did not connect. Check that this executable supports notebook-worker."]
      ], 10000
    ]
  ]
];

submit[key_, t_, executable_] := With[{id = session[key]},
  If[StringQ[id],
    queue[id] = Append[queue[id], t];
    If[Length[queue[id]] == 1, sendNext[key, id]],
    launch[key, t, executable]
  ]
];

initialize[k_] := With[{key = k["Hash"]},
  stop[key, "Kernel restarted."];
  EventHandler[EventClone[k], {
    "Exit" -> Function[Null, stop[key, "Kernel closed."]],
    "State" -> Function[state, If[state === "Stopped", stop[key, "Kernel stopped."]]]
  }]
];

RegisterEvaluator[executable_String] := (
  (* Extension-specific evaluators (.md, .js, ...) keep their higher priority. *)
  evaluator = eval`StandardEvaluator["Name" -> "Woxi", "InitKernel" -> initialize, "Priority" -> 998];
  eval`ReadyQ[evaluator, k_] := TrueQ[k["ReadyQ"]];
  eval`EvaluateTransaction[evaluator, k_, t_] := submit[k["Hash"], t, executable];
  eval`TerminateTransactions[evaluator, token_, k_, notebook_] := With[{key = k["Hash"]},
    If[StringQ[session[key]] && queue[session[key]] =!= {}, stop[key, "Woxi aborted. The session was reset."]]
  ];
  True
);

End[]
EndPackage[]
