import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Save,
  GraduationCap,
  Sparkles,
  ImagePlus,
  UserRound,
  Pencil,
} from 'lucide-react';
import { uploadToImageKit, ikImage } from '../lib/imagekit';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { CONTACT_SHARING_NOTICE, validateUserText } from '../lib/contactSafety';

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

function getStoredAvatarLocation(value) {
  const legacyBucketMarker = '/storage/v1/object/public/campus-media/';
  const markerIndex = value.indexOf(legacyBucketMarker);
  if (markerIndex !== -1) {
    const encodedPath = value.slice(markerIndex + legacyBucketMarker.length);
    return {
      bucket: 'campus-media',
      path: decodeURIComponent(encodedPath),
    };
  }
  return { bucket: 'profile-photos', path: value };
}

function useAvatarUrl(avatarUrl, onError) {
  const [signedUrl, setSignedUrl] = useState('');
  useEffect(() => {
    let active = true;
    async function loadAvatar() {
      if (!supabase || !avatarUrl) {
        setSignedUrl('');
        return;
      }

      try {
        if (/^https?:\/\//i.test(avatarUrl) && !avatarUrl.includes('/storage/v1/object/public/campus-media/')) {
          if (active) setSignedUrl(ikImage(avatarUrl, 400));
          return;
        }
        const { bucket, path } = getStoredAvatarLocation(avatarUrl);
        const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 3600);
        if (error) throw error;
        if (!data?.signedUrl) throw new Error('Supabase did not return a signed profile photo URL.');
        if (active) setSignedUrl(data.signedUrl);
      } catch (error) {
        if (active) {
          setSignedUrl('');
          onError?.(error.message || 'Could not load your profile picture.');
        }
      }
    }

    Promise.resolve().then(loadAvatar);
    return () => {
      active = false;
    };
  }, [avatarUrl, onError]);
  return signedUrl;
}

// A completed profile shows as a short card; the form opens only on request.
export default function ProfileSetup({ onSaved }) {
  const { profile } = useAuth();
  const [editing, setEditing] = useState(false);
  const [savedText, setSavedText] = useState('');
  const avatarUrl = useAvatarUrl(profile?.avatar_url);

  if (!profile?.is_profile_complete || editing) {
    return (
      <ProfileForm
        onCancel={profile?.is_profile_complete ? () => setEditing(false) : null}
        onSaved={(text) => {
          setSavedText(text);
          setEditing(false);
          onSaved?.();
        }}
      />
    );
  }

  return (
    <div className="space-y-4 text-sm">
      {savedText && (
        <p role="status" className="flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/40 p-3 text-xs text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {savedText}
        </p>
      )}
      <div className="flex flex-col items-center gap-3 rounded-xl border border-slate-800 bg-[#070a18] p-6 text-center">
        <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border border-purple-500/40 bg-[#0d1126]">
          {avatarUrl ? (
            <img src={avatarUrl} alt="Your profile picture" className="h-full w-full object-cover" />
          ) : (
            <UserRound className="h-10 w-10 text-slate-500" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 max-w-full">
          <p className="break-words text-base font-semibold text-white">{profile.full_name}</p>
          <p className="break-words text-xs text-slate-400">
            {profile.course}{profile.year_of_study ? ` · Year ${profile.year_of_study}` : ''}
          </p>
          {profile.user_code && <p className="mt-1 text-xs text-purple-300">{profile.user_code}</p>}
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-950/70 px-2.5 py-0.5 text-[11px] text-emerald-300">
          <Sparkles className="h-3 w-3" /> Profile saved
        </span>
        <button
          type="button"
          onClick={() => {
            setSavedText('');
            setEditing(true);
          }}
          className="inline-flex min-h-10 w-full max-w-xs cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 font-semibold text-white hover:opacity-95"
        >
          <Pencil className="h-4 w-4" /> Manage profile
        </button>
      </div>
    </div>
  );
}

function ProfileForm({ onSaved, onCancel }) {
  const { user, profile, refreshProfile } = useAuth();
  const [fullName, setFullName] = useState(() => profile?.full_name || '');
  const [regNumber, setRegNumber] = useState(() => profile?.registration_number || '');
  const [whatsappPhone, setWhatsappPhone] = useState(() => profile?.whatsapp_phone || '');
  const [schoolFaculty, setSchoolFaculty] = useState(() => profile?.school_faculty || KYU_SCHOOLS[0]);
  const [course, setCourse] = useState(() => profile?.course || '');
  const [yearOfStudy, setYearOfStudy] = useState(() => profile?.year_of_study || 1);
  const [gender, setGender] = useState(() => profile?.gender || 'Prefer not to say');
  const [lookingFor, setLookingFor] = useState(() => profile?.looking_for || LOOKING_FOR_OPTIONS[0]);
  const [interestsInput, setInterestsInput] = useState(() => (
    Array.isArray(profile?.interests) ? profile.interests.join(', ') : ''
  ));
  const [bio, setBio] = useState(() => profile?.bio || '');
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState('');
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(null);
  const showAvatarError = useCallback((text) => setStatus({ type: 'error', text }), []);
  const avatarSignedUrl = useAvatarUrl(profile?.avatar_url, showAvatarError);

  useEffect(() => () => {
    if (avatarPreview.startsWith('blob:')) URL.revokeObjectURL(avatarPreview);
  }, [avatarPreview]);

  function handleSelectAvatar(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowedTypes.includes(file.type)) {
      setStatus({ type: 'error', text: 'Choose a JPEG, PNG, WebP, or GIF image.' });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setStatus({ type: 'error', text: 'Profile pictures must be 5 MB or smaller.' });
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
    try {
      const validation = await validateUserText(
        supabase,
        'profile',
        `${fullName}\n${bio}\n${parsedInterests.join(' ')}`
      );
      if (!validation.allowed) {
        setStatus({ type: 'error', text: CONTACT_SHARING_NOTICE });
        return;
      }

      const ikAvatarUrl = avatarFile ? await uploadToImageKit(avatarFile, 'avatars') : null;
      if (ikAvatarUrl) {
        uploadedAvatarPath = ikAvatarUrl;
      } else if (avatarFile) {
        const extensionByType = {
          'image/jpeg': 'jpg',
          'image/png': 'png',
          'image/webp': 'webp',
          'image/gif': 'gif',
        };
        const uniqueId = globalThis.crypto?.randomUUID?.();
        if (!uniqueId) throw new Error('This browser cannot securely prepare a profile picture upload.');
        uploadedAvatarPath = `${user.id}/avatars/${uniqueId}.${extensionByType[avatarFile.type]}`;
        const { error: uploadError } = await supabase.storage
          .from('profile-photos')
          .upload(uploadedAvatarPath, avatarFile, {
            contentType: avatarFile.type,
            cacheControl: '3600',
            upsert: false,
          });
        if (uploadError) {
          if (/row-level security/i.test(uploadError.message || '')) {
            throw new Error('Profile photo storage is not configured. Run supabase/profile_photos_and_module_repairs.sql in Supabase.');
          }
          throw uploadError;
        }
      }

      const { error } = await supabase.rpc('update_my_profile', {
        p_full_name: fullName.trim(),
        p_registration_number: regNumber.trim() || null,
        p_whatsapp_phone: whatsappPhone.trim() || null,
        p_school_faculty: schoolFaculty,
        p_course: course.trim() || null,
        p_year_of_study: Number(yearOfStudy) || 1,
        p_gender: gender,
        p_looking_for: lookingFor,
        p_interests: parsedInterests,
        p_bio: bio.trim(),
      });
      if (error) throw error;

      if (uploadedAvatarPath) {
        const { error: avatarError } = await supabase.rpc('update_my_profile_avatar', {
          p_avatar_path: uploadedAvatarPath,
        });
        if (avatarError) throw avatarError;

        const previousAvatar = profile?.avatar_url;
        const savedAvatarPath = uploadedAvatarPath;
        uploadedAvatarPath = '';
        if (previousAvatar && !/^https?:\/\/ik\.imagekit\.io\//.test(previousAvatar)) {
          try {
            const oldLocation = getStoredAvatarLocation(previousAvatar);
            if (
              oldLocation.bucket !== 'profile-photos'
              || oldLocation.path !== savedAvatarPath
            ) {
              const { error: removeError } = await supabase.storage
                .from(oldLocation.bucket)
                .remove([oldLocation.path]);
              if (removeError) console.error('Unable to remove the previous profile picture:', removeError);
            }
          } catch (cleanupError) {
            console.error('Unable to remove the previous profile picture:', cleanupError);
          }
        }
        setAvatarFile(null);
        setAvatarPreview('');
      }

      await refreshProfile();
      onSaved(avatarFile
        ? 'Your private account details and profile picture have been saved.'
        : 'Your private account details have been saved.');
    } catch (error) {
      if (uploadedAvatarPath && !/^https?:\/\//.test(uploadedAvatarPath)) {
        try {
          const { error: cleanupError } = await supabase.storage
            .from('profile-photos')
            .remove([uploadedAvatarPath]);
          if (cleanupError) console.error('Unable to remove the unsaved profile picture:', cleanupError);
        } catch (cleanupError) {
          console.error('Unable to remove the unsaved profile picture:', cleanupError);
        }
      }
      const errorMessage = error.message || 'Could not save your profile.';
      setStatus({
        type: 'error',
        text: /failed to fetch/i.test(errorMessage)
          ? 'Could not reach Supabase. Check your connection, project URL, and whether the deployed site can access Supabase.'
          : errorMessage,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSaveProfile} className="space-y-4 text-sm">
      <div className="space-y-1.5 pb-2 border-b border-slate-800">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-white font-semibold">
            <GraduationCap className="h-4 w-4 shrink-0 text-pink-400" />
            <span>Kirinyaga University Student Profile</span>
          </div>
          {profile?.is_profile_complete && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-950/70 border border-emerald-500/40 px-2.5 py-0.5 text-[11px] text-emerald-300">
              <Sparkles className="h-3 w-3" /> Complete
            </span>
          )}
        </div>
        <p className="text-xs text-slate-400">
          Your real name, registration number, and phone number are private to you and authorized
          administrators. Other members see your anonymous ID.
        </p>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#070a18] p-4 sm:flex-row sm:items-center">
        <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border border-purple-500/40 bg-[#0d1126]">
          {avatarPreview || avatarSignedUrl ? (
            <img
              src={avatarPreview || avatarSignedUrl}
              alt="Profile picture preview"
              className="h-full w-full object-cover"
            />
          ) : (
            <UserRound className="h-9 w-9 text-slate-500" aria-hidden="true" />
          )}
        </div>
        <div className="space-y-1.5">
          <p className="text-sm font-semibold text-white">Profile Picture</p>
          <p className="text-xs text-slate-400">
            Visible to signed-in KYU CONNECT members. JPEG, PNG, WebP, or GIF; maximum 5 MB.
          </p>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs font-medium text-purple-200 transition hover:border-purple-500/60">
            <ImagePlus className="h-4 w-4" />
            {avatarFile || profile?.avatar_url ? 'Change Photo' : 'Choose Photo'}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={handleSelectAvatar}
              disabled={saving}
              className="sr-only"
            />
          </label>
        </div>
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
          Phone / WhatsApp (Private to you and admins; never shared)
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
      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="w-full cursor-pointer rounded-xl border border-slate-700 py-2.5 font-semibold text-slate-300 hover:bg-slate-800/60 disabled:opacity-50"
        >
          Cancel
        </button>
      )}
    </form>
  );
}