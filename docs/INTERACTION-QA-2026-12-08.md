# Interaction QA, 8 Dec 2026

What was checked: hover states, cursors, clicks and whether each component does its job. Tested in the browser at 1440×900, signed in as Max (manager and admin), on every route.

## Must fix

1. **⌘K crashes the app.** Open the palette with ⌘K and type one letter: "Cannot read properties of undefined (reading 'subscribe')" at `src/components/ui/command.tsx:75` (CommandInput, mounted from `app-shell.tsx:46`). Happened twice in a row.
2. **Buttons show an arrow cursor instead of a hand.** About 350 buttons, plus tabs, switches and select triggers. Tailwind v4 dropped `cursor: pointer` on buttons. Fix it once in the base layer: `button, [role=tab], [role=switch], [role=combobox], [role=menuitem], label[for] { cursor: pointer }`, and `:disabled { cursor: not-allowed }`.
3. **Settings switches have no names.** The Slack DM, email, shadow mode and digest switches are read out as just "switch". Point each one at its label with `aria-labelledby`. The Mon–Sun checkboxes already do this.

## Should fix

4. **Hit targets that are too small.**
   - Drag handles on People: 20×20.
   - Switches: 32×20.
   - Standalone text links are 16–20 px tall: "All changes", "← Open queue", items in the Latest feed, "Open the chat view", "Add yourself in People", and the system names on Connections.

   Pad each one to at least 32 px tall (44 on a phone) without changing how it looks.
5. **Disabled buttons don't say why.** Calendar "Save and notify"; Templates Save, History and Reset; Managers "Remove as manager" and "Make manager"; Demo "Set clock" and "Mark out". Add a short reason line or a tooltip, for example "Nothing changed yet" or "You can't remove the last manager".
6. **Take has no Undo.** The toast "!919 is yours. GitLab reviewer set." should have the same Undo as Escalate and Reassign.
7. **Calendar cell: clicking a person's name doesn't select the day.** Only the date area responds. The whole cell should select the day, and the name chip can keep its own drag.
8. **People drawer.**
   - The "In the rotation" switch and the "Remove from the pool" button do almost the same thing. Keep the switch and move removal under a "Danger" line.
   - "Save details" is on before anything has changed.
9. **Queue row hover is barely visible.** Use a stronger tint, for example `--blue-50`, and a 2 px left accent on hover and focus.
10. **Tablet width.** When the pane is about 800 px wide, the queue's MR column squeezes down to one word per line. Below 960 px, hide the Age and Bot columns or switch to the phone cards.

## Works as intended

- Help popovers: they open on click, the four lines read well, and Esc closes them.
- MR drawer: clicking a row opens it and Esc closes it.
- Escalate dialog: the focus starts in the note and the owners are listed.
- Drag to reassign: the confirm dialog names who gets notified.
- People: Edit drawer.
- Phone cards.
- Templates:
  - Plain view.
  - Inserting a field puts a chip at the cursor and the preview updates straight away.
  - Save turns on only after a change, and all 11 checks are listed.
- Demo menu:
  - "+1 hour" moves the clock and shows a toast.
  - "08:45 next working day" works.
  - A quick tap on "Hold to reset" does nothing, which is correct.
- Chat (demo): "Request info" posts, the button changes to "Request info ✓" and a toast says who was told.
