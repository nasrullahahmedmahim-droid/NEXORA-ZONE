import React, { useState } from 'react';
import { UserProfile, Course, StudySession } from '../../types';
import { storageService } from '../../services/storage';
import { useProgressMetrics } from '../../services/useProgressMetrics';
import { User, Mail, GraduationCap, Building2, BookOpen, Flame, Award, BarChart3, TrendingUp, Save, Edit3, LogOut, Sun, Moon } from 'lucide-react';

interface ProfileViewProps {
  profile: UserProfile;
  courses: Course[];
  sessions: StudySession[];
  timeZone: string;
  onUpdateProfile: (updated: UserProfile) => void;
  onSignOut: () => void;
  isSigningOut?: boolean;
  onOpenStudents: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  courses,
  sessions,
  timeZone,
  onUpdateProfile,
  onSignOut,
  isSigningOut = false,
  onOpenStudents,
  theme,
  onToggleTheme
}) => {
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [displayName, setDisplayName] = useState<string>(profile.displayName);
  const [bio, setBio] = useState<string>(profile.bio);
  const [studentId, setStudentId] = useState<string>(profile.studentId);
  const [department, setDepartment] = useState<string>(profile.department);
  const [batch, setBatch] = useState<string>(profile.batch);
  const [university, setUniversity] = useState<string>(profile.university);
  const [avatarUrl, setAvatarUrl] = useState<string>(profile.avatarUrl);

  const enrolledCourses = courses.filter((c) => c.isEnrolled);
  const progress = useProgressMetrics(profile.id, sessions, timeZone);
  const metrics = progress.snapshot.metrics;
  const totalStudyHours = (metrics.totalStudyMinutes / 60).toFixed(1);

  const handleSave = () => {
    const normalizedStudentId = studentId.trim();
    if (normalizedStudentId && !/^\d{2}[0-3]-\d{2}-\d{3}$/.test(normalizedStudentId)) {
      window.alert('Enter a DIU ID in the format 253-15-774 (the last digit of the first group must be 0–3), or leave it blank.');
      return;
    }
    const imageUrl = avatarUrl.trim();
    if (imageUrl && (!/^https:\/\//i.test(imageUrl) || imageUrl.length > 2048)) {
      window.alert('Use a secure HTTPS image URL no longer than 2,048 characters, or leave it blank to use your Google profile photo.');
      return;
    }
    const updated: UserProfile = {
      ...profile,
      displayName: displayName.trim() || profile.displayName,
      bio: bio.trim(),
      studentId: normalizedStudentId,
      department: department.trim(),
      batch: batch.trim(),
      university: university.trim(),
      avatarUrl: imageUrl
    };
    onUpdateProfile(updated);
    storageService.saveProfile(updated);
    setIsEditing(false);
  };

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      <div className="flex justify-end"><button type="button" onClick={onOpenStudents} className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold transition ${theme === 'light' ? 'border-cyan-600/30 bg-cyan-50 text-cyan-800 hover:bg-cyan-100' : 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300 hover:border-cyan-400/60 hover:bg-cyan-500/20'}`}><User className="h-4 w-4" />Other Students</button></div>
      
      {/* Top Profile Card */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-sm relative overflow-hidden">
        <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6">
          
          {/* Avatar */}
          <div className="relative group shrink-0">
            <img
              src={profile.avatarUrl}
              alt={profile.displayName}
              referrerPolicy="no-referrer"
              className="w-24 h-24 rounded-2xl object-cover ring-2 ring-cyan-500/40 shadow-xl"
            />
          </div>

          {/* User Details */}
          <div className="flex-1 text-center sm:text-left space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-2xl font-bold text-white">{profile.displayName}</h2>
                <div className="flex items-center justify-center sm:justify-start gap-2 text-xs text-slate-400 mt-0.5">
                  <Mail className="w-3.5 h-3.5" />
                  <span className="font-mono">{profile.email}</span>
                  <span>·</span>
                  <span className="text-cyan-400 font-mono font-semibold">DIU ID: {profile.studentId || 'Not added'}</span>
                </div>
              </div>

              <div className="flex items-center justify-center gap-2">
                {isEditing ? (
                  <button
                    onClick={handleSave}
                    className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Changes</span>
                  </button>
                ) : (
                  <button
                    onClick={() => setIsEditing(true)}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit Profile</span>
                  </button>
                )}
              </div>
            </div>

            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed pt-1">
              {profile.bio}
            </p>

            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-4 pt-2 text-xs text-slate-400">
              <span className="flex items-center gap-1">
                <GraduationCap className="w-4 h-4 text-cyan-400" />
                <span>{profile.department}</span>
              </span>
              <span>·</span>
              <span className="flex items-center gap-1">
                <Building2 className="w-4 h-4 text-indigo-400" />
                <span>{profile.university}</span>
              </span>
              <span>·</span>
              <span className="font-mono text-slate-400">{profile.batch}</span>
            </div>
          </div>

        </div>

        {/* Edit Form Drawer */}
        {isEditing && (
          <div className="mt-6 pt-6 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="text-slate-400 block mb-1">Display Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">DIU Student ID</label>
              <input
                type="text"
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                placeholder="253-15-774"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white font-mono"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Department</label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-slate-400 block mb-1">Profile image URL</label>
              <input type="url" value={avatarUrl} onChange={(event) => setAvatarUrl(event.target.value)} placeholder="https://… (blank uses your Google account photo)" className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white" />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Batch</label>
              <input
                type="text"
                value={batch}
                onChange={(e) => setBatch(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-slate-400 block mb-1">Academic Bio / Focus</label>
              <textarea
                rows={2}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-white"
              />
            </div>
          </div>
        )}
      </div>

      {/* Verified Academic & Gaming Statistics */}
      {progress.error && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200"><span>Cloud progress is temporarily unavailable. Showing this device’s saved activity: {progress.error}</span><button onClick={progress.retry} disabled={progress.loading} className="rounded-lg border border-amber-200/40 px-3 py-1.5 font-bold text-amber-100 disabled:opacity-50">{progress.loading ? 'Retrying…' : 'Retry cloud sync'}</button></div>}
      {progress.loading && <div role="status" className="text-xs text-slate-400">Syncing progress with your NEXORA account…</div>}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="p-4 bg-slate-900/90 border border-slate-800 rounded-2xl">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Study Hours</span>
            <BookOpen className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-white tabular-nums">
            {totalStudyHours} <span className="text-xs font-normal text-slate-400">hrs</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1">{metrics.loggedStudySessions} saved focus sessions</div>
        </div>

        <div className="p-4 bg-slate-900/90 border border-slate-800 rounded-2xl">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Daily Streak</span>
            <Flame className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-white tabular-nums">
            {metrics.currentStreak} <span className="text-xs font-normal text-slate-400">days</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1">10+ focus minutes/day · longest {metrics.longestStreak} days</div>
        </div>

        <div className="p-4 bg-slate-900/90 border border-slate-800 rounded-2xl">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Quiz Benchmark</span>
            <Award className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-white tabular-nums">
            {metrics.bestQuizPercent === null ? '—' : `${Math.round(metrics.bestQuizPercent)}%`}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">{metrics.completedQuizzes} completed · avg {metrics.averageQuizPercent === null ? '—' : `${Math.round(metrics.averageQuizPercent)}%`}</div>
        </div>

        <div className="p-4 bg-slate-900/90 border border-slate-800 rounded-2xl">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Chess rating</span>
            <BarChart3 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-white tabular-nums">
            Unrated
          </div>
          <div className="text-[11px] text-slate-400 mt-1">No rated match history is stored</div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="p-3 bg-slate-900/80 border border-slate-800 rounded-xl"><div className="text-[11px] text-slate-400">Flashcards reviewed</div><div className="mt-1 text-lg font-bold text-white">{progress.snapshot.flashcards.totalReviewed}</div></div>
        <div className="p-3 bg-slate-900/80 border border-slate-800 rounded-xl"><div className="text-[11px] text-slate-400">Review accuracy</div><div className="mt-1 text-lg font-bold text-white">{progress.snapshot.flashcards.totalReviewed ? `${Math.round(progress.snapshot.flashcards.correctReviews / progress.snapshot.flashcards.totalReviewed * 100)}%` : '—'}</div></div>
        <div className="p-3 bg-slate-900/80 border border-slate-800 rounded-xl"><div className="text-[11px] text-slate-400">Review consistency</div><div className="mt-1 text-lg font-bold text-white">{progress.snapshot.flashcards.totalReviewed ? `${progress.snapshot.flashcards.reviewDays30}/30 days` : '—'}</div></div>
        <div className="p-3 bg-slate-900/80 border border-slate-800 rounded-xl"><div className="text-[11px] text-slate-400">Flashcards due</div><div className="mt-1 text-lg font-bold text-white">{progress.snapshot.flashcards.due ?? '—'} <span className="text-xs font-normal text-slate-500">({progress.snapshot.flashcards.overdue ?? 0} overdue)</span></div></div>
        <div className="p-3 bg-slate-900/80 border border-slate-800 rounded-xl"><div className="text-[11px] text-slate-400">QBank papers completed</div><div className="mt-1 text-lg font-bold text-white">{progress.snapshot.cloudBacked ? progress.snapshot.qbank.completedPapers : '—'}</div></div>
      </div>

      {/* Enrolled Courses Overview */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6">
        <h3 className="font-bold text-slate-100 text-base mb-4">Enrolled Study Plan ({enrolledCourses.length})</h3>
        {enrolledCourses.length === 0 ? <p className="text-sm text-slate-400">No courses are enrolled yet. Add courses in Syllabus Tracker to build your study plan.</p> : <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          {enrolledCourses.map((c) => (
            <div key={c.id} className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-xl space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono font-bold text-cyan-400">{c.code}</span>
                <span className="text-slate-400 font-mono">{c.credits} Cr</span>
              </div>
              <div className="text-xs font-semibold text-white line-clamp-1">{c.title}</div>
              <div className="text-[11px] text-slate-400">{c.semester} · {c.category}</div>
            </div>
          ))}
        </div>}
      </div>

      {/* Account Preferences & Sign Out */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            onClick={onToggleTheme}
            className="px-4 py-2 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-medium text-slate-300 flex items-center gap-2 cursor-pointer transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-400" />}
            <span>Theme: {theme === 'dark' ? 'Dark Mode' : 'Light Mode'}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          disabled={isSigningOut}
          aria-busy={isSigningOut}
          className="px-5 py-2 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 text-xs font-bold rounded-xl flex items-center gap-2 cursor-pointer transition-colors disabled:cursor-wait disabled:opacity-60"
        >
          <LogOut className="w-4 h-4" />
          <span>{isSigningOut ? 'Signing out…' : 'Sign Out of NEXORA'}</span>
        </button>
      </div>

    </div>
  );
};
