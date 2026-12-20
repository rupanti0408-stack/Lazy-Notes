# Lazy Notes PDF export

Open demo.html and click Download sample notes for a local test. The demo uses fictional content and does not connect to Supabase.

## Install

Copy this folder to your frontend as lazy-pdf. Replace your old PDF generator and jsPDF script tags with the four tags below, before your app code. Keep your existing rename modal styles. Adjust paths if your HTML page lives in a subfolder.

```html
<script src="lazy-pdf/jspdf.umd.min.js"></script>
<script src="lazy-pdf/math-config.js"></script>
<script src="lazy-pdf/tex-svg.js"></script>
<script src="lazy-pdf/lazy-notes-pdf.js"></script>
```

Keep calling window.LazyNotesPDF.downloadStudyNotesPDF(bundle). See demo.html for the data shape. Only detailed topics and key takeaways are exported, as in the original. Empty exports throw an error you can show in your existing toast. Call window.LazyNotesPDF.cancelExport() on logout and account switching to dismiss the dialog and cancel pending work before the download starts.

Do not load MathJax twice. If already using MathJax on the page, check compatibility before changing the global configuration. This package uses MathJax 3.2.2 SVG output with local paths and jsPDF 4.2.1. Their licenses are included. No CDN is required. If you use a Content Security Policy that blocks data images, equation rendering can fall back to plain text.

Use LaTeX with explicit braces for compound exponents and fractions. In JSON, escape backslashes. Wrap inline equations in $...$ or use the formulas array. Put each equation on a single line. Unsupported or oversized expressions may appear as source text. Use ordinary strings for bullets, formulas and examples.

Regular ASCII text stays selectable. Equations and words with non-ASCII characters are embedded as images, so those parts cannot be searched or copied as text. Browser fonts must support the scripts used. For consistent multilingual output, load suitable fonts in your own page. Very large documents can take additional memory. Downloads are ordinary unencrypted PDF files. Delete the demo from production if you do not need it.

## Chemistry example

Open chemistry.html to reproduce the revised study notes. This example reconstructs and edits the source material manually. The renderer formats a small set of common chemical formulas in plain prose and repairs an isolated imes operator in equation blocks. For other compounds, supply explicit math with subscripts. It does not verify scientific content.
