# From workshop registrations to a live report in AFFiNE

Build a two-series chart, use a checkbox to close a month and show the result in a note. The examples use fictional data. The instructions use English commands and the screenshots show the French interface.

[Starting CSV](workshops.csv) · [Expected results](workshops-results.csv) · [Guide en français](Guide-FR.md)

**For a quick test**, open **First Folder → Explore charts** in a new local demo workspace. Switch to **Spreadsheet**, set B3 to 24 and press Enter. In Page, February should now show **24**. The workshops below use a separate document.

## 1. Start a sheet and import the example

Choose **All docs → New doc ▾ → New spreadsheet**, or switch an existing document to **Spreadsheet** in the header. **Set as default** makes the sheet the opening view for that document.

| Create a spreadsheet | Jump to an address |
| --- | --- |
| ![New document menu with the spreadsheet entry highlighted](screenshots/sheet-new.png) | ![The grid returns to O121 after switching to Page and back](screenshots/sheet-address.png) |

Type an address in the box beside the formula bar and press Enter. Arrow keys move between cells, Tab advances across a row and F2 edits the current cell. Switching back from Page restores the selection and scroll position during the session.

Download [workshops.csv](workshops.csv). In **Spreadsheet**, open the document’s **… → Import CSV** menu and select the file. Alternatively, copy the rows below, choose **Paste data**, review the preview and click **Import at A1**.

```csv
Month,Online,In person,Total,Closed
Jan,42,29,,1
Feb,48,32,,1
Mar,61,38,,1
Apr,55,44,,1
May,72,41,,0
Jun,81,57,,0
```

| Paste text | Import a file |
| --- | --- |
| ![Paste dialog with registration data and an Import at A1 action](screenshots/sheet-paste.png) | ![The document menu highlights the CSV import action](screenshots/sheet-import.png) |

**Check the destination first.** Imported rows replace cells in the covered area starting at A1. Cells outside it are preserved. Files must be UTF-8 and at most 10 MiB. Commas, semicolons and tabs are accepted.

## 2. Add formulas and checkboxes

1. Select D2, type `=SUM(B2:C2)` in **Value or formula** and press Enter. Repeat for D3 through D7, changing the row number. February should total **80**.
2. Enter `Total` in A9 and `=SUM(D2:D7)` in D9. The six-month total is **600** before the February edit. For the other totals, use `=SUM(B2:B7)` in B9 and `=SUM(C2:C7)` in C9.
3. For each cell from E2 through E7, select the cell and choose **Checkbox**. The four ones become checked boxes. May and June remain unchecked.
4. Click a cell to show the floating toolbar. Try a bold total, a fill color or right alignment. Press Escape to close the toolbar.

The formula editor supports 15 functions with English and French names. Type `=SO`, use the arrow keys to select `SOMME.SI` and press Tab to complete it. The English equivalent is `SUMIF`.

![Editing H5 in place with SUM and SUMIF suggestions in French](screenshots/sheet-suggestions.png)

## 3. Link two series to a page

Choose **Insert chart** in the sheet. Open **Settings → Data** and use these ranges. If you started from a chart in a note, choose **Linked to spreadsheet** first.

| Setting | Enter | Result |
| --- | --- | --- |
| Chart title | Registrations by format | Appears above the chart |
| Labels or shared X range | `A2:A7` | January through June |
| First series | Online · `B2:B7` | February starts at 48 |
| **Add series** | In person · `C2:C7` | February stays at 32 |

![Source editor showing the shared month range and two named series](screenshots/linked-ranges.png)

Choose **Style → Column** and enable value labels to match the screenshots. Save the settings and click **Insert into page** below the chart.

| Chart in Spreadsheet | Chart in Page |
| --- | --- |
| ![February starts at 48 online registrations](screenshots/spreadsheet-before.png) | ![The same two series embedded in a note](screenshots/page-before.png) |

**Try a live edit.** Return to Spreadsheet and replace B3 with `=SUM(48;28)`. In French, `=SOMME(48;28)` gives the same result. Press Enter. B3 now shows **76**, D3 shows **108** and D9 shows **628**.

![Cell B3 contains a sum that evaluates to 76. The February total is 108.](screenshots/spreadsheet.png)

Return to Page and reload the document. February’s Online bar should read **76**. In person should still read **32**. You can also change a value in the chart’s **Data** tab. In a linked chart, that edit writes to the source cell.

| Before editing B3 | After editing B3 and reloading |
| --- | --- |
| ![February has 48 online registrations and 32 in person](screenshots/february-before.png) | ![February now has 76 online registrations and 32 in person](screenshots/february-after.png) |

![The report displays the updated two-series chart inside a page](screenshots/page.png)

To remove the chart from the note, click the plot once to select its block and press Backspace or Delete. The sheet keeps its cells. Undo restores the block.

## 4. Choose a different source or style

| What you have | What to do |
| --- | --- |
| A few values that belong only to the chart | On a blank line, type `/chart` and choose the standalone chart. In **Settings → Data**, choose **Chart’s own data**. Enter labels and values, add rows and save. |
| Rows or columns in the same spreadsheet | Choose **Linked to spreadsheet**. For horizontal data, try `B1:D1` for X and `B2:D2` and `B3:D3` for Y. Each X/Y pair needs the same number of cells. |
| An existing table in the note | Choose **Chart from a table**, select the table and choose its category and value columns. Put free-form notes into two columns first. |
| Measurements taken at different times | Choose **Style → Scatter (XY)**, then supply a numeric X range for each series in **Data**. A blank X field uses the shared range. |

**Save before switching sources.** A standalone chart keeps its own values. Changing B3 in the spreadsheet leaves those values untouched. Switching back to a previously saved source restores its data.

| A standalone doughnut chart | Presentation controls |
| --- | --- |
| ![Three independent rows show Newsletter 48, Referrals 33 and Search 19](screenshots/standalone.png) | ![The Style tab offers chart types, labels and colors](screenshots/style.png) |

The chart types are column, horizontal bar, line, area, pie, doughnut, scatter and number. **Data** also contains sorting, filtering and grouping. **Style** controls the available axes, colors, labels and legend. Use **Library** in Spreadsheet to find saved charts.

## 5. Turn a checkbox into a reporting rule

Continue with the February edit already applied. In G3, G5 and G6, enter **Closed**, **Closed total** and **Open total**. Enter these formulas in the adjacent cells.

| Cell | Formula | Before checking May | After checking May |
| --- | --- | ---: | ---: |
| H3 | `=COUNTIF(E2:E7;TRUE)` | 4 | 5 |
| H5 | `=SUMIF(E2:E7;TRUE;D2:D7)` | 377 | 490 |
| H6 | `=D9-H5` | 251 | 138 |

![The spreadsheet shows six months of registrations. Four months are checked, and the formula in H5 returns 377.](screenshots/sheet-overview.png)

Check **May** in E6. Its 113 registrations move into the closed subtotal. The six-month total remains **628**.

![With May checked, the closed subtotal rises to 490 and the open subtotal falls to 138](screenshots/sheet-checked.png)

| Five checked months | Formatting the total |
| --- | --- |
| ![COUNTIF returns five](screenshots/sheet-count.png) | ![The floating toolbar above D9](screenshots/sheet-format.png) |

## 6. Link a single cell or use the whole canvas

In a Page table, choose **Link a spreadsheet cell**, enter `H5` and click **Link**. You can also type `=TABLEUR(H5)`. Click the linked number to open the source cell. Reopening the report after unchecking May showed **377**. Checking it again restored **490**.

| Select the source | Read the live value |
| --- | --- |
| ![Link dialog with H5 entered as the source](screenshots/sheet-link-dialog.png) | ![The Page table displays a clickable subtotal of 490](screenshots/sheet-link.png) |

In Spreadsheet, open the chart’s **… → Place on canvas** menu. In Edgeless, drag the spreadsheet icon from the header onto the canvas. Drag the grip to move the sheet or the bottom-right handle to resize it. Double-click a cell to edit it in place.

![The same grid and subtotal in a resizable floating spreadsheet on the canvas](screenshots/sheet-canvas.png)

Select the chart and use its own handles to resize it. The chart and sheet can be positioned independently. To start from a table on the canvas, use **Insert chart → Chart from a table** in the bottom toolbar.

![Edgeless showing a floating spreadsheet and a separately selected chart with resize handles](screenshots/edgeless.png)

## 7. Export values or keep an editable copy

**… → Export → Export as CSV** writes the displayed values. In a fresh document, the exported sheet opens with `490` in H5 and `VRAI` or `FAUX` in column E. Use a document snapshot to preserve formulas, formatting, interactive checkboxes and chart links. [Compare the expected results](workshops-results.csv).

| Export the sheet | Reimport the file |
| --- | --- |
| ![CSV export alongside the other export formats](screenshots/sheet-export.png) | ![The imported sheet contains the value 490 and the plain boolean values](screenshots/sheet-reimport.png) |

- **Spreadsheet CSV** contains values. If an export uses one address per line, keep the filename `Spreadsheet-cells.csv` or `Tableur-cellules.csv` so AFFiNE can restore the addresses.
- **Document snapshot** preserves formulas, interactive checkboxes, formatting and live charts. On desktop choose **… → Export → Export to Snapshot**. Import the `.bs.zip` archive through **… → Import → Snapshot**.
- **Chart image** exports the current plot as PNG or SVG. Use **Insert into page** when the report should follow future edits.
- **Chart JSON** keeps a snapshot of the values and style. In another document use **Spreadsheet → Library** to import it.

![Selecting D9 shows a floating toolbar above the total of 628](screenshots/formatting.png)

## 8. Try the mobile example

In a fresh local workspace on mobile web, open a document’s **…** menu and choose **Explore charts**. Open **… → Spreadsheet** and set B3 to 24. Return to **Page** and check February. The mobile screenshots use browser touch emulation.

| Edit the sheet | Read the updated chart |
| --- | --- |
| ![The mobile spreadsheet shows B3 set to 24](screenshots/mobile-spreadsheet.png) | ![The February bar shows 24 in the mobile note](screenshots/mobile-page.png) |

If a chart looks empty, check the selected source, matching range lengths, numeric values and any active filters. If the sheet cannot be edited, check that you have edit access and that the document is in editing mode.
