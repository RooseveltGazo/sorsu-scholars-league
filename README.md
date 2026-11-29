# SorSU Bulan Campus – Scholars' League Profiling System

A Next.js + Firebase starter implementation based on the supplied Scholars' League references and the one-page Scholar's Personal Data form.

## Requirements
- Node.js 20+
- A Firebase project
- Firebase Authentication with Google provider enabled
- Cloud Firestore created

## Run locally
1. Install Node.js 20 or newer.
2. Copy `.env.local.example` to `.env.local`.
3. Fill in your Firebase web app configuration.
4. Set `NEXT_PUBLIC_ADMIN_EMAIL` to the designated administrator Gmail.
5. Run `npm install`.
6. Run `npm run dev`.
7. Open http://localhost:3000.

## Firebase setup
1. In Firebase Console, enable Authentication > Sign-in method > Google.
2. Add your local and deployed domains to Authentication > Settings > Authorized domains.
3. Create a Cloud Firestore database.
4. Replace `REPLACE_WITH_ADMIN_GMAIL` in `firestore.rules` with the exact administrator Gmail, then publish the rules.
5. Create initial documents in `scholarshipTypes`:
   - document ID `TES`, fields `{ name: "TES", batches: ["1","1.1","1.2","2.1","2.2"] }`
   - document ID `TDP`, fields `{ name: "TDP", batches: ["1","1.1","1.2","2.1","2.2"] }`
   - document ID `OTHERS`, fields `{ name: "OTHERS", batches: ["1","1.1","1.2","2.1","2.2"] }`

## Important production notes
- The administrator email in the client environment variable is used for UI gating only. The Firestore rules independently enforce administrator access. Keep both values identical.
- The current scaffold includes Google sign-in, the three-step scholar form, application submission/status, admin review/accept/revision/delete, search, select-all UI, and individual PDF export.
- Before production, implement the `/revise` page and a secure administrator-only server/API path for any privileged operations that Firestore client rules do not permit. Add audit logging and test all rules with the Firebase Emulator Suite.
- The "Family classification" and PWD fields are based on the source profiling form. Collect only information needed for the stated scholarship profiling purpose and have the university's privacy officer review the notice and retention policy.
- Admin batch/type management UI and complete edit-record UI are not yet included in this starter; the data model and Firestore collection are prepared for them.
