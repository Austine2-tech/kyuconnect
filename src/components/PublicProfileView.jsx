import { useEffect, useState } from 'react';
import { AlertCircle, MessageCircle, ShieldCheck, UserCheck, UserPlus, UserRound } from 'lucide-react';
import { ikImage } from '../lib/imagekit';
import { supabase } from '../lib/supabase';

export default function PublicProfileView({
  userCode,
  ownUserCode,
  onMessage,
}) {
  const [member, setMember] = useState(null);
  const [fullName, setFullName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingFollow, setSavingFollow] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const request = supabase && userCode
      ? supabase.rpc('get_public_profile', { p_user_code: userCode })
      : Promise.reject(new Error('This member profile could not be opened.'));

    request
      .then(async ({ data, error: loadError }) => {
        if (loadError) throw loadError;
        if (!active) return;
        const result = Array.isArray(data) ? data[0] : data;
        setMember(result || null);
        if (result?.user_code) {
          const { data: nameRow } = await supabase
            .from('profiles')
            .select('full_name')
            .eq('user_code', result.user_code)
            .maybeSingle();
          if (active) setFullName(nameRow?.full_name || '');
        }
        if (!result) setError('This member profile could not be found.');
        if (result?.avatar_url) {
          if (result.avatar_url.startsWith('http')) {
            setAvatarUrl(ikImage(result.avatar_url, 400));
          } else {
            const { data: avatar, error: avatarError } = await supabase.storage
              .from('profile-photos')
              .createSignedUrl(result.avatar_url, 3600);
            if (avatarError) throw avatarError;
            if (active) setAvatarUrl(avatar.signedUrl);
          }
        } else {
          setAvatarUrl('');
        }
      })
      .catch((loadError) => {
        if (active) {
          setError(loadError.message || 'Could not load this profile.');
          setMember(null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userCode]);

  async function handleToggleFollow() {
    if (!supabase || !member || savingFollow) return;
    setSavingFollow(true);
    setError('');
    try {
      const { data, error: followError } = await supabase.rpc('toggle_profile_follow', {
        p_user_code: member.user_code,
      });
      if (followError) throw followError;
      const result = Array.isArray(data) ? data[0] : data;
      if (!result) throw new Error('The follow status could not be confirmed.');
      setMember((previous) => ({
        ...previous,
        is_following: Boolean(result.is_following),
        follower_count: Number(result.follower_count || 0),
      }));
    } catch (followError) {
      setError(followError.message || 'Could not update follow status.');
    } finally {
      setSavingFollow(false);
    }
  }

  if (loading) {
    return <p className="py-10 text-center text-sm text-slate-400">Loading anonymous profile...</p>;
  }

  if (!member) {
    return (
      <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-sm text-rose-200">
        {error || 'This profile is unavailable.'}
      </div>
    );
  }

  const isOwnProfile = member.user_code === ownUserCode;

  return (
    <section className="mx-auto max-w-2xl space-y-4 rounded-2xl border border-slate-800 bg-[#070a18] p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-purple-500/40 bg-[#0d1126]">
              {avatarUrl ? (
                <img src={avatarUrl} alt={`${fullName || member.user_code} profile`} className="h-full w-full object-cover" />
              ) : (
                <UserRound className="h-7 w-7 text-slate-500" aria-hidden="true" />
              )}
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider text-slate-400">Campus member</p>
              <h1 className="mt-1 text-xl font-bold text-white">{fullName || member.user_code}</h1>
            </div>
          </div>
          {member.is_admin && (
            <p className="mt-2 inline-flex items-center gap-1 rounded-full border border-sky-500/40 bg-sky-950/50 px-2.5 py-1 text-xs text-sky-200">
              <ShieldCheck className="h-3.5 w-3.5" /> Verified Admin
            </p>
          )}
          {member.is_kyu_verified && (
            <p className="mt-1 text-xs text-emerald-300">Verified KyU member</p>
          )}
        </div>
        <ShieldCheck className="h-8 w-8 text-purple-300" aria-hidden="true" />
      </div>

      {error && (
        <p role="alert" className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}

      {!isOwnProfile && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleToggleFollow}
            disabled={savingFollow}
            className="inline-flex items-center gap-2 rounded-lg bg-purple-600 px-3 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50"
          >
            {member.is_following ? <UserCheck className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
            {savingFollow ? 'Saving...' : member.is_following ? 'Unfollow' : 'Follow'}
          </button>
          <button
            type="button"
            onClick={() => onMessage?.(member.user_code)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-purple-500/60"
          >
            <MessageCircle className="h-4 w-4" /> Message
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 border-y border-slate-800 py-3 text-xs">
        <div>
          <p className="text-slate-500">Followers</p>
          <p className="mt-1 font-semibold text-white">{member.follower_count || 0}</p>
        </div>
        <div>
          <p className="text-slate-500">Following</p>
          <p className="mt-1 font-semibold text-white">{member.following_count || 0}</p>
        </div>
        {member.course && (
          <div>
            <p className="text-slate-500">Course</p>
            <p className="mt-1 text-slate-200">{member.course}</p>
          </div>
        )}
        {member.school_faculty && (
          <div>
            <p className="text-slate-500">School / Faculty</p>
            <p className="mt-1 text-slate-200">{member.school_faculty}</p>
          </div>
        )}
        {member.year_of_study && (
          <div>
            <p className="text-slate-500">Year</p>
            <p className="mt-1 text-slate-200">{member.year_of_study}</p>
          </div>
        )}
      </div>

      {member.interests?.length > 0 && (
        <div>
          <h2 className="text-xs font-semibold text-slate-300">Interests</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {member.interests.map((interest) => (
              <span
                key={interest}
                className="rounded-full border border-purple-500/30 bg-purple-950/40 px-2.5 py-1 text-[11px] text-purple-200"
              >
                {interest}
              </span>
            ))}
          </div>
        </div>
      )}

      {member.bio && (
        <div>
          <h2 className="text-xs font-semibold text-slate-300">About</h2>
          <p className="mt-2 whitespace-pre-line text-sm text-slate-200">{member.bio}</p>
        </div>
      )}

      <p className="text-[11px] text-slate-500">
        Real name and private registration/contact details are not shown to other members.
      </p>
    </section>
  );
}
