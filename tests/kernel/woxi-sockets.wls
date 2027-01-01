(* Run with woxi run tests/kernel/woxi-sockets.wls from the project root. *)
Internal`WoxiQ = True;
Internal`SymjaQ = False;
PacletDirectoryLoad[FileNameJoin[{Directory[], "Packages"}]];
Needs["CoffeeLiqueur`CUSockets`"];
Needs["CoffeeLiqueur`CUSockets`Interface`Woxi`"];

check[ok_, label_] := If[!TrueQ[ok], Print["FAIL: ", label]; Exit[1]];

server = USocketOpen["127.0.0.1", 0];
port = server["DestinationPort"];
check[IntegerQ[port] && port > 0, "ephemeral listening port"];
received = {};
listener = SocketListen[server, Function[packet,
    received = Join[received, Normal[packet["DataByteArray"]]];
    BinaryWrite[packet["SourceSocket"], packet["DataByteArray"]]
]];
check[Head[listener] === USocketListener, "registered listener"];
check[Length[CoffeeLiqueur`CUSockets`Interface`Woxi`socketWaitTargets[]] === 1, "only the active server is a wait target"];
client = USocketConnect["127.0.0.1", port];
fromServer = SocketConnect[server];
check[Head[client] === USocketObject && Head[fromServer] === USocketObject,
    "direct and server-based connections"];
check[Length[CoffeeLiqueur`CUSockets`Interface`Woxi`socketWaitTargets[]] === 1, "connected streams are not wait targets"];
roundTrip[s_, bytes_] := Module[{deadline = SessionTime[] + 3, reply = {}},
    check[BinaryWrite[s, ByteArray[bytes]] === Length[bytes], "byte count"];
    While[Length[reply] < Length[bytes] && SessionTime[] < deadline,
        Pause[0.01];
        If[TrueQ[SocketReadyQ[s]], reply = Join[reply, Normal[SocketReadMessage[s, 1024]]]]
    ];
    check[reply === bytes, "listener dispatch and binary echo"]
];
roundTrip[client, {0, 127, 255}];
roundTrip[fromServer, {23, 10}];
check[received === {0, 127, 255, 23, 10}, "both packets"];
Close[client];
Close[fromServer];
replacement = SocketListen[server, Identity];
check[Head[replacement] === USocketListener && Length[CoffeeLiqueur`CUSockets`Interface`Woxi`socketWaitTargets[]] === 1, "replaced listener"];
Quiet[DeleteObject[listener]];
check[Length[CoffeeLiqueur`CUSockets`Interface`Woxi`socketWaitTargets[]] === 1, "old listener deletion keeps the replacement target"];
DeleteObject[replacement];
check[CoffeeLiqueur`CUSockets`Interface`Woxi`socketWaitTargets[] === {}, "listener deletion drops the target"];
listener = SocketListen[server, Identity];
check[Head[listener] === USocketListener && Length[CoffeeLiqueur`CUSockets`Interface`Woxi`socketWaitTargets[]] === 1, "restarted listener"];
Close[server];
check[CoffeeLiqueur`CUSockets`Interface`Woxi`socketWaitTargets[] === {}, "server close drops the target"];
Print["Woxi socket round trips passed"];
