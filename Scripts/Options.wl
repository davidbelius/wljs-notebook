BeginPackage["CoffeeLiqueur`Startup`"]

ApplyOptions::usage = "ApplyOptions[defaults, arguments] merges key-value command-line arguments into the startup environment.";
ApplyOptions::pairs = "Expected key-value pairs on the command line.";
ApplyOptions::numeric = "Expected an integer for startup option `1`.";

Begin["`Private`"]

optionRule[defaults_, {key_String, value_String}] := If[IntegerQ[defaults[key]],
  If[StringMatchQ[value, DigitCharacter..],
    key -> FromDigits[value],
    Message[ApplyOptions::numeric, key]; $Failed
  ],
  key -> value
];

ApplyOptions[defaults_Association, arguments_List] := Module[{rules},
  If[OddQ[Length[arguments]], Message[ApplyOptions::pairs]; Return[$Failed]];
  rules = optionRule[defaults, #] & /@ Partition[arguments, 2];
  If[MemberQ[rules, $Failed], Return[$Failed]];
  Join[defaults, Association[rules]]
];

End[]
EndPackage[]
