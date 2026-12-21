import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COPY,
  LANGUAGES,
  getCopy,
  getLanguageMeta,
  getLocaleTag,
  isEthiopicLanguage,
  pickLocalized,
} from './i18n';

test('all four Ethiopian platform languages are enabled and expose valid metadata', () => {
  const codes = LANGUAGES.map((l) => l.code);
  assert.deepEqual(codes, ['en', 'am', 'om', 'ti']);
  for (const lang of LANGUAGES) {
    assert.equal(lang.ready, true, `${lang.code} must be ready`);
    assert.ok(lang.nativeLabel.trim().length > 0);
    assert.ok(lang.locale.includes('-'));
  }
  assert.equal(isEthiopicLanguage('am'), true);
  assert.equal(isEthiopicLanguage('ti'), true);
  assert.equal(isEthiopicLanguage('om'), false);
  assert.equal(isEthiopicLanguage('en'), false);
  assert.equal(getLocaleTag('om'), 'om-ET');
  assert.equal(getLocaleTag('ti'), 'ti-ET');
  assert.equal(getLanguageMeta('om').nativeLabel, 'Afaan Oromoo');
  assert.equal(getLanguageMeta('ti').nativeLabel, 'ትግርኛ');
});

test('COPY dictionaries maintain 100% key parity and non-empty translations across en, am, om, ti', () => {
  const baseKeys = Object.keys(COPY.en).sort();
  for (const code of ['am', 'om', 'ti'] as const) {
    const dict = COPY[code];
    assert.deepEqual(Object.keys(dict).sort(), baseKeys, `Key mismatch in COPY.${code}`);
    for (const key of baseKeys) {
      const value = dict[key as keyof typeof dict];
      assert.equal(typeof value, 'string', `COPY.${code}.${key} must be a string`);
      assert.ok(value.trim().length > 0, `COPY.${code}.${key} must not be empty`);
    }
  }
});

test('getCopy and pickLocalized resolve each language cleanly with safe fallback', () => {
  assert.equal(getCopy('en').navCourses, 'Courses');
  assert.equal(getCopy('am').navCourses, 'ኮርሶች');
  assert.equal(getCopy('om').navCourses, 'Koorsiiwwan');
  assert.equal(getCopy('ti').navCourses, 'ኮርሳት');

  assert.equal(
    pickLocalized('om', { en: 'Course', am: 'ኮርስ', om: 'Koorsii', ti: 'ኮርስ' }),
    'Koorsii',
  );
  assert.equal(
    pickLocalized('ti', { en: 'Course', am: 'ኮርስ' }),
    'ኮርስ',
  );
  assert.equal(
    pickLocalized('om', { en: 'Course', am: 'ኮርስ' }),
    'Course',
  );
});
