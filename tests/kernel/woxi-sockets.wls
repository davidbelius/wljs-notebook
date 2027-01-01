(* Run with woxi run tests/kernel/woxi-sockets.wls from the project root. *)
Internal`WoxiQ = True;
Internal`SymjaQ = False;
PacletDirectoryLoad[FileNameJoin[{Directory[], "Packages"}]];
Needs["CoffeeLiqueur`CUSockets`"];
Needs["CoffeeLiqueur`CUSockets`Interface`Woxi`"];

check[ok_, label_] := If[!TrueQ[ok], Print["FAIL: ", label]; Exit[1]];
waitTargets[] := CoffeeLiqueur`CUSockets`Interface`Woxi`socketWaitTargets[];
waitSupportsTimers = TrueQ[CoffeeLiqueur`CUSockets`Interface`Woxi`socketWaitSupportsTimersQ[]];

server = USocketOpen["127.0.0.1", 0];
port = server["DestinationPort"];
check[IntegerQ[port] && port > 0, "ephemeral listening port"];
received = {};
listener = SocketListen[server, Function[packet,
    lastPeer = packet["SourceSocket"];
    received = Join[received, Normal[packet["DataByteArray"]]];
    BinaryWrite[packet["SourceSocket"], packet["DataByteArray"]]
]];
check[Head[listener] === USocketListener, "registered listener"];
serverTargets = waitTargets[];
check[Length[serverTargets] === 1, "only the active server is a wait target"];
check[!TrueQ[CoffeeLiqueur`CUSockets`Interface`Woxi`socketWaitSupportsTimersQ[]], "probe requires isolated sockets"];
client = USocketConnect["127.0.0.1", port];
fromServer = SocketConnect[server];
check[Head[client] === USocketObject && Head[fromServer] === USocketObject,
    "direct and server-based connections"];
check[waitTargets[] === serverTargets, "connected streams are not wait targets"];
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
clientReply = {};
clientClosed = False;
clientListener = SocketListen[client, Function[packet,
    clientReply = Join[clientReply, Normal[packet["DataByteArray"]]]
], "SocketEventsHandler" -> Function[{event, source}, If[event === "Closed", clientClosed = True]]];
check[Head[clientListener] === USocketListener && waitTargets[] === serverTargets,
    "client listener does not become a wait target"];
check[BinaryWrite[client, ByteArray[{7, 8}]] === 2, "client listener writes to server"];
deadline = SessionTime[] + 3;
While[Length[clientReply] < 2 && SessionTime[] < deadline,
    CoffeeLiqueur`CUSockets`Interface`Woxi`socketWaitForEvents[]
];
check[clientReply === {7, 8}, "client listener receives echo during server waits"];
If[waitSupportsTimers,
    deliveredDuringWait = With[{task = SessionSubmit[ScheduledTask[
        BinaryWrite[lastPeer, ByteArray[{9}]], {0.02, 1}
    ]]}, With[{delivered = Head[SocketWaitNext[serverTargets, 0.25]] === SocketWaitNext && clientReply === {7, 8, 9}},
        Quiet[TaskRemove[task]];
        delivered
    ]];
    check[deliveredDuringWait, "an unrelated client callback runs within the server wait"];
];
Close[lastPeer];
deadline = SessionTime[] + 3;
While[!TrueQ[clientClosed] && SessionTime[] < deadline,
    CoffeeLiqueur`CUSockets`Interface`Woxi`socketWaitForEvents[]
];
check[clientClosed && waitTargets[] === serverTargets, "client EOF dispatches without changing wait targets"];
DeleteObject[clientListener];
Close[client];
Close[fromServer];
replacement = SocketListen[server, Identity];
check[Head[replacement] === USocketListener && waitTargets[] === serverTargets, "replaced listener"];
Quiet[DeleteObject[listener]];
check[waitTargets[] === serverTargets, "old listener deletion keeps the replacement target"];
DeleteObject[replacement];
check[waitTargets[] === {}, "listener deletion drops the target"];
listener = SocketListen[server, Identity];
check[Head[listener] === USocketListener && waitTargets[] === serverTargets, "restarted listener"];
Close[server];
check[waitTargets[] === {}, "server close drops the target"];
Print["Woxi socket round trips passed"];
