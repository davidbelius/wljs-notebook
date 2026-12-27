BeginPackage["CoffeeLiqueur`Notebook`SettingsUtils`"];

(* 
    Settings serializer/deserializer helper
*)

initialize;
storeConfiguration;
events;

Begin["`Internal`"];

events = CreateUUID[];

loadConfiguration  := If[FileExistsQ[CoffeeLiqueur`Notebook`AppExtensions`AppConfig ], Get[CoffeeLiqueur`Notebook`AppExtensions`AppConfig ], Missing[] ];

storeConfiguration[c_Association] := With[{path = CoffeeLiqueur`Notebook`AppExtensions`AppConfig},
    Echo["[Frontend/Settings] Storing to a file."];
    If[TrueQ[Internal`SymjaQ],
        (* Symja's Put omits quotes around association keys. *)
        With[{stream = OpenWrite[path]},
            If[Head[stream] === OutputStream,
                WriteString[stream, ToString[c, InputForm], "\n"];
                Close[stream],
                $Failed
            ]
        ],
        Put[c, path]
    ]
];

initialize[conf_, OptionsPattern[] ] := With[{default = OptionValue["Defaults"], loaded = loadConfiguration}, 
    conf = Join[
        default,
        If[AssociationQ[System`$Env] && StringQ[Lookup[System`$Env, "launcherOrigin", False]], <|"AlternativeMathShortcuts" -> True|>, <||>],
        If[MissingQ[loaded], <||>, loaded]
    ];
    If[conf =!= loaded,
        storeConfiguration[conf]
    ]
];

SetAttributes[initialize, HoldFirst];
Options[initialize] = {"Defaults" -> <|"Autostart" -> True|>}

End[]
EndPackage[]