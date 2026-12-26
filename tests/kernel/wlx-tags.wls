(* Run from the repository root. *)
PacletDirectoryLoad[FileNameJoin[{Directory[], "Packages"}]];
Needs["CoffeeLiqueur`WLX`"];

check[ok_, label_] := If[!TrueQ[ok], Print["FAIL: ", label]; Exit[1]];

Begin["CoffeeLiqueur`WLX`Private`"];
tag[name_, kind_, pos_] := <|"head" -> name, "type" -> kind, "pos" -> {pos, pos}|>;
a = tag["div", 1, 1];
b = tag["div", 1, 2];
c = tag["div", -1, 3];
d = tag["br", 0, 4];
e = tag["div", -1, 5];

Global`check[ast[{}, ""] === Null, "no tags"];
Global`check[ast[{a, b, c, d, e, d}, ""] === TokenGroup[{
  Token["Nested", a, e, TokenGroup[{Token["Normal", b, c], Token["Singular", d]}]],
  Token["Singular", d]}], "same-name nesting and adjacent tags"];
Global`check[ast[{a, d, e}, ""] === Token["Nested", a, e, Token["Singular", d]],
  "single child has no wrapper"];
Global`check[Quiet[ast[{a, b, c}, ""]] === $Failed, "missing close"];
Global`check[Quiet[ast[{a, tag["p", -1, 2]}, ""]] === $Failed, "mismatched close"];
Global`check[Quiet[ast[{e}, ""]] === $Failed, "unexpected close"];
Global`check[ast[{a, $Failed, e}, ""] === $Failed, "tokenizer error"];
(* Top-level siblings must not consume the recursion budget. *)
wide = Table[d, {96}];
Global`check[Block[{$RecursionLimit = 80}, ast[wide, ""]] ===
  TokenGroup[Table[Token["Singular", d], {96}]], "wide tag list"];
End[];

Print["WLX tag tests passed"];
