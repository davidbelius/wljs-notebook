BeginPackage["CoffeeLiqueur`Extensions`MarkdownCells`", {
    "CodeParser`", 
    "CoffeeLiqueur`Notebook`Transactions`",
    "CoffeeLiqueur`Misc`Events`"
}]


Begin["`Internal`"]

Needs["CoffeeLiqueur`Notebook`Cells`" -> "cell`"];
Needs["CoffeeLiqueur`Notebook`" -> "nb`"];

Needs["CoffeeLiqueur`Notebook`Kernel`" -> "GenericKernel`"];
Needs["CoffeeLiqueur`Notebook`Evaluator`" -> "StandardEvaluator`"];


MarkdownQ[t_Transaction] := ( StringMatchQ[t["Data"], ".md"~~___] )
    
rootFolder = $InputFileName // DirectoryName;

evaluator  = StandardEvaluator`StandardEvaluator["Name" -> "Markdown Evaluator", "InitKernel" -> init, "Pattern"-> (_?MarkdownQ), "Priority"->(1), "RequiresKernelLink" -> False];

    StandardEvaluator`ReadyQ[evaluator, k_] := (
        If[! TrueQ[k["ReadyQ"] ] || ! TrueQ[k["ContainerReadyQ"] ],
            EventFire[t, "Error", "Kernel is not ready"];
            Print[evaluator, "Kernel is not ready"];
            False
        ,
            True
        ]
    );

displayMarkup[t_, display_, data_] := (
    EventFire[t, "Result", <|"Data" -> data, "Meta" -> Sequence["Display" -> display, "Hash" -> CreateUUID[]]|>];
    EventFire[t, "Finished", True];
);

StandardEvaluator`EvaluateTransaction[evaluator, k_, t_] := Module[{body},
    body = StringDrop[t["Data"], Min[4, StringLength[t["Data"]]]];
    (* The browser can render ordinary Markdown directly. Embedded WLX
       evaluation requires the linked kernel's MarkdownEvaluator. *)
    If[k["UsesKernelLink"] === False, Return[displayMarkup[t, "markdown", body]]];
    t["Evaluator"] = Internal`Kernel`MarkdownEvaluator;
    t["Data"] = "<dummy>" <> body <> "</dummy>";

    Print[evaluator, "Kernel`SubmitTransaction!"];
    GenericKernel`SubmitTransaction[k, t];  
];

init[k_] := Module[{},
    Print["nothing to do..."];
]


LaTeXQ[t_Transaction] := (StringMatchQ[t["Data"], ".latex"~~___] )
 
evaluator2  = StandardEvaluator`StandardEvaluator["Name" -> "LateX Evaluator", "InitKernel" -> init, "Pattern"-> (_?LaTeXQ), "Priority"->(1), "RequiresKernelLink" -> False];
StandardEvaluator`EvaluateTransaction[evaluator2, _, t_] :=
    displayMarkup[t, "latex", StringDrop[t["Data"], Min[7, StringLength[t["Data"]]]]];

StandardEvaluator`ReadyQ[evaluator2, _] := True 


End[]
EndPackage[]
