# Data Sync: connect wizard and clear connection status

Date: 2026-11-10. Files: `src/features/datasync/app/pages/datasync.vue`,
`src/features/datasync/server/remote-dbs.post.ts`. Same change as the database layer's page
(`layers/database/docs/implementation_results/2026-11-10-datasync-connect-wizard.md`), adapted:
this copy keeps its stricter policy of never storing the login in the browser.

## Bug fixed

The form fields were the live connection values, so as soon as all three held anything the page
showed the "Connected host" card without having connected. Now the form is a draft; it is
checked before any request (address required and https, a bare host becomes `https://host` as
the server does; username and password required), messages show under the fields after pressing
Connect and go away when the field is edited.

## Connection status

`idle → connecting → connected | failed`: "Connecting to host as user…" with a spinner; on
failure the reason ("The server refused the username or password." or the server's message) and
Try again; when connected, a status bar (host, account, database counts, time checked) with
Refresh, Change connection and Disconnect (clears the password). The login is never stored and
the password is cleared when leaving the page, as before.

`remote-dbs.post.ts` answers 502 with a readable reason ("No answer from host: the address
could not be reached.") instead of a bare 500, and gives up after 15 s.

## Look

Not connected: a two-step wizard with one card and no empty table. Connected: a state badge per
database (In sync, More here, More on remote, Only here, Only on remote, Checking…,
Replicating…), Replicate down / up, Compare docs. Admin `--aw-*` tokens with fallbacks; the
Compare docs dialog and every `/api/couchdb/admin/datasync/*` request (with its CSRF header) are
unchanged.

## Checked

`vitest --project unit`: 115 pass (includes the template compile test for this page); the script
block compiles. Not opened in a browser (this page runs in cf-cloud); the database layer's copy
of the same UI was checked in the browser.
