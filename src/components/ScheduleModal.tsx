import React, { useState } from 'react';
import { X, Calendar, Clock, PlusCircle } from 'lucide-react';
import {
  CATEGORIES,
  ContentCategory,
  EpgChannel,
  EpgProgram,
  LiveTimeSlot,
  extractYouTubeId,
} from '../data/guideData';

interface ScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialProgram?: EpgProgram | null;
  channels: EpgChannel[];
  liveSlots: LiveTimeSlot[];
  onSaveSchedule: (payload: {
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
  }) => Promise<void>;
  onSaveCustomChannel: (payload: {
    channelNumber: string;
    callSign: string;
    name: string;
    category: ContentCategory;
    handle: string;
  }) => Promise<void>;
  isAuthenticated: boolean;
  onPromptSignIn: () => void;
}

export const ScheduleModal: React.FC<ScheduleModalProps> = ({
  isOpen,
  onClose,
  initialProgram,
  channels,
  liveSlots,
  onSaveSchedule,
  onSaveCustomChannel,
  isAuthenticated,
  onPromptSignIn,
}) => {
  const [mode, setMode] = useState<'schedule' | 'channel'>('schedule');

  // Schedule form states
  const [videoInput, setVideoInput] = useState(initialProgram?.videoId || 'UIwdCN4dV6w');
  const [title, setTitle] = useState(
    initialProgram?.title || 'Dream Tech Arsenal: Future Flagship Review'
  );
  const [selectedChannelId, setSelectedChannelId] = useState(
    channels.find((c) => c.callSign === initialProgram?.callSign)?.id || channels[0]?.id || ''
  );
  const [scheduledTimeSlot, setScheduledTimeSlot] = useState<string>(
    initialProgram?.timeSlot || liveSlots[0]?.key || '12:00'
  );
  const [durationMinutes, setDurationMinutes] = useState<number>(
    initialProgram?.durationMinutes || 30
  );
  const [notes, setNotes] = useState('');
  const [autoTune, setAutoTune] = useState(true);

  // Custom Channel form states
  const [channelNumber, setChannelNumber] = useState('42');
  const [callSign, setCallSign] = useState('CREATR');
  const [channelName, setChannelName] = useState('');
  const [channelCategory, setChannelCategory] = useState<ContentCategory>('Tech');
  const [channelHandle, setChannelHandle] = useState('@creator');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  React.useEffect(() => {
    if (initialProgram) {
      setMode('schedule');
      setVideoInput(initialProgram.videoId);
      setTitle(initialProgram.title);
      const matchedCh = channels.find(
        (c) =>
          c.callSign === initialProgram.callSign ||
          c.channelNumber === initialProgram.channelNumber
      );
      if (matchedCh) setSelectedChannelId(matchedCh.id);
      const matchingSlot = liveSlots.some((s) => s.key === initialProgram.timeSlot)
        ? initialProgram.timeSlot
        : liveSlots[0]?.key || initialProgram.timeSlot;
      setScheduledTimeSlot(matchingSlot);
      setDurationMinutes(initialProgram.durationMinutes);
      setNotes('');
    }
  }, [initialProgram, channels, liveSlots]);

  if (!isOpen) return null;

  const handleScheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!isAuthenticated) {
      onPromptSignIn();
      return;
    }

    const parsedVideoId = extractYouTubeId(videoInput);
    if (!parsedVideoId) {
      setErrorMsg('Please enter a valid YouTube Video URL or 11-character Video ID.');
      return;
    }

    const cleanTitle = title.trim().slice(0, 160);
    if (!cleanTitle) {
      setErrorMsg('Please enter a program title for the TV Guide.');
      return;
    }

    const targetChannel =
      channels.find((c) => c.id === selectedChannelId) || channels[0];

    setSubmitting(true);
    try {
      await onSaveSchedule({
        videoId: parsedVideoId,
        title: cleanTitle,
        channelName: targetChannel.name.slice(0, 100),
        channelNumber: targetChannel.channelNumber.slice(0, 10),
        callSign: targetChannel.callSign.slice(0, 12),
        category: targetChannel.category,
        scheduledTimeSlot,
        durationMinutes,
        notes: notes.trim().slice(0, 280),
        autoTune,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to schedule program.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleChannelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!isAuthenticated) {
      onPromptSignIn();
      return;
    }

    const cleanName = channelName.trim().slice(0, 100);
    const cleanCall = callSign.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    const cleanNum = channelNumber.trim().slice(0, 6);
    const cleanHandle = channelHandle.trim().slice(0, 60);

    if (!cleanName || !cleanCall || !cleanNum) {
      setErrorMsg('Channel Number, Call Sign, and Name are required.');
      return;
    }

    setSubmitting(true);
    try {
      await onSaveCustomChannel({
        channelNumber: cleanNum,
        callSign: cleanCall,
        name: cleanName,
        category: channelCategory,
        handle: cleanHandle.startsWith('@') ? cleanHandle : `@${cleanHandle}`,
      });
      setChannelName('');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save custom channel.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="w-full max-w-xl bg-[#0A1338] border-2 border-[#FACC15] shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#0F2167] border-b-2 border-[#FACC15]">
          <div className="flex items-center gap-2.5">
            <Calendar className="w-5 h-5 text-[#FACC15]" />
            <h2 className="text-xl font-bold tracking-wider uppercase font-display text-white">
              {mode === 'schedule'
                ? 'DVR Viewing Scheduler — Program Appointment'
                : 'Add Custom YouTube Subscription Channel'}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-300 hover:text-[#FACC15] transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switch Tabs */}
        <div className="grid grid-cols-2 border-b border-blue-800 bg-[#050A1F]">
          <button
            type="button"
            onClick={() => {
              setMode('schedule');
              setErrorMsg(null);
            }}
            className={`py-2.5 text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'schedule'
                ? 'bg-[#FACC15] text-[#050A1F]'
                : 'text-slate-300 hover:bg-[#0F2167]'
            }`}
          >
            Schedule Video Viewing Slot
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('channel');
              setErrorMsg(null);
            }}
            className={`py-2.5 text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'channel'
                ? 'bg-[#FACC15] text-[#050A1F]'
                : 'text-slate-300 hover:bg-[#0F2167]'
            }`}
          >
            Add Subscription Channel
          </button>
        </div>

        {!isAuthenticated && (
          <div className="px-5 py-3 bg-amber-950/80 border-b border-amber-500/40 flex items-center justify-between gap-3">
            <p className="text-xs text-amber-200">
              Sign in with Google to save your scheduled viewing slots & custom channels to your account.
            </p>
            <button
              type="button"
              onClick={onPromptSignIn}
              className="px-3 py-1.5 bg-[#FACC15] text-[#050A1F] text-xs font-bold uppercase tracking-wider hover:bg-yellow-300 transition-colors shrink-0 cursor-pointer"
            >
              Sign In Now
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="px-5 py-2.5 bg-red-950 border-b border-red-500 text-xs text-red-200 font-mono-tabular">
            {errorMsg}
          </div>
        )}

        {mode === 'schedule' ? (
          <form onSubmit={handleScheduleSubmit} className="p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-amber-300 mb-1">
                  YouTube Video URL or ID
                </label>
                <input
                  type="text"
                  value={videoInput}
                  onChange={(e) => setVideoInput(e.target.value)}
                  placeholder="e.g. dQw4w9WgXcQ or https://youtu.be/..."
                  className="w-full px-3 py-2 bg-[#050A1F] border border-blue-700 text-sm text-white font-mono-tabular focus:outline-none focus:border-[#FACC15]"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-amber-300 mb-1">
                  Station / Subscription Channel
                </label>
                <select
                  value={selectedChannelId}
                  onChange={(e) => setSelectedChannelId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#050A1F] border border-blue-700 text-sm text-white focus:outline-none focus:border-[#FACC15]"
                >
                  {channels.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      CH {ch.channelNumber} · {ch.callSign} ({ch.name})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-amber-300 mb-1">
                Program Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={160}
                placeholder="Enter broadcast title for the guide grid"
                className="w-full px-3 py-2 bg-[#050A1F] border border-blue-700 text-sm text-white focus:outline-none focus:border-[#FACC15]"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-amber-300 mb-1">
                  Live Airtime Block
                </label>
                <select
                  value={scheduledTimeSlot}
                  onChange={(e) => setScheduledTimeSlot(e.target.value)}
                  className="w-full px-3 py-2 bg-[#050A1F] border border-blue-700 text-sm text-white font-mono-tabular focus:outline-none focus:border-[#FACC15]"
                >
                  {liveSlots.map((slot, idx) => (
                    <option key={slot.key} value={slot.key}>
                      {slot.label} {idx === 0 ? '(Current Block)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-amber-300 mb-1">
                  Time Block Coverage
                </label>
                <select
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-[#050A1F] border border-blue-700 text-sm text-white font-mono-tabular focus:outline-none focus:border-[#FACC15]"
                >
                  <option value={30}>30 Minutes (Covers 1 Half-Hour Block)</option>
                  <option value={60}>60 Minutes (Covers 2 Half-Hour Blocks)</option>
                  <option value={90}>90 Minutes (Covers 3 Half-Hour Blocks)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-amber-300 mb-1">
                Viewing Reminder Notes (Optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={280}
                placeholder="e.g. Watch with headphones"
                className="w-full px-3 py-2 bg-[#050A1F] border border-blue-700 text-sm text-white focus:outline-none focus:border-[#FACC15]"
              />
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer select-none pt-1">
              <input
                type="checkbox"
                checked={autoTune}
                onChange={(e) => setAutoTune(e.target.checked)}
                className="w-4 h-4 accent-[#FACC15]"
              />
              <span className="text-xs text-slate-200">
                Enable Auto-Tune Reminder (Overlay into EPG Grid Time Block & DVR Queue)
              </span>
            </label>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-blue-900">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-300 border border-blue-700 hover:bg-[#0F2167] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-5 py-2 bg-[#FACC15] text-[#050A1F] text-xs font-bold uppercase tracking-wider hover:bg-yellow-300 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Clock className="w-4 h-4" />
                {submitting ? 'Locking Slot...' : 'Lock Viewing Slot'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleChannelSubmit} className="p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-amber-300 mb-1">
                  Channel Number
                </label>
                <input
                  type="text"
                  value={channelNumber}
                  onChange={(e) => setChannelNumber(e.target.value)}
                  maxLength={6}
                  placeholder="42"
                  className="w-full px-3 py-2 bg-[#050A1F] border border-blue-700 text-sm text-white font-mono-tabular focus:outline-none focus:border-[#FACC15]"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-amber-300 mb-1">
                  Call Sign (Max 8)
                </label>
                <input
                  type="text"
                  value={callSign}
                  onChange={(e) => setCallSign(e.target.value.toUpperCase())}
                  maxLength={8}
                  placeholder="3B1B"
                  className="w-full px-3 py-2 bg-[#050A1F] border border-blue-700 text-sm text-white font-mono-tabular uppercase focus:outline-none focus:border-[#FACC15]"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-amber-300 mb-1">
                  Genre Category
                </label>
                <select
                  value={channelCategory}
                  onChange={(e) => setChannelCategory(e.target.value as ContentCategory)}
                  className="w-full px-3 py-2 bg-[#050A1F] border border-blue-700 text-sm text-white focus:outline-none focus:border-[#FACC15]"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-amber-300 mb-1">
                  YouTube Creator Name
                </label>
                <input
                  type="text"
                  value={channelName}
                  onChange={(e) => setChannelName(e.target.value)}
                  maxLength={100}
                  placeholder="e.g. 3Blue1Brown"
                  className="w-full px-3 py-2 bg-[#050A1F] border border-blue-700 text-sm text-white focus:outline-none focus:border-[#FACC15]"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-amber-300 mb-1">
                  YouTube @Handle
                </label>
                <input
                  type="text"
                  value={channelHandle}
                  onChange={(e) => setChannelHandle(e.target.value)}
                  maxLength={60}
                  placeholder="@3blue1brown"
                  className="w-full px-3 py-2 bg-[#050A1F] border border-blue-700 text-sm text-white font-mono-tabular focus:outline-none focus:border-[#FACC15]"
                  required
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-blue-900">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-300 border border-blue-700 hover:bg-[#0F2167] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-5 py-2 bg-[#FACC15] text-[#050A1F] text-xs font-bold uppercase tracking-wider hover:bg-yellow-300 transition-colors cursor-pointer disabled:opacity-50"
              >
                <PlusCircle className="w-4 h-4" />
                {submitting ? 'Adding Station...' : 'Add Channel to Guide'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
