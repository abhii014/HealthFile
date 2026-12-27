# HealthFile

HealthFile is a test website for organizing fictional prescriptions and reports. [Open the hosted trial](https://gethealthfile.vercel.app/) on a phone or desktop. It shares accounts and records with the Supabase launcher. The local SQLite demo has separate accounts and storage.

**Use only fictional documents.** The local SQLite database is unencrypted on disk. No real patient records or reused passwords belong in either trial.

## Hosted trial on Vercel

Choose **Create a cloud account**, enter a display name, email and unique test password, then select **Create account**. With direct signup enabled, your archive opens immediately. After signing out, use the same email and password to sign in. Vercel serves the website and OCR worker. The browser contacts Supabase directly for sign-in, record details and private files.

The deployment is managed through [the HealthFile Vercel project](https://vercel.com/hazrd1/healthfile). GitHub pushes do not automatically publish changes.

- Use Node.js 24 and pnpm. Run `pnpm run build:hosted` followed by `pnpm run test:hosted` to test the static output against simulated responses. The test rejects requests to the local API.
- Vercel runs the hosted build with production variables `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. Both are public browser configuration. Never substitute a secret or service-role key. If the project changes, also update the exact Supabase origin in the content security policy in `vercel.json`.
- For a release, use the linked project. Check `vercel deploy --prod --dry --json` against the frontend allowlist in `.vercelignore`. Only then run `vercel deploy --prod`. Do not upload the working directory, environment files, local database or test results separately.
- To enable direct signup for this test project, open [Supabase sign-in settings](https://supabase.com/dashboard/project/kbbygsokcqmsltfrasyc/auth/providers), allow new signups, disable **Confirm email** and save. Run `pnpm run check:cloud` and check for `Email confirmation required: false`. Both hosted and local cloud builds use this setting.
- Direct signup lets anyone with the link register an unused address without proving ownership. Use only sample records. Before any real use, verify email ownership, review accounts created during the trial and configure [allowed redirect URLs](https://supabase.com/dashboard/project/kbbygsokcqmsltfrasyc/auth/url-configuration).

## Google sign-in

The cloud sign-in and registration screens show **Continue with Google** when Supabase reports that the provider is enabled. Email and password remain available. Google returns to the browser that started sign-in, where the Supabase SDK completes the PKCE flow. Password recovery remains separate.

1. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), select the HealthFile project and configure the app name and contact email. Use only the basic identity scopes for sign-in.
2. Create a **Web application** client named **HealthFile Web**. Set the authorized JavaScript origin to `https://gethealthfile.vercel.app` and the authorized redirect URI to `https://kbbygsokcqmsltfrasyc.supabase.co/auth/v1/callback`.
3. In [HealthFile's Google provider settings](https://supabase.com/dashboard/project/kbbygsokcqmsltfrasyc/auth/providers?provider=Google), enable Google and enter the client ID and secret. Keep the secret in the provider settings. Never put it in the frontend, Git or chat.
4. Run `pnpm run check:cloud`, reload the hosted sign-in page and test with a fictional-data account. Use the same email to access an existing archive. Supabase handles [identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking). HealthFile only reads records belonging to the signed-in user ID.

Use the deployed URL for this test. A local cloud launch requires its own allowed redirect URL in Supabase. Keep the local SQLite demo separate. See the [Supabase Google guide](https://supabase.com/docs/guides/auth/social-login/auth-google).

## Forgotten cloud password

Choose **Forgot password?** on the cloud sign-in page, enter the email on the HealthFile account and select **Send reset link**. Open the newest link in that mailbox and enter a new HealthFile password twice. Sign in again after the change. Never share the link. A used or expired link requires a new request. Local SQLite accounts do not use Supabase email.

Signup confirmation remains off for the trial. Use an address you control. Someone who owns the mailbox can reset the associated HealthFile password even if somebody else registered that address. Use fictional records only.

The production Site URL is `https://gethealthfile.vercel.app`. The default Supabase reset link returns there. The reset screen uses a separate in-memory Supabase client, clears the callback from the address bar and does not load the archive. Refreshing during recovery requires a new link.

The [built-in Supabase sender](https://supabase.com/docs/guides/auth/auth-smtp) is restricted to team addresses and a shared limit of two messages per hour. To deliver resets to ordinary users, configure a dedicated sender in [HealthFile SMTP settings](https://supabase.com/dashboard/project/kbbygsokcqmsltfrasyc/auth/smtp). Keep its credentials in the dashboard. Disable email link tracking and test with a fictional account at an inbox you control.

## Emergency Health Card

Select the profile first and tap **SOS** beside the account menu. Fill in only the fictional details you want to keep. The card is separate from prescription history and never auto-fills current medications. Anyone signed into the same account can open the cards for that family. The hosted app needs a connection to load a saved card.

Choose **Create QR**, select specific details, then **Preview QR**. Review the exact text before choosing **Generate QR**. HealthFile creates the image on the device. The code includes a self-reported label and the update date alongside selected values. It contains no archive link, login token or other automatically included account details. The summary is limited to 640 UTF-8 bytes to keep the code readable. Choose fewer fields if it is too long.

Anyone with a copy can read it offline. A saved code cannot be revoked or updated. Replace old copies after changes. **Remove card** permanently removes the saved card without affecting prescriptions, and bypasses the Recycle Bin. Remove a family member’s card before deleting that profile.

## Recycle Bin

**Delete record → Move to bin** hides a whole record from lists, search, Doctors and My Medicines. Select the same family profile and choose **Profile menu → Recycle Bin → Restore** within 30 days. Files, dates, stars and saved details return together. The bin still uses storage. **Delete forever** closes recovery immediately after confirmation. Single-photo removal, local account deletion and discarding a temporary demo bypass the bin. Records permanently erased before this feature cannot be recovered here.

The hosted database sets the deletion time and enforces the 720-hour deadline. Deploy the `clean-bin` Supabase function alongside both recycle bin migrations. Check the project URL in the cleanup migration before deploying elsewhere. Every ten minutes the database closes expired records and queues up to 100 file paths from those or explicitly purged records. A short-lived single-use ticket lets the worker fetch the batch and remove originals through Storage. Later runs retry remaining files and remove the record when its folder is empty. A family profile cannot be removed until its records have been moved or cleaned up. Check the `healthfile-clean-bin` Cron history and function status if cleanup stalls. The separate local demo clears expired data at startup and periodically while running.

## Medicines and lab results

Use fictional documents only. Select **Scan document → Auto-fill with Groq AI → Try a sample scan** to try the printed medicine and lab examples. For an existing record, open **Edit details** or **Review details**, then scan the selected page. Nothing is scanned retroactively.

Compare each suggested medicine name, dosage, timing, food instructions and duration or lab test, result, unit and reference range with the original. Edit the text and choose **Confirm medicine** or **Confirm result**. Unconfirmed suggestions are discarded on **Save details**. **Add medicine** and **Add lab result** also work without AI. Open a saved entry in the editor to correct or remove it.

Open **My Medicines** to search the selected profile’s saved medicines by name, clinic or doctor and open the original record. Each prescription stays separate, even for the same medicine. The list shows history only. It does not determine what to take now. Edit food instructions on the source record. Copy the exact wording or leave it blank when unclear. Older entries stay blank until edited.

Search the selected profile by medicine or test name. The scanner requests up to 12 printed entries per page and can miss or misread values. Each record supports up to 50 entries. The app provides no treatment advice or lab interpretation. Keep the original as your source of truth.

## Duplicate detection

When you choose a PDF or photos, HealthFile checks the files against the selected profile and looks for repeated photos in the same upload. A match pauses any automatic scan. You can open a saved record from a fresh upload, remove repeated photos, cancel, or select **Continue anyway** to keep a copy. Nothing is deleted automatically.

The check compares file bytes. Renaming a file still triggers the warning. A new photo, crop or re-export may go undetected. Refresh to include records recently added on another device.

New uploads store a SHA-256 fingerprint per file in the existing record metadata. For older cloud files of the same type, the browser checks file sizes and downloads potential matches to compare. Those results stay in memory for the current library. If any checks fail, the app warns you before continuing.

## Doctor directory

Choose a family profile and open **Doctors**. Search by doctor, clinic or address, or choose **Latest document** to see the most recent dated records first. Open a doctor to see related records. **Add record** there fills in the doctor and clinic. It also fills in the address if there's only one known address. Check those fields against the new document before saving.

The directory uses confirmed record details for the selected profile. If a doctor is missing, open the record, enter the doctor's name and choose **Save details**. A scan suggestion alone never creates a directory entry. Editing, moving or deleting a record updates the directory automatically.

Matching names at different clinics appear separately. A missing clinic stays separate from a named clinic. Two doctors with the same name at the same clinic can appear together. Check the original document if the identity is unclear. The directory uses data already loaded in the browser and makes no additional AI requests.

## Family profiles

Select **Family profiles → Add family member**, enter a fictional name and optional relationship, then choose **Create profile**. This opens an empty archive for that person. Switch between people using the selector above the records. New sessions and page reloads start at **Me**. Search, filters, stars and the review queue apply to the selected profile.

Check **Record for** before saving a scan or upload. To correct a filing mistake, use the record's **⋯ → Move record** menu. A move changes only the profile assignment. The original files, dates, stars and other details stay with the record. Edit a member using the pencil in **Family profiles**. Only empty profiles can be removed.

One login controls all profiles. Anyone who can use it can see and manage every member's files. No family member receives an invitation, password or separate access. Use only fictional data in this trial.

Existing records stay under **Me**. Cloud deployments require the family profiles migration before the frontend update. The local SQLite server adds the new table and optional record column on startup.

## Test Groq scanning

Open a saved record to see its details first. Tap the page or **Full screen** to inspect the photo, pinch to zoom and swipe between pages.

Use fictional documents only. The first in-app camera capture starts an on-device privacy check. For files or the sample, select **Auto-fill with Groq AI** first. You can also choose **Review page … for Groq** on a selected page. No page goes to Groq automatically.

On-device English text recognition suggests black boxes based on printed patient labels, IDs, phone numbers and email patterns. It can miss handwriting, unlabeled names, other scripts, barcodes or misread text. Tap a box to remove it, draw over missed details and review the copy. If detection fails, add boxes manually or continue without AI. The original is unchanged when saved to Supabase.

- **Preview AI copy** shows the flattened JPEG. Only **Send to Groq** sends that copy through the Supabase function, including any information still visible. An unmasked page requires an extra opt-in. This is not guaranteed anonymization. Selecting **Stop** cannot recall a sent image.
- Check every suggested value. Review ambiguous dates manually. Registration, qualifications and phone details help identify doctors during review. Only the selected name goes into the Doctor field. A scan never saves a record by itself.
- **Read text** uses the local OCR worker or selectable PDF text. This is also the fallback for a failed AI request. The separate SQLite demo uses only local recognition.
- The function uses the shared Groq quota, with a five-second cooldown per account per active worker. This is a trial safeguard, not a durable usage cap. Review [Groq data controls](https://console.groq.com/docs/your-data) and enforce usage budgets before any wider rollout.

The function source lives in `supabase/functions/scan-document`. Keep `GROQ_API_KEY` only in Supabase Edge Function secrets and the ignored local `.env.groq.local` file. For a new deployment, verify the target project and allowed origins, then run `pnpm exec supabase secrets set --env-file .env.groq.local` with only that entry, and `pnpm exec supabase functions deploy scan-document --use-api`. Keep JWT verification enabled. The Vercel build needs no Groq key. Apply the record entries migration before deploying the frontend. Run `pnpm test` and `pnpm run test:hosted` after a hosted build for offline simulations.

## Supabase trial on the development PC

1. Double-click **Start Supabase.cmd** or open [HealthFile Cloud](http://127.0.0.1:4174/) while it is running. The app uses Supabase Auth, Postgres and private Storage in Mumbai. Opening the trial does not copy local data.
2. Sign in with your existing HealthFile cloud account or create one as described above.
3. Choose **Scan document → Try a sample scan**. Accept the clinic, save the record, sign out, sign in again and search for Garden Family Clinic. Check that the original opens and the other test account has its own library.

Cloud sign-in is independent of the local demo. Supabase stores the account display name in user metadata. The table `healthfile_records` and the private bucket `healthfile-originals` use owner-based row-level security. Saving uploads originals and confirmed details to the configured project. Deleting a record removes its files through the Storage API before the database row. If connectivity fails, retry the action. Database and Storage writes are separate operations and interrupted requests may need manual cleanup. To remove an entire cloud account, remove its records and remaining objects first, then use the project dashboard to remove the Auth user.

### If sign-in says “Email not confirmed”

Your cloud account is waiting for verification. Open the newest Supabase signup email in your original inbox or spam folder and follow its confirmation link. Return to the original tab to sign in with your HealthFile password. Do not share confirmation links or passwords.

The [built-in Supabase sender](https://supabase.com/docs/guides/auth/rate-limits) allows two messages per hour across the project. Changing addresses uses the same quota. If you hit the email limit, you can still confirm an existing link and sign in. If the link is missing, allow an hour after the last send before requesting one new confirmation for the original team email. The shorter countdown on the resend button only spaces out clicks.

### Connecting another checkout

Copy `.env.example` to the ignored `.env.local` file, then set the project URL and **publishable** key from Supabase. The browser receives both. Never use an admin key. Run `pnpm run cloud` after building. The migrations in `supabase/migrations` have been applied to HealthFile. For a new dedicated project, apply them in timestamp order before use.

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
