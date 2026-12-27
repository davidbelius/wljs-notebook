(* One private mailbox per worker. Rename publishes only complete replies. *)
Begin["WLJSEvaluatorWorker`"];
directory = Last[$ScriptCommandLine];
request = FileNameJoin[{directory, "request.json"}];
response = FileNameJoin[{directory, "response.json"}];
temporary = FileNameJoin[{directory, "response.tmp"}];

publish[reply_] := (
  Export[temporary, reply, "RawJSON"];
  RenameFile[temporary, response]
);

evaluate[data_] := Module[{value, outputs = {}, initial = Directory[], path, stream, text,
    oldOutput = $Output, oldMessages = $Messages, logFile = FileNameJoin[{directory, "cell.log"}]},
  path = Lookup[data, "workingDirectory", Null];
  If[!StringQ[path], path = Lookup[data, "directory", Null]];
  If[StringQ[path] && DirectoryQ[path], SetDirectory[path]];
  stream = OpenWrite[logFile, CharacterEncoding -> "UTF-8"];
  $Output = {stream};
  $Messages = {stream};
  value = CheckAbort[
    Block[{$Context = "Global`"}, ToExpression[data["code"], InputForm]],
    $Aborted
  ];
  $Output = oldOutput;
  $Messages = oldMessages;
  Close[stream];
  If[Directory[] =!= initial, SetDirectory[initial]];
  text = Import[logFile, "Text"];
  If[StringQ[text] && StringLength[text] > 0,
    AppendTo[outputs, <|"kind" -> "print", "data" -> StringTrim[text]|>]
  ];
  If[value =!= Null,
    AppendTo[outputs, <|"kind" -> "text", "data" -> ToString[value, InputForm]|>]
  ];
  <|"id" -> data["id"], "outputs" -> outputs|>
];

publish[<|"version" -> $Version|>];
While[DirectoryQ[directory],
  If[FileExistsQ[request],
    input = Import[request, "RawJSON"];
    DeleteFile[request];
    If[AssociationQ[input] && StringQ[input["code"]],
      publish[evaluate[input]]
    ],
    Pause[0.05]
  ]
];
End[];
