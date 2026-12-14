import { manifest, load } from './inputs.mjs';
import assert from 'node:assert/strict';
import { verify, phaseFixture, engineVersion } from './engine.mjs';

const output = { playwright: engineVersion, node: process.version, samples: manifest.length };
for (const options of [{}, { lastHeader: 'x-playwright-checkpoint' }]) {
  const total = { entries: 0, checked: 0, external: 0, modifiedProbes: 0,
    phasedChecks: 0, counts: {}, repositories: {}, observations: [] };
  for (const item of manifest) {
    const har = await load(item);
    const { report, checked, skipped } = await verify(har, options, 'fixture ' + item.id);
    total.entries += report.total;
    total.checked += checked;
    total.external += skipped;
    total.modifiedProbes += report.modifiedProbes;
    const repo = total.repositories[item.repo] ??= { files: 0, rows: 0, changed: 0, pending: 0 };
    repo.files++; repo.rows += report.total;
    repo.changed += report.counts.changed || 0;
    repo.pending += report.counts.pending || 0;
    for (const [key, n] of Object.entries(report.counts)) total.counts[key] = (total.counts[key] || 0) + n;
    if (report.plan) {
      const phased = phaseFixture(har, report.plan);
      const second = await verify(phased, options, 'phased ' + item.id);
      total.phasedChecks += second.checked;
      assert.deepEqual(second.report.results.filter(r => r.recorded !== -1 &&
        !['same','equivalent','redirect'].includes(r.kind)).map(r => r.id), report.plan.remainingCompleted);
      assert.equal(second.report.counts.pending || 0, report.plan.pendingAfter);
    }
    const changed = report.results.filter(r => r.kind === 'changed');
    const pending = report.results.filter(r => r.kind === 'pending');
    const omitted = report.results.filter(r => r.kind === 'omitted');
    if (changed.length || pending.length || omitted.length) total.observations.push({
      ...(omitted.length ? { omitted: omitted.map(r=>({ from:r.id, missingAt:r.missingAt })) } : {}),
      fixture: item.id, changed: changed.map(r => ({ from: r.id, to: r.first, fields: r.differences })),
      pending: pending.map(r => r.id), plan: report.plan
    });
  }
  assert.equal(total.checked + total.external + (total.counts.omitted || 0), total.entries);
  output[options.lastHeader ? 'lastCheckpoint' : 'recorded'] = total;
}
console.log(JSON.stringify(output, null, 2));
