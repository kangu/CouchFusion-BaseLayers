# Data Sync: connect wizard, clear connection status, credentials fix

Date: 2026-11-10. File: `pages/admin/datasync.vue` (+ `server/api/datasync/remote-dbs.post.ts`).

## Bug fixed

The three fields were bound straight to localStorage, so every keystroke was saved. As soon as
all three held anything, the page treated that as a saved login: it swapped the form for a
"Connected host" card without having connected, and the next visit tried to connect with the
half-typed values.

Now the form is a draft. The login is written to localStorage only after `/api/datasync/remote-dbs`
answers, together with `database-datasync-verified = 1`. On load the page pre-fills the form from
what is saved and connects by itself only when the login is verified (values left behind by the
old page just fill the form). The form is checked before any request: address required and https
(a bare host becomes `https://host`, as the server does), username and password required;
messages show under the fields after pressing Connect and go away when the field is edited.

## Connection status

`idle → connecting → connected | failed`:
- connecting: "Connecting to db.example.com as admin…" with a spinner, fields locked;
- failed: the reason ("The server refused the username or password.", or the server's message,
  e.g. "No answer from db.example.com: the address could not be reached.") and Try again;
- connected: a status bar (host, account, database counts, time checked) with Refresh, Change
  connection, Forget login.

`remote-dbs.post.ts` used to let a network failure become a bare 500 "Server Error"; it now
answers 502 with a readable reason and gives up after 15 s.

## Look

Not connected, the page is a two-step wizard (1 Connect, 2 Compare and replicate) with one card
and no empty table. Connected, the table shows one state badge per database (In sync, More here,
More on remote, Only here, Only on remote, Checking…, Replicating…) instead of tinted cells, with
Replicate down / up and Compare docs. Styles use the admin_workspace `--aw-*` tokens. The
Compare docs dialog is unchanged. The page title comes from the shell header.

## Checked (apps/paleologu-prosti, dev)

Empty form and `http://` refused without a request; unreachable host shows the 502 reason, saves
nothing and shows no table; connected view checked with stubbed API answers (badges, counts,
sizes, saved login with `verified`); Forget login clears storage and the password; 390px: no
overflow, 44px Connect button. Tests: database layer 11, app 214. Not checked against a real
remote HTTPS CouchDB.

The `core` package has its own copy of this page (`core/src/features/datasync/app/pages/datasync.vue`)
with the same storage pattern; it was not changed.
