(* Render the same template twice. Compilation must never run its attributes. *)
PacletDirectoryLoad[Directory[]];
PacletDirectoryLoad[FileNameJoin[{Directory[], "Packages"}]];
Needs["CoffeeLiqueur`WLX`"];
Needs["CoffeeLiqueur`WLX`Importer`"];
Global`$WLXInputPath = Directory[];

check[ok_, label_] := If[!TrueQ[ok], Print["FAIL: ", label]; Exit[1]];
counter = 0;
bump[] := (counter++; counter);
Scan[Function[source,
    counter = 0;
    template = CoffeeLiqueur`WLX`ProcessString[source];
    check[counter === 0, "attribute stayed held during compilation"];
    first = ReleaseHold[template];
    second = ReleaseHold[template];
    check[counter === 2 && StringContainsQ[first, "id=\"key-1\""] &&
        StringContainsQ[second, "id=\"key-2\""], "attribute evaluated once per render"]
], {"<div id=\"key-{bump[]}\"/>", "<div id=\"key-{bump[]}\"></div>",
    "<div id=\"key-{bump[]}\">text</div>"}];

template = CoffeeLiqueur`WLX`ProcessString[
    "{Settings, SettingsScript, Initialization} = {a, b, 478};\nInitialization",
    "Localize" -> True];
check[ReleaseHold[template] === 478 && !ValueQ[Initialization], "localize a list assignment"];

TestComponent[children__, OptionsPattern[]] := {{children}, OptionValue["Title"]};
Options[TestComponent] = {"Title" -> "default"};
template = CoffeeLiqueur`WLX`ProcessString[
    "<TestComponent Title={title}><Foo/><Bar/></TestComponent>"];
check[Block[{title = "hello", Foo = "a", Bar = "b"},
    ReleaseHold[template]] === {{"a", "b"}, "hello"}, "children and component options"];

formatter = Get[FileNameJoin[{Directory[], "modules", "wljs-xterm", "src", "FormatOutput.wl"}]];
check[If[MemberQ[$Packages, "CodeFormatter`"],
    StringTrim[formatter["a=1+2"]] === "a = 1 + 2",
    formatter["a=1+2"] === "a=1+2"], "optional terminal formatter"];
Print["Woxi WLX rendering passed"];
