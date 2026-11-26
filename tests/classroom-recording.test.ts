import assert from 'node:assert/strict';
import test from 'node:test';
import { Track } from 'livekit-client';
import { listLiveKitMicrophoneSources, writeRecordingChunks } from '../src/services/classroomRecording';

function fakeTrack(id: string, readyState: MediaStreamTrackState = 'live') {
  return { id, kind: 'audio', readyState } as MediaStreamTrack;
}
function participant(identity: string, track?: MediaStreamTrack, muted = false) {
  const publications = new Map<string, any>();
  if (track) publications.set(track.id, { trackSid: `sid-${track.id}`, source: Track.Source.Microphone, kind: Track.Kind.Audio, isMuted: muted, track: { mediaStreamTrack: track } });
  return { identity, name: identity, audioTrackPublications: publications } as any;
}
function room(remoteParticipants: Map<string, any>, local = participant('teacher')) {
  return { localParticipant: local, remoteParticipants } as any;
}

test('records 50 distinct SFU microphone tracks and detects live joins, replacements, mute, and disconnects', () => {
  const remote = new Map(Array.from({ length: 50 }, (_, index) => [`student-${index}`, participant(`student-${index}`, fakeTrack(`mic-${index}`))]));
  const classroom = room(remote);
  assert.equal(listLiveKitMicrophoneSources(classroom).length, 50);

  remote.set('late-student', participant('late-student', fakeTrack('mic-late')));
  assert.equal(listLiveKitMicrophoneSources(classroom).length, 51);

  remote.set('student-12', participant('student-12', fakeTrack('mic-12-replaced')));
  let sources = listLiveKitMicrophoneSources(classroom);
  assert.equal(sources.length, 51);
  assert.ok(sources.some((source) => source.track.id === 'mic-12-replaced'));
  assert.ok(!sources.some((source) => source.track.id === 'mic-12'));

  remote.set('student-12', participant('student-12', fakeTrack('mic-12-replaced'), true));
  sources = listLiveKitMicrophoneSources(classroom);
  assert.equal(sources.length, 50);
  remote.delete('student-20');
  assert.equal(listLiveKitMicrophoneSources(classroom).length, 49);
});

test('ignores muted and ended tracks and de-duplicates the same MediaStreamTrack', () => {
  const shared = fakeTrack('shared');
  const remote = new Map([
    ['one', participant('one', shared)],
    ['two', participant('two', shared)],
    ['muted', participant('muted', fakeTrack('muted-track'), true)],
    ['ended', participant('ended', fakeTrack('ended-track', 'ended'))]
  ]);
  const sources = listLiveKitMicrophoneSources(room(remote));
  assert.equal(sources.length, 1);
  assert.equal(sources[0].track.id, 'shared');
});

for (const count of [10, 20]) {
  test(`handles ${count} simultaneous synthetic classroom microphone tracks`, () => {
    const remote = new Map(Array.from({ length: count }, (_, index) => [`student-${index}`, participant(`student-${index}`, fakeTrack(`mic-${index}`))]));
    assert.equal(listLiveKitMicrophoneSources(room(remote)).length, count);
  });
}

for (const count of [1, 100, 1000, 5000]) {
  test(`exports ${count} chunks in stable order without IndexedDB cursor callbacks`, async () => {
    const chunks = Array.from({ length: count }, (_, index) => ({ sessionId: 'session', index, data: new Blob([String(index)]) })).reverse();
    const written: string[] = [];
    const bytes = chunks.reduce((total, item) => total + item.data.size, 0);
    const result = await writeRecordingChunks({ write: async (chunk) => { written.push(await chunk.text()); } }, chunks, bytes);
    assert.equal(result, bytes);
    assert.equal(written.length, count);
    assert.equal(written[0], '0');
    assert.equal(written.at(-1), String(count - 1));
  });
}

test('an interrupted export fails before success is reported and does not discard source chunks', async () => {
  const chunks = Array.from({ length: 100 }, (_, index) => ({ sessionId: 'session', index, data: new Blob([String(index)]) }));
  let attempts = 0;
  await assert.rejects(writeRecordingChunks({ write: async () => { attempts += 1; if (attempts === 9) throw new Error('disk full'); } }, chunks, chunks.reduce((sum, item) => sum + item.data.size, 0)), /disk full/);
  assert.equal(chunks.length, 100);
});
