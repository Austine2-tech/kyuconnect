import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Film, ImagePlus, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { CONTACT_SHARING_NOTICE, detectContactSharing } from '../lib/contactSafety';

const configuredApiUrl = String(import.meta.env.VITE_OTP_API_URL || '').trim();
const API_URL = configuredApiUrl
  ? configuredApiUrl.replace(/\/+$/, '')
  : import.meta.env.DEV
    ? 'http://localhost:4000'
    : '';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const API_UNAVAILABLE_MESSAGE =
  'Trending Movies could not reach its API. Check that the server is running and that production /api routing is configured.';

async function fetchMovieApi(url, options) {
  try {
    return await fetch(url, options);
  } catch (error) {
    if (error instanceof TypeError) throw new Error(API_UNAVAILABLE_MESSAGE, { cause: error });
    throw error;
  }
}

async function readApiPayload(response, fallbackMessage) {
  try {
    return await response.json();
  } catch {
    if (!response.ok) throw new Error(fallbackMessage);
    throw new Error('Trending Movies returned an unreadable response.');
  }
}

function MoviePoster({ movieId, title }) {
  const [source, setSource] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let objectUrl = '';

    async function loadPoster() {
      if (!supabase) throw new Error('Poster access is unavailable because Supabase is not configured.');
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const token = data.session?.access_token;
      if (!token) throw new Error('Sign in again to view this poster.');

      const response = await fetchMovieApi(
        `${API_URL}/api/trending-movies/images/${encodeURIComponent(movieId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!response.ok) {
        const result = await readApiPayload(response, 'The poster could not be loaded.');
        throw new Error(result.error || 'The poster could not be loaded.');
      }

      objectUrl = URL.createObjectURL(await response.blob());
      if (active) setSource(objectUrl);
      else URL.revokeObjectURL(objectUrl);
    }

    loadPoster().catch((loadError) => {
      if (active) setError(loadError.message || 'The poster could not be loaded.');
    });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [movieId]);

  if (error) {
    return <p role="alert" className="flex aspect-[2/3] items-center justify-center p-3 text-center text-xs text-rose-200">{error}</p>;
  }
  if (!source) {
    return <div className="flex aspect-[2/3] items-center justify-center text-xs text-slate-500">Loading poster...</div>;
  }
  return <img src={source} alt={`${title} movie poster`} className="aspect-[2/3] w-full object-cover" loading="lazy" />;
}

export default function TrendingMoviesHub() {
  const { user } = useAuth();
  const [movies, setMovies] = useState([]);
  const [title, setTitle] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const loadMovies = useCallback(async () => {
    if (!supabase) {
      setLoading(false);
      setFeedback({ type: 'error', text: 'Trending Movies is unavailable because Supabase is not configured.' });
      return;
    }
    const { data, error } = await supabase
      .from('trending_movies')
      .select('id, title, created_at')
      .order('created_at', { ascending: false });
    if (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not load movie posters.' });
      setMovies([]);
    } else {
      setMovies(data || []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    Promise.resolve().then(loadMovies);
  }, [loadMovies]);

  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl]
  );

  function chooseImage(event) {
    const file = event.target.files?.[0] || null;
    event.target.value = '';
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(file ? URL.createObjectURL(file) : '');
    setImageFile(file);
    setFeedback(null);
  }

  async function handleUpload(event) {
    event.preventDefault();
    if (!supabase || !user || uploading) {
      setFeedback({ type: 'error', text: 'Sign in to share a movie poster.' });
      return;
    }
    if (!imageFile) {
      setFeedback({ type: 'error', text: 'Choose a JPG or PNG poster image.' });
      return;
    }
    if (imageFile.size > MAX_IMAGE_BYTES) {
      setFeedback({ type: 'error', text: 'Poster images must be 5 MB or smaller.' });
      return;
    }
    if (!['image/jpeg', 'image/png'].includes(imageFile.type)) {
      setFeedback({ type: 'error', text: 'Choose a JPG or PNG poster image.' });
      return;
    }

    const cleanTitle = title.trim();
    if (!cleanTitle || cleanTitle.length > 120 || detectContactSharing(cleanTitle)) {
      setFeedback({
        type: 'error',
        text: detectContactSharing(cleanTitle)
          ? CONTACT_SHARING_NOTICE
          : 'Enter a movie title between 1 and 120 characters.',
      });
      return;
    }

    setUploading(true);
    setFeedback(null);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const token = sessionData.session?.access_token;
      if (!token) throw new Error('Sign in again before uploading a poster.');

      const imageBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('The selected poster could not be read.'));
        reader.onload = () => {
          if (typeof reader.result !== 'string') {
            reject(new Error('The selected poster could not be read.'));
            return;
          }
          resolve(reader.result.slice(reader.result.indexOf(',') + 1));
        };
        reader.readAsDataURL(imageFile);
      });
      const response = await fetchMovieApi(`${API_URL}/api/trending-movies/upload-image`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: cleanTitle,
          contentType: imageFile.type,
          imageBase64,
        }),
      });
      const result = await readApiPayload(response, 'The poster could not be uploaded.');
      if (!response.ok) throw new Error(result.error || 'The poster could not be uploaded.');

      setTitle('');
      setImageFile(null);
      setPreviewUrl('');
      setFeedback({ type: 'success', text: 'Movie poster added to Trending Movies.' });
      await loadMovies();
    } catch (error) {
      setFeedback({ type: 'error', text: error.message || 'The poster could not be uploaded.' });
    } finally {
      setUploading(false);
    }
  }

  return (
    <section className="mx-auto max-w-5xl space-y-4 text-sm">
      <header className="rounded-2xl border border-slate-800 bg-[#070a18] p-5">
        <div className="flex items-center gap-2 text-white">
          <Film className="h-5 w-5 text-fuchsia-300" />
          <h1 className="text-lg font-bold">Trending Movies</h1>
        </div>
        <p className="mt-2 text-xs text-slate-400">
          Share movie titles and poster images. Posters are OCR-screened and QR codes are rejected
          before they are stored; failed screening means no upload.
        </p>
      </header>

      {feedback && (
        <p
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
          }`}
        >
          {feedback.type === 'success'
            ? <ShieldCheck className="h-4 w-4 shrink-0" />
            : <AlertCircle className="h-4 w-4 shrink-0" />}
          {feedback.text}
        </p>
      )}

      <form onSubmit={handleUpload} className="grid gap-4 rounded-2xl border border-slate-800 bg-[#070a18] p-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <div className="space-y-3">
          <label className="block text-xs text-slate-300">
            Movie title
            <input
              required
              maxLength={120}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Enter the movie title"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs text-white"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-700 bg-[#0d1126] px-3 py-4 text-xs text-slate-300 hover:border-fuchsia-500/50">
            <ImagePlus className="h-4 w-4 text-fuchsia-300" />
            {imageFile ? imageFile.name : 'Choose poster image (JPG/PNG, max 5 MB)'}
            <input
              type="file"
              accept="image/jpeg,image/png"
              className="sr-only"
              disabled={uploading}
              onChange={chooseImage}
            />
          </label>
          <button
            type="submit"
            disabled={uploading || !title.trim() || !imageFile}
            className="rounded-lg bg-fuchsia-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            {uploading ? 'Screening poster...' : 'Add Movie'}
          </button>
        </div>
        <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#0d1126]">
          {previewUrl ? (
            <img src={previewUrl} alt="Selected movie poster preview" className="aspect-[2/3] w-full object-cover" />
          ) : (
            <div className="flex aspect-[2/3] items-center justify-center text-xs text-slate-500">
              Poster preview
            </div>
          )}
        </div>
      </form>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Movie posters</h2>
        {loading ? (
          <p className="py-8 text-center text-xs text-slate-400">Loading movie posters...</p>
        ) : movies.length === 0 ? (
          <p className="rounded-xl border border-slate-800 bg-[#070a18] p-6 text-center text-xs text-slate-400">
            No movie posters have been added yet.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {movies.map((movie) => (
              <article key={movie.id} className="overflow-hidden rounded-xl border border-slate-800 bg-[#070a18]">
                <MoviePoster movieId={movie.id} title={movie.title} />
                <div className="space-y-1 p-3">
                  <h3 className="line-clamp-2 text-xs font-semibold text-white">{movie.title}</h3>
                  <time className="block text-[10px] text-slate-500" dateTime={movie.created_at}>
                    Added {new Date(movie.created_at).toLocaleDateString()}
                  </time>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}
