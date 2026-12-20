/**
 * Lazy Notes — Canonical YouTube Timestamp Synchronization Utility
 *
 * Guarantees that the displayed timestamp badge (MM:SS / HH:MM:SS) and the
 * clickable YouTube playback URL (`https://www.youtube.com/watch?v=<id>&t=<seconds>s`)
 * are always derived from a single canonical integer `seconds` value, clamped to
 * the video's duration and stripped of any duplicate or conflicting query parameters.
 */

(() => {
  'use strict';

  const ALLOWED_YT_HOSTS = new Set([
    'youtube.com',
    'www.youtube.com',
    'm.youtube.com',
    'music.youtube.com',
    'youtu.be',
    'www.youtu.be',
    'youtube-nocookie.com',
    'www.youtube-nocookie.com'
  ]);

  const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

  function extractVideoId(input) {
    if (typeof input !== 'string') return '';
    const trimmed = input.trim();
    if (!trimmed) return '';
    if (VIDEO_ID_RE.test(trimmed)) return trimmed;

    try {
      const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      const parsed = new URL(normalized);
      const host = parsed.hostname.toLowerCase();
      if (!ALLOWED_YT_HOSTS.has(host)) return '';

      let id = '';
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (host === 'youtu.be' || host === 'www.youtu.be') {
        id = parts[0] || '';
      } else if (parsed.searchParams.has('v')) {
        id = parsed.searchParams.get('v') || '';
      } else if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
        id = parts[1] || '';
      }
      return VIDEO_ID_RE.test(id) ? id : '';
    } catch {
      return '';
    }
  }

  function parseFormattedTimestamp(formatted) {
    if (typeof formatted !== 'string') return null;
    const trimmed = formatted.trim();
    if (!trimmed) return null;

    const parts = trimmed.split(':').map((p) => p.trim());
    if (parts.length < 2 || parts.length > 3) return null;
    if (!parts.every((p) => /^\d+$/.test(p))) return null;

    const nums = parts.map((p) => Number.parseInt(p, 10));
    if (parts.length === 2) {
      const [mins, secs] = nums;
      if (secs >= 60) return null;
      return mins * 60 + secs;
    }
    const [hrs, mins, secs] = nums;
    if (mins >= 60 || secs >= 60) return null;
    return hrs * 3600 + mins * 60 + secs;
  }

  function formatTimestamp(totalSeconds) {
    const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
    const hours = Math.floor(safe / 3600);
    const minutes = Math.floor((safe % 3600) / 60);
    const seconds = safe % 60;
    const pad = (n) => String(n).padStart(2, '0');
    if (hours > 0) {
      return `${hours}:${pad(minutes)}:${pad(seconds)}`;
    }
    return `${pad(minutes)}:${pad(seconds)}`;
  }

  function buildYouTubeTimestampUrl(videoIdOrUrl, totalSeconds) {
    const videoId = extractVideoId(videoIdOrUrl);
    if (!videoId) return '#';
    const seconds = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
    return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&t=${seconds}s`;
  }

  /**
   * Normalizes a timestamp entry (from newly generated notes, saved encrypted notes,
   * or guest notes) using a single canonical integer `startSeconds` value.
   */
  function normalizeTimestampEntry(ts, meta) {
    if (!ts || typeof ts !== 'object') {
      return { startSeconds: 0, formattedTime: '00:00', youtubeUrl: '#' };
    }

    let seconds = null;
    if (typeof ts.startSeconds === 'number' && Number.isFinite(ts.startSeconds) && ts.startSeconds >= 0) {
      seconds = Math.floor(ts.startSeconds);
    } else if (typeof ts.formattedTime === 'string') {
      seconds = parseFormattedTimestamp(ts.formattedTime);
    }

    if (seconds === null && typeof ts.youtubeUrl === 'string') {
      try {
        const parsed = new URL(ts.youtubeUrl);
        const tParam = parsed.searchParams.get('t') || parsed.searchParams.get('start') || '';
        const match = /^(\d+)s?$/i.exec(tParam.trim());
        if (match) seconds = Number.parseInt(match[1], 10);
      } catch {
        // ignore
      }
    }

    if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
      seconds = 0;
    }

    const maxDuration =
      meta && typeof meta.durationSeconds === 'number' && Number.isFinite(meta.durationSeconds) && meta.durationSeconds > 0
        ? Math.floor(meta.durationSeconds)
        : null;
    if (maxDuration !== null && seconds > maxDuration) {
      seconds = maxDuration;
    }

    const videoId =
      extractVideoId(meta && meta.videoId) ||
      extractVideoId(meta && meta.canonicalUrl) ||
      extractVideoId(ts.youtubeUrl);

    return {
      startSeconds: seconds,
      formattedTime: formatTimestamp(seconds),
      youtubeUrl: videoId ? buildYouTubeTimestampUrl(videoId, seconds) : '#'
    };
  }

  window.LazyNotesTimestamps = {
    extractVideoId,
    parseFormattedTimestamp,
    formatTimestamp,
    buildYouTubeTimestampUrl,
    normalizeTimestampEntry
  };
})();
