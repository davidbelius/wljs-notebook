(* From the repository root, run woxi run tests/kernel/woxi-http.wls.
   Exercise the same socket adapter, packet framing, callable server objects
   and HTTP serialization as Scripts/start.wls, on a disposable port. *)
Internal`WoxiQ = True;
Internal`SymjaQ = False;
Internal`WolframQ = False;
PacletDirectoryLoad[FileNameJoin[{Directory[], "Packages"}]];
Needs["CoffeeLiqueur`CUSockets`"];
Needs["CoffeeLiqueur`UObjects`"];
Needs["CoffeeLiqueur`UInternal`"];
Needs["CoffeeLiqueur`TCPUServer`"];
Needs["CoffeeLiqueur`HTTPUHandler`"];

check[ok_, name_] := If[!TrueQ[ok], Print["FAIL: ", name]; Exit[1]];
packetQ[text_] := HTTPUPacketQ[None, StringToByteArray[text]];
check[packetQ["GET / HTTP/1.1\r\nConnection: close\r\n\r\n"], "close"];
check[packetQ["GET / HTTP/1.1\r\nConnection: keep-alive\r\n\r\n"], "keep alive"];
check[!packetQ["GET / HTTP/1.1\r\nHost: example\r\n"], "incomplete headers"];
check[!packetQ["GET / HTTP/1.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n"], "WebSocket handshake"];
check[!packetQ["GETTING / HTTP/1.1\r\n\r\n"], "method boundary"];
header = StringToByteArray["POST / HTTP/1.1\r\nX-Label: " <> FromCharacterCode[955] <>
    "\r\nCoNtEnT-LeNgTh:\t5\r\n\r\n", "UTF-8"];
check[HTTPUPacketLength[None, Join[header, ByteArray[{0, 1}]]] === Length[header] + 5,
    "content length counts bytes and matches a mixed-case header"];
check[!packetQ["POST / HTTP/1.1\r\nContent-Length: 1.5\r\n\r\n"], "integer byte count required"];
check[!packetQ["POST / HTTP/1.1\r\nContent-Length: -2\r\n\r\n"], "nonnegative length"];
check[packetQ["POST / HTTP/1.1\r\nContent-Length: 0\r\n\r\n"], "empty request body"];
tcp = TCPUServer[];
http = HTTPUHandler[];
tcp["CompleteHandler", "HTTP"] = HTTPUPacketQ -> HTTPUPacketLength;
tcp["MessageHandler", "HTTP"] = HTTPUPacketQ -> http;
http["MessageHandler", "Probe"] = Function[req,
    req["Method"] === "GET" && req["Path"] === "/probe"
] -> Function[req,
    <|"Code" -> 200, "Body" -> req["Headers"]["X-Probe"]|>
];

server = USocketOpen["127.0.0.1", 0];
listener = SocketListen[server, tcp@# &];
check[Head[listener] === USocketListener, "listener"];
client = SocketConnect[server];
request = StringToByteArray["GET /probe HTTP/1.1\r\nHost: localhost\r\nX-Probe: received\r\n\r\n"];
check[BinaryWrite[client, request] === Length[request], "request length"];
reply = {};
deadline = SessionTime[] + 10;
While[SessionTime[] < deadline && !StringEndsQ[FromCharacterCode[reply], "received"],
    Pause[0.01];
    If[TrueQ[SocketReadyQ[client]],
        reply = Join[reply, Normal[SocketReadMessage[client, 1024]]]
    ]
];
Close[client];
DeleteObject[listener];
Close[server];
text = FromCharacterCode[reply];
check[StringStartsQ[text, "HTTP/1.1 200 OK\r\n"], "status"];
check[StringContainsQ[text, "Content-Length: 8\r\n"], "response length"];
check[StringEndsQ[text, "\r\n\r\nreceived"], "response body"];
Print["Woxi HTTP round trip passed"];
