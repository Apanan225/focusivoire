// One-off: make an existing account the library administrator.
// Usage (after `gcloud auth application-default login`):
//   node scripts/set-admin.cjs focusivoire-staging you@example.com
// The person must sign in to the site once first, then sign out and back in after this runs.
const { initializeApp } = require("../functions/node_modules/firebase-admin/app");
const { getAuth } = require("../functions/node_modules/firebase-admin/auth");

const [projectId, email] = process.argv.slice(2);
if (!projectId || !email) {
  console.error("Usage: node scripts/set-admin.cjs <project-id> <email>");
  process.exit(1);
}
initializeApp({ projectId });
getAuth().getUserByEmail(email)
  .then((u) => getAuth().setCustomUserClaims(u.uid, { role: "admin" }).then(() => u))
  .then((u) => console.log(`${email} (${u.uid}) is now admin on ${projectId}.`))
  .catch((err) => { console.error(err.message); process.exit(1); });
