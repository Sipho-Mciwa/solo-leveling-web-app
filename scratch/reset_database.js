// Fresh start: keep ONE user profile's basic info, wipe all activity data and
// progression.
//
//   KEEP   users/<KEEP_UID>: identity + body fields (name, email, DOB, sex,
//          height, weight, hunterId, jobClass). Progression is reset.
//   RESET  xp=0, level=1, rank='E', streakCount=0, lastActiveDate=null, and
//          legacy progression fields (titles, activeTitle, recoverCount) are removed.
//   DELETE every other user doc, and every doc in the activity collections.
//   KEEP   `quests` (the 4 default quest templates — app config, not activity).
//
// Does not touch Firebase Auth. Defaults to a dry run. --apply first writes a
// full JSON backup of everything it will change to scratch/backups/, then writes.
//
//   node scratch/reset_database.js
//   node scratch/reset_database.js --apply

const fs = require('fs');
const path = require('path');
const { db, auth } = require('../backend/config/firebase');
const { FieldValue } = require('../backend/node_modules/firebase-admin/lib/firestore');

const APPLY = process.argv.includes('--apply');
const KEEP_UID = 'Ng82vlN0bIMVIXdg9DIuH98NzJy2';
const WIPE_COLLECTIONS = [
  'dailyQuests', 'dailyChallenges', 'penaltyQuests', 'weekendBossChallenges',
  'bossQuests', 'processedActivities', 'aiCache', 'aiEventCache',
];
const BASIC_FIELDS = ['email', 'firstName', 'lastName', 'dateOfBirth', 'sex', 'height', 'weight', 'hunterId', 'jobClass'];

async function main() {
  console.log(APPLY ? '*** APPLY MODE ***' : '*** DRY RUN (pass --apply to write) ***');

  // Safety: the kept profile must exist and must be a real Auth account.
  const keepRef = db.collection('users').doc(KEEP_UID);
  const keepSnap = await keepRef.get();
  if (!keepSnap.exists) throw new Error(`users/${KEEP_UID} not found — aborting`);
  await auth.getUser(KEEP_UID); // throws if no such Auth user

  const keep = keepSnap.data();
  const basics = {};
  for (const f of BASIC_FIELDS) if (keep[f] !== undefined) basics[f] = keep[f];
  const staleFields = Object.keys(keep).filter((k) => !BASIC_FIELDS.includes(k));
  console.log(`[keep] users/${KEEP_UID} basics:`, JSON.stringify(basics));
  console.log(`[reset] fields reset/removed: ${staleFields.join(', ')}`);

  const backup = { takenAt: new Date().toISOString(), keptUser: { id: KEEP_UID, data: keep }, deletedUsers: [], collections: {} };
  const toDelete = [];

  const usersSnap = await db.collection('users').get();
  for (const d of usersSnap.docs) {
    if (d.id === KEEP_UID) continue;
    console.log(`[delete user] users/${d.id} (${d.data().email})`);
    backup.deletedUsers.push({ id: d.id, data: d.data() });
    toDelete.push(d.ref);
  }
  for (const col of WIPE_COLLECTIONS) {
    const snap = await db.collection(col).get();
    console.log(`[wipe] ${col}: ${snap.size} docs`);
    backup.collections[col] = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
    toDelete.push(...snap.docs.map((d) => d.ref));
  }
  for (const ref of [keepRef, ...toDelete.filter((r) => r.parent.id === 'users')]) {
    const subs = await ref.listCollections();
    if (subs.length) console.log(`[warn] ${ref.path} has subcollections: ${subs.map((s) => s.id).join(', ')} (not touched)`);
  }

  console.log(`Total: ${toDelete.length} docs to delete, 1 user profile reset.`);
  if (!APPLY) return;

  const file = path.join(__dirname, 'backups', `db-backup-${backup.takenAt.replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(backup, null, 2));
  console.log(`Backup written: ${file}`);

  for (let i = 0; i < toDelete.length; i += 400) {
    const batch = db.batch();
    toDelete.slice(i, i + 400).forEach((r) => batch.delete(r));
    await batch.commit();
  }

  const reset = { xp: 0, level: 1, rank: 'E', streakCount: 0, lastActiveDate: null };
  for (const f of staleFields) if (!(f in reset)) reset[f] = FieldValue.delete();
  await keepRef.update(reset);
  console.log('Done.');
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
