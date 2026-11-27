import 'dotenv/config';
import { randomBytes, randomUUID } from 'crypto';
import express, { type Request, type Response } from 'express';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AccessToken, RoomServiceClient, TrackSource, type ParticipantPermission } from 'livekit-server-sdk';
import { canEndClassroom, canManageClassroom, canPublishScreen, isMeetingCode } from './classroomAuthorization';
import { isValidAnnotationSnapshot } from '../services/screenAnnotationGeometry';

type AuthenticatedRequest = Request & { classroomUser?: { id: string; email?: string; displayName: string } };

const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const livekitUrl = (process.env.LIVEKIT_URL || '').replace(/\/+$/, '');
const livekitApiKey = process.env.LIVEKIT_API_KEY || '';
const livekitApiSecret = process.env.LIVEKIT_API_SECRET || '';

let admin: SupabaseClient | null = null;
if (supabaseUrl && serviceKey) {
  admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

const router = express.Router();
const codeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newMeetingCode(): string {
  const bytes = randomBytes(8);
  return Array.from(bytes, (byte) => codeAlphabet[byte % codeAlphabet.length]).join('').slice(0, 8);
}

function ready(res: Response): SupabaseClient | null {
  if (!admin || !supabaseUrl || !anonKey) {
    res.status(503).json({ error: 'Classroom database is not configured on this server.' });
    return null;
  }
  return admin;
}

function databaseErrorMessage(error: any, fallback: string): string {
  const missingClassroomSchema = ['PGRST205', 'PGRST204', '42P01', '42703'].includes(String(error?.code))
    || /could not find (the )?(table|column).*nexora_classroom/i.test(String(error?.message || ''));
  if (missingClassroomSchema) return 'The NEXORA classroom database schema is missing or stale. Apply supabase/migrations/20261114190000_nexora_live_classroom.sql, then supabase/migrations/20261114210000_nexora_classroom_presentation_studio.sql in Supabase SQL Editor; the scripts reload the API schema cache.';
  return error?.message || fallback;
}

async function authenticate(req: AuthenticatedRequest, res: Response, next: (error?: unknown) => void) {
  const db = ready(res);
  if (!db) return;
  const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return res.status(401).json({ error: 'Sign in to join a classroom.' });
  try {
    const verifier = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await verifier.auth.getUser(token);
    if (error || !data.user) return res.status(401).json({ error: 'Your sign-in has expired. Sign in again.' });
    const metadata = data.user.user_metadata || {};
    req.classroomUser = {
      id: data.user.id, email: data.user.email,
      displayName: String(metadata.full_name || metadata.name || data.user.email?.split('@')[0] || 'NEXORA participant').slice(0, 80)
    };
    next();
  } catch (error) { next(error); }
}

router.use(authenticate);

async function getMembership(db: SupabaseClient, roomId: string, userId: string) {
  const { data, error } = await db.from('nexora_classroom_members')
    .select('classroom_id,user_id,role,joined_at,left_at,hand_raised,can_edit_board,can_edit_code,can_share_screen')
    .eq('classroom_id', roomId).eq('user_id', userId).is('left_at', null).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? normalizeMembership(data) : null;
}

function normalizeMembership(data: any) {
  return {
    ...data,
    userId: data.user_id,
    leftAt: data.left_at,
    canShareScreen: Boolean(data.can_share_screen),
    canEditBoard: Boolean(data.can_edit_board),
    canEditCode: Boolean(data.can_edit_code)
  };
}

router.post('/', async (req: AuthenticatedRequest, res: Response) => {
  const db = ready(res); if (!db) return;
  const user = req.classroomUser!;
  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 100) : '';
  if (!title) return res.status(400).json({ error: 'Give your classroom a name.' });
  try {
    let room: any;
    for (let attempt = 0; attempt < 4; attempt++) {
      const { data, error } = await db.from('nexora_classrooms').insert({
        id: randomUUID(), owner_id: user.id, title, meeting_code: newMeetingCode()
      }).select('*').single();
      if (!error) { room = data; break; }
      if (error.code !== '23505') throw new Error(error.message);
    }
    if (!room) throw new Error('Could not allocate a unique meeting code. Try again.');
    const { error: memberError } = await db.from('nexora_classroom_members').insert({
      classroom_id: room.id, user_id: user.id, role: 'host'
    });
    if (memberError) {
      await db.from('nexora_classrooms').delete().eq('id', room.id);
      throw new Error(memberError.message);
    }
    const { error: presentationError } = await db.from('nexora_classroom_presentations').upsert({
      classroom_id: room.id, presenter_id: null, mode: 'meeting', board_id: null, share_token: null
    }, { onConflict: 'classroom_id' });
    if (presentationError) {
      await db.from('nexora_classrooms').delete().eq('id', room.id);
      throw new Error(presentationError.message);
    }
    return res.status(201).json({ classroom: room, membership: { role: 'host' }, invitePath: `/classroom/${encodeURIComponent(room.meeting_code)}` });
  } catch (error: any) { return res.status(500).json({ error: databaseErrorMessage(error, 'Could not create the classroom.') }); }
});

router.post('/join', async (req: AuthenticatedRequest, res: Response) => {
  const db = ready(res); if (!db) return;
  const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
  if (!isMeetingCode(code)) return res.status(400).json({ error: 'Enter a valid 8-character meeting code.' });
  try {
    const { data: room, error } = await db.from('nexora_classrooms').select('*').eq('meeting_code', code).maybeSingle();
    if (error) throw new Error(error.message);
    if (!room || room.status !== 'active') return res.status(404).json({ error: 'This classroom is not available. Check the code or ask the host.' });
    if (room.is_locked) return res.status(403).json({ error: 'This classroom is locked by the host.' });
    const userId = req.classroomUser!.id;
    const active = await getMembership(db, room.id, userId);
    let member = active;
    if (!member) {
      const { data: prior, error: priorError } = await db.from('nexora_classroom_members')
        .select('role').eq('classroom_id', room.id).eq('user_id', userId).maybeSingle();
      if (priorError) throw new Error(priorError.message);
      const { data, error: memberError } = await db.from('nexora_classroom_members').upsert({
        classroom_id: room.id, user_id: userId, role: prior?.role || 'student', left_at: null
      }, { onConflict: 'classroom_id,user_id' }).select('classroom_id,user_id,role,joined_at,left_at,hand_raised,can_edit_board,can_edit_code,can_share_screen').single();
      if (memberError) throw new Error(memberError.message);
      member = normalizeMembership(data);
    }
    return res.json({ classroom: room, membership: member });
  } catch (error: any) { return res.status(500).json({ error: databaseErrorMessage(error, 'Could not join the classroom.') }); }
});

router.get('/:id', async (req: AuthenticatedRequest, res: Response) => {
  const db = ready(res); if (!db) return;
  try {
    const member = await getMembership(db, String(req.params.id), req.classroomUser!.id);
    if (!member) return res.status(403).json({ error: 'Join this classroom before requesting its details.' });
    const [roomResult, memberResult, presentationResult, chatResult] = await Promise.all([
      db.from('nexora_classrooms').select('*').eq('id', req.params.id).maybeSingle(),
      db.from('nexora_classroom_members').select('user_id,role,joined_at,hand_raised,can_edit_board,can_edit_code,can_share_screen').eq('classroom_id', req.params.id).is('left_at', null),
      db.from('nexora_classroom_presentations').select('*').eq('classroom_id', req.params.id).maybeSingle(),
      db.from('nexora_classroom_chat').select('id,user_id,display_name,content,created_at').eq('classroom_id', req.params.id).order('created_at', { ascending: true }).limit(100)
    ]);
    const queryError = roomResult.error || memberResult.error || presentationResult.error || chatResult.error;
    if (queryError) throw new Error(queryError.message);
    const room = roomResult.data;
    if (!room) return res.status(404).json({ error: 'Classroom not found.' });
    return res.json({ classroom: room, membership: member, members: memberResult.data || [], presentation: presentationResult.data || null, chat: chatResult.data || [] });
  } catch (error: any) { return res.status(500).json({ error: databaseErrorMessage(error, 'Could not load classroom details.') }); }
});

router.post('/:id/token', async (req: AuthenticatedRequest, res: Response) => {
  const db = ready(res); if (!db) return;
  if (!livekitUrl || !livekitApiKey || !livekitApiSecret) {
    return res.status(503).json({ error: 'Self-hosted LiveKit is not configured. Set LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET on the server.' });
  }
  try {
    const roomId = String(req.params.id);
    const [member, roomResult] = await Promise.all([
      getMembership(db, roomId, req.classroomUser!.id),
      db.from('nexora_classrooms').select('id,title,status').eq('id', roomId).maybeSingle()
    ]);
    if (!member) return res.status(403).json({ error: 'Join the classroom before connecting media.' });
    if (roomResult.error || !roomResult.data || roomResult.data.status !== 'active') return res.status(404).json({ error: 'This classroom has ended or no longer exists.' });
    const room = roomResult.data;
    const token = new AccessToken(livekitApiKey, livekitApiSecret, {
      identity: req.classroomUser!.id,
      name: req.classroomUser!.displayName,
      ttl: '10m',
      metadata: JSON.stringify({ classroomId: roomId, role: member.role })
    });
    const allowedSources = canPublishScreen(member, req.classroomUser!.id)
      ? [TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO]
      : [TrackSource.CAMERA, TrackSource.MICROPHONE];
    token.addGrant({ roomJoin: true, room: roomId, canPublishSources: allowedSources, canSubscribe: true, canPublishData: true });
    return res.json({ url: livekitUrl, token: await token.toJwt(), roomName: room.title });
  } catch (error: any) { return res.status(500).json({ error: error?.message || 'Could not create media credentials.' }); }
});

router.post('/:id/leave', async (req: AuthenticatedRequest, res: Response) => {
  const db = ready(res); if (!db) return;
  try {
    const roomId = String(req.params.id); const userId = req.classroomUser!.id;
    const member = await getMembership(db, roomId, userId);
    if (!member) return res.status(403).json({ error: 'You are not an active classroom member.' });
    if (member.role === 'host') return res.status(409).json({ error: 'The host must end the classroom or transfer host first.' });
    const { error } = await db.from('nexora_classroom_members').update({ left_at: new Date().toISOString(), hand_raised: false }).eq('classroom_id', roomId).eq('user_id', userId);
    if (error) throw new Error(error.message);
    return res.json({ left: true });
  } catch (error: any) { return res.status(500).json({ error: error?.message || 'Could not leave the classroom.' }); }
});

router.post('/:id/end', async (req: AuthenticatedRequest, res: Response) => {
  const db = ready(res); if (!db) return;
  try {
    const roomId = String(req.params.id); const member = await getMembership(db, roomId, req.classroomUser!.id);
    if (!canEndClassroom(member, req.classroomUser!.id)) return res.status(403).json({ error: 'Only the classroom host can end this room.' });
    const [{ error }, { error: presentationError }] = await Promise.all([
      db.from('nexora_classrooms').update({ status: 'ended', ended_at: new Date().toISOString() }).eq('id', roomId).eq('status', 'active'),
      db.from('nexora_classroom_presentations').upsert({ classroom_id: roomId, presenter_id: null, mode: 'meeting', board_id: null, scene_id: null, updated_at: new Date().toISOString() }, { onConflict: 'classroom_id' })
    ]);
    if (error) throw new Error(error.message);
    if (presentationError) throw new Error(presentationError.message);
    if (livekitUrl && livekitApiKey && livekitApiSecret) {
      const service = new RoomServiceClient(livekitUrl, livekitApiKey, livekitApiSecret);
      await service.deleteRoom(roomId).catch((error) => console.warn('LiveKit room cleanup failed:', error?.message));
    }
    return res.json({ ended: true });
  } catch (error: any) { return res.status(500).json({ error: error?.message || 'Could not end the classroom.' }); }
});

router.patch('/:id/lock', async (req: AuthenticatedRequest, res: Response) => {
  const db = ready(res); if (!db) return;
  if (typeof req.body?.locked !== 'boolean') return res.status(400).json({ error: 'Lock state must be true or false.' });
  try {
    const roomId = String(req.params.id); const member = await getMembership(db, roomId, req.classroomUser!.id);
    if (!canEndClassroom(member, req.classroomUser!.id)) return res.status(403).json({ error: 'Only the classroom host can lock or unlock this room.' });
    const { error } = await db.from('nexora_classrooms').update({ is_locked: req.body.locked }).eq('id', roomId).eq('status', 'active');
    if (error) throw new Error(error.message);
    return res.json({ locked: req.body.locked });
  } catch (error: any) { return res.status(500).json({ error: error?.message || 'Could not update classroom lock.' }); }
});

router.patch('/:id/members/:userId/role', async (req: AuthenticatedRequest, res: Response) => {
  const db = ready(res); if (!db) return;
  const role = req.body?.role;
  if (role !== 'teacher' && role !== 'student') return res.status(400).json({ error: 'Choose teacher or student.' });
  try {
    const roomId = String(req.params.id); const actorId = req.classroomUser!.id;
    const actor = await getMembership(db, roomId, actorId);
    if (!canEndClassroom(actor, actorId)) return res.status(403).json({ error: 'Only the classroom host can change participant roles.' });
    const targetId = String(req.params.userId);
    if (targetId === actorId) return res.status(409).json({ error: 'The host role cannot be changed here.' });
    const target = await getMembership(db, roomId, targetId);
    if (!target) return res.status(404).json({ error: 'Active classroom participant not found.' });
    const { error } = await db.from('nexora_classroom_members').update({ role, can_share_screen: false, can_edit_board: false, can_edit_code: false }).eq('classroom_id', roomId).eq('user_id', targetId);
    if (error) throw new Error(error.message);
    if (livekitUrl && livekitApiKey && livekitApiSecret) {
      const grants: Partial<ParticipantPermission> = {
        canPublish: true, canSubscribe: true, canPublishData: role === 'teacher',
        canPublishSources: role === 'teacher'
          ? [TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO]
          : [TrackSource.CAMERA, TrackSource.MICROPHONE]
      };
      const service = new RoomServiceClient(livekitUrl, livekitApiKey, livekitApiSecret);
      await service.updateParticipant(roomId, targetId, undefined, grants)
        .catch((error) => console.warn('LiveKit participant permission refresh deferred until reconnect:', error?.message));
    }
    return res.json({ userId: targetId, role });
  } catch (error: any) { return res.status(500).json({ error: error?.message || 'Could not change participant role.' }); }
});

router.patch('/:id/members/:userId/code-access', async (req: AuthenticatedRequest, res: Response) => {
  const db = ready(res); if (!db) return;
  if (typeof req.body?.canEdit !== 'boolean') return res.status(400).json({ error: 'Code access must be true or false.' });
  try {
    const roomId = String(req.params.id); const actorId = req.classroomUser!.id;
    const actor = await getMembership(db, roomId, actorId);
    if (!canEndClassroom(actor, actorId)) return res.status(403).json({ error: 'Only the classroom host can grant or revoke shared code editing.' });
    const targetId = String(req.params.userId);
    const target = await getMembership(db, roomId, targetId);
    if (!target || target.role === 'host') return res.status(404).json({ error: 'Active non-host classroom participant not found.' });
    const { error } = await db.from('nexora_classroom_members').update({ can_edit_code: req.body.canEdit }).eq('classroom_id', roomId).eq('user_id', targetId);
    if (error) throw new Error(error.message);
    return res.json({ userId: targetId, canEditCode: req.body.canEdit });
  } catch (error: any) { return res.status(500).json({ error: error?.message || 'Could not update code editing access.' }); }
});

router.patch('/:id/members/:userId/board-access', async (req: AuthenticatedRequest, res: Response) => {
  const db = ready(res); if (!db) return;
  if (typeof req.body?.canEdit !== 'boolean') return res.status(400).json({ error: 'Board access must be true or false.' });
  try {
    const roomId = String(req.params.id); const actorId = req.classroomUser!.id;
    const actor = await getMembership(db, roomId, actorId);
    if (!canEndClassroom(actor, actorId)) return res.status(403).json({ error: 'Only the classroom host can grant or revoke Smart Board editing.' });
    const targetId = String(req.params.userId);
    const target = await getMembership(db, roomId, targetId);
    if (!target || target.role === 'host') return res.status(404).json({ error: 'Active non-host classroom participant not found.' });
    const { data: presentation, error: presentationError } = await db.from('nexora_classroom_presentations')
      .select('mode,board_permission_mode').eq('classroom_id', roomId).maybeSingle();
    if (presentationError) throw new Error(presentationError.message);
    if (presentation?.mode !== 'smartboard' || presentation.board_permission_mode !== 'collaborative') {
      return res.status(409).json({ error: 'Set Board access to Collaborative before granting individual edit access.' });
    }
    const { error } = await db.from('nexora_classroom_members').update({ can_edit_board: req.body.canEdit })
      .eq('classroom_id', roomId).eq('user_id', targetId).is('left_at', null);
    if (error) throw new Error(error.message);
    return res.json({ userId: targetId, canEditBoard: req.body.canEdit });
  } catch (error: any) { return res.status(500).json({ error: error?.message || 'Could not update Smart Board editing access.' }); }
});

router.patch('/:id/presentation', async (req: AuthenticatedRequest, res: Response) => {
  const db = ready(res); if (!db) return;
  try {
    const roomId = String(req.params.id); const member = await getMembership(db, roomId, req.classroomUser!.id);
    if (!canManageClassroom(member, req.classroomUser!.id)) return res.status(403).json({ error: 'Only a teacher or host can change the presentation.' });
    const mode = req.body?.mode;
    const boardId = typeof req.body?.boardId === 'string' ? req.body.boardId : null;
    const shareToken = typeof req.body?.shareToken === 'string' ? req.body.shareToken : null;
    if (!['meeting', 'smartboard', 'code', 'screen'].includes(mode) || mode === 'smartboard' && !boardId) return res.status(400).json({ error: 'Choose a valid classroom presentation mode.' });
    if (mode === 'smartboard') {
      const { data: board, error: boardError } = await db.from('nexora_whiteboards')
        .select('id,owner_id').eq('id', boardId).maybeSingle();
      if (boardError) throw new Error(boardError.message);
      if (!board || board.owner_id !== req.classroomUser!.id) {
        return res.status(403).json({ error: 'Only the owner of a saved Smart Board can present it in this classroom.' });
      }
    }
    const { data: previous, error: previousError } = await db.from('nexora_classroom_presentations')
      .select('version').eq('classroom_id', roomId).maybeSingle();
    if (previousError) throw new Error(previousError.message);
    const { data, error } = await db.from('nexora_classroom_presentations').upsert({
      classroom_id: roomId, presenter_id: mode === 'meeting' ? null : req.classroomUser!.id,
      mode, board_id: mode === 'smartboard' ? boardId : null, share_token: mode === 'smartboard' ? shareToken : null,
      scene_id: typeof req.body?.sceneId === 'string' ? req.body.sceneId.slice(0, 120) : null,
      version: Number(previous?.version || 0) + 1,
      ...(mode === 'screen' ? { annotation_state: [], annotation_version: 0 } : {}),
      updated_at: new Date().toISOString()
    }, { onConflict: 'classroom_id' }).select('*').single();
    if (error) throw new Error(error.message);
    return res.json({ presentation: data });
  } catch (error: any) { return res.status(500).json({ error: error?.message || 'Could not update presentation state.' }); }
});

router.patch('/:id/board-permissions', async (req: AuthenticatedRequest, res: Response) => {
  const db = ready(res); if (!db) return;
  const mode = req.body?.boardPermissionMode;
  if (!['teacher_only', 'view_only', 'collaborative'].includes(mode)) return res.status(400).json({ error: 'Choose a valid board access mode.' });
  try {
    const roomId = String(req.params.id); const userId = req.classroomUser!.id;
    const member = await getMembership(db, roomId, userId);
    if (!canEndClassroom(member, userId)) return res.status(403).json({ error: 'Only the classroom host can change Smart Board permissions.' });
    const { data: current, error: readError } = await db.from('nexora_classroom_presentations').select('mode').eq('classroom_id', roomId).maybeSingle();
    if (readError) throw new Error(readError.message);
    if (current?.mode !== 'smartboard') return res.status(409).json({ error: 'Start presenting the Smart Board before changing its access mode.' });
    const { error } = await db.from('nexora_classroom_presentations').update({ board_permission_mode: mode, updated_at: new Date().toISOString() }).eq('classroom_id', roomId);
    if (error) throw new Error(error.message);
    return res.json({ boardPermissionMode: mode });
  } catch (error: any) { return res.status(500).json({ error: error?.message || 'Could not update Smart Board permissions.' }); }
});

router.patch('/:id/code', async (req: AuthenticatedRequest, res: Response) => {
  const db = ready(res); if (!db) return;
  const { language, source, stdin, stdout, stderr, status, diagnostics } = req.body || {};
  const expectedVersion = Number(req.body?.expectedVersion);
  if (!['c', 'cpp', 'python'].includes(language) || typeof source !== 'string' || source.length > 40000 || typeof stdin !== 'string' || stdin.length > 10000 || typeof stdout !== 'string' || stdout.length > 32000 || typeof stderr !== 'string' || stderr.length > 32000 || typeof status !== 'string' || status.length > 40 || typeof diagnostics !== 'string' || diagnostics.length > 12000 || (req.body?.ai_enabled !== undefined && typeof req.body.ai_enabled !== 'boolean') || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
    return res.status(400).json({ error: 'The shared code state is invalid or too large.' });
  }
  try {
    const roomId = String(req.params.id); const userId = req.classroomUser!.id;
    const { data: classroom, error: classroomError } = await db.from('nexora_classrooms').select('status').eq('id', roomId).maybeSingle();
    if (classroomError) throw new Error(classroomError.message);
    if (!classroom || classroom.status !== 'active') return res.status(409).json({ error: 'This classroom session has ended.' });
    const member = await getMembership(db, roomId, userId);
    if (!canManageClassroom(member, userId) && !member?.can_edit_code) return res.status(403).json({ error: 'Only the teacher or a participant granted code control may update shared code.' });
    const { data: current, error: readError } = await db.from('nexora_classroom_presentations').select('mode,presenter_id,code_version,code_state').eq('classroom_id', roomId).maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!current || current.mode !== 'code' || (!canManageClassroom(member, userId) && current.presenter_id !== userId && !member?.can_edit_code)) return res.status(409).json({ error: 'Code changes are only accepted from a teacher, the active presenter, or a participant with code control.' });
    if (Number(current.code_version || 0) !== expectedVersion) return res.status(409).json({ error: 'The shared code changed elsewhere. Reload the latest version.' });
    const teacherControls = canManageClassroom(member, userId);
    const previousCode = current.code_state && typeof current.code_state === 'object' ? current.code_state : {};
    const requestedAiEnabled = req.body?.ai_enabled === true;
    if (!teacherControls && (language !== previousCode.language || stdin !== (previousCode.stdin ?? '') || requestedAiEnabled !== (previousCode.ai_enabled === true))) {
      return res.status(403).json({ error: 'Only a classroom teacher or host can change the shared language, program input, or AI availability.' });
    }
    const code = { language, source, stdin, stdout, stderr, status, diagnostics, ai_enabled: teacherControls ? req.body?.ai_enabled === true : previousCode.ai_enabled === true };
    const { data, error } = await db.from('nexora_classroom_presentations').update({ code_state: code, code_version: expectedVersion + 1, updated_at: new Date().toISOString() }).eq('classroom_id', roomId).eq('code_version', expectedVersion).select('code_state,code_version').maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return res.status(409).json({ error: 'The shared code changed elsewhere. Reload the latest version.' });
    return res.json({ code: data.code_state, version: data.code_version });
  } catch (error: any) { return res.status(500).json({ error: error?.message || 'Could not save shared code.' }); }
});

router.patch('/:id/annotations', async (req: AuthenticatedRequest, res: Response) => {
  const db = ready(res); if (!db) return;
  const annotations = req.body?.annotations;
  if (!isValidAnnotationSnapshot(annotations)) {
    return res.status(400).json({ error: 'Annotation snapshot is too large or malformed.' });
  }
  const expectedVersion = Number(req.body?.expectedVersion);
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) return res.status(400).json({ error: 'Annotation version is required.' });
  try {
    const roomId = String(req.params.id); const userId = req.classroomUser!.id;
    const member = await getMembership(db, roomId, userId);
    if (!canManageClassroom(member, userId)) return res.status(403).json({ error: 'Only a host or teacher can publish screen annotations.' });
    const { data: current, error: readError } = await db.from('nexora_classroom_presentations')
      .select('mode,presenter_id,annotation_version,annotation_state').eq('classroom_id', roomId).maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!current || current.mode !== 'screen' || current.presenter_id !== userId) return res.status(409).json({ error: 'You must be the active screen presenter to annotate.' });
    if (Number(current.annotation_version) !== expectedVersion) return res.status(409).json({ error: 'Annotations changed elsewhere. Reload the latest presentation state.', annotations: current.annotation_state, version: current.annotation_version });
    const { data, error } = await db.from('nexora_classroom_presentations')
      .update({ annotation_state: annotations, annotation_version: expectedVersion + 1, updated_at: new Date().toISOString() })
      .eq('classroom_id', roomId).eq('annotation_version', expectedVersion)
      .select('annotation_state,annotation_version').maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return res.status(409).json({ error: 'Annotations changed elsewhere. Reload the latest presentation state.' });
    return res.json({ annotations: data.annotation_state, version: data.annotation_version });
  } catch (error: any) { return res.status(500).json({ error: error?.message || 'Could not save screen annotations.' }); }
});

router.post('/:id/chat', async (req: AuthenticatedRequest, res: Response) => {
  const db = ready(res); if (!db) return;
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  if (!content || content.length > 2000) return res.status(400).json({ error: 'Messages must contain 1–2000 characters.' });
  try {
    const roomId = String(req.params.id); const member = await getMembership(db, roomId, req.classroomUser!.id);
    if (!member) return res.status(403).json({ error: 'Join the classroom before chatting.' });
    const { data, error } = await db.from('nexora_classroom_chat').insert({
      classroom_id: roomId, user_id: req.classroomUser!.id,
      display_name: req.classroomUser!.displayName, content
    }).select('id,user_id,display_name,content,created_at').single();
    if (error) throw new Error(error.message);
    return res.status(201).json({ message: data });
  } catch (error: any) { return res.status(500).json({ error: error?.message || 'Could not send classroom message.' }); }
});

router.patch('/:id/hand', async (req: AuthenticatedRequest, res: Response) => {
  const db = ready(res); if (!db) return;
  if (typeof req.body?.raised !== 'boolean') return res.status(400).json({ error: 'Hand state must be true or false.' });
  try {
    const roomId = String(req.params.id); const member = await getMembership(db, roomId, req.classroomUser!.id);
    if (!member) return res.status(403).json({ error: 'Join this classroom before raising your hand.' });
    const { error } = await db.from('nexora_classroom_members').update({ hand_raised: req.body.raised }).eq('classroom_id', roomId).eq('user_id', req.classroomUser!.id);
    if (error) throw new Error(error.message);
    return res.json({ handRaised: req.body.raised });
  } catch (error: any) { return res.status(500).json({ error: error?.message || 'Could not update hand state.' }); }
});

export function createClassroomRouter() { return router; }
