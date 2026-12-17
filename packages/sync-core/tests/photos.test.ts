import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyStorage, isPhotoId, photoPath } from '../src/photos.ts';

const FAM = '0b6f2c1e-1111-4222-8333-444455556666';

test('보관함 경로: 가족 폴더/사진.jpg, 이상한 값은 거부', () => {
  assert.equal(photoPath(FAM, 'abc_1-2'), `${FAM}/abc_1-2.jpg`);
  assert.throws(() => photoPath(FAM, '../x'));
  assert.throws(() => photoPath('../other', 'abc'));
  assert.throws(() => photoPath(FAM, ''));
  assert.equal(isPhotoId('a'.repeat(65)), false);
});

test('Storage 응답 구분', () => {
  assert.equal(classifyStorage(200, ''), 'ok');
  assert.equal(classifyStorage(400, '{"statusCode":"404","error":"Bucket not found","message":"Bucket not found"}'), 'no_bucket');
  assert.equal(classifyStorage(404, '{"message":"Bucket not found"}'), 'no_bucket');
  assert.equal(classifyStorage(400, '{"statusCode":"409","error":"Duplicate","message":"The resource already exists"}'), 'exists');
  assert.equal(classifyStorage(400, '{"statusCode":"404","error":"not_found","message":"Object not found"}'), 'not_found');
  assert.equal(classifyStorage(403, '{"message":"new row violates row-level security policy"}'), 'unauthorized');
  assert.equal(classifyStorage(500, 'oops'), 'server');
});
