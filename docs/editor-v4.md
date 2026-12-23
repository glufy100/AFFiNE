# Editor V4 · Buttons and templates

[Editor V4](https://github.com/glufy100/AFFiNE/tree/feat/editor-v4) includes [page layouts](editor-v1.md), [linked data](editor-v2.md) and [dashboards](editor-v3.md). [The combined edition](https://github.com/glufy100/AFFiNE/tree/feat/spreadsheet-editor-v4) also includes spreadsheets and charts.

## Create a meeting page and a follow-up task

1. Open a note named **Workshop**, type `/button` on an empty line and choose **Button**.
2. Select **Meeting notes**, name the button **Start review** and set the page title to **Review for {{page}}**. Customize the headings and next steps. You can also start from **Daily log** or **New task**.
3. Choose **Insert text below the button**. In the new action, enter `- [ ] Check {{page}}`. Use the arrows to reorder actions and choose a color.
4. Choose **Save button**. Click **Start review** to see the actual titles, text and targets. **Cancel** leaves the documents unchanged.
5. Click **Run actions**. The new page opens from the link next to the button. The task **Check Workshop** appears below the button in the original note. Each confirmed run creates fresh content.

Use the gear to edit the saved button. **Remove button** leaves all previously created content intact. The button and its template are stored in the note, so people with access can read the template.

## Track a delivery

1. Create a database called **Inventory** on the same page. Add a checkbox or a single-select column with options such as **Waiting** and **Delivered**.
2. Insert a button and give it a name. Choose **Add database row**, select **Inventory** and set the row title to `Parcel {{date}} {{time}}`.
3. Add **Update status**. Select the same database, then **Last row added by this button**. Pick the column and the desired value. Save the button.
4. Review the actions and confirm. Check the last row in the original database or a linked view. To update an existing row instead, select that row explicitly. The saved target follows its ID when rows are reordered.

## Template syntax

| Token or line          | Result                                     |
| ---------------------- | ------------------------------------------ |
| `{{page}}`             | Title of the current note                  |
| `{{date}}`, `{{time}}` | Local date and time when the preview opens |
| `## Agenda`            | Heading                                    |
| `- [ ] Send notes`     | Unchecked task                             |

Other lines become plain paragraphs. A button can run up to eight actions. Each template body accepts up to 100 lines and 6,000 characters.

## Permissions and limits

- Buttons run only after confirmation and require edit access. Creating a page also requires workspace permission. Public previews cannot run actions.
- Database actions target a native database on the button's own page. They cannot change another note through a linked view or edit spreadsheet cells.
- If a target is missing, edit the button and select a valid target. If a value changed after the preview, review the actions again. If execution stops partway through, check the note and any new pages before retrying. Changes to separate pages cannot be undone as one operation.
- Use a compatible V4 client on each device. In [Releases](https://github.com/glufy100/AFFiNE/releases), look for `editor-v4-` or `spreadsheet-editor-v4-` after a successful build.
