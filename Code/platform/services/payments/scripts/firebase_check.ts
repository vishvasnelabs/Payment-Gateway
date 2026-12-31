/**
 * Proves the configured service account reaches the Firebase project.
 *
 *   FIREBASE_SERVICE_ACCOUNT_FILE=… npm run firebase:check
 *
 * Prints the project id and whether Admin auth answered. It never prints a key, an email or a user.
 */
import { checkFirebaseProject, firebaseStatus } from "../src/firebase.js";

const status = firebaseStatus();
if (!status.adminConfigured) {
  console.error(`Firebase Admin is not configured: ${status.problem ?? "missing service account"}`);
  process.exit(2);
}
checkFirebaseProject()
  .then((r) => {
    console.log(`Firebase Admin reachable — project ${r.projectId}`);
    console.log(`Service account authenticated; users sampled: ${r.userCountSample}`);
    console.log(`Mode: ${status.mode}; Identity Toolkit key: ${status.restConfigured ? "present" : "missing"}`);
    process.exit(0);
  })
  .catch((e) => {
    console.error(`Firebase check failed: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
