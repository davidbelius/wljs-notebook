(* Run from the project root. *)
Get[FileNameJoin[{Directory[], "Scripts", "Options.wl"}]];
check[ok_, label_] := If[!TrueQ[ok], Print["FAIL: ", label]; Exit[1]];
defaults = <|"http" -> 20560, "host" -> "localhost", "ws" -> 20559|>;
settings = CoffeeLiqueur`Startup`ApplyOptions[defaults,
  {"http", "24560", "folder", "a folder", "host", "127.0.0.1", "backend", "woxi", "http", "27560"}];
check[settings["http"] === 27560 && settings["ws"] === 20559, "numeric options and defaults"];
check[settings["folder"] === "a folder" && settings["backend"] === "woxi", "additional keys"];
check[settings["host"] === "127.0.0.1" && defaults["host"] === "localhost", "text override"];
check[Quiet[CoffeeLiqueur`Startup`ApplyOptions[defaults, {"ws"}]] === $Failed, "missing value"];
check[Quiet[CoffeeLiqueur`Startup`ApplyOptions[defaults, {"http", "1+2"}]] === $Failed, "non-integer port"];
Print["Launcher options passed"];
