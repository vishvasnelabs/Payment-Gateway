/**
 * Support tool: print a fresh Firebase verification link for an address.
 *
 *   npm run firebase:verify-link -- owner@example.com
 *
 * Use only when the email did not arrive. The link is single-use and expires; treat it like the email.
 */
import { generateFirebaseVerificationLink, firebaseStatus } from "../src/firebase.js";

const email = process.argv[2]?.trim();
if (!email) {
  console.error("Usage: npm run firebase:verify-link -- owner@example.com");
  process.exit(2);
}
if (!firebaseStatus().adminConfigured) {
  console.error(`Firebase Admin is not configured: ${firebaseStatus().problem ?? "missing service account"}`);
  process.exit(2);
}
generateFirebaseVerificationLink(email, process.env.FIREBASE_CONTINUE_URL)
  .then((link) => { console.log(link); })
  .catch((e) => { console.error(`Could not generate a link: ${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
