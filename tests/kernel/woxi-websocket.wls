(* Exercise the browser-to-WLJS transport on a loopback port, without a browser.
   Run with woxi run tests/kernel/woxi-websocket.wls from the repository root. *)
Internal`WoxiQ = True;
Internal`SymjaQ = False;
Internal`WolframQ = False;
PacletDirectoryLoad[FileNameJoin[{Directory[], "Packages"}]];
Needs["CoffeeLiqueur`CUSockets`"];
Needs["CoffeeLiqueur`UInternal`"];
Needs["CoffeeLiqueur`WebUSocketHandler`"];
Needs["CoffeeLiqueur`WLJS`Transport`"];

check[ok_, label_] := If[!TrueQ[ok], Print["FAIL: ", label]; Exit[1]];
check[Normal[ByteUMask[ByteArray[{1,2,3,4}], ByteArray[{1,2,3,4,5,6,7}]]] ===
    {0,0,0,0,4,4,4}, "mask wraps across a partial word"];
ws = WebSocketUHandler[];
ws["MessageHandler", "Evaluate"] = Function[True] -> WLJSTransportHandler;
server = USocketOpen["127.0.0.1", 0];
listener = SocketListen[server, Function[packet,
    WebSocketUStreamHandler[ws, packet["SourceSocket"], packet["DataByteArray"]]
]];
client = SocketConnect[server];
readPacket[done_] := Module[{reply = {}, deadline = SessionTime[] + 15},
    While[SessionTime[] < deadline && !TrueQ[done[reply]],
        Pause[.01];
        If[TrueQ[SocketReadyQ[client]],
            reply = Join[reply, Normal[SocketReadMessage[client, 1024]]]
        ]
    ];
    reply
];

(* The upgrade example from RFC 6455. *)
request = StringToByteArray["GET / HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n"];
check[WebSocketUPacketQ[client, request], "canonical upgrade fields"];
request = StringToByteArray["GET / HTTP/1.1\r\nhost: localhost\r\nupgrade:\tWebSocket\r\nconnection: upgrade\r\nsec-websocket-key: dGhlIHNhbXBsZSBub25jZQ== \t\r\nsec-websocket-version: 13\r\n\r\n"];
check[WebSocketUPacketQ[client, request], "case-insensitive fields and upgrade token"];
BinaryWrite[client, request];
response = FromCharacterCode[readPacket[StringEndsQ[FromCharacterCode[#], "\r\n\r\n"] &]];
check[StringStartsQ[response, "HTTP/1.1 101 "] &&
    StringContainsQ[response, "s3pPLMBiTxaQ9kYGzzhZRbK+xOo="], "WebSocket upgrade"];

(* A masked binary frame for WXF {4, "u", "17*23"}. The bytes are fixed so
   this tests the decoder independently of the server's encoder. *)
frame = ByteArray[{130, 150, 55, 250, 33, 61, 15, 192, 71, 62, 68, 254, 109, 84, 68, 142, 98, 57, 100, 251, 84, 110, 50, 203, 22, 23, 5, 201}];
BinaryWrite[client, frame];
reply = readPacket[Length[#] >= 2 && Length[#] == 2 + #[[2]] &];
Close[client];
DeleteObject[listener];
Close[server];
check[Length[reply] > 2 && First[reply] === 129 && reply[[2]] == Length[reply]-2, "text frame"];
data = ImportString[FromCharacterCode[Drop[reply, 2]], "RawJSON"];
check[data === {"WLJSIOPromiseResolve", "'u'", 391}, "WLJS promise reply"];
Print["Woxi WebSocket round trip passed"];
