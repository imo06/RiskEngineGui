# Scenario inputs page

Static web page. No build step, no server, no internet access needed
(Chart.js is included in `vendor/`).

## Hosting
Copy the whole folder to any static host (Azure Storage static website, Static Web
Apps, an IIS or nginx folder, a file share). Keep the folder structure and open
`index.html`. It also works by double-clicking the file.

## Adding an economic input
Edit `variables.js` only. Copy an existing block, change the fields, reload.
Four kinds are supported: series, curve, set (discrete labels), curveset (a curve per label).
Field descriptions are at the top of that file. If something is wrong, the page shows a
plain-English list of what to fix.

## Using Excel
- Copy cells in Excel, click a cell on the page, Ctrl+V. A header row and label column are skipped.
- "Copy grid" puts a block on the clipboard that pastes straight into Excel.
- "Load CSV file" loads a whole grid. In Excel use Save As CSV first.

## Saving
- Your work is autosaved in this browser as a draft and restored on reload.
- "Scenarios" saves named copies in this browser (not shared between people or browsers).
- For a copy you can share or keep, use Download JSON. "Import JSON" loads it back.

## Files
- `variables.js`  the list of inputs and the number of time steps (edit this)
- `app.js`        page logic (leave alone)
- `index.html`    layout and styling (leave alone)
- `vendor/`       Chart.js 4.4.1 (MIT licence)

## Output
`{ meta, variables: { <id>: { history, future: { mode, data } } } }`.
Curves add `tenors`, sets add `labels`, curve sets add both.
Shapes: curve rows are [step][tenor]; set rows are [step][label]; curve set is [step][label][tenor].
Download and Copy stay disabled until every variable is valid.
