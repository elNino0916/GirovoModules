# Girovo modules

[Girovo](https://github.com/elNino0916/Girovo) 8 is built from a small Core and modules. A module is a signed package that Girovo installs, checks and updates by itself, without a new Girovo release. This repository holds the modules MT-Media publishes: their sources, the workflows that sign and release them, and the list each update channel reads.

The source is available under the [PolyForm Perimeter License 1.0.1](LICENSE).

## What is here

| Path | What it is |
| --- | --- |
| `modules/<id>/module.json` | The module's manifest, without its files |
| `modules/<id>/files/` | What the package brings, byte for byte |
| `modules/<id>/released.json` | Every released version with the SHA-256 of its manifest |
| `modules/<id>/src/`, `build.mjs`, `package.json` | A module with script: its sources, the build that writes `files/`, and its libraries at exact versions |
| `modules/<id>/files/icon.svg` | The module's icon, as Girovo shows it |
| `withdrawn.json` | The versions taken back, by channel |
| `lists/<channel>.json` | The channel's list: which version is current and where its package lies |
| `lists/<channel>.signatures.json` | The list's signature by the channel's key |
| `channels.json` | The channels a list is made for, and the key each is signed with |
| `keys.json` | The public keys Girovo carries, by role |
| `gvm.json` | The commit of Girovo whose Core packs and checks the packages |

There are seven modules. `girovo-bankdata-de` is the directory of German banks with FinTS access, and every Girovo installation brings it. `girovo-import-export` reads a bank's CSV export and writes Girovo's CSV. The installer brings it too, and it can be removed. `girovo-documents` reads invoices from PDFs and photos. Girovo installs it when it is first needed, and it can be removed again. `girovo-taxyear` is the Steuerjahr page in the Analyse, installed on request. `girovo-forecast` (Prognose), `girovo-budgets` (Budgets) and `girovo-contracts` (Verträge) are screens in Zahlungen and the Analyse. The installer brings them, and each can be removed.

## What a module says about itself

Beside its name and summary a manifest names two things Girovo shows the user.

`icon` is one of the module's files, an SVG of at most 16 KB: a flat rounded tile with a white pictogram, on a 24 by 24 grid. Girovo draws it only as a picture. `scripts/lib.mjs` refuses an icon with script, links, styles or embedded pictures, and the list carries the icon's text so Girovo can show a module that is not installed yet.

`permissions.data` names the kinds of the user's data the module is handed: `documents` (files the user picks), `bookings`, `accounts`. Girovo shows them before the module is installed and asks a module only for contracts whose data it named. The list repeats them, and Girovo refuses a package that asks for other data than its list entry says. A module reaches no address, whatever it names: Girovo runs its script in a frame without an origin, under a policy with no address in it.

## Taking a version back

`withdrawn.json` names, per channel, versions that should no longer be used:

```json
{ "next": [{ "id": "girovo-documents", "version": "1.0.1", "security": true }] }
```

The next release puts them into the channel's list. Girovo stops a version taken back for `security` until its update is installed, and only warns of any other. A version is named here only once a newer one is released, or with the module's next release. Taking an entry out again gives the version back with the list after.

## How a module reaches Girovo

1. A change to a module's files gets a higher version and a line in `released.json`. `node scripts/prepare.mjs` does both. One version is one content: a released version is never changed.
2. The change is merged into `main` through a pull request. The Check workflow runs the tests and packs the module on trial with Core's own code.
3. The Release workflow signs the package, packs it, releases it here as `<id>-<version>`, and commits the channel's new list with its signature.
4. girovo.de hands out the committed list. A Girovo copy on that channel reads it with its update check and offers the new version under Einstellungen → Updates. A module that is not installed yet is listed there too, and at the feature that needs it. Girovo downloads a package only when the user presses Installieren.

Girovo trusts none of this by where it comes from. It takes a list only with a signature by the channel's key, refuses a list older than one it has seen, fetches a package only from this repository's releases, and checks the package against its signed manifest, file by file, before it uses it. The version in use before stays on the computer, and Girovo goes back to it by itself when the new one does not start.

## The bank directory

`modules/girovo-bankdata-de/files/banks.json` is made from [hbci4java's blz.properties](https://github.com/hbci4j/hbci4java), which the Hibiscus community keeps current. `fints-institute-db` adds a second address for some banks.

The Prepare workflow looks for new data on the third of each month and can be started by hand. When the directory changed, it opens a pull request that lists the banks that are new, gone or changed. Nothing is published until that pull request is merged.

To do the same by hand:

```
npm ci --ignore-scripts
node scripts/prepare.mjs --banks
```

## The Documents module

`modules/girovo-documents` is the first module that runs script. Girovo starts it in a worker of its own, hands it a file's bytes and gets pictures and text back. The module has no access to the network, to accounts or to anything else of Girovo. It offers the contract `documents.read`: the pages of a PDF as pictures with their text, and the text of a picture.

It brings PDF.js and Tesseract with German and English. `files/NOTICES.txt` names each work with its licence (Apache License 2.0 for the libraries, MIT for the language data's packages), and the licence texts are in `files/licenses/`. `files/` is built from `src/` and the libraries in `package-lock.json`:

```
cd modules/girovo-documents
npm ci --ignore-scripts
node build.mjs
```

The built files are committed, and a release signs exactly those. The Check workflow builds them anew and refuses a pull request whose `files/` are not what the sources build.

## The Import and export module

`modules/girovo-import-export` offers the contract `bookings.files`: `read` takes the text of a bank's CSV export and gives its bookings, `write` takes a table and gives Girovo's CSV. It is handed bookings and account names and has no libraries. `src/csv-read.ts` is a copy of Girovo's own reader (`lib/csv-read.ts` there, which the phone still uses), and Girovo's tests hold the two to the same result. `module.test.mjs` runs the built `files/module.js` as Girovo's kernel would load it.

## The Steuerjahr module

`modules/girovo-taxyear` is the first module with a page of its own. It offers `page.analysis`: Girovo shows a tile for it in the Analyse and opens its page in a drawer. The module's script runs in its worker and never in the page. It describes the page as a tree of elements (`src/page.ts`), Girovo checks the description and draws it, and what the user does comes back as events by an element's key.

It works with bookings, account names and the names of receipts, and it gets them by asking Girovo: `girovo.bookings`, `girovo.receipts`, `girovo.bank` (a load the user confirms in Girovo), `girovo.files` (a save through the system's dialog), `girovo.print` (Girovo's own sheet for the PDF) and `girovo.page`. `src/host.ts` is a copy of Girovo's `lib/contracts/host.ts`, and `src/girovo.ts` of `lib/kernel/context.ts`. The classes that begin with `g-` are Girovo's kit for pages; `docs/modules.md` in Girovo names them under "Pages".

`module.test.mjs` runs the built `files/module.js` with a few lines that answer in Girovo's place: what it draws, what it asks, the CSV, the sheet, and that no figure is on the page while amounts are hidden.

## The Prognose, Budgets and Verträge modules

These three are screens over what Girovo works out itself. Girovo finds the contracts, reckons the forecast and keeps the budgets; a module asks for the result and draws it. They need Core 1.4.

`modules/girovo-forecast` offers `tile.payments`, the balance at the end of the month in Zahlungen. It asks `girovo.forecast` and is handed balances and contracts.

`modules/girovo-budgets` offers `tile.analysis`, the monthly budgets in the Analyse. It asks `girovo.budgets` for them and for the month's spending, and its form to edit them opens in a dialog of Girovo's (`girovo.page` `layer`). Saving takes a press on the form.

`modules/girovo-contracts` offers `page.payments`, the Verträge view in Zahlungen. It asks `girovo.contracts` for the list and for what the user does with a contract: a name, a reminder before the notice period ends, the cancellation letter (Girovo writes it), hiding it, or adding one from a booking. A contract and a booking reach the module under a name that holds for the session only. `girovo.storage` keeps which of its two lists is open. Each change takes a press on its page.

Unlike Steuerjahr, these are drawn in line: the frame is as tall as its content and has no ground of its own. Where one of them is removed, its screen is gone until it is installed again.

## Signing

The signing key is in two jobs of the Release workflow only. Both run on Node alone: they install no npm package and build no program. Before the key signs anything, `scripts/sign.mjs` holds it to the repository:

- A manifest is signed only when `released.json` names it under its version, and a version a channel has published keeps its manifest.
- A list is signed only when it names this repository's modules at their current versions, with the released manifests and the addresses of this repository's releases, under the serial that follows the committed list. A module's name, summary, contracts, data and icon in the list have to be the ones its manifest and its files have, and the versions it takes back the ones `withdrawn.json` names.

Packing and the final checks run in jobs without the key, with the `gvm` tool built from Girovo's Core.

Only the Next channel is released from here so far. Its key is the secret `GIROVO_NEXT_SIGNING_KEY`, best kept in an environment named `release` that only `main` may use.

## Working on it

```
npm test
```

The tests that pack need Core's tool. Build `gvm` in Girovo's `src-tauri/core` (`cargo build --release --bin gvm`) and set `GVM` to the program's path. Without it those tests are skipped.
