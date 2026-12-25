// One-off: raise the default daily quest targets to 100 reps (Push-ups,
// Sit-ups, Squats) and 10 km (Running).
//
// DEFAULT_QUESTS in questService.js only seeds an EMPTY quests collection, so
// the existing `default_*` template docs in Firestore must be updated
// directly. Today's already-generated dailyQuests (which snapshot
// baseTarget/currentTarget at generation time) are updated too, but only the
// incomplete ones — a completed quest is history and is left alone.
//
// Defaults to a dry run. Pass --apply to write.
//   node scratch/update_default_quest_targets.js
//   node scratch/update_default_quest_targets.js --apply

const { db } = require('../backend/config/firebase');

const APPLY = process.argv.includes('--apply');
const TARGETS = {
  default_push_ups: 100,
  default_sit_ups: 100,
  default_squats: 100,
  default_running: 10,
};

async function main() {
  console.log(APPLY ? '*** APPLY MODE ***' : '*** DRY RUN (pass --apply to write) ***');
  const batch = db.batch();
  let writes = 0;

  for (const [id, target] of Object.entries(TARGETS)) {
    const ref = db.collection('quests').doc(id);
    const snap = await ref.get();
    if (!snap.exists) { console.log(`[template] ${id}: not found, skipping`); continue; }
    console.log(`[template] ${id}: targetValue ${snap.data().targetValue} -> ${target}`);
    batch.update(ref, { targetValue: target });
    writes++;
  }

  const today = new Date().toISOString().split('T')[0];
  const dqSnap = await db.collection('dailyQuests').where('date', '==', today).get();
  for (const doc of dqSnap.docs) {
    const d = doc.data();
    const target = TARGETS[d.questId];
    if (target === undefined || d.completed) continue;
    console.log(`[today] ${doc.id}: ${d.currentTarget} -> ${target} (progress ${d.currentValue} kept)`);
    batch.update(doc.ref, { baseTarget: target, currentTarget: target });
    writes++;
  }

  console.log(`${writes} write(s) ${APPLY ? 'applying' : 'planned'}.`);
  if (APPLY && writes) await batch.commit();
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
