/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  deleteDoc,
  where,
} from 'firebase/firestore';
import {
  Tv,
  Calendar,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Plus,
  CheckCircle2,
  Trash2,
  Search,
  ChevronUp,
  ChevronDown,
  LogOut,
  Film,
  BookmarkCheck,
  RefreshCw,
} from 'lucide-react';
import {
  db,
  handleFirestoreError,
  initAuth,
  logOutUser,
  OperationType,
  signInWithGoogle,
} from './firebase';
import {
  alignChannelsToLiveSlots,
  CATEGORIES,
  ContentCategory,
  DEFAULT_EPG_CHANNELS,
  EpgChannel,
  EpgProgram,
  formatTimeSlotKey,
  getLiveTimeSlots,
  ScheduledSlotDoc,
} from './data/guideData';
import { ScheduleModal } from './components/ScheduleModal';
import { fetchUserYouTubeGuide } from './services/youtubeService';

type ActiveSection = 'guide' | 'subscriptions' | 'recommendations' | 'dvr';

export default function App() {
  // Auth & OAuth Token state
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Imported Live YouTube Subscriptions & Recommendations
  const [importedYouTubeChannels, setImportedYouTubeChannels] = useState<EpgChannel[]>([]);
  const [importedRecommendations, setImportedRecommendations] = useState<EpgProgram[]>([]);
  const [isLoadingYouTube, setIsLoadingYouTube] = useState(false);
  const [youtubeSyncError, setYoutubeSyncError] = useState<string | null>(null);

  // Navigation & UI state
  const [activeSection, setActiveSection] = useState<ActiveSection>('guide');
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | ContentCategory>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [scrollSpeed, setScrollSpeed] = useState<1 | 2>(1);
  const [crtScanlines, setCrtScanlines] = useState(true);
  const [isMuted, setIsMuted] = useState(true);

  // Live Clock & Dynamic Real-Time Half-Hour Time Slots
  const [now, setNow] = useState<Date>(new Date());
  const liveSlots = React.useMemo(
    () => getLiveTimeSlots(now),
    // Recompute slots only when the half-hour boundary changes
    [Math.floor(now.getTime() / (30 * 60 * 1000))]
  );

  // Currently tuned program in the upper-right PIP CRT monitor
  const [activeProgram, setActiveProgram] = useState<EpgProgram>(
    DEFAULT_EPG_CHANNELS[0].programs[0]
  );

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalInitialProgram, setModalInitialProgram] = useState<EpgProgram | null>(null);

  // Confirmation modal for deletion
  const [confirmDeleteId, setConfirmDeleteId] = useState<{
    type: 'schedule' | 'channel';
    id: string;
    title: string;
  } | null>(null);

  // Firestore synced user collections
  const [userSchedules, setUserSchedules] = useState<ScheduledSlotDoc[]>([]);
  const [customChannels, setCustomChannels] = useState<EpgChannel[]>([]);
  const [loadingFirestore, setLoadingFirestore] = useState(false);

  // Auto-scrolling grid container ref
  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  const isUserHoveringGrid = useRef(false);

  // 1. Live Broadcast Clock
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // 2. Firebase Auth state listener with in-memory OAuth token management
  useEffect(() => {
    const unsub = initAuth(
      (currentUser, token) => {
        setUser(currentUser);
        if (token) {
          setAccessToken(token);
        }
        setAuthReady(true);
      },
      () => {
        setUser(null);
        setAccessToken(null);
        setImportedYouTubeChannels([]);
        setImportedRecommendations([]);
        setAuthReady(true);
      }
    );
    return () => unsub();
  }, []);

  // Helper to import actual YouTube subscriptions and recommendations using the OAuth access token
  const loadYouTubeData = async (token: string) => {
    setIsLoadingYouTube(true);
    setYoutubeSyncError(null);
    try {
      const data = await fetchUserYouTubeGuide(token);
      setImportedYouTubeChannels(data.channels);
      setImportedRecommendations(data.recommendations);
      if (data.channels.length > 0 && data.channels[0].programs.length > 0) {
        setActiveProgram(data.channels[0].programs[0]);
      } else if (data.recommendations.length > 0) {
        setActiveProgram(data.recommendations[0]);
      }
    } catch (err) {
      setYoutubeSyncError(
        err instanceof Error
          ? err.message
          : 'Could not import YouTube subscriptions. Please reconnect YouTube.'
      );
    } finally {
      setIsLoadingYouTube(false);
    }
  };

  useEffect(() => {
    if (accessToken) {
      loadYouTubeData(accessToken);
    }
  }, [accessToken]);

  // 3. Firestore Listeners for `/schedules` and `/channels`
  useEffect(() => {
    if (!authReady || !user) {
      setUserSchedules([]);
      setCustomChannels([]);
      return;
    }

    setLoadingFirestore(true);

    const schedulesQuery = query(
      collection(db, 'schedules'),
      where('userId', '==', user.uid)
    );
    const unsubSchedules = onSnapshot(
      schedulesQuery,
      (snapshot) => {
        const items: ScheduledSlotDoc[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            userId: data.userId,
            videoId: data.videoId,
            title: data.title,
            channelName: data.channelName,
            channelNumber: data.channelNumber,
            callSign: data.callSign,
            category: data.category as ContentCategory,
            scheduledTimeSlot: data.scheduledTimeSlot,
            durationMinutes: data.durationMinutes,
            notes: data.notes || '',
            autoTune: Boolean(data.autoTune),
            status: data.status === 'watched' ? 'watched' : 'scheduled',
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          };
        });
        setUserSchedules(items);
        setLoadingFirestore(false);
      },
      (error) => {
        setLoadingFirestore(false);
        handleFirestoreError(error, OperationType.LIST, 'schedules');
      }
    );

    const channelsQuery = query(
      collection(db, 'channels'),
      where('userId', '==', user.uid)
    );
    const unsubChannels = onSnapshot(
      channelsQuery,
      (snapshot) => {
        const loadedChannels: EpgChannel[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            channelNumber: data.channelNumber,
            callSign: data.callSign,
            name: data.name,
            category: data.category as ContentCategory,
            handle: data.handle,
            isCustom: true,
            programs: [
              {
                id: `custom-prog-${d.id}-1`,
                videoId: 'jfKfPfyJRdk',
                title: `${data.name} — Subscriber Showcase Special`,
                channelName: data.name,
                channelNumber: data.channelNumber,
                callSign: data.callSign,
                category: data.category as ContentCategory,
                slotIndex: 0,
                spanBlocks: 2,
                actualDurationLabel: '60m block',
                timeSlot: liveSlots[0].key,
                durationMinutes: 60,
                description: `Custom subscribed station ${data.handle}. Click "Schedule" to program specific YouTube videos onto this channel row.`,
                viewsLabel: 'SUBSCRIBED',
                publishedYear: '2026',
                ratingTag: 'HD',
              },
              {
                id: `custom-prog-${d.id}-2`,
                videoId: 'UIwdCN4dV6w',
                title: `${data.name} — Feature Presentation`,
                channelName: data.name,
                channelNumber: data.channelNumber,
                callSign: data.callSign,
                category: data.category as ContentCategory,
                slotIndex: 2,
                spanBlocks: 2,
                actualDurationLabel: '60m block',
                timeSlot: liveSlots[2].key,
                durationMinutes: 60,
                description: `Feature broadcast block for ${data.name} (${data.handle}).`,
                viewsLabel: 'FEATURE',
                publishedYear: '2026',
                ratingTag: 'CC',
              },
              {
                id: `custom-prog-${d.id}-3`,
                videoId: 'HeQX2HjkcNo',
                title: `${data.name} — Encore Broadcast Block`,
                channelName: data.name,
                channelNumber: data.channelNumber,
                callSign: data.callSign,
                category: data.category as ContentCategory,
                slotIndex: 4,
                spanBlocks: 2,
                actualDurationLabel: '60m block',
                timeSlot: liveSlots[4].key,
                durationMinutes: 60,
                description: `Encore presentation block for ${data.name} (${data.handle}).`,
                viewsLabel: 'ENCORE',
                publishedYear: '2026',
                ratingTag: 'TV-G',
              },
            ],
          };
        });
        setCustomChannels(loadedChannels);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'channels');
      }
    );

    return () => {
      unsubSchedules();
      unsubChannels();
    };
  }, [authReady, user, liveSlots]);

  // 4. Authentic 90s Prevue Channel Continuous Vertical Auto-Scroll Loop
  useEffect(() => {
    if (!autoScroll || activeSection !== 'guide') return;

    let animationFrameId: number;
    let lastTimestamp = 0;

    const step = (timestamp: number) => {
      if (!lastTimestamp) lastTimestamp = timestamp;
      const elapsed = timestamp - lastTimestamp;

      if (elapsed > 32 && gridScrollRef.current && !isUserHoveringGrid.current) {
        const container = gridScrollRef.current;
        const maxScroll = container.scrollHeight - container.clientHeight;
        if (maxScroll > 10) {
          if (container.scrollTop >= maxScroll - 2) {
            container.scrollTop = 0;
          } else {
            container.scrollTop += scrollSpeed * 0.45;
          }
        }
        lastTimestamp = timestamp;
      }
      animationFrameId = requestAnimationFrame(step);
    };

    animationFrameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(animationFrameId);
  }, [autoScroll, scrollSpeed, activeSection]);

  // Combine user's real imported YouTube channels (when available) + custom channels,
  // and align every program row strictly across the 6 live 30-minute time blocks (total 180 mins)
  const activeChannelLineup: EpgChannel[] = React.useMemo(() => {
    const primaryFeed =
      importedYouTubeChannels.length > 0
        ? importedYouTubeChannels
        : DEFAULT_EPG_CHANNELS;
    return alignChannelsToLiveSlots([...primaryFeed, ...customChannels], liveSlots);
  }, [importedYouTubeChannels, customChannels, liveSlots]);

  const allChannels: EpgChannel[] = React.useMemo(() => {
    return activeChannelLineup.filter((ch) => {
      const matchesCat = selectedCategory === 'ALL' || ch.category === selectedCategory;
      const matchesSearch =
        !searchQuery.trim() ||
        ch.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        ch.callSign.toLowerCase().includes(searchQuery.toLowerCase()) ||
        ch.programs.some((p) =>
          p.title.toLowerCase().includes(searchQuery.toLowerCase())
        );
      return matchesCat && matchesSearch;
    });
  }, [activeChannelLineup, selectedCategory, searchQuery]);

  // Calculate the live progress percentage across the 6 half-hour columns (180 minutes total)
  const liveProgressPercent = React.useMemo(() => {
    if (liveSlots.length === 0) return 0;
    const windowStartMs = liveSlots[0].startTime.getTime();
    const totalWindowMs = 6 * 30 * 60 * 1000; // 3 hours
    const elapsedMs = Math.max(0, now.getTime() - windowStartMs);
    return Math.min(100, (elapsedMs / totalWindowMs) * 100);
  }, [now, liveSlots]);

  // Auth & YouTube Import Handler
  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setYoutubeSyncError(null);
    try {
      const result = await signInWithGoogle();
      setUser(result.user);
      if (result.accessToken) {
        setAccessToken(result.accessToken);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In was cancelled.');
    }
  };

  // Firestore Write Handlers (strictly adhering to firebase-blueprint.json & firestore.rules)
  const handleSaveSchedule = async (payload: {
    videoId: string;
    title: string;
    channelName: string;
    channelNumber: string;
    callSign: string;
    category: ContentCategory;
    scheduledTimeSlot: string;
    durationMinutes: number;
    notes: string;
    autoTune: boolean;
  }) => {
    if (!user) {
      await handleGoogleSignIn();
      return;
    }

    const scheduleId = `slot_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const path = `schedules/${scheduleId}`;

    try {
      await setDoc(doc(db, 'schedules', scheduleId), {
        userId: user.uid,
        videoId: payload.videoId.slice(0, 32),
        title: payload.title.slice(0, 160),
        channelName: payload.channelName.slice(0, 100),
        channelNumber: payload.channelNumber.slice(0, 10),
        callSign: payload.callSign.slice(0, 12),
        category: payload.category,
        scheduledTimeSlot: payload.scheduledTimeSlot.slice(0, 20),
        durationMinutes: Math.min(240, Math.max(15, Math.round(payload.durationMinutes))),
        notes: payload.notes.slice(0, 280),
        autoTune: Boolean(payload.autoTune),
        status: 'scheduled',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  };

  const handleSaveCustomChannel = async (payload: {
    channelNumber: string;
    callSign: string;
    name: string;
    category: ContentCategory;
    handle: string;
  }) => {
    if (!user) {
      await handleGoogleSignIn();
      return;
    }

    const channelId = `chan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const path = `channels/${channelId}`;

    try {
      await setDoc(doc(db, 'channels', channelId), {
        userId: user.uid,
        channelNumber: payload.channelNumber.slice(0, 10),
        callSign: payload.callSign.slice(0, 12),
        name: payload.name.slice(0, 100),
        category: payload.category,
        handle: payload.handle.slice(0, 80),
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  };

  const handleMarkSlotWatched = async (slot: ScheduledSlotDoc) => {
    if (!user || slot.status === 'watched') return;
    const path = `schedules/${slot.id}`;
    try {
      await updateDoc(doc(db, 'schedules', slot.id), {
        status: 'watched',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  const handleExecuteDelete = async () => {
    if (!confirmDeleteId || !user) return;
    const { type, id } = confirmDeleteId;
    const collectionName = type === 'schedule' ? 'schedules' : 'channels';
    const path = `${collectionName}/${id}`;
    setConfirmDeleteId(null);

    try {
      await deleteDoc(doc(db, collectionName, id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const handleStepChannel = (direction: 'up' | 'down') => {
    const flatPrograms = allChannels.flatMap((c) => c.programs);
    if (flatPrograms.length === 0) return;
    const idx = flatPrograms.findIndex((p) => p.id === activeProgram.id);
    if (idx === -1) {
      setActiveProgram(flatPrograms[0]);
      return;
    }
    const nextIdx =
      direction === 'down'
        ? (idx + 1) % flatPrograms.length
        : (idx - 1 + flatPrograms.length) % flatPrograms.length;
    setActiveProgram(flatPrograms[nextIdx]);
  };

  const openScheduleForProgram = (prog: EpgProgram) => {
    setModalInitialProgram(prog);
    setIsModalOpen(true);
  };

  const formattedClock = now.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });

  const formattedDate = now.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  // Use imported YouTube recommendations when signed in & synced, otherwise default picks
  const recommendedPrograms = React.useMemo(() => {
    if (importedRecommendations.length > 0) {
      return importedRecommendations;
    }
    return activeChannelLineup.flatMap((ch) =>
      ch.programs.filter((p) => p.isRecommended)
    );
  }, [importedRecommendations, activeChannelLineup]);

  // Format end time label for a program block (e.g., "6:00 AM - 6:30 AM (1 Block · 30m)")
  const getProgramTimeRangeLabel = (prog: EpgProgram) => {
    const startLabel = formatTimeSlotKey(prog.timeSlot);
    const match = /^(\d{1,2}):(\d{2})$/.exec(prog.timeSlot);
    if (!match) return startLabel;
    const startMins = Number(match[1]) * 60 + Number(match[2]);
    const endMins = (startMins + prog.durationMinutes) % (24 * 60);
    const endH = String(Math.floor(endMins / 60)).padStart(2, '0');
    const endM = String(endMins % 60).padStart(2, '0');
    const endLabel = formatTimeSlotKey(`${endH}:${endM}`);
    return `${startLabel} – ${endLabel}`;
  };

  return (
    <div
      className={`min-h-screen bg-[#050A1F] text-white flex flex-col ${
        crtScanlines ? 'crt-scanlines' : ''
      }`}
    >
      {/* STRICT 3-ZONE TOP BAR CONTRACT */}
      <header className="flex items-center justify-between gap-8 px-6 py-3 bg-[#091235] border-b-2 border-[#FACC15]">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#guide"
          onClick={(e) => {
            e.preventDefault();
            setActiveSection('guide');
          }}
          className="text-2xl font-extrabold tracking-wider uppercase font-display text-[#FACC15] whitespace-nowrap shrink-0"
        >
          TUBEGUIDE EPG
        </a>

        {/* Zone 2: 4 concise single-line text navigation links */}
        <nav className="flex items-center gap-6 text-sm font-semibold">
          <a
            href="#guide"
            onClick={(e) => {
              e.preventDefault();
              setActiveSection('guide');
            }}
            className={`transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
              activeSection === 'guide'
                ? 'text-[#FACC15] border-b-2 border-[#FACC15]'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Live Guide
          </a>
          <a
            href="#subscriptions"
            onClick={(e) => {
              e.preventDefault();
              setActiveSection('subscriptions');
            }}
            className={`transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
              activeSection === 'subscriptions'
                ? 'text-[#FACC15] border-b-2 border-[#FACC15]'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Subscriptions
          </a>
          <a
            href="#recommendations"
            onClick={(e) => {
              e.preventDefault();
              setActiveSection('recommendations');
            }}
            className={`transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
              activeSection === 'recommendations'
                ? 'text-[#FACC15] border-b-2 border-[#FACC15]'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Recommendations
          </a>
          <a
            href="#dvr"
            onClick={(e) => {
              e.preventDefault();
              setActiveSection('dvr');
            }}
            className={`transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
              activeSection === 'dvr'
                ? 'text-[#FACC15] border-b-2 border-[#FACC15]'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Scheduled Lineup ({userSchedules.length})
          </a>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center shrink-0">
          {user && accessToken ? (
            <button
              onClick={() => {
                setModalInitialProgram(activeProgram);
                setIsModalOpen(true);
              }}
              className="px-4 py-2 text-xs font-bold uppercase tracking-wider bg-[#FACC15] text-[#050A1F] hover:bg-yellow-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              + Schedule Video
            </button>
          ) : (
            <button
              onClick={handleGoogleSignIn}
              className="gsi-material-button inline-flex items-center gap-2.5 px-4 py-2 bg-white text-slate-900 hover:bg-slate-100 text-xs font-bold tracking-wide transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <svg
                version="1.1"
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 48 48"
                className="w-4 h-4 shrink-0"
              >
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              <span>{user ? 'Connect YouTube Feed' : 'Sign in with Google'}</span>
            </button>
          )}
        </div>
      </header>

      {(authError || youtubeSyncError) && (
        <div className="bg-red-950 border-b border-red-500 px-6 py-2 text-xs text-red-200 flex items-center justify-between gap-4">
          <span>{authError || youtubeSyncError}</span>
          <div className="flex items-center gap-3 shrink-0">
            {youtubeSyncError && (
              <button
                onClick={handleGoogleSignIn}
                className="text-amber-300 font-bold underline cursor-pointer"
              >
                Re-authorize YouTube
              </button>
            )}
            <button
              onClick={() => {
                setAuthError(null);
                setYoutubeSyncError(null);
              }}
              className="text-red-300 underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* MAIN EPG SPLIT WORKSPACE */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-4 flex flex-col gap-4">
        {/* TOP HALF: 1990s PREVUE CHANNEL SPLIT DECK (INFO MONITOR LEFT + LIVE YOUTUBE PIP RIGHT) */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Left 7 Columns: Now Tuning / Program Info Deck & DVR Queue Summary */}
          <div className="lg:col-span-7 bg-[#0A1338] border-2 border-[#1D4ED8] p-5 flex flex-col justify-between">
            <div>
              {/* Top Broadcast Telemetry Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-blue-800">
                <div className="flex items-center gap-2 text-xs font-mono-tabular text-[#FACC15]">
                  <span>CH {activeProgram.channelNumber}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeProgram.callSign}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeProgram.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeProgram.ratingTag}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-cyan-300">
                    {importedYouTubeChannels.length > 0
                      ? `LIVE YOUTUBE FEED (${importedYouTubeChannels.length} CHANNELS)`
                      : 'PREVIEW LINEUP'}
                  </span>
                </div>

                <div className="flex items-center gap-3 text-xs font-mono-tabular text-cyan-300">
                  <span>{formattedDate}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#FACC15] font-bold">{formattedClock}</span>
                </div>
              </div>

              {/* Active Program Headline & Description */}
              <div className="mb-4">
                <p className="text-xs uppercase tracking-widest text-cyan-300 font-semibold mb-1">
                  Now Previewing on {activeProgram.channelName}
                </p>
                <h1
                  className="text-2xl sm:text-3xl font-bold uppercase tracking-wide text-white font-display leading-tight mb-2"
                  style={{ textWrap: 'balance' }}
                >
                  {activeProgram.title}
                </h1>
                <p className="text-sm text-slate-200 leading-relaxed max-w-2xl line-clamp-3">
                  {activeProgram.description}
                </p>
              </div>

              {/* Clean Unboxed Metadata Line (Zero-Pill Discipline) */}
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300 font-mono-tabular mb-5">
                <span className="text-[#FACC15] font-semibold">
                  Block {getProgramTimeRangeLabel(activeProgram)}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Covers {activeProgram.durationMinutes} Min ({activeProgram.spanBlocks}{' '}
                  {activeProgram.spanBlocks === 1 ? 'Time Block' : 'Time Blocks'})
                </span>
                {activeProgram.actualDurationLabel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Video Runtime {activeProgram.actualDurationLabel}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>{activeProgram.viewsLabel}</span>
              </div>
            </div>

            {/* Bottom Controls inside Info Deck */}
            <div className="pt-4 border-t border-blue-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => openScheduleForProgram(activeProgram)}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#FACC15] text-[#050A1F] text-xs font-bold uppercase tracking-wider hover:bg-yellow-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Calendar className="w-4 h-4" />
                  Schedule Viewing Time
                </button>
                <button
                  onClick={() => {
                    setModalInitialProgram(null);
                    setIsModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F2167] text-white border border-blue-600 text-xs font-bold uppercase tracking-wider hover:border-[#FACC15] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5 text-[#FACC15]" />
                  Custom URL / Channel
                </button>
                {user && (
                  <button
                    onClick={() =>
                      accessToken ? loadYouTubeData(accessToken) : handleGoogleSignIn()
                    }
                    disabled={isLoadingYouTube}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#050A1F] text-cyan-300 border border-blue-700 text-xs font-bold uppercase tracking-wider hover:border-[#FACC15] hover:text-[#FACC15] transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isLoadingYouTube ? 'animate-spin' : ''}`}
                    />
                    {isLoadingYouTube
                      ? 'Syncing YouTube...'
                      : accessToken
                      ? 'Refresh YouTube'
                      : 'Import My YouTube'}
                  </button>
                )}
              </div>

              {/* Channel Surf Remote Controls */}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleStepChannel('up')}
                  className="inline-flex items-center gap-1 px-3 py-2 bg-[#050A1F] border border-blue-700 text-xs font-mono-tabular text-slate-200 hover:border-[#FACC15] hover:text-[#FACC15] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  title="Previous Channel Program"
                >
                  <ChevronUp className="w-4 h-4" />
                  CH UP
                </button>
                <button
                  onClick={() => handleStepChannel('down')}
                  className="inline-flex items-center gap-1 px-3 py-2 bg-[#050A1F] border border-blue-700 text-xs font-mono-tabular text-slate-200 hover:border-[#FACC15] hover:text-[#FACC15] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  title="Next Channel Program"
                >
                  <ChevronDown className="w-4 h-4" />
                  CH DN
                </button>
              </div>
            </div>
          </div>

          {/* Right 5 Columns: Live Embedded YouTube CRT Preview Monitor */}
          <div className="lg:col-span-5 bg-[#0A1338] border-2 border-[#FACC15] flex flex-col justify-between overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2 bg-[#0F2167] border-b border-blue-800">
              <div className="flex items-center gap-2 text-xs font-mono-tabular text-[#FACC15]">
                <Tv className="w-4 h-4" />
                <span>PREVUE PIP MONITOR · CH {activeProgram.channelNumber}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsMuted(!isMuted)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#050A1F] border border-blue-700 text-xs font-mono-tabular text-slate-200 hover:border-[#FACC15] cursor-pointer whitespace-nowrap shrink-0"
                >
                  {isMuted ? (
                    <>
                      <VolumeX className="w-3.5 h-3.5 text-amber-400" />
                      <span>MUTED</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                      <span>AUDIO ON</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* 16:9 YouTube IFrame Player */}
            <div className="relative w-full aspect-video bg-black">
              <iframe
                key={`${activeProgram.videoId}-${isMuted}`}
                src={`https://www.youtube.com/embed/${activeProgram.videoId}?autoplay=1&mute=${
                  isMuted ? 1 : 0
                }&rel=0&modestbranding=1`}
                title={activeProgram.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="w-full h-full border-0"
              />
            </div>

            {/* Monitor Under-bar with Account & CRT Scanline Toggle */}
            <div className="px-4 py-2.5 bg-[#050A1F] border-t border-blue-900 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-slate-300 truncate">
                {user ? (
                  <>
                    <span className="text-emerald-400 font-mono-tabular">
                      {importedYouTubeChannels.length > 0 ? 'YT LIVE:' : 'ACCOUNT:'}
                    </span>
                    <span className="truncate">{user.displayName || user.email}</span>
                    {!accessToken && (
                      <button
                        onClick={handleGoogleSignIn}
                        className="text-[#FACC15] font-bold hover:underline ml-1 cursor-pointer shrink-0"
                      >
                        Load YouTube Subs
                      </button>
                    )}
                    <button
                      onClick={logOutUser}
                      className="inline-flex items-center gap-1 text-amber-300 hover:underline ml-2 cursor-pointer shrink-0"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sign Out
                    </button>
                  </>
                ) : (
                  <span className="text-amber-300">
                    Sign in with Google to import your actual YouTube subscriptions
                  </span>
                )}
              </div>

              <button
                onClick={() => setCrtScanlines(!crtScanlines)}
                className="text-xs font-mono-tabular text-cyan-300 hover:text-[#FACC15] cursor-pointer whitespace-nowrap shrink-0"
              >
                CRT LINES: {crtScanlines ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>
        </section>

        {/* WORKSPACE TOOLBAR: Category Filters, Search Input, Auto-Scroll Speed Controls */}
        <section className="bg-[#091235] border border-blue-800 px-4 py-3 flex flex-wrap items-center justify-between gap-4">
          {/* Category Segmented Filter Buttons */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setSelectedCategory('ALL')}
              className={`px-3 py-1.5 text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                selectedCategory === 'ALL'
                  ? 'bg-[#FACC15] text-[#050A1F]'
                  : 'bg-[#050A1F] text-slate-300 border border-blue-800 hover:border-blue-500'
              }`}
            >
              All Channels
            </button>
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  selectedCategory === cat
                    ? 'bg-[#FACC15] text-[#050A1F]'
                    : 'bg-[#050A1F] text-slate-300 border border-blue-800 hover:border-blue-500'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Search & Auto-Scroll Controls */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter channels or videos..."
                className="pl-8 pr-3 py-1.5 bg-[#050A1F] border border-blue-700 text-xs text-white focus:outline-none focus:border-[#FACC15] w-48 sm:w-56"
              />
            </div>

            {activeSection === 'guide' && (
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setAutoScroll(!autoScroll)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold uppercase tracking-wider border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    autoScroll
                      ? 'bg-emerald-950/80 border-emerald-500 text-emerald-300'
                      : 'bg-[#050A1F] border-blue-700 text-slate-300'
                  }`}
                >
                  {autoScroll ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      Auto-Scroll: ON
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      Auto-Scroll: PAUSED
                    </>
                  )}
                </button>

                <button
                  onClick={() => setScrollSpeed(scrollSpeed === 1 ? 2 : 1)}
                  className="px-2.5 py-1.5 bg-[#050A1F] border border-blue-700 text-xs font-mono-tabular text-[#FACC15] hover:border-[#FACC15] cursor-pointer whitespace-nowrap shrink-0"
                  title="Toggle TV Guide Vertical Scroll Speed"
                >
                  {scrollSpeed}x SPEED
                </button>
              </div>
            )}
          </div>
        </section>

        {/* BOTTOM HALF: DYNAMIC VIEWPORT BASED ON ACTIVE SECTION */}
        {activeSection === 'guide' && (
          <section className="bg-[#0A1338] border-2 border-[#1D4ED8] flex flex-col overflow-hidden">
            {/* Fixed Real-Time Header Bar (Current Half-Hour + Next 5 Half-Hour Blocks) */}
            <div className="grid grid-cols-12 bg-[#0F2167] border-b-2 border-[#FACC15] text-xs font-bold uppercase tracking-wider font-mono-tabular">
              <div className="col-span-3 sm:col-span-2 px-4 py-3 border-r border-blue-700 text-[#FACC15] flex items-center justify-between">
                <span>STATION</span>
                <span className="text-cyan-300">{formattedClock}</span>
              </div>
              <div className="col-span-9 sm:col-span-10 grid grid-cols-6 relative">
                {/* Live Time Progress Indicator Line inside the Time Header */}
                <div
                  style={{ left: `${liveProgressPercent}%` }}
                  className="absolute top-0 bottom-0 w-0.5 bg-[#FACC15] z-10 pointer-events-none"
                  title={`Current Time: ${formattedClock}`}
                />
                {liveSlots.map((slot, idx) => (
                  <div
                    key={slot.key}
                    className={`px-3 py-3 border-r border-blue-800 last:border-r-0 truncate flex items-center justify-between ${
                      idx === 0
                        ? 'bg-[#173299] text-[#FACC15]'
                        : 'text-[#FACC15]'
                    }`}
                  >
                    <span>{slot.label}</span>
                    {idx === 0 && (
                      <span className="text-[10px] text-cyan-300 font-normal hidden xl:inline">
                        ON NOW
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Auto-Scrolling Channel & Program Matrix */}
            <div
              ref={gridScrollRef}
              onMouseEnter={() => {
                isUserHoveringGrid.current = true;
              }}
              onMouseLeave={() => {
                isUserHoveringGrid.current = false;
              }}
              className="epg-scroll-container max-h-[400px] overflow-y-auto divide-y divide-blue-900"
            >
              {isLoadingYouTube ? (
                <div className="p-8 space-y-3">
                  <div className="text-xs font-mono-tabular text-[#FACC15] uppercase tracking-wider text-center mb-2">
                    Importing Your YouTube Channel Subscriptions & Video Durations...
                  </div>
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="h-20 bg-[#050A1F] border border-blue-800 animate-pulse"
                    />
                  ))}
                </div>
              ) : allChannels.length === 0 ? (
                <div className="p-10 text-center">
                  <p className="text-sm text-slate-300 mb-3">
                    No channels match your current category filter or search query.
                  </p>
                  <button
                    onClick={() => {
                      setSelectedCategory('ALL');
                      setSearchQuery('');
                    }}
                    className="px-4 py-2 bg-[#FACC15] text-[#050A1F] text-xs font-bold uppercase tracking-wider cursor-pointer"
                  >
                    Reset Guide Filters
                  </button>
                </div>
              ) : (
                allChannels.map((channel) => {
                  const channelSchedules = userSchedules.filter(
                    (s) =>
                      s.callSign === channel.callSign ||
                      s.channelNumber === channel.channelNumber
                  );

                  return (
                    <div
                      key={channel.id}
                      className="grid grid-cols-12 items-stretch hover:bg-[#0D1B4E] transition-colors"
                    >
                      {/* Left Column: Channel Number + Call Sign */}
                      <div className="col-span-3 sm:col-span-2 p-3 bg-[#081030] border-r border-blue-800 flex flex-col justify-center">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-lg font-extrabold font-mono-tabular text-[#FACC15] leading-none">
                            {channel.channelNumber}
                          </span>
                          <span className="text-xs font-bold font-mono-tabular text-cyan-300 tracking-wider">
                            {channel.callSign}
                          </span>
                        </div>
                        <div className="text-xs text-slate-300 truncate mt-1 font-medium">
                          {channel.name}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono-tabular mt-0.5 flex items-center justify-between">
                          <span>{channel.category}</span>
                          {channel.isCustom && (
                            <button
                              onClick={() =>
                                setConfirmDeleteId({
                                  type: 'channel',
                                  id: channel.id,
                                  title: channel.name,
                                })
                              }
                              className="text-red-400 hover:text-red-300 cursor-pointer"
                              title="Remove custom channel"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Right 6 Columns: Strict 30-Minute Time Block Grid (6 blocks = 180 minutes) */}
                      <div className="col-span-9 sm:col-span-10 grid grid-cols-6 relative">
                        {channel.programs.map((prog) => {
                          // Explicit grid column start and span so a 30-min video spans 1 column (30m),
                          // a 60-min video spans 2 columns (60m), and a 90-min video spans 3 columns (90m)
                          const colStart = prog.slotIndex + 1;
                          const spanCols = prog.spanBlocks;
                          const isTuned = activeProgram.id === prog.id;
                          const matchingSchedule = channelSchedules.find(
                            (s) =>
                              s.videoId === prog.videoId ||
                              s.scheduledTimeSlot === prog.timeSlot
                          );

                          return (
                            <div
                              key={prog.id}
                              style={{
                                gridColumn: `${colStart} / span ${spanCols}`,
                              }}
                              onClick={() => setActiveProgram(prog)}
                              className={`p-3 border-r border-blue-800 last:border-r-0 flex flex-col justify-between cursor-pointer transition-colors overflow-hidden ${
                                isTuned
                                  ? 'bg-[#173299] ring-2 ring-inset ring-[#FACC15]'
                                  : matchingSchedule
                                  ? 'bg-amber-950/50 hover:bg-amber-900/50'
                                  : 'hover:bg-[#132672]'
                              }`}
                            >
                              <div>
                                <div className="flex items-center justify-between gap-1.5 mb-1">
                                  <span className="text-[11px] font-mono-tabular text-cyan-300 truncate">
                                    {getProgramTimeRangeLabel(prog)}
                                  </span>
                                  {matchingSchedule ? (
                                    <span className="text-[10px] font-mono-tabular font-bold text-[#FACC15] uppercase shrink-0">
                                      [DVR]
                                    </span>
                                  ) : (
                                    <span className="text-[10px] font-mono-tabular text-amber-300 shrink-0">
                                      {prog.durationMinutes}M BLOCK
                                    </span>
                                  )}
                                </div>
                                <div className="text-sm font-bold text-white leading-snug line-clamp-1">
                                  {prog.title}
                                </div>
                                <div className="text-xs text-slate-300 line-clamp-1 mt-0.5">
                                  {prog.description}
                                </div>
                              </div>

                              <div className="flex items-center justify-between gap-2 mt-2.5 pt-1.5 border-t border-blue-800/70">
                                <span className="text-[11px] font-mono-tabular text-slate-300 truncate">
                                  {prog.actualDurationLabel
                                    ? `${prog.actualDurationLabel} (${prog.spanBlocks}x30m)`
                                    : `${prog.durationMinutes}m`}{' '}
                                  · {prog.viewsLabel}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openScheduleForProgram(prog);
                                  }}
                                  className="px-2 py-0.5 bg-[#050A1F] border border-blue-600 text-[11px] font-bold uppercase tracking-wider text-[#FACC15] hover:bg-[#FACC15] hover:text-[#050A1F] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  + Schedule
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        )}

        {/* VIEW 2: SUBSCRIPTIONS CHANNEL DIRECTORY */}
        {activeSection === 'subscriptions' && (
          <section className="bg-[#0A1338] border-2 border-[#1D4ED8] p-5">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 mb-5 border-b border-blue-800">
              <div>
                <h2 className="text-2xl font-bold uppercase tracking-wider font-display text-[#FACC15]">
                  {importedYouTubeChannels.length > 0
                    ? `Your Imported YouTube Subscriptions (${importedYouTubeChannels.length})`
                    : 'Subscribed YouTube Channels & Lineup Directory'}
                </h2>
                <p className="text-xs text-slate-300 mt-0.5">
                  {importedYouTubeChannels.length > 0
                    ? 'Synced directly from your YouTube account with video runtimes aligned to 30-minute TV Guide time blocks.'
                    : 'Sign in with Google to import your real YouTube subscriptions, or add custom creator stations.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {(!user || !accessToken) && (
                  <button
                    onClick={handleGoogleSignIn}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-white text-slate-900 text-xs font-bold uppercase tracking-wider hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Import My YouTube Subscriptions
                  </button>
                )}
                <button
                  onClick={() => {
                    setModalInitialProgram(null);
                    setIsModalOpen(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#FACC15] text-[#050A1F] text-xs font-bold uppercase tracking-wider hover:bg-yellow-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Add Custom Subscription Channel
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {allChannels.map((ch) => (
                <div
                  key={ch.id}
                  className="bg-[#050A1F] border border-blue-800 p-4 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between text-xs font-mono-tabular text-[#FACC15] mb-2">
                      <span>CHANNEL {ch.channelNumber}</span>
                      <span>{ch.callSign}</span>
                    </div>
                    <h3 className="text-lg font-bold text-white font-display tracking-wide">
                      {ch.name}
                    </h3>
                    <div className="text-xs text-slate-400 font-mono-tabular mt-1">
                      <span>{ch.handle}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{ch.category}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{ch.programs.length} Time Blocks</span>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-blue-900 flex items-center justify-between gap-2">
                    <button
                      onClick={() => {
                        if (ch.programs[0]) {
                          setActiveProgram(ch.programs[0]);
                          setActiveSection('guide');
                        }
                      }}
                      className="px-3 py-1.5 bg-[#0F2167] text-white text-xs font-bold uppercase tracking-wider hover:bg-[#FACC15] hover:text-[#050A1F] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Tune Channel
                    </button>
                    {ch.isCustom && (
                      <button
                        onClick={() =>
                          setConfirmDeleteId({
                            type: 'channel',
                            id: ch.id,
                            title: ch.name,
                          })
                        }
                        className="p-1.5 text-red-400 hover:text-red-300 cursor-pointer"
                        title="Delete custom channel"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* VIEW 3: YOUTUBE RECOMMENDATIONS */}
        {activeSection === 'recommendations' && (
          <section className="bg-[#0A1338] border-2 border-[#1D4ED8] p-5">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 mb-5 border-b border-blue-800">
              <div>
                <h2 className="text-2xl font-bold uppercase tracking-wider font-display text-[#FACC15]">
                  {importedRecommendations.length > 0
                    ? `Your Personalized YouTube Recommendations (${importedRecommendations.length})`
                    : 'Featured YouTube Recommendations'}
                </h2>
                <p className="text-xs text-slate-300 mt-0.5">
                  {importedRecommendations.length > 0
                    ? 'Fresh uploads from your subscribed creators and trending YouTube picks with exact time block lengths.'
                    : 'High-signal picks from your subscribed creators ready to preview or lock into a live viewing time slot.'}
                </p>
              </div>
              {(!user || !accessToken) && (
                <button
                  onClick={handleGoogleSignIn}
                  className="px-4 py-2 bg-[#FACC15] text-[#050A1F] text-xs font-bold uppercase tracking-wider hover:bg-yellow-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Sign In to Load Personal Recommendations
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {recommendedPrograms.map((prog) => (
                <div
                  key={prog.id}
                  className="bg-[#050A1F] border border-blue-800 p-4 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2 text-xs font-mono-tabular text-cyan-300 mb-2">
                      <span>CH {prog.channelNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>{prog.callSign}</span>
                      <span aria-hidden="true">·</span>
                      <span>{getProgramTimeRangeLabel(prog)}</span>
                    </div>
                    <h3 className="text-lg font-bold text-white font-display tracking-wide mb-1.5">
                      {prog.title}
                    </h3>
                    <p className="text-xs text-slate-300 leading-relaxed mb-3 line-clamp-3">
                      {prog.description}
                    </p>
                  </div>

                  <div>
                    <div className="text-xs font-mono-tabular text-slate-400 mb-3">
                      <span>{prog.channelName}</span>
                      <span aria-hidden="true"> · </span>
                      <span>
                        {prog.durationMinutes}m Block
                        {prog.actualDurationLabel ? ` (${prog.actualDurationLabel})` : ''}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span>{prog.viewsLabel}</span>
                    </div>
                    <div className="flex items-center gap-2 pt-3 border-t border-blue-900">
                      <button
                        onClick={() => setActiveProgram(prog)}
                        className="flex-1 py-2 bg-[#0F2167] text-white text-xs font-bold uppercase tracking-wider hover:bg-blue-700 transition-colors cursor-pointer"
                      >
                        Preview in Monitor
                      </button>
                      <button
                        onClick={() => openScheduleForProgram(prog)}
                        className="flex-1 py-2 bg-[#FACC15] text-[#050A1F] text-xs font-bold uppercase tracking-wider hover:bg-yellow-300 transition-colors cursor-pointer"
                      >
                        + Schedule Slot
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* VIEW 4: SCHEDULED VIEWING LINEUP (DVR PLANNER) */}
        {activeSection === 'dvr' && (
          <section className="bg-[#0A1338] border-2 border-[#1D4ED8] p-5">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 mb-5 border-b border-blue-800">
              <div>
                <h2 className="text-2xl font-bold uppercase tracking-wider font-display text-[#FACC15]">
                  Personal DVR Scheduled Viewing Lineup
                </h2>
                <p className="text-xs text-slate-300 mt-0.5">
                  Your persisted viewing appointments stored in Firebase Firestore. Tune in or mark completed shows as watched.
                </p>
              </div>
              <button
                onClick={() => {
                  setModalInitialProgram(activeProgram);
                  setIsModalOpen(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 bg-[#FACC15] text-[#050A1F] text-xs font-bold uppercase tracking-wider hover:bg-yellow-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                Schedule New Viewing Slot
              </button>
            </div>

            {!user ? (
              <div className="p-8 bg-[#050A1F] border border-blue-800 text-center max-w-lg mx-auto my-4">
                <BookmarkCheck className="w-8 h-8 text-[#FACC15] mx-auto mb-3" />
                <h3 className="text-xl font-bold uppercase font-display text-white mb-2">
                  Sign In to Sync Your Scheduled TV Guide Lineup
                </h3>
                <p className="text-xs text-slate-300 mb-5 leading-relaxed">
                  Connect your Google account so your actual YouTube subscriptions, scheduled viewing times, and reminder notes persist across sessions.
                </p>
                <button
                  onClick={handleGoogleSignIn}
                  className="px-5 py-2.5 bg-[#FACC15] text-[#050A1F] text-xs font-bold uppercase tracking-wider hover:bg-yellow-300 transition-colors cursor-pointer"
                >
                  Sign in with Google
                </button>
              </div>
            ) : loadingFirestore ? (
              <div className="space-y-3">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-16 bg-[#050A1F] border border-blue-900 animate-pulse"
                  />
                ))}
              </div>
            ) : userSchedules.length === 0 ? (
              <div className="p-8 bg-[#050A1F] border border-blue-800 text-center max-w-lg mx-auto my-4">
                <Film className="w-8 h-8 text-cyan-300 mx-auto mb-3" />
                <h3 className="text-xl font-bold uppercase font-display text-white mb-2">
                  No Viewing Appointments Scheduled Yet
                </h3>
                <p className="text-xs text-slate-300 mb-5 leading-relaxed">
                  Click any program block in the scrolling TV Guide or paste any YouTube video URL to reserve a live viewing slot.
                </p>
                <button
                  onClick={() => {
                    setModalInitialProgram(activeProgram);
                    setIsModalOpen(true);
                  }}
                  className="px-5 py-2.5 bg-[#FACC15] text-[#050A1F] text-xs font-bold uppercase tracking-wider hover:bg-yellow-300 transition-colors cursor-pointer"
                >
                  Schedule First Video
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#0F2167] border-b border-blue-700 text-xs font-mono-tabular uppercase text-[#FACC15]">
                      <th className="py-3 px-4">Time Block</th>
                      <th className="py-3 px-4">Station</th>
                      <th className="py-3 px-4">Program Title & Notes</th>
                      <th className="py-3 px-4 text-right">Block Coverage</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-900 text-sm">
                    {userSchedules.map((slot) => {
                      const blocksCount = Math.max(
                        1,
                        Math.min(3, Math.round(slot.durationMinutes / 30))
                      ) as 1 | 2 | 3;

                      return (
                        <tr
                          key={slot.id}
                          className="bg-[#050A1F] hover:bg-[#0D1B4E] transition-colors"
                        >
                          <td className="py-3.5 px-4 font-mono-tabular text-[#FACC15] font-bold whitespace-nowrap">
                            {formatTimeSlotKey(slot.scheduledTimeSlot)}
                          </td>
                          <td className="py-3.5 px-4 font-mono-tabular text-xs text-cyan-300 whitespace-nowrap">
                            CH {slot.channelNumber} · {slot.callSign}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-bold text-white">{slot.title}</div>
                            <div className="text-xs text-slate-400">
                              {slot.channelName} · {slot.category}
                              {slot.notes ? ` · Note: "${slot.notes}"` : ''}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono-tabular text-xs text-slate-300 whitespace-nowrap">
                            {slot.durationMinutes} min ({blocksCount}{' '}
                            {blocksCount === 1 ? 'block' : 'blocks'})
                          </td>
                          <td className="py-3.5 px-4 font-mono-tabular text-xs whitespace-nowrap">
                            {slot.status === 'watched' ? (
                              <span className="text-emerald-400 font-semibold">
                                COMPLETED (WATCHED)
                              </span>
                            ) : (
                              <span className="text-amber-300 font-semibold">
                                SCHEDULED {slot.autoTune ? '· AUTO-TUNE' : ''}
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <button
                                onClick={() => {
                                  setActiveProgram({
                                    id: slot.id,
                                    videoId: slot.videoId,
                                    title: slot.title,
                                    channelName: slot.channelName,
                                    channelNumber: slot.channelNumber,
                                    callSign: slot.callSign,
                                    category: slot.category,
                                    slotIndex: 0,
                                    spanBlocks: blocksCount,
                                    timeSlot: slot.scheduledTimeSlot,
                                    durationMinutes:
                                      (slot.durationMinutes as 30 | 60 | 90) || 30,
                                    description:
                                      slot.notes ||
                                      `Scheduled DVR appointment on ${slot.channelName}.`,
                                    viewsLabel: 'DVR SLOT',
                                    publishedYear: '2026',
                                    ratingTag: 'HD',
                                  });
                                }}
                                className="px-2.5 py-1 bg-[#0F2167] text-white text-xs font-bold uppercase tracking-wider hover:bg-[#FACC15] hover:text-[#050A1F] transition-colors cursor-pointer"
                              >
                                Tune Now
                              </button>

                              {slot.status !== 'watched' && (
                                <button
                                  onClick={() => handleMarkSlotWatched(slot)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-950 border border-emerald-600 text-emerald-300 text-xs font-bold uppercase tracking-wider hover:bg-emerald-900 transition-colors cursor-pointer"
                                  title="Mark viewing appointment as watched"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Watched
                                </button>
                              )}

                              <button
                                onClick={() =>
                                  setConfirmDeleteId({
                                    type: 'schedule',
                                    id: slot.id,
                                    title: slot.title,
                                  })
                                }
                                className="p-1.5 text-red-400 hover:text-red-300 transition-colors cursor-pointer"
                                title="Remove scheduled slot"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>

      {/* QUIET FOOTER */}
      <footer className="mt-auto border-t border-blue-900 bg-[#040817] px-6 py-3">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-slate-400">
          <div>
            TubeGuide EPG — Retro Electronic Program Guide & YouTube Viewing Scheduler
          </div>
          <div className="flex items-center gap-4">
            <button
              onClick={() => setActiveSection('guide')}
              className="hover:text-white cursor-pointer"
            >
              Program Grid
            </button>
            <button
              onClick={() => setActiveSection('dvr')}
              className="hover:text-white cursor-pointer"
            >
              DVR Lineup ({userSchedules.length})
            </button>
            <button
              onClick={() => {
                setModalInitialProgram(activeProgram);
                setIsModalOpen(true);
              }}
              className="hover:text-[#FACC15] cursor-pointer"
            >
              Schedule Slot
            </button>
          </div>
        </div>
      </footer>

      {/* SCHEDULE & CUSTOM CHANNEL MODAL */}
      <ScheduleModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        initialProgram={modalInitialProgram}
        channels={activeChannelLineup}
        liveSlots={liveSlots}
        onSaveSchedule={handleSaveSchedule}
        onSaveCustomChannel={handleSaveCustomChannel}
        isAuthenticated={Boolean(user)}
        onPromptSignIn={handleGoogleSignIn}
      />

      {/* EXPLICIT CONFIRMATION DIALOG FOR DELETING SCHEDULED SLOTS OR CUSTOM CHANNELS */}
      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="max-w-md w-full bg-[#0A1338] border-2 border-[#FACC15] p-5 shadow-2xl">
            <h3 className="text-xl font-bold uppercase font-display text-[#FACC15] mb-2">
              Confirm Removal from Lineup
            </h3>
            <p className="text-sm text-slate-200 mb-5 leading-relaxed">
              Are you sure you want to remove{' '}
              <span className="font-bold text-white">"{confirmDeleteId.title}"</span> from
              your saved TV Guide lineup? This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                onClick={() => setConfirmDeleteId(null)}
                className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-300 border border-blue-700 hover:bg-[#0F2167] cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleExecuteDelete}
                className="px-4 py-2 text-xs font-bold uppercase tracking-wider bg-red-600 text-white hover:bg-red-500 cursor-pointer"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
