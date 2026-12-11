import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SEED_UNIVERSITIES } from './seedData';
import { getUniversityCampusVisual, UNIVERSITY_CAMPUS_IMAGES } from './campusImages';

test('every seeded Ethiopian university has a unique, existing campus photo', () => {
  const seenSrcs = new Set<string>();

  for (const univ of SEED_UNIVERSITIES) {
    const visual = getUniversityCampusVisual(univ);
    assert.ok(visual, `Missing campus photo mapping for ${univ.code} (${univ.name})`);
    assert.ok(
      !seenSrcs.has(visual.src),
      `Duplicate campus photo '${visual.src}' reused for ${univ.code}`,
    );
    seenSrcs.add(visual.src);

    const diskPath = visual.src.startsWith('/assets/')
      ? path.resolve(process.cwd(), 'public', visual.src.slice(1))
      : path.resolve(process.cwd(), visual.src.slice(1));

    assert.ok(
      fs.existsSync(diskPath),
      `Campus image file does not exist on disk for ${univ.code}: ${diskPath}`,
    );
  }
});

test('Dire Dawa University (DDU) and Ambo University (AU) use distinct, correctly assigned campus photos', () => {
  const ddu = UNIVERSITY_CAMPUS_IMAGES.DDU;
  const au = UNIVERSITY_CAMPUS_IMAGES.AU;

  assert.ok(ddu, 'Dire Dawa University (DDU) must have a campus visual');
  assert.ok(au, 'Ambo University (AU) must have a campus visual');
  assert.equal(ddu.src, '/assets/aistudio/image_bab18ea0.png');
  assert.notEqual(au.src, ddu.src);
  assert.match(au.src, /ambo_university_campus_/);
  assert.match(ddu.caption, /Dire Dawa University/);
  assert.match(au.caption, /Ambo University/);
});
