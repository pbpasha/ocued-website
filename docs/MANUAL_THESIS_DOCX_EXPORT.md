# Manual Thesis Production — DOCX export

The editable DOCX exporter creates a dependency-free OOXML package in the browser. It preserves the assembled FOT content and embeds project images that pass the existing rights/consent gate and can be fetched during export. The chapter editor sanitizes imported rich-text HTML recursively, drops executable/embedded markup, and preserves supported formatting on paste from Word or a browser. Plain-text paste remains supported.

## Page numbering

The document section references a default footer part containing a centered Word PAGE field. Microsoft Word and compatible editors calculate the displayed page number when the document is opened or fields are updated; the field is not a fixed numeral. The footer is included in the package content types and document relationships. The exporter also inserts explicit page breaks before the table of contents, List of Figures, List of Tables and each chapter, matching the assembled review structure.

## Validation

Run the focused source-contract regression with:

```sh
node --test tests/manual-thesis-docx-footer.test.mjs
```

This checks OOXML package wiring and the dynamic page field. It does not replace opening representative exported DOCX files in Microsoft Word/LibreOffice to inspect pagination, images, tables and institution-specific formatting. The supplied thesis is a visual reference only; current university regulations take precedence.
