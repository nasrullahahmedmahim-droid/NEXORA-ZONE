import React, { useState } from 'react';
import { UserProfile, Course, StudySession } from '../../types';
import { storageService } from '../../services/storage';
import { User, Mail, GraduationCap, Building2, BookOpen, Flame, Award, BarChart3, TrendingUp, Save, Edit3, LogOut, Sun, Moon } from 'lucide-react';

interface ProfileViewProps {
  profile: UserProfile;
  courses: Course[];
  sessions: StudySession[];
  onUpdateProfile: (updated: UserProfile) => void;
  onSignOut: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  courses,
  sessions,
  onUpdateProfile,
  onSignOut,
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
  const totalStudyHours = (profile.stats.totalStudyMinutes / 60).toFixed(1);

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
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="p-4 bg-slate-900/90 border border-slate-800 rounded-2xl">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Study Hours</span>
            <BookOpen className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-white tabular-nums">
            {totalStudyHours} <span className="text-xs font-normal text-slate-400">hrs</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1">{sessions.length} logged sessions</div>
        </div>

        <div className="p-4 bg-slate-900/90 border border-slate-800 rounded-2xl">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Daily Streak</span>
            <Flame className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-white tabular-nums">
            {profile.stats.studyStreakDays} <span className="text-xs font-normal text-slate-400">days</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Active daily commitment</div>
        </div>

        <div className="p-4 bg-slate-900/90 border border-slate-800 rounded-2xl">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Quiz Benchmark</span>
            <Award className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-white tabular-nums">
            {profile.stats.bestQuizScore}%
          </div>
          <div className="text-[11px] text-slate-400 mt-1">{profile.stats.quizzesCompleted} quizzes completed</div>
        </div>

        <div className="p-4 bg-slate-900/90 border border-slate-800 rounded-2xl">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Chess ELO</span>
            <BarChart3 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-white tabular-nums">
            {profile.stats.chessRating}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">{profile.stats.chessWins} victories recorded</div>
        </div>
      </div>

      {/* Enrolled Courses Overview */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6">
        <h3 className="font-bold text-slate-100 text-base mb-4">Enrolled Study Plan ({enrolledCourses.length})</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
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
        </div>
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
          onClick={onSignOut}
          className="px-5 py-2 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 text-xs font-bold rounded-xl flex items-center gap-2 cursor-pointer transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out of NEXORA</span>
        </button>
      </div>

    </div>
  );
};
