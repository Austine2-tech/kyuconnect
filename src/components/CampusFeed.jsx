import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import {
  Heart,
  MessageSquare,
  Share2,
  Trash2,
  Flag,
  ImagePlus,
  Send,
  Flame,
  Clock,
  CheckCircle2,
  AlertCircle,
  CornerDownRight,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

const FEED_CATEGORIES = [
  { value: 'campus', label: 'Campus Life' },
  { value: 'academics', label: 'Academics & Tech' },
  { value: 'sports', label: 'Sports & Clubs' },
  { value: 'entertainment', label: 'Vibes & Entertainment' },
];

export default function CampusFeed({ onReportUser }) {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';

  const [posts, setPosts] = useState([]);
  const [profilesMap, setProfilesMap] = useState({});
  const [reactions, setReactions] = useState([]);
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sortBy, setSortBy] = useState('recent');

  const [content, setContent] = useState('');
  const [category, setCategory] = useState('campus');
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const [posting, setPosting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [openComments, setOpenComments] = useState({});
  const [commentDrafts, setCommentDrafts] = useState({});
  const [replyTarget, setReplyTarget] = useState({});
  const [copiedPostId, setCopiedPostId] = useState('');
  const [sharedLinks, setSharedLinks] = useState({});
  const [highlightedPostId, setHighlightedPostId] = useState('');
  const hasScrolledToPostRef = useRef('');

  const loadFeed = useCallback(async () => {
    if (!supabase || !user) return;
    setLoading(true);

    const [
      { data: postsData },
      { data: profilesData },
      { data: reactionsData },
      { data: commentsData },
    ] = await Promise.all([
      supabase.from('posts').select('*').order('created_at', { ascending: false }).limit(50),
      supabase
        .from('profiles')
        .select('id, full_name, username, user_code, course, is_kyu_verified'),
      supabase.from('post_reactions').select('*'),
      supabase.from('post_comments').select('*').order('created_at', { ascending: true }),
    ]);

    setPosts(postsData || []);
    setReactions(reactionsData || []);
    setComments(commentsData || []);

    const map = {};
    (profilesData || []).forEach((p) => {
      map[p.id] = p;
    });
    setProfilesMap(map);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    loadFeed();
  }, [loadFeed]);

  function handleSelectImage(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setFeedback({ type: 'error', text: 'Image must be smaller than 5 MB.' });
      return;
    }
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  }

  function clearSelectedImage() {
    setImageFile(null);
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImagePreview('');
  }

  async function handleCreatePost(e) {
    e.preventDefault();
    if (!supabase || !user || !content.trim()) return;

    setPosting(true);
    setFeedback(null);
    let uploadedUrl = null;

    if (imageFile) {
      const ext = imageFile.name.split('.').pop() || 'jpg';
      const filePath = `${user.id}/${Date.now()}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from('campus-media')
        .upload(filePath, imageFile, { upsert: false });

      if (uploadError) {
        setPosting(false);
        setFeedback({ type: 'error', text: `Image upload failed (${uploadError.message}). Check connection, bucket permissions, or try a smaller image (< 6 MB).` });
        return;
      }

      const { data: pubData } = supabase.storage.from('campus-media').getPublicUrl(filePath);
      uploadedUrl = pubData?.publicUrl || null;
    }

    const { error } = await supabase.from('posts').insert({
      author_id: user.id,
      content: content.trim(),
      image_url: uploadedUrl,
      category,
    });

    setPosting(false);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
      return;
    }

    setContent('');
    clearSelectedImage();
    setFeedback({ type: 'success', text: 'Posted to the KyU Campus Feed!' });
    await loadFeed();
  }

  async function handleToggleLike(postId) {
    if (!supabase || !user) return;
    const existing = reactions.find(
      (r) => r.post_id === postId && r.user_id === user.id && r.reaction_type === 'like'
    );

    if (existing) {
      await supabase.from('post_reactions').delete().eq('id', existing.id);
    } else {
      await supabase.from('post_reactions').insert({
        post_id: postId,
        user_id: user.id,
        reaction_type: 'like',
      });
    }
    await loadFeed();
  }

  async function handleAddComment(postId) {
    if (!supabase || !user) return;
    const body = (commentDrafts[postId] || '').trim();
    if (!body) return;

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
    }
  }

  async function handleDeletePost(postId) {
    if (!supabase || !user) return;
    const { error } = await supabase.from('posts').delete().eq('id', postId);
    if (!error) await loadFeed();
  }

  async function handleSharePost(post) {
    const author = profilesById[post.author_id];
    const url = new URL(window.location.href);
    url.searchParams.set('post', String(post.id));
    const postUrl = url.toString();
    const preview = String(post.content || '').slice(0, 140);
    const shareMessage = `KYU CONNECT � @${author?.username || 'kyu_student'}: "${preview}" ${postUrl}`;

    setSharedLinks((prev) => ({ ...prev, [post.id]: postUrl }));

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'KYU CONNECT Post',
          text: `KYU CONNECT � @${author?.username || 'kyu_student'}: "${preview}"`,
          url: postUrl,
        });
      } catch (err) {
        if (err?.name !== 'AbortError') {
          await navigator.clipboard?.writeText(shareMessage);
        }
      }
    } else {
      await navigator.clipboard?.writeText(shareMessage);
    }

    setCopiedPostId(post.id);
    setTimeout(() => setCopiedPostId(''), 2000);
  }

  const sortedPosts = useMemo(() => {
    const list = [...posts];
    if (sortBy === 'popular') {
      list.sort((a, b) => {
        const aScore =
          reactions.filter((r) => r.post_id === a.id).length * 2 +
          comments.filter((c) => c.post_id === a.id).length;
        const bScore =
          reactions.filter((r) => r.post_id === b.id).length * 2 +
          comments.filter((c) => c.post_id === b.id).length;
        return bScore - aScore;
      });
    }
    return list;
  }, [posts, reactions, comments, sortBy]);

  useEffect(() => {
    const scrollToLinkedPost = () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const hashMatch = window.location.hash.match(/post=([^&]+)/);
        const rawId = params.get('post') || (hashMatch ? decodeURIComponent(hashMatch[1]) : '');
        const targetId = String(rawId || '').trim();
        if (!targetId) return;

        const safeId = (typeof CSS !== 'undefined' && typeof CSS.escape === 'function')
          ? CSS.escape(targetId)
          : targetId.replace(/["\\]/g, '\\$&');
        const el = document.querySelector(`[data-post-id="${safeId}"]`);
        if (el) {
          if (hasScrolledToPostRef.current !== targetId) {
            hasScrolledToPostRef.current = targetId;
          }
          setHighlightedPostId(targetId);
          window.setTimeout(() => {
            setHighlightedPostId((prev) => (prev === targetId ? '' : prev));
          }, 2500);
        }
      } catch {
        // Ignore malformed URLs or DOM timing issues
      }
    };

    const timer = window.setTimeout(scrollToLinkedPost, 150);
    window.addEventListener('popstate', scrollToLinkedPost);
    window.addEventListener('hashchange', scrollToLinkedPost);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('popstate', scrollToLinkedPost);
      window.removeEventListener('hashchange', scrollToLinkedPost);
    };
  }, [sortedPosts]);

  return (
    <div className="space-y-4 text-sm max-h-[34rem] overflow-y-auto pr-1">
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

        <textarea
          rows={3}
          maxLength={600}
          required
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="What's happening around Kutus, Kilele, hostels, or campus clubs?"
          className="w-full rounded-xl bg-[#0d1126] border border-slate-800 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none resize-none"
        />

        {imagePreview && (
          <div className="relative rounded-xl overflow-hidden border border-slate-800 max-h-48">
            <img src={imagePreview} alt="Upload preview" className="w-full object-cover max-h-48"  onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.style.display = "none"; }}/>
            <button
              type="button"
              onClick={clearSelectedImage}
              className="absolute top-2 right-2 rounded-full bg-[#060813]/85 p-1 text-slate-200 hover:text-white cursor-pointer"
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
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0d1126] px-3 py-1.5 text-xs text-purple-200 hover:border-purple-500/50 transition cursor-pointer">
            <ImagePlus className="h-3.5 w-3.5 text-pink-400" />
            <span>{imageFile ? 'Change Photo' : 'Add Photo'}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={handleSelectImage}
              className="hidden"
            />
          </label>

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
          Campus Feed ({sortedPosts.length})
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
            <Flame className="h-3 w-3" /> Popular
          </button>
        </div>
      </div>

      {loading ? (
        <p className="py-8 text-center text-xs text-purple-300">Loading campus posts...</p>
      ) : sortedPosts.length === 0 ? (
        <div className="rounded-xl bg-[#070a18] border border-slate-800 p-6 text-center text-xs text-slate-400">
          No posts yet. Start the conversation around Kirinyaga University!
        </div>
      ) : (
        <div className="space-y-3">
          {sortedPosts.map((post) => {
            const author = profilesMap[post.author_id];
            const postLikes = reactions.filter(
              (r) => r.post_id === post.id && r.reaction_type === 'like'
            );
            const likedByMe = postLikes.some((r) => r.user_id === user?.id);
            const postComments = comments.filter((c) => c.post_id === post.id);
            const topLevelComments = postComments.filter((c) => !c.parent_comment_id);
            const isCommentsOpen = Boolean(openComments[post.id]);
            const canDelete = post.author_id === user?.id || isAdmin;

            return (
              <article
                key={post.id} data-post-id={String(post.id)} className={highlightedPostId === String(post.id) ? "ring-2 ring-emerald-400/80 rounded-xl transition" : undefined}
                className="rounded-xl bg-[#070a18] border border-slate-800 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-white">
                        {author?.full_name || 'KyU Student'}
                      </span>
                      {author?.is_kyu_verified && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      )}
                      <span className="text-[11px] font-mono text-slate-400">
                        @{author?.username || 'member'}
                      </span>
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

                  <div className="flex items-center gap-1.5">
                    <span className="rounded-full bg-purple-950/70 border border-purple-500/30 px-2 py-0.5 text-[10px] text-pink-300">
                      {post.category}
                    </span>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => handleDeletePost(post.id)}
                        className="p-1 text-slate-400 hover:text-rose-400 transition cursor-pointer"
                        title="Delete post"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">
                  {post.content}
                </p>

                {post.image_url && (
                  <div className="rounded-xl overflow-hidden border border-slate-800">
                    <img
                      src={post.image_url}
                      alt="Campus post attachment"
                      className="w-full max-h-64 object-cover"
                     onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.style.display = "none"; }}/>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-xs">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => handleToggleLike(post.id)}
                      className={`inline-flex items-center gap-1 transition cursor-pointer ${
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
                      onClick={() => handleSharePost(post)}
                      className="inline-flex items-center gap-1 text-slate-400 hover:text-emerald-300 transition cursor-pointer"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      <span>{copiedPostId === post.id ? 'Link copied' : 'Share'}</span>
                    </button>
                    {sharedLinks[post.id] && (
                      <a
                        href={sharedLinks[post.id]}
                        className="text-xs text-emerald-300 underline underline-offset-2 hover:text-emerald-200 truncate max-w-[220px]"
                      >
                        Open post link
                      </a>
                    )}
                  </div>

                  {post.author_id !== user?.id && author && (
                    <button
                      type="button"
                      onClick={() => onReportUser?.(author)}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-rose-400 transition cursor-pointer"
                    >
                      <Flag className="h-3 w-3" /> Report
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
                                @{cmtAuthor?.username || 'student'}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setReplyTarget((prev) => ({
                                    ...prev,
                                    [post.id]: {
                                      id: cmt.id,
                                      username: cmtAuthor?.username || 'student',
                                    },
                                  }))
                                }
                                className="text-[10px] text-purple-300 hover:text-pink-300 cursor-pointer"
                              >
                                Reply
                              </button>
                            </div>
                            <p className="text-slate-300 mt-0.5">{cmt.body}</p>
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
                                    @{repAuthor?.username || 'student'}:{' '}
                                  </span>
                                  <span className="text-slate-300">{rep.body}</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}

                    {replyTarget[post.id] && (
                      <div className="flex items-center justify-between text-[11px] text-purple-300 px-1">
                        <span>Replying to @{replyTarget[post.id].username}</span>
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
                            ? `Reply to @${replyTarget[post.id].username}...`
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
