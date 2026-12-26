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

(* Close can be asynchronous. Some adapters bind in USocketOpen and
   others in SocketListen, so only a live listener proves recovery. *)
deadline = SessionTime[] + 5;
available = $Failed;
listener = $Failed;
While[listener === $Failed && SessionTime[] < deadline,
  available = Quiet[USocketOpen["127.0.0.1", port]];
  If[available =!= $Failed,
    check[Head[available] === CoffeeLiqueur`CUSockets`USocketObject, "reopen socket"];
    listener = Quiet[SocketListen[available, Identity]];
    If[listener === $Failed, Close[available]]
  ];
  If[listener === $Failed, Pause[0.02]]
];
check[Head[listener] === CoffeeLiqueur`CUSockets`USocketListener, "listen after failed bind"];
DeleteObject[listener];
Close[available];
Print["Socket startup errors passed"];
