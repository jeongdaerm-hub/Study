import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeLocal, stripLocal, diffList, type Row } from '@daro/sync-core';
import { applyRemotePhotos, referencedPhotoIds, withPhotoIds, withPhotoIdsList } from '../src/logic/sharedPhotos.ts';
import { contentKey } from '../src/logic/mergePets.ts';
import type { PetDb } from '../src/types.ts';

const log = (photos: string[], extra: Record<string, unknown> = {}) => ({ id: 'l1', petId: 'p1', date: '2026-12-17', time: '09:00', kind: 'note', memo: '', photos, ...extra });

test('사진 참조만 아이디로 공유, 사진 없던 기록은 그대로', () => {
  const plain = log([]);
  assert.equal(withPhotoIds('logs', plain), plain);
  const x = withPhotoIds('logs', log(['idbphoto:a1', 'data:image/jpeg;base64,AA', 'idbphoto:b2']));
  assert.deepEqual((x as unknown as { photoIds: string[] }).photoIds, ['a1', 'b2']);
  assert.equal(withPhotoIds('logs', x), x); // 이미 맞으면 같은 객체
  // 마지막 사진을 지우면 빈 목록으로 (가족 폰에서도 지워지게)
  const cleared = withPhotoIds('logs', { ...x, photos: [] }) as unknown as { photoIds: string[] };
  assert.deepEqual(cleared.photoIds, []);
});

test('프로필 사진: 참조면 아이디, 지우면 빈 값', () => {
  const pet = { id: 'p1', name: '다로', photo: 'idbphoto:z9' };
  const a = withPhotoIds('pets', pet) as { photoId?: string };
  assert.equal(a.photoId, 'z9');
  const { photo: _p, ...noPhoto } = a as Record<string, unknown>;
  assert.equal((withPhotoIds('pets', noPhoto) as { photoId?: string }).photoId, '');
  const never = { id: 'p2', name: '콩' };
  assert.equal(withPhotoIds('pets', never), never);
});

test('두 폰 사이 왕복: 받은 폰은 같은 아이디로 사진을 보고, 다시 보내지 않음', () => {
  const mine = withPhotoIds('logs', log(['idbphoto:a1', 'idbphoto:b2'])) as unknown as Row;
  const shared = stripLocal(mine); // 서버로 가는 값
  assert.equal('photos' in shared, false);
  assert.deepEqual(shared.photoIds, ['a1', 'b2']);
  // 다른 폰 (이 기록이 처음)
  const merged = mergeLocal(shared, undefined, { photos: [] });
  const { row, drop } = applyRemotePhotos('logs', merged, undefined);
  assert.deepEqual(row.photos, ['idbphoto:a1', 'idbphoto:b2']);
  assert.deepEqual(drop, []);
  // 받은 기록을 그 폰에서 저장해도 공유 값은 같음 → 보낼 변경 없음
  const saved = withPhotoIdsList('logs', [row]);
  assert.deepEqual(diffList('logs', [row as Row], saved as Row[]), []);
});

test('가족이 사진 하나를 지움 → 이 폰도 빠지고, 이 폰에만 있던 사진은 유지', () => {
  const local = { ...log(['data:image/jpeg;base64,AA', 'idbphoto:a1', 'idbphoto:b2']), photoIds: ['a1', 'b2'] } as unknown as Row;
  const remote = stripLocal({ ...local, photoIds: ['b2'] } as Row);
  const { row, drop } = applyRemotePhotos('logs', mergeLocal(remote, local, { photos: [] }), local);
  assert.deepEqual(row.photos, ['data:image/jpeg;base64,AA', 'idbphoto:b2']);
  assert.deepEqual(drop, ['idbphoto:a1']);
});

test('옛 버전이 저장한 기록(사진 아이디 없음)은 이 폰 사진 그대로', () => {
  const local = log(['idbphoto:a1']) as unknown as Row;
  const remote = stripLocal({ ...local, memo: '고침' } as Row);
  const { row, drop } = applyRemotePhotos('logs', mergeLocal(remote, local, { photos: [] }), local);
  assert.deepEqual(row.photos, ['idbphoto:a1']);
  assert.deepEqual(drop, []);
});

test('이상한 아이디는 버림 (경로 조작 방지), 최대 10장', () => {
  const ids = ['../x', 'ok_1', 'a/b', ...Array.from({ length: 12 }, (_, i) => `n${i}`)];
  const { row } = applyRemotePhotos('visits', { id: 'v1', photoIds: ids }, undefined);
  const photos = row.photos as string[];
  assert.equal(photos.length, 10);
  assert.ok(photos.every((u) => /^idbphoto:[A-Za-z0-9_-]+$/.test(u)));
  assert.equal(photos[0], 'idbphoto:ok_1');
});

test('프로필 사진: 가족이 바꾸면 새 사진, 지우면 같이 보던 사진만 지움', () => {
  const local = { id: 'p1', name: '다로', photo: 'idbphoto:old', photoId: 'old' } as Row;
  const changed = applyRemotePhotos('pets', { id: 'p1', name: '다로', photoId: 'new' }, local);
  assert.equal(changed.row.photo, 'idbphoto:new');
  assert.deepEqual(changed.drop, ['idbphoto:old']);
  const removed = applyRemotePhotos('pets', { id: 'p1', name: '다로', photoId: '', photo: 'idbphoto:old' }, local);
  assert.equal('photo' in removed.row, false);
  const onlyHere = { id: 'p1', name: '다로', photo: 'data:image/jpeg;base64,AA' } as Row;
  const kept = applyRemotePhotos('pets', { id: 'p1', name: '다로', photoId: '', photo: onlyHere.photo }, onlyHere);
  assert.equal(kept.row.photo, onlyHere.photo);
});

test('기록에 쓰인 사진 아이디 모으기 (중복 한 번)', () => {
  const db = {
    pets: [{ id: 'p1', photo: 'idbphoto:pp' }],
    visits: [{ id: 'v', photos: ['idbphoto:a', 'file:///x.jpg'] }],
    labs: [{ id: 'b' }],
    logs: [{ id: 'l', photos: ['idbphoto:a', 'idbphoto:c'] }],
    vaccines: [], weights: [], schedules: [], feeders: [],
  } as unknown as PetDb;
  assert.deepEqual(referencedPhotoIds(db).sort(), ['a', 'c', 'pp']);
});

test('반려동물 합치기: 사진 아이디만 다른 기록도 같은 기록으로 봄', () => {
  assert.equal(contentKey({ ...log(['idbphoto:a']), photoIds: ['a'] }), contentKey(log([])));
});
