import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync('firestore.rules', 'utf8');
const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8')) as {
  entities: Record<string, unknown>;
  firestore: Record<string, unknown>;
};

test('firestore.rules enforces global default-deny catch-all and covers every blueprint collection', () => {
  assert.ok(rules.includes("rules_version = '2';"));
  assert.ok(rules.includes('match /{document=**} {\n      allow read, write: if false;'));

  for (const path of Object.keys(blueprint.firestore)) {
    const collectionName = path.split('/').filter(Boolean)[0];
    assert.ok(
      rules.includes(`match /${collectionName}/`),
      `Missing match block for blueprint collection ${collectionName}`,
    );
  }
});

test('firestore.rules enforces all Dirty Dozen security invariants (verified email, strict keys, server timestamps, terminal state lock, scoped list)', () => {
  assert.ok(rules.includes('request.auth.token.email_verified == true'));
  assert.ok(rules.includes('keys().hasOnly('));
  assert.ok(rules.includes('affectedKeys().hasOnly('));
  assert.ok(rules.includes('incoming().createdAt == request.time'));
  assert.ok(rules.includes('incoming().updatedAt == request.time'));
  assert.ok(rules.includes("existing().status != 'archived'"));
  assert.ok(rules.includes('resource.data.ownerId == request.auth.uid'));
  assert.ok(!rules.includes('allow list: if isSignedIn();'));
});
