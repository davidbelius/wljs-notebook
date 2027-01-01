BeginPackage["CoffeeLiqueur`CUSockets`Interface`Woxi`"]

createAsynchronousTask;
socketOpen;
socketClose;
socketBinaryWrite;
socketWriteString;

socketConnect;
socketConnectInternal;

socketReadyQ;
socketReadMessage;
socketPort;
socketListenerTaskRemove;
socketWaitTargetAdd;
socketWaitTargetRemove;
socketWaitTargets;
socketWaitSupportsTimersQ;
socketWaitForEvents;


Begin["`Private`"]


Echo["[Packages/Woxi] Using native sockets in the Woxi runtime."];

$nextSocketId = 0;
waitTargets = <||>;

forgetWaitSocket[socket_] := (waitTargets = Select[waitTargets, # =!= socket &]; Null);

(* Only TCP servers can use the blocking wait. Track listener ownership so
   deleting a replaced listener leaves its successor registered. *)
socketWaitTargetAdd[listener_SocketListener, socket_SocketObject] := If[
    socket["DirectionType"] === "Server" && socket["Protocol"] === "TCP",
    forgetWaitSocket[socket];
    waitTargets[listener[[1]]] = socket;
    Null
];

socketWaitTargetRemove[listenerId_Integer] := (waitTargets = KeyDrop[waitTargets, {listenerId}]; Null);
socketWaitTargetRemove[listener_SocketListener] := socketWaitTargetRemove[listener[[1]]];
socketWaitTargets[] := Values[waitTargets];

socketWaitForEvents[] := With[{targets = socketWaitTargets[]},
    If[targets === {}, Pause[0.01], SocketWaitNext[targets, 0.1]];
];

(* Older Woxi builds implement the same wait syntax without servicing timers
   during a wait. Verify the behavior on a private listener once at startup. *)
socketWaitSupportsTimersQ[] := Module[{server, listener, task, firedAt, timeout = 0.25, supported = False},
    (* A legacy wait can service timers indirectly inside another socket's callback. *)
    If[Sockets[] =!= {}, Return[False]];
    server = Quiet[SocketOpen[{"127.0.0.1", 0}]];
    If[Head[server] =!= SocketObject, Return[False]];
    listener = Quiet[SocketListen[server, Identity]];
    If[Head[listener] === SocketListener,
        task = SessionSubmit[ScheduledTask[firedAt = SessionTime[], {0.04, 1}]];
        (* The listener stays idle. Require a timer during the measured wait,
           with time to spare before expiry. Head consumes the timeout expression. *)
        supported = With[{started = SessionTime[]},
            With[{elapsed = First[AbsoluteTiming[Head[SocketWaitNext[server, timeout]]]]},
                With[{finished = SessionTime[], fired = firedAt},
                    NumberQ[fired] && elapsed >= timeout &&
                    Max[started, finished - elapsed] < fired < started + timeout - 0.05
                ]
            ]
        ];
        If[Head[task] === TaskObject, Quiet[TaskRemove[task]]];
        Quiet[DeleteObject[listener]];
    ];
    Quiet[Close[server]];
    supported
];

registerNativeSocket[socket_] := Module[{uuid, id},
    If[Head[socket] =!= SocketObject, Return[$Failed]];
    uuid = socket["UUID"];
    id = socketIds[uuid];

    If[IntegerQ[id], Return[id]];

    id = $nextSocketId = $nextSocketId + 1;
    socketIds[uuid] = id;
    nativeSockets[id] = socket;
    socketsInfo[id] = socket["DestinationPort"];
    id
];

socketOpen[host_String, port_String] :=
    registerNativeSocket[SocketOpen[{host, ToExpression[port]}]];

socketConnect[host_String, port_String] :=
    registerNativeSocket[SocketConnect[{host, ToExpression[port]}]];

socketConnectInternal[socketId_Integer] := With[{
    socket = nativeSockets[socketId]
},
    registerNativeSocket[SocketConnect[{
        socket["DestinationHostname"],
        socket["DestinationPort"]
    }]]
];

socketClose[socketId_Integer] := With[{result = Close[nativeSockets[socketId]]},
    If[result === $Failed, -1, forgetWaitSocket[nativeSockets[socketId]]; 0]
];

socketBinaryWrite[socketId_Integer, data_ByteArray, length_Integer, bufferSize_Integer] :=
With[{result = BinaryWrite[nativeSockets[socketId], data]},
    If[result === $Failed, -1, length]
];

socketWriteString[socketId_Integer, data_String, length_Integer, bufferSize_Integer] :=
With[{result = WriteString[nativeSockets[socketId], data]},
    If[result === $Failed, -1, length]
];

socketReadyQ[socketId_Integer] := SocketReadyQ[nativeSockets[socketId]];

socketReadMessage[socketId_Integer, size_Integer] :=
    SocketReadMessage[nativeSockets[socketId], size];

socketPort[socketId_Integer] := If[IntegerQ[socketsInfo[socketId]],
    socketsInfo[socketId],
    -1
];

forwardAccepted[event_] := (registerNativeSocket[event["SourceSocket"]]; Null);

forwardReceived[serverId_Integer, handler_][event_] := Module[{clientId},
    clientId = registerNativeSocket[event["SourceSocket"]];
    handler[serverId, "Received", {
        serverId,
        clientId,
        Normal[event["DataByteArray"]]
    }]
];

forwardSocketEvent[name_String, serverId_Integer, handler_][event_] := Module[{clientId},
    clientId = registerNativeSocket[event["SourceSocket"]];
    handler[serverId, name, {serverId, clientId, {}}]
];

Options[createAsynchronousTask] = {"BufferSize" -> 2^11};

createAsynchronousTask[socketId_Integer, handler_, OptionsPattern[]] := Module[{listener},
    listener = SocketListen[
        nativeSockets[socketId],
        HandlerFunctions -> <|
            "Accepted" -> forwardAccepted,
            "DataReceived" -> forwardReceived[socketId, handler],
            "Closed" -> forwardSocketEvent["Closed", socketId, handler],
            "Error" -> forwardSocketEvent["Error", socketId, handler]
        |>
    ];
    If[Head[listener] =!= SocketListener, Return[$Failed]];
    listenerObjects[listener[[1]]] = listener;
    socketWaitTargetAdd[listener, nativeSockets[socketId]];
    {listener, listener[[1]]}
];

socketListenerTaskRemove[listenerId_Integer] := (
    socketWaitTargetRemove[listenerId];
    DeleteObject[listenerObjects[listenerId]]
);


End[]
EndPackage[]
