# HealthFile

HealthFile is a test website for organizing fictional prescriptions and reports. [Open the hosted trial](https://healthfile-nine.vercel.app/) on a phone or desktop. It shares accounts and records with the Supabase launcher. The local SQLite demo has separate accounts and storage.

**Use only fictional documents.** The local SQLite database is unencrypted on disk. No real patient records or reused passwords belong in either trial.

## Hosted trial on Vercel

Sign in with a verified HealthFile cloud account. Your computer can be offline. Vercel serves the static website, including the OCR worker. Your browser contacts Supabase directly for sign-in, record details and private files. The sign-in page is public. The project uses the free Hobby plan for the personal trial.

The deployment is managed through [the HealthFile Vercel project](https://vercel.com/hazrd1/healthfile). GitHub pushes do not automatically publish changes.

- Use Node.js 24 and pnpm. Run `pnpm run build:hosted` followed by `pnpm run test:hosted` to test the static output against simulated responses. The test rejects requests to the local API.
- Vercel runs the hosted build with production variables `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. Both are public browser configuration. Never substitute a secret or service-role key. If the project changes, also update the exact Supabase origin in the content security policy in `vercel.json`.
- For a release, use the linked project. Check `vercel deploy --prod --dry --json` against the frontend allowlist in `.vercelignore`. Only then run `vercel deploy --prod`. Do not upload the working directory, environment files, local database or test results separately.
- Confirmation links request the current website origin. The [Supabase URL configuration](https://supabase.com/dashboard/project/kbbygsokcqmsltfrasyc/auth/url-configuration) controls which destinations are allowed. Use `https://healthfile-nine.vercel.app/` as the Site URL for hosted signups and allow `http://127.0.0.1:4174/` separately for local tests. If an existing link returns to localhost, reopen the hosted sign-in page after confirmation.

## Supabase trial on the development PC

1. Double-click **Start Supabase.cmd** or open [HealthFile Cloud](http://127.0.0.1:4174/) while it is running. The app uses Supabase Auth, Postgres and private Storage in Mumbai. Opening the trial does not copy local data.
2. Sign in with your existing HealthFile cloud account or choose **Create a cloud account**. Use the email on your Supabase project team and a new HealthFile password. Confirm via email and return to the original tab to sign in.
3. For testers outside the project team, [Supabase's default mail service](https://supabase.com/docs/guides/auth/auth-smtp) restricts message delivery. The project owner can create confirmed test users in **Authentication → Users**. Do not give testers project administrator access.
4. Choose **Scan document → Try a sample scan**. Accept the clinic, save the record, sign out, sign in again and search for Garden Family Clinic. Check that the original opens and the other test account has its own library.

Cloud sign-in is independent of the local demo. Supabase stores the account display name in user metadata. The table `healthfile_records` and the private bucket `healthfile-originals` use owner-based row-level security. OCR runs locally. Saving uploads originals and confirmed details to the configured project. Deleting a record removes its files through the Storage API before the database row. If connectivity fails, retry the action. Database and Storage writes are separate operations and interrupted requests may need manual cleanup. To remove an entire cloud account, remove its records and remaining objects first, then use the project dashboard to remove the Auth user.

### If sign-in says “Email not confirmed”

Your cloud account is waiting for verification. Open the newest Supabase signup email in your original inbox or spam folder and follow its confirmation link. Return to the original tab to sign in with your HealthFile password. Do not share confirmation links or passwords.

The [built-in Supabase sender](https://supabase.com/docs/guides/auth/rate-limits) allows two messages per hour across the project. Changing addresses uses the same quota. If you hit the email limit, you can still confirm an existing link and sign in. If the link is missing, allow an hour after the last send before requesting one new confirmation for the original team email. The shorter countdown on the resend button only spaces out clicks.

### Connecting another checkout

Copy `.env.example` to the ignored `.env.local` file, then set the project URL and **publishable** key from Supabase. The browser receives both. Never use an admin key. Run `pnpm run cloud` after building. The migration in `supabase/migrations` has already been applied to the HealthFile project. For a new dedicated project, apply it once before use. Only the public client configuration is needed at runtime.

- `pnpm run check:cloud` verifies the configured Auth endpoint and signed-out database restrictions without signing in or writing records.
- `pnpm run test:cloud` exercises the client and UI against simulated Supabase responses. It sends no email and creates no live users.
- `pnpm test` includes an isolated Postgres test of the migration and ownership rules.

## Local demo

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
- The local demo uses its own API. Neither launcher publishes a website or provides automatic backups. The loopback links only work on the computer running the server. Use the Vercel address for phone testing. Phone-sized browser testing does not establish real phone camera compatibility.

Before any real-data pilot, address the privacy, security, recovery, hosting and jurisdiction decisions in [the project plan](PROJECT_PLAN.md).
