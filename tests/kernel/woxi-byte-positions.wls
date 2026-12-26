(* Run from the repository root. Exercise searches used in HTTP and WebSocket framing. *)
PacletDirectoryLoad[FileNameJoin[{Directory[], "Packages"}]];
Needs["CoffeeLiqueur`UInternal`"];
check[ok_, label_] := If[!TrueQ[ok], Print["FAIL: ", label]; Exit[1]];

data = ByteArray[{0, 255, 0, 255, 0, 255, 0}];
separator = ByteArray[{0, 255, 0}];
check[BytesUPosition[data, separator] === {{1, 3}}, "first match"];
check[BytesUPosition[data, separator, 2 ;;] === {{3, 5}, {5, 7}}, "overlapping matches"];
check[BytesUPosition[data, separator, {1, 3, 5}] === {{1, 3}, {5, 7}}, "selected occurrences"];
check[BytesUPosition[data, separator, 4] === {}, "missing occurrence"];
check[BytesUPosition[data, separator, {}] === {}, "empty selection"];
check[BytesUPosition[separator, data] === {}, "short input"];
check[BytesUSplit[data, separator -> 2] === {ByteArray[{0, 255}], ByteArray[{255, 0}]}, "binary split"];

large = ByteArray[Join[ConstantArray[2, 16383], {0, 255, 0, 255, 0}]];
check[BytesUPosition[large, separator, {1, 2}] === {{16384, 16386}, {16386, 16388}},
    "cross a search block boundary without skipping or duplicating matches"];
Print["Byte position tests passed"];
