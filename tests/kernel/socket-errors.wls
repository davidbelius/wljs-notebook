(* Run from the repository root. Keep a real loopback port occupied so no
   second server can be registered there, even on a busy test machine. *)
Internal`WoxiQ = StringStartsQ[$Version, "Woxi"];
Internal`SymjaQ = StringStartsQ[$Version, "Symja"];
PacletDirectoryLoad[FileNameJoin[{Directory[], "Packages"}]];
Needs["CoffeeLiqueur`CUSockets`"];

check[ok_, label_] := If[!TrueQ[ok], Print["FAIL: ", label]; Exit[1]];
server = SocketOpen[{"127.0.0.1", 0}];
port = server["DestinationPort"];
check[IntegerQ[port] && port > 0, "loopback port"];
conflict = Quiet[USocketOpen["127.0.0.1", port]];
If[conflict =!= $Failed,
  check[Quiet[SocketListen[conflict, Identity]] === $Failed, "listen failure"];
  Close[conflict]
];
Close[server];

(* A close can be asynchronous. Give the runtime time to release the
   original socket while checking that the failed registration is gone. *)
deadline = SessionTime[] + 5;
available = $Failed;
While[available === $Failed && SessionTime[] < deadline,
  available = Quiet[USocketOpen["127.0.0.1", port]];
  If[available === $Failed, Pause[0.02]]
];
check[Head[available] === CoffeeLiqueur`CUSockets`USocketObject, "open after failed bind"];
listener = SocketListen[available, Identity];
check[Head[listener] === CoffeeLiqueur`CUSockets`USocketListener, "listen after failed bind"];
DeleteObject[listener];
Close[available];
Print["Socket startup errors passed"];
