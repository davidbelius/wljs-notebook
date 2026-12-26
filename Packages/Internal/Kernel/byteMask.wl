Module[{libLoad, libraryFunction},
    libLoad[v_] := LibraryFunctionLoad[File[FileNameJoin[{
        $InputFileName // DirectoryName // ParentDirectory,
        "LibraryResources", ToString[v], $SystemID,
        "internal." <> Internal`DynamicLibraryExtension[]
    }]], "byteMask", {{LibraryDataType[ByteArray], "Shared"}, Integer, "ByteArray", Integer}, "ByteArray"];

    (* A kernel without LibraryLink can leave the load call unevaluated.
       Only call a handle that was actually loaded. *)
    libraryFunction = libLoad[7];
    If[!MatchQ[libraryFunction, _LibraryFunction], libraryFunction = libLoad[6]];
    If[MatchQ[libraryFunction, _LibraryFunction],
        libraryFunction,
        Function[{data, length, key, keyLength},
            BitXor[Normal[data], PadRight[{}, length, Normal[key]]]
        ]
    ]
] // Quiet
