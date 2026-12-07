import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Save,
  GraduationCap,
  Sparkles,
  ImagePlus,
  UserRound,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

const KYU_SCHOOLS = [
  'School of Computing & Information Technology',
  'School of Business & Economics',
  'School of Engineering & Built Environment',
  'School of Pure & Applied Sciences',
  'School of Health Sciences',
  'School of Hospitality & Tourism Management',
  'School of Education & Social Sciences',
];

const LOOKING_FOR_OPTIONS = [
  'Study & Campus Friends',
  'Project & Hackathon Partners',
  'Club, Sports & Events',
  'Admin-Assisted Introductions',
];

export default function ProfileSetup({ onSaved }) {
  const { user, profile, refreshProfile } = useAuth();
  const [fullName, setFullName] = useState('');
  const [regNumber, setRegNumber] = useState('');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [schoolFaculty, setSchoolFaculty] = useState(KYU_SCHOOLS[0]);
  const [course, setCourse] = useState('');
  const [yearOfStudy, setYearOfStudy] = useState(1);
  const [gender, setGender] = useState('Prefer not to say');
  const [lookingFor, setLookingFor] = useState(LOOKING_FOR_OPTIONS[0]);
  const [interestsInput, setInterestsInput] = useState('');
  const [bio, setBio] = useState('');
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState('');
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(null);

  useEffect(() => () => {
    if (avatarPreview.startsWith('blob:')) URL.revokeObjectURL(avatarPreview);
  }, [avatarPreview]);

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name || '');
      setRegNumber(profile.registration_number || '');
      setWhatsappPhone(profile.whatsapp_phone || '');
      setSchoolFaculty(profile.school_faculty || KYU_SCHOOLS[0]);
      setCourse(profile.course || '');
      setYearOfStudy(profile.year_of_study || 1);
      setGender(profile.gender || 'Prefer not to say');
      setLookingFor(profile.looking_for || LOOKING_FOR_OPTIONS[0]);
      setInterestsInput(Array.isArray(profile.interests) ? profile.interests.join(', ') : '');
      setBio(profile.bio || '');
    }
  }, [profile]);

  function handleSelectAvatar(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowedTypes.includes(file.type)) {
      setStatus({ type: 'error', text: 'Choose a JPEG, PNG, WebP, or GIF image.' });
      e.target.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setStatus({ type: 'error', text: 'Profile pictures must be smaller than 5 MB.' });
      e.target.value = '';
      return;
    }

    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
    setStatus(null);
  }

  async function handleSaveProfile(e) {
    e.preventDefault();
    if (!supabase || !user) return;

    setSaving(true);
    setStatus(null);

    const parsedInterests = interestsInput
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 8);

    let uploadedAvatarPath = '';
    let avatarUrl = profile?.avatar_url || null;
    if (avatarFile) {
      const extensionByType = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
        'image/gif': 'gif',
      };
      const extension = extensionByType[avatarFile.type];
      uploadedAvatarPath = `${user.id}/avatars/${Date.now()}.${extension}`;
      const { error: uploadError } = await supabase.storage
        .from('campus-media')
        .upload(uploadedAvatarPath, avatarFile, {
          upsert: false,
          contentType: avatarFile.type,
        });

      if (uploadError) {
        setSaving(false);
        setStatus({ type: 'error', text: `Profile picture upload failed: ${uploadError.message}` });
        return;
      }

      avatarUrl = supabase.storage
        .from('campus-media')
        .getPublicUrl(uploadedAvatarPath).data?.publicUrl;
      if (!avatarUrl) {
        const { error: cleanupError } = await supabase.storage
          .from('campus-media')
          .remove([uploadedAvatarPath]);
        if (cleanupError) {
          console.error('Unable to remove uploaded profile picture:', cleanupError);
        }
        setSaving(false);
        setStatus({ type: 'error', text: 'Could not create a URL for the profile picture.' });
        return;
      }
    }

    const updates = {
      full_name: fullName.trim(),
      avatar_url: avatarUrl,
      registration_number: regNumber.trim() || null,
      whatsapp_phone: whatsappPhone.trim() || null,
      school_faculty: schoolFaculty,
      course: course.trim() || null,
      year_of_study: Number(yearOfStudy) || 1,
      gender,
      looking_for: lookingFor,
      interests: parsedInterests,
      bio: bio.trim(),
      is_profile_complete: Boolean(fullName.trim() && course.trim()),
    };

    const { error } = await supabase
      .from('profiles')
      .update(updates)
      .eq('id', user.id);

    setSaving(false);

    if (error) {
      if (uploadedAvatarPath) {
        const { error: cleanupError } = await supabase.storage
          .from('campus-media')
          .remove([uploadedAvatarPath]);
        if (cleanupError) {
          console.error('Unable to remove profile picture after profile save failed:', cleanupError);
        }
      }
      setStatus({ type: 'error', text: error.message });
      return;
    }

    await refreshProfile();
    setAvatarFile(null);
    setAvatarPreview('');
    setSaving(false);
    setStatus({ type: 'success', text: 'Your KyU student profile has been saved.' });
    if (onSaved) onSaved();
  }

  return (
    <form onSubmit={handleSaveProfile} className="space-y-4 text-sm">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
        <div className="flex items-center gap-2 text-white font-semibold">
          <GraduationCap className="h-4 w-4 text-pink-400" />
          <span>Kirinyaga University Student Profile</span>
        </div>
        {profile?.is_profile_complete && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-950/70 border border-emerald-500/40 px-2.5 py-0.5 text-[11px] text-emerald-300">
            <Sparkles className="h-3 w-3" /> Complete
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label className="block text-xs text-slate-300 mb-1">Full Name</label>
          <input
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full rounded-xl bg-[#070a18] border border-slate-800 px-3 py-2 text-white focus:border-purple-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#070a18] p-4 sm:flex-row sm:items-center">
          <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border border-purple-500/40 bg-[#0d1126]">
            {avatarPreview || profile?.avatar_url ? (
              <img
                src={avatarPreview || profile.avatar_url}
                alt="Profile picture preview"
                className="h-full w-full object-cover"
              />
            ) : (
              <UserRound className="h-9 w-9 text-slate-500" />
            )}
          </div>
          <div className="space-y-1.5">
            <p className="text-sm font-semibold text-white">Profile Picture</p>
            <p className="text-xs text-slate-400">
              JPEG, PNG, WebP, or GIF. Maximum size 5 MB. Save your profile to apply changes.
            </p>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs font-medium text-purple-200 transition hover:border-purple-500/60">
              <ImagePlus className="h-4 w-4" />
              {avatarFile || profile?.avatar_url ? 'Change Photo' : 'Choose Photo'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={handleSelectAvatar}
                className="hidden"
              />
            </label>
          </div>
        </div>

        <div>
          <label className="block text-xs text-slate-300 mb-1">Registration Number (Optional)</label>
          <input
            type="text"
            value={regNumber}
            onChange={(e) => setRegNumber(e.target.value)}
            placeholder="e.g., CS/00123/2024"
            className="w-full rounded-xl bg-[#070a18] border border-slate-800 px-3 py-2 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs text-slate-300 mb-1">
          Phone / WhatsApp (Shared Only After Admin Approval)
        </label>
        <input
          type="tel"
          value={whatsappPhone}
          onChange={(e) => setWhatsappPhone(e.target.value)}
          placeholder="e.g., 0712 345 678"
          className="w-full rounded-xl bg-[#070a18] border border-slate-800 px-3 py-2 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
        />
      </div>

      <div>
        <label className="block text-xs text-slate-300 mb-1">School / Faculty</label>
        <select
          value={schoolFaculty}
          onChange={(e) => setSchoolFaculty(e.target.value)}
          className="w-full rounded-xl bg-[#070a18] border border-slate-800 px-3 py-2 text-white focus:border-purple-500 focus:outline-none"
        >
          {KYU_SCHOOLS.map((school) => (
            <option key={school} value={school}>
              {school}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="sm:col-span-2">
          <label className="block text-xs text-slate-300 mb-1">Course / Programme</label>
          <input
            type="text"
            required
            value={course}
            onChange={(e) => setCourse(e.target.value)}
            placeholder="e.g., BSc. Computer Science"
            className="w-full rounded-xl bg-[#070a18] border border-slate-800 px-3 py-2 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs text-slate-300 mb-1">Year of Study</label>
          <select
            value={yearOfStudy}
            onChange={(e) => setYearOfStudy(e.target.value)}
            className="w-full rounded-xl bg-[#070a18] border border-slate-800 px-3 py-2 text-white focus:border-purple-500 focus:outline-none"
          >
            {[1, 2, 3, 4, 5, 6].map((yr) => (
              <option key={yr} value={yr}>
                Year {yr}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label className="block text-xs text-slate-300 mb-1">Gender</label>
          <select
            value={gender}
            onChange={(e) => setGender(e.target.value)}
            className="w-full rounded-xl bg-[#070a18] border border-slate-800 px-3 py-2 text-white focus:border-purple-500 focus:outline-none"
          >
            <option value="Prefer not to say">Prefer not to say</option>
            <option value="Female">Female</option>
            <option value="Male">Male</option>
            <option value="Non-binary">Non-binary</option>
          </select>
        </div>

        <div>
          <label className="block text-xs text-slate-300 mb-1">Connecting For</label>
          <select
            value={lookingFor}
            onChange={(e) => setLookingFor(e.target.value)}
            className="w-full rounded-xl bg-[#070a18] border border-slate-800 px-3 py-2 text-white focus:border-purple-500 focus:outline-none"
          >
            {LOOKING_FOR_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="block text-xs text-slate-300 mb-1">
          Interests (comma-separated, up to 8)
        </label>
        <input
          type="text"
          value={interestsInput}
          onChange={(e) => setInterestsInput(e.target.value)}
          placeholder="e.g., Coding, Chess, Football, Music, Debate"
          className="w-full rounded-xl bg-[#070a18] border border-slate-800 px-3 py-2 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
        />
      </div>

      <div>
        <label className="block text-xs text-slate-300 mb-1">Short Campus Bio</label>
        <textarea
          rows={3}
          maxLength={280}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          placeholder="Share what you enjoy around Kutus campus, study spots, or clubs..."
          className="w-full rounded-xl bg-[#070a18] border border-slate-800 px-3 py-2 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none resize-none"
        />
        <p className="text-[11px] text-slate-500 text-right mt-0.5">{bio.length}/280</p>
      </div>

      {status && (
        <div
          className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
            status.type === 'success'
              ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
              : 'bg-rose-950/40 border-rose-500/40 text-rose-300'
          }`}
        >
          {status.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          )}
          <span>{status.text}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={saving}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 py-2.5 font-semibold text-white shadow-lg shadow-purple-700/30 hover:opacity-95 disabled:opacity-50 transition cursor-pointer"
      >
        <Save className="h-4 w-4" />
        {saving ? 'Saving Profile...' : 'Save Student Profile'}
      </button>
    </form>
  );
}