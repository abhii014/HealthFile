# HealthFile | Product plan

**Testing builds available** — [Open HealthFile on Vercel](https://gethealthfile.vercel.app/) or [read the trial guide](README.md) for the local SQLite demo and the separate Supabase trial. The hosted website and the local cloud launcher use the same Supabase Auth, Postgres and private file storage in Mumbai.

**Agreed direction** — An English-language, mobile-friendly website for a small private trial with fictional records. The first month must cost $0, including hosting, authentication, storage and OCR. Revisit spending only after testing. HealthFile is a working name.

## First month on free plans

| Need | Proposed service | Trial limits and choices |
| --- | --- | --- |
| Profiles and searchable details | [Supabase Free](https://supabase.com/pricing) | 500 MB PostgreSQL database per project. Store only record details and references here. |
| Sign-in | [Supabase Auth](https://supabase.com/docs/guides/auth/general-configuration) | Testers create a profile with a display name, email and password. Open their archive immediately on successful signup. Require email and password on subsequent sign-ins. |
| Photos and PDFs | [Supabase Storage](https://supabase.com/docs/guides/storage/security/access-control) | 1 GB storage, 5 GB uncached and 5 GB cached outbound transfer per month on Free. Keep originals in a private bucket. Load full files only when opened. |
| Printed text and PDFs | [Tesseract.js](https://github.com/naptha/tesseract.js) and [PDF.js](https://mozilla.github.io/pdf.js/) | Run locally in the browser with no per-page API charge. Use simple rules for filing suggestions. No paid AI key or model training. |
| Website | [Vercel Hobby](https://vercel.com/docs/plans/hobby) | Host the static React and Vite build for this personal trial. Keep user documents out of the deployment. |

**Trial estimate** — Five testers saving 20 sample records each at 2 MB per record would use about 200 MB. Opening each original twice would transfer roughly 400 MB plus other traffic. Check actual storage and transfer weekly, especially with multipage scans.

**Budget protection** — Stay on free plans. [Supabase does not bill Free users](https://supabase.com/docs/guides/platform/cost-control), but [continued excess usage can restrict service](https://supabase.com/docs/guides/platform/billing-faq). Free projects can pause after a week of inactivity and lack automatic backups. Keep the fictional originals separately. At the end of the month, compare usage, retrieval time and OCR corrections before considering a paid plan.

## The problem to solve

At a follow-up appointment, a patient remembers the clinic and roughly when they visited. They need to show the original prescription. They have hundreds of photos, a few PDFs, and no idea which date they saved the file.

HealthFile should let them save a document while leaving the clinic, then find it months later using whatever detail they remember. The app should still be useful if the paper is handwritten, the connection drops, or the patient has no time to type.

**Proposed first test** — Give someone 20 fictional records. Ask them to save a new prescription in under 30 seconds and find a different original in under 10 seconds using only the clinic and month. Compare this with their usual method. These are design targets to test.

## The first experience

| Screen | What the person can do | Important behavior |
| --- | --- | --- |
| My records | See recent documents, search, or tap **Add record** | Show records by date added by default. Offer a document date view and a **Needs details** filter. |
| Add record | Scan pages, import selected photos, or choose a PDF | Preview all pages, retake a blurry photo, rotate or reorder pages. Keep one visit's pages together when the user chooses. |
| Quick save | Tap **Save now** without filling out a form | Show **Uploading**, **Saved to account**, or **Upload failed · Retry**. Confirm success only once the file and record are stored. Offer **Review details** immediately or later. |
| Review details | Compare suggested fields with the original, correct them, or skip | Tapping a suggestion shows where it came from. Users can enter details even when recognition fails. |
| Find a record | Search by doctor, clinic, area, title, or tag and filter by type and date | Let users switch between date added and document date. Keep undated records accessible. |
| Doctor directory | Search confirmed doctors within one profile, open related records and reuse details on a new upload | Group matching names by clinic. Keep historical addresses and leave the address blank when several are known. |
| Record | Zoom in, open all pages, edit details, export, or delete | Keep the original separate from edits. Preview what will be exported and warn that an exported copy leaves the app. |
| Account | Create a private profile, sign out, recover access, and manage data | Start with one adult managing their own records. Explain backup, export, and account deletion in plain language. |

**Example using fictional data** — A prescription dated 4 March is scanned on 18 June. It appears at the top of **Recently added** in June and under March in **Document date**. Searching for “Lake Road” finds it from the confirmed clinic address. If the paper has no legible date, show “Date unknown” and keep the June save date visible.

## What to store

| Item | Minimum information | Design choice |
| --- | --- | --- |
| Account and profile | Account ID, sign-in method, optional display name | Skip date of birth, government ID, and medical history unless a specific feature needs them. |
| Record | ID, owner, date added, local time zone at capture, review status | A document can be saved with every descriptive field blank. |
| Searchable details | Document type, document date, doctor, clinic or lab, address, optional title and tags | Keep the address as it appeared on the document, even if the doctor moves. Allow “Other” and “Unknown”. |
| Original files | Private file reference, format, page order, upload state | Make an independent copy. Removing a photo from the gallery must leave the saved record usable. |
| Suggested fields | Proposed value, source page and location, review state | Keep pending suggestions separate from confirmed values. Discard rejected suggestions and temporary extracted text. |

Start with prescriptions and lab reports. A report can have a lab name and report title without a doctor. When a document contains several dates, ask which one to use or leave it blank.

## How AI can save typing

Start with printed English headings. Even on a handwritten prescription, a printed letterhead may be enough to identify the clinic. Preserve the entire original in all cases.

1. **Read the page.** Use [PDF.js](https://mozilla.github.io/pdf.js/) to read selectable PDF text or render scanned pages as images. Try [Tesseract.js](https://github.com/naptha/tesseract.js#project-scope) for optical character recognition (OCR) on images in the browser. Run one page at a time and measure speed on the testers' phones.
2. **Suggest filing details.** First try simple rules for dates, labels such as “Dr” and “Clinic”, and report headings. Suggest the document type, date, doctor, clinic or lab, address and report title. Leave unclear fields empty. Show ambiguous dates such as 03/04/2026 for review without picking a month.
3. **Let the user verify.** Show the relevant lines from the original for each suggestion. Let users accept, edit or dismiss them. Never overwrite a manual correction. Keep incomplete records in **Needs details** until reviewed or dismissed.
4. **Measure the benefit.** Compare time spent typing with time spent reviewing. For each field count correct, wrong and missing suggestions separately. Test on unfamiliar layouts. If simple rules miss useful details, compare a document model on the same fictional examples before paying for one or training a custom model.

Keep medication names, doses, lab values, clinical interpretations and treatment recommendations outside the first extraction feature. A later experiment could help people find reports by test name, with a link to the original page.

## Website design and storage

**Current stack** — Use a static React and TypeScript frontend built with Vite and Supabase as the backend. Enforce ownership through [row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security) on all exposed tables and storage objects. Only use the publishable key in the browser. Local OCR remains available. For fictional samples, signed-in testers can send one page at a time to Groq through a Supabase Edge Function. The app fills empty fields and lets the tester select a doctor before saving. Saving to an account uploads the original to private storage.

- Offer **Take photo** and **Choose photos or PDF** as separate actions. [Browser camera capture support varies](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/capture). Test on both iPhone Safari and Android Chrome. Provide large touch targets, clear text labels and zoomable previews.
- Start with an online save. If connectivity fails, keep the selected pages available while the tab stays open and offer a retry without duplicate records. Tell users when closing the tab could lose an unfinished upload.
- Keep an optional home-screen shortcut and a later, explicit offline mode on the roadmap. Ask testers where they lose connectivity before designing persistent storage on shared phones.

## Privacy and reliability

**During the trial** — Show “Sample records only” and supply fictional files. Anyone with the link can sign up. Treat email addresses as unverified and avoid real patient details in screenshots, analytics, logs, and support requests.

- Enforce ownership on the server for every record, file, preview, search and export. Use private storage, encrypted connections, encryption at rest and explicit sign-out. Review session lifetimes before accepting real data. Keep health information out of URLs and third-party tracking tools.
- Validate file content and size, restrict supported formats, generate internal filenames, and restrict access to uploaded files. Use the [OWASP file upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) and [web application security standard](https://asvs.owasp.org/) as engineering references.
- Test with two accounts, including on a shared phone. Verify the second user sees only their own records after the first signs out. Confirm deleting a record removes its active files, previews, suggestions and search entries.

**Before accepting real records** — Identify the launch country and intended users. Review local privacy obligations, hosting locations, vendor terms, notice and consent, data retention, incident response and access by support staff. Arrange a security review. Enable strong sign-in, test account recovery, and restore both files and metadata from a backup. Document how long deleted copies remain in backups. Reassess these decisions before introducing external AI processing or family access.

## Milestones and decisions

| Stage | What to prepare | How to decide whether to move on |
| --- | --- | --- |
| 1. Test the idea | Sketch My records, Add, Review and Record. Prepare 20 fictional examples with similar clinic names, missing dates, handwritten pages, a multipage PDF and a blurred photo. | Observe 3–5 people on their phones. Can they save and retrieve records without coaching? Ask which details they actually remembered. |
| 2. Test the private archive | Add accounts, upload, manual details, search, viewing, export and deletion. | Reopen originals on another device, confirm account separation and verify interrupted uploads never appear saved. |
| 3. Test assisted filing | Add OCR and editable suggestions. Compare with manual entry using equivalent examples. | Keep suggestions that reduce effort. Review wrong fields and omitted fields separately. Check that unreadable pages can still be saved. |
| 4. Decide on a real-data pilot | Review user feedback, security, recovery, jurisdiction and running costs. | Proceed only after resolving the privacy and reliability questions above. |

**Questions for the first interviews**

- Think about the last time you needed an old prescription. What did you remember about it, and where did you look first?
- When you leave a clinic, what would make it easy to save the paper right away?
- At the next visit, do you usually show a single document, bring several related reports, or send a copy in advance?

Family profiles let one account owner organize fictional records for several people. Each record belongs to the owner's personal archive or to one member under that account. Members have separate lists and searches. The account owner can move a record between profiles without copying its files. Defer sharing between logins and public links until permissions and revocation are designed.
