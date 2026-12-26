(* The terminal can display the original text on hosts without CodeFormatter. *)
Quiet[Check[Needs["CodeFormatter`"], $Failed]];
If[MemberQ[$Packages, "CodeFormatter`"],
    Function[source, With[{formatted = Quiet[Check[
        CodeFormatter`CodeFormat[source, CodeFormatter`Airiness -> 0.5,
            "LineWidth" -> 50, CodeFormatter`BreakLinesMethod -> "LineBreakerV2"],
        $Failed
    ]]},
        If[StringQ[formatted], formatted, source]
    ]],
    Identity
]
