Function[{data, separator, occurrences},
    Module[{size = Length[data], width = Length[separator], needle, block, limit,
            found = 0, matches, positions = {}},
        If[width == 0 || width > size || occurrences === {}, Return[{}]];
        limit = If[occurrences === All, size - width + 1, Max[occurrences]];
        If[limit < 1, Return[{}]];
        needle = Normal[separator];

        (* Search blocks of candidate starts. Keep the trailing width - 1
           bytes so a separator can cross a boundary. A short HTTP header
           should never require unpacking the entire binary payload. *)
        block = Max[16384, width];
        Do[
            matches = SequencePosition[
                Normal[data[[start ;; Min[size, start + block + width - 2]]]],
                needle, limit - found];
            If[matches =!= {},
                AppendTo[positions, matches + (start - 1)];
                found += Length[matches];
                If[found >= limit, Break[]]
            ],
            {start, 1, size - width + 1, block}
        ];

        positions = Flatten[positions, 1];
        If[occurrences === All, positions,
            positions[[Select[occurrences, 1 <= # <= found &]]]]
    ]
]
