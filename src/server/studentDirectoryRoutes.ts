import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import { createClient, type User } from '@supabase/supabase-js';

const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const verifier = url && anon ? createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
const admin = url && serviceKey ? createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
const router = express.Router();

type DirectoryRequest = Request & { directoryUser?: User };
type Visibility = { avatar: boolean; fullName: boolean; registrationId: boolean; department: boolean; semester: boolean; university: boolean };
const defaultVisibility: Visibility = { avatar: true, fullName: true, registrationId: true, department: true, semester: true, university: true };

function getVisibility(user: User): Visibility {
  const saved = user.app_metadata?.nexora_directory_preferences;
  return Object.fromEntries(Object.keys(defaultVisibility).map((key) => [key, typeof saved?.[key] === 'boolean' ? saved[key] : defaultVisibility[key as keyof Visibility]])) as Visibility;
}

async function authenticate(req: DirectoryRequest, res: Response, next: (error?: unknown) => void) {
  if (!verifier || !admin) return res.status(503).json({ error: 'Student directory server credentials are not configured.' });
  const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return res.status(401).json({ error: 'Sign in to view the student directory.' });
  try {
    const { data, error } = await verifier.auth.getUser(token);
    const profileOnlyUpdate = req.method === 'PUT' && req.path === '/profile';
    if (error || !data.user || (!data.user.email_confirmed_at && !profileOnlyUpdate)) return res.status(401).json({ error: 'Sign in with a confirmed NEXORA account.' });
    req.directoryUser = data.user;
    next();
  } catch (error) { next(error); }
}

router.use(authenticate);

router.get('/', async (req: DirectoryRequest, res: Response) => {
  try {
    const current = req.directoryUser!;
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120).toLowerCase() : '';
    const limit = Math.max(1, Math.min(50, Number(req.query.limit) || 24));
    const offset = Math.max(0, Math.min(10000, Number(req.query.offset) || 0));
    const isAdmin = current.app_metadata?.nexora_directory_admin === true;
    const matches: Array<{ user: User; profile: any; account: any }> = [];

    // Auth is authoritative. Read it page by page and only return confirmed
    // Google identities that have actually signed into NEXORA.
    for (let page = 1; page <= 100; page++) {
      const { data, error } = await admin!.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw error;
      const users = data.users.filter((user) => user.email_confirmed_at && user.last_sign_in_at && user.email);
      if (!data.users.length) break;
      const ids = users.map((user) => user.id);
      const [{ data: profiles, error: profileError }, { data: snapshots, error: snapshotError }] = await Promise.all([
        admin!.from('nexora_messaging_profiles').select('user_id,display_name,avatar_url,student_registration_id,department,directory_visible,directory_avatar_visible,directory_full_name_visible,directory_registration_id_visible,directory_department_visible,directory_semester_visible,directory_university_visible').in('user_id', ids),
        admin!.from('nexora_user_data').select('user_id,payload').in('user_id', ids)
      ]);
      const profileRows = profileError
        ? (await admin!.from('nexora_messaging_profiles').select('user_id,display_name,avatar_url,student_registration_id,department').in('user_id', ids)).data || []
        : profiles || [];
      if (snapshotError) throw snapshotError;
      const profileById = new Map(profileRows.map((row: any) => [row.user_id, row]));
      const accountById = new Map((snapshots || []).map((row: any) => [row.user_id, row.payload || {}]));
      for (const user of users) {
        const profile = profileById.get(user.id) || {};
        const account = accountById.get(user.id) || {};
        const visibility = isAdmin ? { avatar: true, fullName: true, registrationId: true, department: true, semester: true, university: true } : getVisibility(user);
        const profileData = parseSnapshot(account.nexora_user_profile);
        const academicData = parseSnapshot(account[`nexora_academic_profile_${user.id}`]);
        const name = clean(profile.display_name) || clean(user.user_metadata?.full_name) || clean(user.user_metadata?.name) || user.email!.split('@')[0];
        const registrationId = clean(profile.student_registration_id) || clean(profileData.studentId) || clean(user.user_metadata?.student_id);
        const department = clean(profile.department) || clean(profileData.department) || clean(academicData.departmentName) || clean(user.user_metadata?.department);
        const semester = clean(profileData.semester) || clean(academicData.curriculumSemester) || clean(academicData.academicSemester) || clean(user.user_metadata?.semester);
        const university = clean(profileData.university) || clean(user.user_metadata?.university);
        const searchable = [name, user.email, visibility.registrationId && registrationId, visibility.department && department, visibility.semester && semester, visibility.university && university].filter(Boolean).join(' ').toLowerCase();
        if (query && !searchable.includes(query)) continue;
        matches.push({ user: { ...user, user_metadata: { ...user.user_metadata, __directoryName: visibility.fullName ? name : '', __directoryAvatar: visibility.avatar ? (clean(user.user_metadata?.avatar_url) || clean(user.user_metadata?.picture) || clean(profile.avatar_url)) : '' } }, profile: { registrationId: visibility.registrationId ? registrationId : '', department: visibility.department ? department : '', semester: visibility.semester ? semester : '', university: visibility.university ? university : '' }, account });
      }
      if (data.users.length < 1000) break;
    }
    matches.sort((a, b) => String(a.user.email).localeCompare(String(b.user.email)));
    const page = matches.slice(offset, offset + limit).map(({ user, profile }) => ({
      user_id: user.id,
      full_name: user.user_metadata?.__directoryName || '',
      profile_image: user.user_metadata?.__directoryAvatar || '',
      registration_id: profile.registrationId,
      department: profile.department,
      gmail_address: user.email || '',
      semester: profile.semester,
      university: profile.university
    }));
    return res.json({ students: page, total: matches.length, hasMore: offset + page.length < matches.length });
  } catch (error: any) {
    console.error('Student directory query failed:', error?.message || error);
    return res.status(503).json({ error: 'Could not load NEXORA student accounts. Check the server database connection.' });
  }
});

router.put('/profile', async (req: DirectoryRequest, res: Response) => {
  const user = req.directoryUser!;
  const displayName = clean(req.body?.displayName).slice(0, 100);
  const avatarUrl = typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl.trim().slice(0, 2048) : '';
  if (!displayName || displayName.toLowerCase() === 'guest student') return res.status(400).json({ error: 'Set your real display name before using Messages.' });
  try {
    let { error } = await admin!.from('nexora_messaging_profiles').upsert({
      user_id: user.id, display_name: displayName, avatar_url: avatarUrl || null, updated_at: new Date().toISOString()
    }, { onConflict: 'user_id' });
    if (error && /avatar_url|column/i.test(error.message || '')) {
      const fallback = await admin!.from('nexora_messaging_profiles').upsert({
        user_id: user.id, display_name: displayName, updated_at: new Date().toISOString()
      }, { onConflict: 'user_id' });
      error = fallback.error;
    }
    if (error) throw error;
    return res.json({ ok: true });
  } catch (error: any) {
    console.error('Messaging profile publish failed:', error?.message || error);
    return res.status(503).json({ error: 'Could not save your chat profile. Check the messaging profile table setup.' });
  }
});
router.get('/preferences', (req: DirectoryRequest, res: Response) => res.json({ preferences: getVisibility(req.directoryUser!) }));

router.put('/preferences', async (req: DirectoryRequest, res: Response) => {
  const user = req.directoryUser!;
  const input = req.body?.preferences;
  if (!input || Object.keys(defaultVisibility).some((key) => typeof input[key] !== 'boolean')) return res.status(400).json({ error: 'Provide all directory visibility choices.' });
  try {
    const { data, error } = await admin!.auth.admin.updateUserById(user.id, {
      app_metadata: { ...user.app_metadata, nexora_directory_preferences: Object.fromEntries(Object.keys(defaultVisibility).map((key) => [key, input[key]])) }
    });
    if (error) throw error;
    return res.json({ preferences: getVisibility(data.user) });
  } catch (error: any) {
    console.error('Student directory preferences update failed:', error?.message || error);
    return res.status(503).json({ error: 'Could not save student directory visibility.' });
  }
});

function parseSnapshot(value: unknown): Record<string, any> {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, any>;
  if (typeof value === 'string') { try { const parsed = JSON.parse(value); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}; } catch { return {}; } }
  return {};
}
function clean(value: unknown): string { return typeof value === 'string' ? value.trim().slice(0, 200) : ''; }

export function createStudentDirectoryRouter() { return router; }
