# Real-phone checklist (before each release)

The automatic tests run in a headless browser. It can't show some things a real phone does,
so try these on an **iPhone (Safari, installed to the home screen)** and an **Android phone (Chrome)**
before a release. About 15 minutes. Write *pass* / *fail* and what you saw; a fail becomes a finding
(template in `docs/game-app-testing-guide.md`, Part 4).

| # | Try this | Passes if |
|---|---|---|
| 1 | Open the installed app; look at the top of every tab and every dialog | Nothing sits under the status bar or the notch; every ✕ / Close can be tapped |
| 2 | Tap into every text box (scene place, *What's going on?*, a note, hero name, the problem report box) | The page does not zoom in; the box isn't hidden behind the keyboard |
| 3 | Type in the same boxes | No *AutoFill* / contact suggestions cover the box or its button |
| 4 | Type a note, then tap its Save button while the keyboard is still open | One tap saves it (the tap isn't lost to the keyboard closing) |
| 5 | Pinch and double-tap on the story, the sheet and the Book | The page doesn't zoom (the app blocks zoom on purpose) |
| 6 | Set the phone's text size to the largest, reopen the app | Text grows; nothing spills sideways; buttons still fit their cards |
| 7 | Settings → Make a problem report → **Save as a file** | A file appears in Files / Downloads and opens as plain text |
| 8 | Same → **Copy it all**, then paste into Notes | The whole report pastes (or the app says the copy failed and offers the file) |
| 9 | Settings → Export heroes, then Import the same file | The download works; importing brings the heroes back |
| 10 | Make a roll and watch the dice | The phone buzzes on the result (Android; iPhone has no web buzz); the dice animation runs |
| 11 | Turn on Airplane mode, reopen the app, play a roll, turn it off | The app opens offline; nothing is lost; *Synced* comes back in a campaign |
| 12 | After installing a new version: reopen the installed app | The *Update available* message appears; tapping it loads the new version |
| 13 | Rotate the phone during the story and a fight | The bar and the fight card don't cover the screen; you can still reach End turn |
| 14 | Leave the app for an hour mid-scene, come back | It reopens where you were (the same story and screen) |
| 15 | Hero sheet → ✎ Edit → tap the crest → pick a photo from the camera roll | The photo shows on the hero card and sheet |

Two phones in one campaign (when sync is set up): also try joining by code, a roll on one phone
appearing on the other, and one phone going offline mid-scene, then back.
