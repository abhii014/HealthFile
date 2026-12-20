# HealthFile

HealthFile is a local test website for organizing fictional prescriptions and reports. Start with the 20 examples in the demo, try optical character recognition (OCR) on a generated image, or create a separate local account.

**Use only fictional documents.** The database is unencrypted on the computer. No medical data, real patient identifiers, or reused passwords belong in this trial.

## Open this build

On the development PC, double-click **Start HealthFile.cmd** or open [HealthFile](http://127.0.0.1:4173/) if the server is already running. The launcher starts a background server on the loopback address and opens the browser. Closing the browser leaves the server available. Running the launcher again reuses it.

The first visit opens a temporary demo with 20 examples. If you see a sign-in screen, choose **Explore sample records**. Signing out of the demo or switching accounts discards its changes. Use the menu beside the initials to create an empty account with a fictional email and a unique test password of at least 10 characters. That account persists on this installation. Sessions expire after seven days. There is no email verification or password recovery.

## Five-minute trial

| Try this | Expected result |
| --- | --- |
| Search for **Northstar** and open **Complete blood count**. | The viewer opens a two-page sample. Page controls, zoom, and downloading the original work. |
| Choose **Scan document** and **Try a sample scan**. | The browser reads a generated image. Compare the suggestions against the paper. Accept the clinic, doctor and date using the check marks and select **Save details**. |
| Search for **Garden Family Clinic**. | The example has Dr. Julia Smith and a document date of May 14, 2026. The date added is today. |
| Select **Add record**, choose the fictional PDF downloaded in the first step, and select **Save now**. | It appears under **Needs details**. Open it, select **Review details** and **Read text**, confirm the fields, add a title and save. |
| Star a record and switch to **Starred**. Try grid view and a date filter. | Stars, confirmed changes and originals persist after refresh. Clear the filter to see the full list. |
| Create a local test account, save a fictional example, sign out, then sign in again. | The account starts empty and retains its own records. A second account has a separate library. |
| Delete a test record using its menu. | After confirmation the record and its original disappear. Delete an entire test account through **Profile settings**. |

For a usability test, time one quick save and one search by clinic and month. Compare with the 30-second save and 10-second retrieval goals. Note whether testers understand which dates are shown, which suggestions need correction and when a document is actually saved.

## Development setup

Use Node.js 24 and pnpm 11. From the repository root, run the following commands.

```sh
pnpm install --frozen-lockfile
pnpm run build
pnpm start
```

The foreground server uses port 4173 by default. Stop it with Ctrl+C. For a separate development run, set PORT to an unused port. Build again after source edits. Open the server URL, since the HTML file alone cannot access the API.

| Command | Coverage |
| --- | --- |
| `pnpm test` | Extraction rules, ambiguous dates, account separation, uploads, retries, persistence and deletion using temporary databases |
| `pnpm run test:browser` | End-to-end Chrome tests on an isolated in-memory server, responsive layouts, generated image OCR, PDF handling and account flows |
| `pnpm run format` | Format the application, tests and scripts |

Chrome must be installed for the browser suite. Set CHROME_CHANNEL to msedge to run against an installed Edge browser. The suite simulates a failed upload on purpose and retries. Screenshots go to the ignored test-results folder.

## How the trial works

- React, TypeScript and Vite serve the interface. Node and SQLite store the profiles, record details and original files in the ignored `.healthfile/trial.sqlite` database. Do not share that folder. The Node API checks record ownership. Passwords use salted scrypt hashes. A local session cookie identifies the active profile.
- Up to ten JPEG, PNG or WebP images, or a single unlocked PDF of up to 40 pages, are supported per record. The combined limit is 15 MB. Reordering and rotation affect presentation. Downloads preserve the original bytes. Each photo can be downloaded individually.
- PDF.js reads available PDF text. Tesseract.js runs in the browser on images and scanned pages. The worker, English model, fonts and scripts are bundled locally. Suggestions use simple rules. They can miss details or be wrong, particularly with handwriting. Review each one. The app does not interpret prescriptions, medicines or results.
- The current build uses the local API in place of the proposed cloud services. There is no paid API, remote synchronization, automated backup, or public deployment. The loopback link only works on the computer running the server. Phone-sized browser testing does not establish real phone camera compatibility.

Before any real-data pilot, address the privacy, security, recovery, hosting and jurisdiction decisions in [the project plan](PROJECT_PLAN.md).
