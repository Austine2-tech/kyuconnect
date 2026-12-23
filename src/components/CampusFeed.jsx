import Linkify from './Linkify';
import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import {
  Heart,
  MessageSquare,
  Share2,
  Repeat2,
  Eye,
  Search,
  Trash2,
  Flag,
  Send,
  Flame,
  Clock,
  CheckCircle2,
  AlertCircle,
  CornerDownRight,
  ShieldCheck,
  UserRound,
  ImagePlus,
  X,
} from 'lucide-react';
import { uploadToImageKit, ikImage, getImageKitError } from '../lib/imagekit';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { CONTACT_SHARING_NOTICE, validateUserText } from '../lib/contactSafety';

// One home for each kind of post: the hint tells members where it belongs.
const FEED_CATEGORIES = [
  { value: 'campus', label: 'Campus Life', hint: 'Hostels, notices, lost-and-found chatter and everyday campus news.' },
  { value: 'academics', label: 'Education', hint: 'Classes, exams, notes, research and study groups.' },
  { value: 'tech', label: 'Tech', hint: 'Coding, gadgets, apps and the internet.' },
  { value: 'lifeskills', label: 'Life Skills', hint: 'Money, careers, health, wellbeing and self-growth.' },
  { value: 'sports', label: 'Sports', hint: 'Matches, teams, fitness and sports clubs.' },
  { value: 'entertainment', label: 'Entertainment', hint: 'Music, film, memes, fashion and nights out.' },
];
const categoryLabel = (value) => FEED_CATEGORIES.find((c) => c.value === value)?.label || value;
const FEED_MEDIA_BUCKET = 'feed-media';
const MAX_FEED_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_FEED_VIDEO_BYTES = 100 * 1024 * 1024; // The project Storage limit must also allow 100 MB (Supabase Pro)
const FEED_MEDIA_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
};

function isVideoPath(path = '') {
  return /\.(mp4|webm|mov)$/i.test(path);
}

function formatMegabytes(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const ENGAGEMENT_MIGRATION_MESSAGE =
  'Post views and reposts are unavailable until the feed engagement SQL migration is applied.';

function getEngagementErrorMessage(error) {
  if (error?.code === 'PGRST202' || error?.code === '42883') {
    return ENGAGEMENT_MIGRATION_MESSAGE;
  }
  return `Feed engagement failed: ${error?.message || 'Please try again.'}`;
}

function SharePostModal({ post, onClose, currentUserId }) {
  const [members, setMembers] = useState([]);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState({});
  const [status, setStatus] = useState('');
  const [sending, setSending] = useState(false);
  const postUrl = `${window.location.origin}/?post=${post.id}`;

  useEffect(() => {
    let active = true;
    supabase
      .from('profiles')
      .select('id, user_code, full_name')
      .neq('id', currentUserId)
      .order('full_name', { ascending: true })
      .limit(300)
      .then(({ data }) => {
        if (active) setMembers(data || []);
      });
    return () => {
      active = false;
    };
  }, [currentUserId]);

  const visible = members
    .filter((m) => `${m.full_name || ''} ${m.user_code}`.toLowerCase().includes(query.toLowerCase()))
    .slice(0, 30);
  const chosen = Object.keys(picked).filter((code) => picked[code]);

  async function copyLink() {
    try {
      if (navigator.share && !navigator.clipboard) {
        await navigator.share({ title: 'KYU CONNECT Post', url: postUrl });
      } else {
        await navigator.clipboard.writeText(postUrl);
      }
      setStatus('Link copied. Paste it to anyone outside the app.');
    } catch {
      setStatus(`Copy this link: ${postUrl}`);
    }
  }

  async function sendInternally() {
    setSending(true);
    setStatus('');
    let ok = 0;
    for (const code of chosen) {
      const { error } = await supabase.rpc('send_direct_message', {
        p_recipient_user_code: code,
        p_body: `Check out this post on KYU CONNECT: ${postUrl}`,
        p_context: 'direct',
      });
      if (!error) ok += 1;
    }
    setSending(false);
    setStatus(`Sent to ${ok} of ${chosen.length} member(s).`);
    if (ok === chosen.length) setPicked({});
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 sm:items-center" onClick={onClose}>
      <div className="w-full max-w-md space-y-3 rounded-2xl border border-slate-700 bg-[#0b0f22] p-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">Share this post</h3>
          <button type="button" onClick={onClose} className="text-xs text-slate-400 hover:text-white">Close</button>
        </div>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search members by name or ID"
          className="w-full rounded-lg border border-slate-700 bg-[#070a18] px-3 py-2 text-xs text-white placeholder-slate-500"
        />
        <div className="max-h-56 space-y-1 overflow-y-auto">
          {visible.map((m) => (
            <label key={m.user_code} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-slate-200 hover:bg-slate-800/60">
              <input
                type="checkbox"
                checked={Boolean(picked[m.user_code])}
                onChange={(e) => setPicked((p) => ({ ...p, [m.user_code]: e.target.checked }))}
              />
              <span className="min-w-0 flex-1 truncate">{m.full_name || m.user_code}</span>
              <span className="text-[10px] text-slate-500">{m.user_code}</span>
            </label>
          ))}
          {visible.length === 0 && <p className="py-3 text-center text-xs text-slate-500">No members found.</p>}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={chosen.length === 0 || sending}
            onClick={sendInternally}
            className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            {sending ? 'Sending...' : `Send to ${chosen.length || ''} member${chosen.length === 1 ? '' : 's'}`}
          </button>
          <button type="button" onClick={copyLink} className="rounded-lg border border-slate-600 px-3 py-2 text-xs font-semibold text-slate-200">
            Copy link
          </button>
        </div>
        {status && <p className="break-all text-[11px] text-emerald-300">{status}</p>}
      </div>
    </div>
  );
}

export default function CampusFeed({ onReportUser, onOpenProfile }) {
  const [shareTarget, setShareTarget] = useState(null);
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';

  const [posts, setPosts] = useState([]);
  const [profilesMap, setProfilesMap] = useState({});
  const [reactions, setReactions] = useState([]);
  const [postEngagement, setPostEngagement] = useState({});
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sortBy, setSortBy] = useState('recent');
  const [searchQuery, setSearchQuery] = useState('');
  const [actionError, setActionError] = useState('');
  const [engagementError, setEngagementError] = useState('');
  const [pendingLikes, setPendingLikes] = useState({});
  const [pendingReposts, setPendingReposts] = useState({});
  const [pendingDeletes, setPendingDeletes] = useState({});

  const [content, setContent] = useState('');
  const [category, setCategory] = useState('campus');
  const [topic, setTopic] = useState('all');
  const [posting, setPosting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [mediaFile, setMediaFile] = useState(null);
  const [mediaPreview, setMediaPreview] = useState('');
  const [mediaUrls, setMediaUrls] = useState({});
  const mediaInputRef = useRef(null);

  const [openComments, setOpenComments] = useState({});
  const [commentDrafts, setCommentDrafts] = useState({});
  const [replyTarget, setReplyTarget] = useState({});
  const [highlightedPostId, setHighlightedPostId] = useState('');
  const feedContainerRef = useRef(null);
  const hasScrolledToPostRef = useRef('');
  const viewedPostIdsRef = useRef(new Set());
  const pendingViewIdsRef = useRef(new Set());
  const hasLoadedFeedRef = useRef(false);

  const loadFeed = useCallback(async () => {
    if (!supabase || !user) return;
    // Only show the full-page spinner on the very first load. Later refreshes (after a comment,
    // reaction or delete) update the list in place so the page does not jump back to the top.
    if (!hasLoadedFeedRef.current) setLoading(true);
    setActionError('');

    // Round 1: only what is needed to paint the posts. Everything else fills in afterwards.
    const [
      { data: postsData, error: postsError },
      { data: profilesData, error: profilesError },
    ] = await Promise.all([
      (topic === 'all'
        ? supabase.from('posts').select('*')
        : supabase.from('posts').select('*').eq('category', topic)
      ).order('created_at', { ascending: false }).limit(50),
      supabase
        .from('profiles')
        .select('id, user_code, full_name, course, is_kyu_verified, avatar_url, role'),
    ]);

    const loadedPosts = postsData || [];
    const linkedPostId = new URLSearchParams(window.location.search).get('post');
    if (linkedPostId && !loadedPosts.some((post) => String(post.id) === linkedPostId)) {
      const { data: linkedPost, error: linkedPostError } = await supabase
        .from('posts')
        .select('*')
        .eq('id', linkedPostId)
        .maybeSingle();
      if (linkedPostError) {
        setActionError(`Could not load the linked post: ${linkedPostError.message}`);
      } else if (linkedPost) {
        loadedPosts.unshift(linkedPost);
      } else {
        setActionError('The linked post could not be found or is no longer available.');
      }
    }

    const map = {};
    (profilesData || []).forEach((p) => {
      map[p.id] = {
        ...p,
        avatar_display_url: p.avatar_url?.startsWith('http') ? ikImage(p.avatar_url, 120) : '',
      };
    });
    setPosts(loadedPosts);
    setProfilesMap(map);
    if (postsError) {
      setActionError(`Could not load campus posts: ${postsError.message}`);
    }
    if (profilesError) {
      setActionError(`Could not load member profiles: ${profilesError.message}`);
    }
    hasLoadedFeedRef.current = true;
    setLoading(false);

    // Round 2 (does not block the page): signed media, avatars, reactions, comments, engagement.
    const postIds = loadedPosts.map((post) => post.id);
    const mediaPaths = loadedPosts
      .map((post) => post.image_url)
      .filter((path) => path && !/^https?:\/\//i.test(path));
    const storedAvatars = (profilesData || []).filter(
      (member) => member.avatar_url && !member.avatar_url.startsWith('http')
    );

    const tasks = [];

    tasks.push(
      mediaPaths.length
        ? supabase.storage
            .from(FEED_MEDIA_BUCKET)
            .createSignedUrls(mediaPaths, 3600)
            .then(({ data: signedMedia }) => {
              const nextUrls = {};
              (signedMedia || []).forEach((item) => {
                if (item?.path && item.signedUrl) nextUrls[item.path] = item.signedUrl;
              });
              setMediaUrls(nextUrls);
            })
        : Promise.resolve(setMediaUrls({}))
    );

    if (storedAvatars.length) {
      tasks.push(
        supabase.storage
          .from('profile-photos')
          .createSignedUrls(storedAvatars.map((member) => member.avatar_url), 3600)
          .then(({ data: signedUrls, error: avatarError }) => {
            if (avatarError) {
              setActionError(`Could not load member profile photos: ${avatarError.message}`);
              return;
            }
            setProfilesMap((current) => {
              const next = { ...current };
              storedAvatars.forEach((member, index) => {
                if (next[member.id]) {
                  next[member.id] = { ...next[member.id], avatar_display_url: signedUrls?.[index]?.signedUrl || '' };
                }
              });
              return next;
            });
          })
      );
    }

    if (postIds.length) {
      tasks.push(
        supabase
          .from('post_reactions')
          .select('*')
          .in('post_id', postIds)
          .then(({ data }) => setReactions(data || []))
      );
      tasks.push(
        supabase
          .from('post_comments')
          .select('*')
          .in('post_id', postIds)
          .order('created_at', { ascending: true })
          .then(({ data }) => setComments(data || []))
      );
      tasks.push(
        supabase.rpc('get_post_engagement_counts', { p_post_ids: postIds }).then(({ data: engagementData, error: engagementLoadError }) => {
          if (engagementLoadError) {
            console.error('Unable to load post engagement:', engagementLoadError);
            setPostEngagement({});
            setEngagementError(getEngagementErrorMessage(engagementLoadError));
            return;
          }
          const engagementMap = {};
          (engagementData || []).forEach((item) => {
            engagementMap[item.post_id] = {
              repostCount: Number(item.repost_count || 0),
              viewCount: Number(item.view_count || 0),
              isRepostedByMe: Boolean(item.is_reposted_by_me),
            };
          });
          setPostEngagement(engagementMap);
          setEngagementError('');
        })
      );
    } else {
      setReactions([]);
      setComments([]);
      setPostEngagement({});
      setEngagementError('');
    }

    await Promise.allSettled(tasks);
  }, [user, topic]);

  useEffect(() => {
    Promise.resolve().then(loadFeed);
  }, [loadFeed]);

  function clearMedia() {
    if (mediaPreview) URL.revokeObjectURL(mediaPreview);
    setMediaFile(null);
    setMediaPreview('');
    if (mediaInputRef.current) mediaInputRef.current.value = '';
  }

  function handlePickMedia(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const isVideo = file.type.startsWith('video/');
    if (!FEED_MEDIA_TYPES[file.type]) {
      setFeedback({ type: 'error', text: 'Use a JPG, PNG, WebP, GIF, MP4, WebM or MOV file.' });
      event.target.value = '';
      return;
    }
    const limit = isVideo ? MAX_FEED_VIDEO_BYTES : MAX_FEED_IMAGE_BYTES;
    if (file.size > limit) {
      setFeedback({
        type: 'error',
        text: `${isVideo ? 'Videos' : 'Photos'} must be ${formatMegabytes(limit)} or smaller (yours is ${formatMegabytes(file.size)}).`,
      });
      event.target.value = '';
      return;
    }
    if (mediaPreview) URL.revokeObjectURL(mediaPreview);
    setFeedback(null);
    setMediaFile(file);
    setMediaPreview(URL.createObjectURL(file));
  }

  async function handleCreatePost(e) {
    e.preventDefault();
    if (!supabase || !user || !content.trim()) return;

    setPosting(true);
    setFeedback(null);
    try {
      const validation = await validateUserText(supabase, 'post', content.trim());
      if (!validation.allowed) {
        setFeedback({ type: 'error', text: CONTACT_SHARING_NOTICE });
        return;
      }

      let mediaPath = null;
      const ikFeedUrl = mediaFile && mediaFile.type.startsWith('image/')
        ? await uploadToImageKit(mediaFile, 'feed')
        : null;
      if (mediaFile && mediaFile.type.startsWith('image/') && !ikFeedUrl && isAdmin) {
        // Only admins see this: it explains why a photo went to the backup storage instead of ImageKit.
        setActionError(`ImageKit upload skipped: ${getImageKitError() || 'unknown reason'}. The photo was saved to backup storage.`);
      }
      if (ikFeedUrl) {
        mediaPath = ikFeedUrl;
      } else if (mediaFile) {
        const extension = FEED_MEDIA_TYPES[mediaFile.type];
        mediaPath = `${user.id}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from(FEED_MEDIA_BUCKET)
          .upload(mediaPath, mediaFile, { contentType: mediaFile.type, upsert: false });
        if (uploadError) {
          throw new Error(
            /exceeded|too large|413/i.test(uploadError.message || '')
              ? 'This file is larger than the storage limit currently allows. Try a smaller or shorter video.'
              : `Upload failed: ${uploadError.message}`
          );
        }
      }

      const { error } = await supabase.from('posts').insert({
        author_id: user.id,
        content: content.trim(),
        image_url: mediaPath,
        category,
      });
      if (error) {
        if (mediaPath && !ikFeedUrl) await supabase.storage.from(FEED_MEDIA_BUCKET).remove([mediaPath]);
        throw error;
      }

      clearMedia();
      setContent('');
      if (topic !== 'all') setTopic(category);
      setFeedback({ type: 'success', text: 'Posted to the KyU Campus Feed!' });
      await loadFeed();
    } catch (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not publish this post.' });
    } finally {
      setPosting(false);
    }
  }

  async function handleToggleLike(postId) {
    if (!supabase || !user || pendingLikes[postId]) return;
    const existing = reactions.find(
      (r) => r.post_id === postId && r.user_id === user.id && r.reaction_type === 'like'
    );
    const previousReactions = reactions;
    const optimisticId = `pending-${postId}-${user.id}`;

    setActionError('');
    setPendingLikes((prev) => ({ ...prev, [postId]: true }));
    setReactions((prev) =>
      existing
        ? prev.filter((reaction) => reaction.id !== existing.id)
        : [
            ...prev,
            {
              id: optimisticId,
              post_id: postId,
              user_id: user.id,
              reaction_type: 'like',
            },
          ]
    );

    try {
      if (existing) {
        const { error } = await supabase
          .from('post_reactions')
          .delete()
          .eq('id', existing.id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from('post_reactions')
          .insert({
            post_id: postId,
            user_id: user.id,
            reaction_type: 'like',
          })
          .select('*')
          .single();
        if (error) throw error;
        setReactions((prev) =>
          prev.map((reaction) => (reaction.id === optimisticId ? data : reaction))
        );
      }
    } catch (error) {
      setReactions(previousReactions);
      setActionError(
        `Could not update the like: ${error?.message || 'Please try again.'}`
      );
    } finally {
      setPendingLikes((prev) => ({ ...prev, [postId]: false }));
    }
  }

  async function handleToggleRepost(postId) {
    if (!supabase || !user || pendingReposts[postId]) return;
    setActionError('');
    setPendingReposts((prev) => ({ ...prev, [postId]: true }));

    try {
      const { data, error } = await supabase.rpc('toggle_post_repost', {
        p_post_id: postId,
      });
      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;
      if (!result) throw new Error('The repost status could not be confirmed.');

      setPostEngagement((prev) => ({
        ...prev,
        [postId]: {
          ...prev[postId],
          repostCount: Number(result.repost_count || 0),
          isRepostedByMe: Boolean(result.is_reposted),
        },
      }));
    } catch (error) {
      setActionError(
        `Could not update the repost: ${error?.message || ENGAGEMENT_MIGRATION_MESSAGE}`
      );
    } finally {
      setPendingReposts((prev) => ({ ...prev, [postId]: false }));
    }
  }

  async function handleAddComment(postId) {
    if (!supabase || !user) return;
    const body = (commentDrafts[postId] || '').trim();
    if (!body) return;

    try {
      const validation = await validateUserText(supabase, 'comment', body);
      if (!validation.allowed) {
        setActionError(CONTACT_SHARING_NOTICE);
        return;
      }
    } catch (error) {
      setActionError(error.message || 'Could not validate this comment.');
      return;
    }

    const parentId = replyTarget[postId]?.id || null;

    const { error } = await supabase.from('post_comments').insert({
      post_id: postId,
      author_id: user.id,
      parent_comment_id: parentId,
      body,
    });

    if (!error) {
      setCommentDrafts((prev) => ({ ...prev, [postId]: '' }));
      setReplyTarget((prev) => ({ ...prev, [postId]: null }));
      setOpenComments((prev) => ({ ...prev, [postId]: true }));
      await loadFeed();
    } else {
      setActionError(`Could not add comment: ${error.message}`);
    }
  }

  async function handleDeletePost(postId) {
    if (!supabase || !user || pendingDeletes[postId]) return;
    const post = posts.find((item) => item.id === postId);
    if (!post) {
      setActionError('This post is no longer available.');
      return;
    }
    if (post.author_id !== user.id && !isAdmin) {
      setActionError('You can delete only your own posts.');
      return;
    }
    if (!window.confirm('Delete this post? This cannot be undone.')) return;

    setPendingDeletes((prev) => ({ ...prev, [postId]: true }));
    setActionError('');
    try {
      const { data, error } = await supabase
        .from('posts')
        .delete()
        .eq('id', postId)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        throw new Error('The delete was not permitted. Check the post delete policy in Supabase.');
      }

      if (post.image_url && !/^https?:\/\//i.test(post.image_url)) {
        if (!/^https?:\/\//i.test(post.image_url)) {
          await supabase.storage.from(FEED_MEDIA_BUCKET).remove([post.image_url]);
        }
      }
      setPosts((prev) => prev.filter((item) => item.id !== postId));
      setReactions((prev) => prev.filter((item) => item.post_id !== postId));
      setComments((prev) => prev.filter((item) => item.post_id !== postId));
      setPostEngagement((prev) => {
        const next = { ...prev };
        delete next[postId];
        return next;
      });
    } catch (error) {
      setActionError(`Could not delete the post: ${error?.message || 'Please try again.'}`);
    } finally {
      setPendingDeletes((prev) => ({ ...prev, [postId]: false }));
    }
  }

  function handleSharePost(post) {
    setActionError('');
    setShareTarget(post);
  }

  const sortedPosts = useMemo(() => {
    const list = [...posts];
    if (sortBy === 'popular') {
      // Trending: engagement that fades as a post ages, measured from the newest post.
      const newest = Math.max(0, ...list.map((post) => Date.parse(post.created_at) || 0));
      const score = (post) => (
        (1 + reactions.filter((r) => r.post_id === post.id).length * 2
          + comments.filter((c) => c.post_id === post.id).length * 2
          + (postEngagement[post.id]?.repostCount || 0) * 3)
        / (((newest - (Date.parse(post.created_at) || 0)) / 3600000 + 24) ** 1.2)
      );
      list.sort((a, b) => score(b) - score(a));
    }
    return list;
  }, [posts, reactions, comments, postEngagement, sortBy]);

  const filteredPosts = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    if (!query) return sortedPosts;

    return sortedPosts.filter((post) => {
      const author = profilesMap[post.author_id];
      return [
        post.content,
        categoryLabel(post.category),
        author?.full_name,
        author?.user_code,
        author?.course,
      ].some((value) => String(value || '').toLocaleLowerCase().includes(query));
    });
  }, [sortedPosts, profilesMap, searchQuery]);

  useEffect(() => {
    const scrollToLinkedPost = () => {
      const params = new URLSearchParams(window.location.search);
      const hashParams = new URLSearchParams(window.location.hash.slice(1));
      const targetId = String(params.get('post') || hashParams.get('post') || '').trim();
      if (!targetId || hasScrolledToPostRef.current === targetId) return;

      const postElement = Array.from(
        document.querySelectorAll('[data-post-id]')
      ).find((element) => element.getAttribute('data-post-id') === targetId);
      if (!postElement) return;

      hasScrolledToPostRef.current = targetId;
      postElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedPostId(targetId);
      window.setTimeout(() => {
        setHighlightedPostId((prev) => (prev === targetId ? '' : prev));
      }, 2500);
    };

    const timer = window.setTimeout(scrollToLinkedPost, 150);
    window.addEventListener('popstate', scrollToLinkedPost);
    window.addEventListener('hashchange', scrollToLinkedPost);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('popstate', scrollToLinkedPost);
      window.removeEventListener('hashchange', scrollToLinkedPost);
    };
  }, [filteredPosts]);

  useEffect(() => {
    const container = feedContainerRef.current;
    if (!supabase || !user || !container || typeof IntersectionObserver === 'undefined') {
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const postIds = entries
          .filter((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.6)
          .map((entry) => entry.target.getAttribute('data-post-id'))
          .filter(
            (postId) =>
              postId &&
              !viewedPostIdsRef.current.has(postId) &&
              !pendingViewIdsRef.current.has(postId)
          );
        if (!postIds.length) return;

        postIds.forEach((postId) => pendingViewIdsRef.current.add(postId));
        supabase
          .rpc('record_post_views', { p_post_ids: postIds })
          .then(({ data, error }) => {
            postIds.forEach((postId) => pendingViewIdsRef.current.delete(postId));
            if (error) {
              console.error('Unable to record post views:', error);
              setEngagementError(getEngagementErrorMessage(error));
              return;
            }

            (data || []).forEach((item) => {
              viewedPostIdsRef.current.add(item.post_id);
              setPostEngagement((prev) => ({
                ...prev,
                [item.post_id]: {
                  ...prev[item.post_id],
                  viewCount: Number(item.view_count || 0),
                },
              }));
            });
          })
          .catch((error) => {
            postIds.forEach((postId) => pendingViewIdsRef.current.delete(postId));
            console.error('Unable to record post views:', error);
            setEngagementError(
              `Unable to record post views: ${error?.message || 'Please try again.'}`
            );
          });
      },
      { threshold: 0.2 }
    );

    container.querySelectorAll('[data-post-id]').forEach((postElement) => {
      observer.observe(postElement);
    });

    return () => observer.disconnect();
  }, [filteredPosts, user]);

  return (
    <div ref={feedContainerRef} className="space-y-4 text-sm pr-1">
      {shareTarget && (
        <SharePostModal post={shareTarget} currentUserId={user?.id} onClose={() => setShareTarget(null)} />
      )}
      <label className="relative block">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search posts, people, or topics"
          aria-label="Search campus feed"
          className="w-full rounded-xl border border-slate-800 bg-[#070a18] py-3 pl-10 pr-4 text-sm text-white placeholder-slate-500 outline-none transition focus:border-purple-500"
        />
      </label>

      <div role="group" aria-label="Topics" className="flex flex-wrap gap-1.5">
        {[{ value: 'all', label: 'All' }, ...FEED_CATEGORIES].map((cat) => (
          <button
            key={cat.value}
            type="button"
            aria-pressed={topic === cat.value}
            onClick={() => {
              setTopic(cat.value);
              if (cat.value !== 'all') setCategory(cat.value);
            }}
            className={`min-h-9 rounded-full px-3 text-xs font-semibold transition ${
              topic === cat.value ? 'bg-purple-600 text-white' : 'border border-slate-700 text-slate-300 hover:border-purple-500'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <form
        onSubmit={handleCreatePost}
        className="rounded-xl bg-[#070a18] border border-purple-500/30 p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-white">Share with Kirinyaga Campus</span>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg bg-[#0d1126] border border-slate-800 px-2.5 py-1 text-[11px] text-purple-200 focus:border-purple-500 focus:outline-none"
          >
            {FEED_CATEGORIES.map((cat) => (
              <option key={cat.value} value={cat.value}>
                {cat.label}
              </option>
            ))}
          </select>
        </div>

        <p className="text-[11px] text-slate-400">{FEED_CATEGORIES.find((c) => c.value === category)?.hint}</p>

        <textarea
          rows={3}
          maxLength={600}
          required
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="What's happening around Kutus, Kilele, hostels, or campus clubs?"
          className="w-full rounded-xl bg-[#0d1126] border border-slate-800 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none resize-none"
        />

        {mediaFile && mediaPreview && (
          <div className="relative overflow-hidden rounded-xl border border-slate-800 bg-black">
            {mediaFile.type.startsWith('video/') ? (
              <video src={mediaPreview} controls playsInline className="max-h-64 w-full object-contain" />
            ) : (
              <img src={mediaPreview} alt="Selected upload preview" className="max-h-64 w-full object-contain" />
            )}
            <button
              type="button"
              onClick={clearMedia}
              aria-label="Remove attached file"
              className="absolute right-2 top-2 rounded-full bg-black/70 p-1.5 text-white hover:bg-rose-600 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {feedback && (
          <div
            className={`flex items-start gap-2 rounded-xl border p-2.5 text-xs ${
              feedback.type === 'success'
                ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                : 'bg-rose-950/40 border-rose-500/40 text-rose-300'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          <div>
            <input
              ref={mediaInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
              onChange={handlePickMedia}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => mediaInputRef.current?.click()}
              disabled={posting}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 px-3 py-2 text-xs font-semibold text-purple-200 hover:border-purple-500 disabled:opacity-50 cursor-pointer"
              title="Photos up to 10 MB, videos up to 100 MB"
            >
              <ImagePlus className="h-3.5 w-3.5" />
              Photo / Video
            </button>
          </div>
          <button
            type="submit"
            disabled={posting}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-purple-700/30 hover:opacity-95 disabled:opacity-50 transition cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
            {posting ? 'Posting...' : 'Post Update'}
          </button>
        </div>
      </form>

      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Campus Feed ({filteredPosts.length})
        </span>
        <div className="inline-flex rounded-lg bg-[#070a18] border border-slate-800 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setSortBy('recent')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
              sortBy === 'recent' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Clock className="h-3 w-3" /> Recent
          </button>
          <button
            type="button"
            onClick={() => setSortBy('popular')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
              sortBy === 'popular' ? 'bg-pink-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Flame className="h-3 w-3" /> Trending
          </button>
        </div>
      </div>

      {actionError && (
        <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-300">
          {actionError}
        </p>
      )}
      {engagementError && (
        <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
          {engagementError}
        </p>
      )}

      {loading ? (
        <p className="py-8 text-center text-xs text-purple-300">Loading campus posts...</p>
      ) : filteredPosts.length === 0 ? (
        <div className="rounded-xl bg-[#070a18] border border-slate-800 p-6 text-center text-xs text-slate-400">
          {searchQuery.trim()
            ? 'No posts match your search.'
            : 'No posts yet. Start the conversation around Kirinyaga University!'}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredPosts.map((post) => {
            const author = profilesMap[post.author_id];
            const postLikes = reactions.filter(
              (r) => r.post_id === post.id && r.reaction_type === 'like'
            );
            const likedByMe = postLikes.some((r) => r.user_id === user?.id);
            const engagement = postEngagement[post.id] || {};
            const postComments = comments.filter((c) => c.post_id === post.id);
            const topLevelComments = postComments.filter((c) => !c.parent_comment_id);
            const isCommentsOpen = Boolean(openComments[post.id]);
            const canDelete = post.author_id === user?.id || isAdmin;

            return (
              <article
                key={post.id}
                data-post-id={String(post.id)}
                className={`rounded-xl bg-[#070a18] border border-slate-800 p-4 space-y-3 transition ${
                  highlightedPostId === String(post.id)
                    ? 'ring-2 ring-emerald-400/80'
                    : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenProfile?.(author?.user_code)}
                      disabled={!author?.user_code}
                      aria-label={`View ${author?.user_code || 'member'} profile`}
                      className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-purple-500/40 bg-[#0d1126] disabled:cursor-default"
                    >
                      {author?.avatar_display_url ? (
                        <img
                          src={author.avatar_display_url}
                          alt={`${author.full_name || author.user_code} profile`}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <UserRound className="h-5 w-5 text-slate-500" aria-hidden="true" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenProfile?.(author?.user_code)}
                          disabled={!author?.user_code}
                          className="text-xs font-semibold text-white hover:text-purple-200 disabled:cursor-default"
                        >
                          {author?.full_name || author?.user_code || 'KyU member'}
                        </button>
                        {author?.is_kyu_verified && (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        )}
                        {author?.role === 'admin' && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/40 bg-sky-950/50 px-1.5 py-0.5 text-[9px] font-semibold text-sky-200">
                            <ShieldCheck className="h-3 w-3" /> Verified Admin
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-purple-300">
                        {author?.course || 'KyU Student'} •{' '}
                        {new Date(post.created_at).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="rounded-full bg-purple-950/70 border border-purple-500/30 px-2 py-0.5 text-[10px] text-pink-300">
                      {categoryLabel(post.category)}
                    </span>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => handleDeletePost(post.id)}
                        disabled={Boolean(pendingDeletes[post.id])}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-1 text-[10px] text-slate-400 transition hover:border-rose-500/60 hover:text-rose-300 disabled:opacity-50 cursor-pointer"
                        title="Delete your post"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{pendingDeletes[post.id] ? 'Deleting' : 'Delete'}</span>
                      </button>
                    )}
                  </div>
                </div>

                <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">
                  <Linkify text={post.content} />
                </p>

                {post.image_url && (mediaUrls[post.image_url] || /^https?:\/\//i.test(post.image_url)) && (
                  <div className="overflow-hidden rounded-xl border border-slate-800 bg-black">
                    {isVideoPath(post.image_url) ? (
                      <video
                        src={mediaUrls[post.image_url] || post.image_url}
                        controls
                        playsInline
                        preload="metadata"
                        className="max-h-[28rem] w-full object-contain"
                      />
                    ) : (
                      <img
                        src={ikImage(mediaUrls[post.image_url] || post.image_url, 900)}
                        alt="Post attachment"
                        loading="lazy"
                        className="max-h-[28rem] w-full object-contain"
                      />
                    )}
                  </div>
                )}

                <div className="flex flex-col gap-3 border-t border-slate-800/80 pt-2 text-xs sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <button
                      type="button"
                      onClick={() => handleToggleLike(post.id)}
                      disabled={Boolean(pendingLikes[post.id])}
                      aria-label={likedByMe ? 'Unlike post' : 'Like post'}
                      className={`inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-50 ${
                        likedByMe ? 'text-pink-400 font-semibold' : 'text-slate-400 hover:text-pink-300'
                      }`}
                    >
                      <Heart className={`h-3.5 w-3.5 ${likedByMe ? 'fill-pink-400' : ''}`} />
                      <span>{postLikes.length}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setOpenComments((prev) => ({ ...prev, [post.id]: !prev[post.id] }))
                      }
                      className="inline-flex items-center gap-1 text-slate-400 hover:text-purple-300 transition cursor-pointer"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      <span>{postComments.length}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleRepost(post.id)}
                      disabled={Boolean(pendingReposts[post.id])}
                      aria-pressed={Boolean(engagement.isRepostedByMe)}
                      className={`inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-50 ${
                        engagement.isRepostedByMe
                          ? 'font-semibold text-emerald-300'
                          : 'text-slate-400 hover:text-emerald-300'
                      }`}
                    >
                      <Repeat2 className="h-3.5 w-3.5" />
                      <span>
                        {engagement.isRepostedByMe ? 'Reposted' : 'Repost'}
                      </span>
                      <span>{engagement.repostCount || 0}</span>
                    </button>

                    <span
                      className="inline-flex items-center gap-1 text-slate-400"
                      aria-label={`${engagement.viewCount || 0} views`}
                      title="Unique signed-in viewers"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>{engagement.viewCount || 0}</span>
                    </span>

                    <button
                      type="button"
                      onClick={() => handleSharePost(post)}
                      className="inline-flex items-center gap-1 text-slate-400 hover:text-emerald-300 transition cursor-pointer"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      <span>Share</span>
                    </button>
                  </div>

                  {post.author_id !== user?.id && author && (
                    <button
                      type="button"
                      onClick={() =>
                        onReportUser?.({
                          ...author,
                          post_id: post.id,
                          display_name: `Post by ${author.full_name || author.user_code || 'a member'}`,
                        })
                      }
                      className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-rose-400 transition cursor-pointer"
                    >
                      <Flag className="h-3 w-3" /> Report post
                    </button>
                  )}
                </div>

                {isCommentsOpen && (
                  <div className="space-y-2.5 pt-2 border-t border-slate-800/70">
                    {topLevelComments.map((cmt) => {
                      const cmtAuthor = profilesMap[cmt.author_id];
                      const replies = postComments.filter((r) => r.parent_comment_id === cmt.id);

                      return (
                        <div key={cmt.id} className="space-y-1.5">
                          <div className="rounded-lg bg-[#0d1126] border border-slate-800/90 px-3 py-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-white">
                                <button
                                  type="button"
                                  onClick={() => onOpenProfile?.(cmtAuthor?.user_code)}
                                  disabled={!cmtAuthor?.user_code}
                                  className="font-semibold text-white hover:text-purple-200 disabled:cursor-default"
                                >
                                  {cmtAuthor?.full_name || cmtAuthor?.user_code || 'KyU member'}
                                </button>
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setReplyTarget((prev) => ({
                                    ...prev,
                                    [post.id]: {
                                      id: cmt.id,
                                      userCode: cmtAuthor?.full_name || cmtAuthor?.user_code || '',
                                    },
                                  }))
                                }
                                className="text-[10px] text-purple-300 hover:text-pink-300 cursor-pointer"
                              >
                                Reply
                              </button>
                            </div>
                            <p className="text-slate-300 mt-0.5"><Linkify text={cmt.body} /></p>
                          </div>

                          {replies.map((rep) => {
                            const repAuthor = profilesMap[rep.author_id];
                            return (
                              <div
                                key={rep.id}
                                className="ml-4 flex items-start gap-1.5 rounded-lg bg-[#090d1f] border border-slate-800/70 px-2.5 py-1.5 text-[11px]"
                              >
                                <CornerDownRight className="h-3 w-3 text-purple-400 shrink-0 mt-0.5" />
                                <div>
                                  <span className="font-semibold text-purple-200">
                                    <button
                                      type="button"
                                      onClick={() => onOpenProfile?.(repAuthor?.user_code)}
                                      disabled={!repAuthor?.user_code}
                                      className="font-semibold text-purple-200 hover:text-white disabled:cursor-default"
                                    >
                                      {repAuthor?.full_name || repAuthor?.user_code || 'KyU member'}:
                                    </button>{' '}
                                  </span>
                                  <span className="text-slate-300"><Linkify text={rep.body} /></span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}

                    {replyTarget[post.id] && (
                      <div className="flex items-center justify-between text-[11px] text-purple-300 px-1">
                        <span>Replying to {replyTarget[post.id].userCode}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setReplyTarget((prev) => ({ ...prev, [post.id]: null }))
                          }
                          className="text-slate-400 hover:text-white cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={commentDrafts[post.id] || ''}
                        onChange={(e) =>
                          setCommentDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddComment(post.id);
                          }
                        }}
                        placeholder={
                          replyTarget[post.id]
                            ? `Reply to ${replyTarget[post.id].userCode}...`
                            : 'Write a comment...'
                        }
                        className="flex-1 rounded-lg bg-[#0d1126] border border-slate-800 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddComment(post.id)}
                        className="rounded-lg bg-purple-600 hover:bg-purple-500 px-3 py-1.5 text-xs font-semibold text-white transition cursor-pointer"
                      >
                        Send
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
