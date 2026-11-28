export type ContentCategory =
  | 'Tech'
  | 'Science'
  | 'Gaming'
  | 'Music'
  | 'Movies'
  | 'Coding'
  | 'Lifestyle';

export interface EpgProgram {
  id: string;
  videoId: string;
  title: string;
  channelName: string;
  channelNumber: string;
  callSign: string;
  category: ContentCategory;
  /** Zero-based half-hour block index (0..5) relative to the current live window */
  slotIndex: number;
  /** Number of 30-minute blocks this program spans (1 = 30m, 2 = 60m, 3 = 90m) */
  spanBlocks: 1 | 2 | 3;
  /** Actual video runtime in minutes (e.g. 18, 28, 45) */
  actualDurationLabel?: string;
  timeSlot: string; // HH:mm in 24h format (e.g., '06:00', '06:30')
  durationMinutes: 30 | 60 | 90;
  description: string;
  viewsLabel: string;
  publishedYear: string;
  ratingTag: 'TV-G' | 'TV-PG' | 'TV-14' | 'HD' | 'CC';
  isRecommended?: boolean;
}

export interface EpgChannel {
  id: string;
  channelNumber: string;
  callSign: string;
  name: string;
  category: ContentCategory;
  handle: string;
  isCustom?: boolean;
  programs: EpgProgram[];
}

export interface ScheduledSlotDoc {
  id: string;
  userId: string;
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
  status: 'scheduled' | 'watched';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LiveTimeSlot {
  index: number;
  key: string; // 24h 'HH:mm'
  label: string; // e.g. '6:00 AM'
  startTime: Date;
  endTime: Date;
}

/**
 * Computes the 6 consecutive 30-minute broadcast slots (3 hours total)
 * anchored to the current real-world half-hour boundary.
 */
export function getLiveTimeSlots(referenceDate: Date = new Date()): LiveTimeSlot[] {
  const base = new Date(referenceDate);
  const mins = base.getMinutes();
  base.setMinutes(mins < 30 ? 0 : 30, 0, 0);

  const slots: LiveTimeSlot[] = [];
  for (let i = 0; i < 6; i++) {
    const start = new Date(base.getTime() + i * 30 * 60 * 1000);
    const end = new Date(start.getTime() + 30 * 60 * 1000);
    const hh = String(start.getHours()).padStart(2, '0');
    const mm = String(start.getMinutes()).padStart(2, '0');
    const key = `${hh}:${mm}`;
    const label = start.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    slots.push({
      index: i,
      key,
      label,
      startTime: start,
      endTime: end,
    });
  }
  return slots;
}

/**
 * Formats any 24h 'HH:mm' key into a clean 12-hour broadcast time label (e.g. '06:30' -> '6:30 AM').
 */
export function formatTimeSlotKey(key: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(key.trim());
  if (!match) return key;
  const h = Number(match[1]);
  const m = match[2];
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${m} ${period}`;
}

/**
 * Parses an ISO 8601 YouTube duration string (e.g. "PT18M42S", "PT1H04M10S")
 * into total minutes and a formatted runtime badge, plus the exact number of 30-min EPG blocks.
 */
export function parseIsoDurationToBlocks(isoDuration?: string): {
  actualMinutes: number;
  actualDurationLabel: string;
  durationMinutes: 30 | 60 | 90;
  spanBlocks: 1 | 2 | 3;
} {
  if (!isoDuration) {
    return {
      actualMinutes: 24,
      actualDurationLabel: '24m video',
      durationMinutes: 30,
      spanBlocks: 1,
    };
  }
  const match = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(isoDuration);
  if (!match) {
    return {
      actualMinutes: 25,
      actualDurationLabel: '25m video',
      durationMinutes: 30,
      spanBlocks: 1,
    };
  }
  const hours = Number(match[1] || 0);
  const minutes = Number(match[2] || 0);
  const seconds = Number(match[3] || 0);
  const totalSeconds = hours * 3600 + minutes * 60 + seconds;
  const totalMinutes = Math.max(1, Math.round(totalSeconds / 60));

  const label =
    hours > 0
      ? `${hours}h ${String(minutes).padStart(2, '0')}m`
      : `${totalMinutes}m`;

  // Map actual video duration to 30-min TV Guide time blocks:
  // <= 30 min -> 1 block (30 min)
  // 31..60 min -> 2 blocks (60 min)
  // > 60 min -> 3 blocks (90 min)
  if (totalMinutes <= 30) {
    return {
      actualMinutes: totalMinutes,
      actualDurationLabel: label,
      durationMinutes: 30,
      spanBlocks: 1,
    };
  }
  if (totalMinutes <= 60) {
    return {
      actualMinutes: totalMinutes,
      actualDurationLabel: label,
      durationMinutes: 60,
      spanBlocks: 2,
    };
  }
  return {
    actualMinutes: totalMinutes,
    actualDurationLabel: label,
    durationMinutes: 90,
    spanBlocks: 3,
  };
}

/**
 * Aligns a channel's programs sequentially across the 6 live 30-minute time blocks (total 6 blocks = 180 mins)
 * so every program's `timeSlot`, `slotIndex`, `spanBlocks`, and `durationMinutes` strictly cover the exact
 * time blocks without gaps or misaligned columns.
 */
export function alignChannelsToLiveSlots(
  channels: EpgChannel[],
  liveSlots: LiveTimeSlot[]
): EpgChannel[] {
  return channels.map((ch) => {
    const alignedPrograms: EpgProgram[] = [];
    let cursor = 0;
    const sourcePrograms = ch.programs.length > 0 ? ch.programs : [];

    let pIdx = 0;
    while (cursor < 6 && sourcePrograms.length > 0) {
      const template = sourcePrograms[pIdx % sourcePrograms.length];
      const remainingBlocks = 6 - cursor;
      const desiredBlocks = Math.max(
        1,
        Math.min(3, Math.round(template.durationMinutes / 30))
      ) as 1 | 2 | 3;
      const actualSpan = Math.min(desiredBlocks, remainingBlocks) as 1 | 2 | 3;
      const actualSlotDuration = (actualSpan * 30) as 30 | 60 | 90;
      const slotObj = liveSlots[cursor] || liveSlots[0];

      alignedPrograms.push({
        ...template,
        id: `${template.id}-slot-${cursor}`,
        slotIndex: cursor,
        spanBlocks: actualSpan,
        timeSlot: slotObj.key,
        durationMinutes: actualSlotDuration,
      });

      cursor += actualSpan;
      pIdx++;
    }

    return {
      ...ch,
      programs: alignedPrograms,
    };
  });
}

export const CATEGORIES: ContentCategory[] = [
  'Tech',
  'Science',
  'Gaming',
  'Music',
  'Movies',
  'Coding',
  'Lifestyle',
];

const INITIAL_SLOTS = getLiveTimeSlots();

export const DEFAULT_EPG_CHANNELS: EpgChannel[] = [
  {
    id: 'ch-02-mkbhd',
    channelNumber: '02',
    callSign: 'MKBHD',
    name: 'Marques Brownlee',
    category: 'Tech',
    handle: '@mkbhd',
    programs: [
      {
        id: 'prog-mkbhd-1',
        videoId: 'UIwdCN4dV6w',
        title: 'Dream Tech Arsenal: Future Flagship Review',
        channelName: 'Marques Brownlee',
        channelNumber: '02',
        callSign: 'MKBHD',
        category: 'Tech',
        slotIndex: 0,
        spanBlocks: 1,
        actualDurationLabel: '22m',
        timeSlot: INITIAL_SLOTS[0].key,
        durationMinutes: 30,
        description:
          'Deep-dive hardware teardown, camera blind test insights, and display calibration across this year’s flagship devices.',
        viewsLabel: '4.2M views',
        publishedYear: '2026',
        ratingTag: 'HD',
        isRecommended: true,
      },
      {
        id: 'prog-mkbhd-2',
        videoId: '0e3GPea1Tyg',
        title: 'Retro Tech: The Golden Age of Transparent Gadgets',
        channelName: 'Marques Brownlee',
        channelNumber: '02',
        callSign: 'MKBHD',
        category: 'Tech',
        slotIndex: 1,
        spanBlocks: 1,
        actualDurationLabel: '26m',
        timeSlot: INITIAL_SLOTS[1].key,
        durationMinutes: 30,
        description:
          'Exploring late-90s atomic purple consoles, CRT monitors, and why clear industrial design remains iconic.',
        viewsLabel: '2.8M views',
        publishedYear: '2025',
        ratingTag: 'TV-G',
      },
      {
        id: 'prog-mkbhd-3',
        videoId: 'dQw4w9WgXcQ',
        title: 'Waveform Podcast Special: Next-Gen Silicon & AI Hardware',
        channelName: 'Marques Brownlee',
        channelNumber: '02',
        callSign: 'MKBHD',
        category: 'Tech',
        slotIndex: 2,
        spanBlocks: 2,
        actualDurationLabel: '54m',
        timeSlot: INITIAL_SLOTS[2].key,
        durationMinutes: 60,
        description:
          'Full-hour studio roundtable examining custom ARM processors, neural engines, and battery chemistry breakthroughs.',
        viewsLabel: '5.1M views',
        publishedYear: '2026',
        ratingTag: 'CC',
        isRecommended: true,
      },
      {
        id: 'prog-mkbhd-4',
        videoId: 'UIwdCN4dV6w',
        title: 'Studio Tour: Robotic Cinema Sliders & 8K Editing Workflow',
        channelName: 'Marques Brownlee',
        channelNumber: '02',
        callSign: 'MKBHD',
        category: 'Tech',
        slotIndex: 4,
        spanBlocks: 2,
        actualDurationLabel: '48m',
        timeSlot: INITIAL_SLOTS[4].key,
        durationMinutes: 60,
        description:
          'Behind the scenes in the studio examining RED cinema rigs, acoustic panels, and high-speed NAS storage.',
        viewsLabel: '3.9M views',
        publishedYear: '2026',
        ratingTag: 'HD',
      },
    ],
  },
  {
    id: 'ch-04-verit',
    channelNumber: '04',
    callSign: 'VERIT',
    name: 'Veritasium',
    category: 'Science',
    handle: '@veritasium',
    programs: [
      {
        id: 'prog-verit-1',
        videoId: 'HeQX2HjkcNo',
        title: 'Why Mathematics Is Secretly Broken (Gödel’s Theorem)',
        channelName: 'Veritasium',
        channelNumber: '04',
        callSign: 'VERIT',
        category: 'Science',
        slotIndex: 0,
        spanBlocks: 1,
        actualDurationLabel: '28m',
        timeSlot: INITIAL_SLOTS[0].key,
        durationMinutes: 30,
        description:
          'How Kurt Gödel proved that there are true mathematical statements that can never be proven inside any formal system.',
        viewsLabel: '18.4M views',
        publishedYear: '2025',
        ratingTag: 'TV-G',
        isRecommended: true,
      },
      {
        id: 'prog-verit-2',
        videoId: 'bHIhgxav9LY',
        title: 'The Big Misconception About Electricity & Fields',
        channelName: 'Veritasium',
        channelNumber: '04',
        callSign: 'VERIT',
        category: 'Science',
        slotIndex: 1,
        spanBlocks: 1,
        actualDurationLabel: '21m',
        timeSlot: INITIAL_SLOTS[1].key,
        durationMinutes: 30,
        description:
          'Wait—electrons don’t actually carry the energy inside wires? Poynting vectors and electromagnetic fields explained.',
        viewsLabel: '16.9M views',
        publishedYear: '2025',
        ratingTag: 'CC',
      },
      {
        id: 'prog-verit-3',
        videoId: 'pTn6Ewhb27k',
        title: 'Why No One Has Measured the One-Way Speed of Light',
        channelName: 'Veritasium',
        channelNumber: '04',
        callSign: 'VERIT',
        category: 'Science',
        slotIndex: 2,
        spanBlocks: 1,
        actualDurationLabel: '19m',
        timeSlot: INITIAL_SLOTS[2].key,
        durationMinutes: 30,
        description:
          'Clock synchronization paradoxes, Einstein’s convention, and the relativistic limits of measuring light in a single direction.',
        viewsLabel: '21.2M views',
        publishedYear: '2024',
        ratingTag: 'HD',
        isRecommended: true,
      },
      {
        id: 'prog-verit-4',
        videoId: 'HeQX2HjkcNo',
        title: 'The Strange Math That Predicts Everything (Chaos & Fractals)',
        channelName: 'Veritasium',
        channelNumber: '04',
        callSign: 'VERIT',
        category: 'Science',
        slotIndex: 3,
        spanBlocks: 1,
        actualDurationLabel: '24m',
        timeSlot: INITIAL_SLOTS[3].key,
        durationMinutes: 30,
        description:
          'How the logistic map connects population dynamics, Mandelbrot sets, and turbulent fluid cascades.',
        viewsLabel: '15.1M views',
        publishedYear: '2025',
        ratingTag: 'TV-G',
      },
      {
        id: 'prog-verit-5',
        videoId: 'bHIhgxav9LY',
        title: 'Inside the World’s Largest Fusion Reactor Experiment',
        channelName: 'Veritasium',
        channelNumber: '04',
        callSign: 'VERIT',
        category: 'Science',
        slotIndex: 4,
        spanBlocks: 2,
        actualDurationLabel: '52m',
        timeSlot: INITIAL_SLOTS[4].key,
        durationMinutes: 60,
        description:
          'An on-site documentary examining superconducting magnets, plasma confinement, and net-energy ignition milestones.',
        viewsLabel: '11.8M views',
        publishedYear: '2026',
        ratingTag: 'HD',
      },
    ],
  },
  {
    id: 'ch-07-kurz',
    channelNumber: '07',
    callSign: 'KURZG',
    name: 'Kurzgesagt – In a Nutshell',
    category: 'Science',
    handle: '@kurzgesagt',
    programs: [
      {
        id: 'prog-kurz-1',
        videoId: 'uqKGREZs6-w',
        title: 'How to Terraform Venus (Quickly & Violently)',
        channelName: 'Kurzgesagt – In a Nutshell',
        channelNumber: '07',
        callSign: 'KURZG',
        category: 'Science',
        slotIndex: 0,
        spanBlocks: 1,
        actualDurationLabel: '14m',
        timeSlot: INITIAL_SLOTS[0].key,
        durationMinutes: 30,
        description:
          'Freezing a crushing carbon dioxide atmosphere into dry-ice snow using orbital mirrors and mass drivers.',
        viewsLabel: '14.3M views',
        publishedYear: '2025',
        ratingTag: 'TV-PG',
      },
      {
        id: 'prog-kurz-2',
        videoId: 'pP44EPBMb8A',
        title: 'How to Build a Dyson Sphere: The Ultimate Megastructure',
        channelName: 'Kurzgesagt – In a Nutshell',
        channelNumber: '07',
        callSign: 'KURZG',
        category: 'Science',
        slotIndex: 1,
        spanBlocks: 1,
        actualDurationLabel: '19m',
        timeSlot: INITIAL_SLOTS[1].key,
        durationMinutes: 30,
        description:
          'Disassembling Mercury to construct a swarm of solar collectors capable of powering a Type II Kardashev civilization.',
        viewsLabel: '22.1M views',
        publishedYear: '2024',
        ratingTag: 'HD',
        isRecommended: true,
      },
      {
        id: 'prog-kurz-3',
        videoId: 'QsBT5EQt348',
        title: 'The Egg — A Short Story by Andy Weir',
        channelName: 'Kurzgesagt – In a Nutshell',
        channelNumber: '07',
        callSign: 'KURZG',
        category: 'Science',
        slotIndex: 2,
        spanBlocks: 1,
        actualDurationLabel: '12m',
        timeSlot: INITIAL_SLOTS[2].key,
        durationMinutes: 30,
        description:
          'An animated cosmic meditation on consciousness, time, and what happens on the way to your next life.',
        viewsLabel: '31.7M views',
        publishedYear: '2024',
        ratingTag: 'TV-G',
      },
      {
        id: 'prog-kurz-4',
        videoId: 'uqKGREZs6-w',
        title: 'The Largest Black Hole in the Universe — Size Comparison',
        channelName: 'Kurzgesagt – In a Nutshell',
        channelNumber: '07',
        callSign: 'KURZG',
        category: 'Science',
        slotIndex: 3,
        spanBlocks: 1,
        actualDurationLabel: '16m',
        timeSlot: INITIAL_SLOTS[3].key,
        durationMinutes: 30,
        description:
          'Journeying from stellar-mass black holes up to ultramassive quasars like TON 618 and Phoenix A.',
        viewsLabel: '19.4M views',
        publishedYear: '2025',
        ratingTag: 'HD',
      },
      {
        id: 'prog-kurz-5',
        videoId: 'pP44EPBMb8A',
        title: 'Deep Time & The Immune System: Double Feature Anthology',
        channelName: 'Kurzgesagt – In a Nutshell',
        channelNumber: '07',
        callSign: 'KURZG',
        category: 'Science',
        slotIndex: 4,
        spanBlocks: 2,
        actualDurationLabel: '55m',
        timeSlot: INITIAL_SLOTS[4].key,
        durationMinutes: 60,
        description:
          'Back-to-back animated specials exploring cellular warfare inside the human body and the history of Earth.',
        viewsLabel: '12.6M views',
        publishedYear: '2026',
        ratingTag: 'TV-G',
      },
    ],
  },
  {
    id: 'ch-09-fship',
    channelNumber: '09',
    callSign: 'FSHIP',
    name: 'Fireship',
    category: 'Coding',
    handle: '@fireship',
    programs: [
      {
        id: 'prog-fship-1',
        videoId: 'Tn6-PIqc4UM',
        title: 'React in 100 Seconds + Full Stack Modern Patterns',
        channelName: 'Fireship',
        channelNumber: '09',
        callSign: 'FSHIP',
        category: 'Coding',
        slotIndex: 0,
        spanBlocks: 1,
        actualDurationLabel: '18m',
        timeSlot: INITIAL_SLOTS[0].key,
        durationMinutes: 30,
        description:
          'Fast-paced breakdown of declarative UI components, state hooks, server rendering, and reactive architecture.',
        viewsLabel: '1.9M views',
        publishedYear: '2026',
        ratingTag: 'HD',
        isRecommended: true,
      },
      {
        id: 'prog-fship-2',
        videoId: 'r6tH55syq0o',
        title: 'God-Tier Developer Roadmap: Every Paradigm Explained',
        channelName: 'Fireship',
        channelNumber: '09',
        callSign: 'FSHIP',
        category: 'Coding',
        slotIndex: 1,
        spanBlocks: 1,
        actualDurationLabel: '24m',
        timeSlot: INITIAL_SLOTS[1].key,
        durationMinutes: 30,
        description:
          'From assembly and memory pointers to functional programming, WebAssembly, and distributed databases.',
        viewsLabel: '3.6M views',
        publishedYear: '2025',
        ratingTag: 'TV-PG',
      },
      {
        id: 'prog-fship-3',
        videoId: 'G3e-cpL7ofc',
        title: 'HTML & CSS Full Course: Building Retro Broadcast Interfaces',
        channelName: 'Fireship',
        channelNumber: '09',
        callSign: 'FSHIP',
        category: 'Coding',
        slotIndex: 2,
        spanBlocks: 2,
        actualDurationLabel: '58m',
        timeSlot: INITIAL_SLOTS[2].key,
        durationMinutes: 60,
        description:
          'Mastering CSS Grid, scanline shaders, tabular typography, and responsive broadcast layouts without bloat.',
        viewsLabel: '2.4M views',
        publishedYear: '2026',
        ratingTag: 'CC',
      },
      {
        id: 'prog-fship-4',
        videoId: 'Tn6-PIqc4UM',
        title: '100+ Web Development Things You Should Know',
        channelName: 'Fireship',
        channelNumber: '09',
        callSign: 'FSHIP',
        category: 'Coding',
        slotIndex: 4,
        spanBlocks: 1,
        actualDurationLabel: '21m',
        timeSlot: INITIAL_SLOTS[4].key,
        durationMinutes: 30,
        description:
          'Rapid-fire visual encyclopedia covering DNS, TCP/IP, V8 internals, bundlers, and edge computing.',
        viewsLabel: '4.1M views',
        publishedYear: '2025',
        ratingTag: 'HD',
      },
      {
        id: 'prog-fship-5',
        videoId: 'r6tH55syq0o',
        title: 'The Code Report: Late Edition Tech News Roundup',
        channelName: 'Fireship',
        channelNumber: '09',
        callSign: 'FSHIP',
        category: 'Coding',
        slotIndex: 5,
        spanBlocks: 1,
        actualDurationLabel: '15m',
        timeSlot: INITIAL_SLOTS[5].key,
        durationMinutes: 30,
        description:
          'Daily software engineering news, open-source releases, and framework benchmarks.',
        viewsLabel: '1.5M views',
        publishedYear: '2026',
        ratingTag: 'TV-PG',
      },
    ],
  },
  {
    id: 'ch-12-lofi',
    channelNumber: '12',
    callSign: 'LOFIG',
    name: 'Lofi Girl Broadcast',
    category: 'Music',
    handle: '@LofiGirl',
    programs: [
      {
        id: 'prog-lofi-1',
        videoId: 'jfKfPfyJRdk',
        title: 'Lofi Hip Hop Radio — Beats to Relax / Study To (Live)',
        channelName: 'Lofi Girl Broadcast',
        channelNumber: '12',
        callSign: 'LOFIG',
        category: 'Music',
        slotIndex: 0,
        spanBlocks: 3,
        actualDurationLabel: '1h 30m Live Block',
        timeSlot: INITIAL_SLOTS[0].key,
        durationMinutes: 90,
        description:
          'Continuous 24/7 analog chillhop beats, warm vinyl crackle, and cozy window study vibes from Lyon.',
        viewsLabel: 'LIVE STREAM',
        publishedYear: '2026',
        ratingTag: 'TV-G',
        isRecommended: true,
      },
      {
        id: 'prog-lofi-2',
        videoId: '4xDzrJKXOOY',
        title: 'Synthwave Radio — Chill Retro Beats to Code / Game To',
        channelName: 'Lofi Girl Broadcast',
        channelNumber: '12',
        callSign: 'LOFIG',
        category: 'Music',
        slotIndex: 3,
        spanBlocks: 3,
        actualDurationLabel: '1h 30m Live Block',
        timeSlot: INITIAL_SLOTS[3].key,
        durationMinutes: 90,
        description:
          'Analog 1980s and 90s synth arpeggios, CRT horizon visuals, and smooth ambient instrumentals.',
        viewsLabel: 'LIVE STREAM',
        publishedYear: '2026',
        ratingTag: 'HD',
        isRecommended: true,
      },
    ],
  },
  {
    id: 'ch-16-nasa',
    channelNumber: '16',
    callSign: 'NASATV',
    name: 'NASA Live Telemetry',
    category: 'Science',
    handle: '@NASA',
    programs: [
      {
        id: 'prog-nasa-1',
        videoId: '21X5lGlDOfg',
        title: 'ISS High-Definition Earth Viewing & Orbital Pass',
        channelName: 'NASA Live Telemetry',
        channelNumber: '16',
        callSign: 'NASATV',
        category: 'Science',
        slotIndex: 0,
        spanBlocks: 2,
        actualDurationLabel: '60m Live Pass',
        timeSlot: INITIAL_SLOTS[0].key,
        durationMinutes: 60,
        description:
          'Live external cameras aboard the International Space Station orbiting 250 miles above Earth every 90 minutes.',
        viewsLabel: 'LIVE FEED',
        publishedYear: '2026',
        ratingTag: 'HD',
      },
      {
        id: 'prog-nasa-2',
        videoId: 'nA9UZF-SZoQ',
        title: 'Artemis Lunar Deep Space Documentary Special',
        channelName: 'NASA Live Telemetry',
        channelNumber: '16',
        callSign: 'NASATV',
        category: 'Science',
        slotIndex: 2,
        spanBlocks: 2,
        actualDurationLabel: '56m',
        timeSlot: INITIAL_SLOTS[2].key,
        durationMinutes: 60,
        description:
          'Inside the Orion spacecraft thermal protection tests, SLS booster telemetry, and lunar south pole landing sites.',
        viewsLabel: '6.8M views',
        publishedYear: '2026',
        ratingTag: 'CC',
        isRecommended: true,
      },
      {
        id: 'prog-nasa-3',
        videoId: '21X5lGlDOfg',
        title: 'James Webb Deep Field Infrared Spectroscopy Briefing',
        channelName: 'NASA Live Telemetry',
        channelNumber: '16',
        callSign: 'NASATV',
        category: 'Science',
        slotIndex: 4,
        spanBlocks: 2,
        actualDurationLabel: '50m',
        timeSlot: INITIAL_SLOTS[4].key,
        durationMinutes: 60,
        description:
          'Astrophysicists examine early-universe galaxy formation and exoplanet atmospheric signatures.',
        viewsLabel: '3.4M views',
        publishedYear: '2026',
        ratingTag: 'TV-G',
      },
    ],
  },
  {
    id: 'ch-24-cine',
    channelNumber: '24',
    callSign: 'CINEFX',
    name: 'Blender Open Cinema',
    category: 'Movies',
    handle: '@BlenderStudio',
    programs: [
      {
        id: 'prog-cine-1',
        videoId: 'aqz-KE-bpKQ',
        title: 'Big Buck Bunny 60fps 4K Remastered Feature',
        channelName: 'Blender Open Cinema',
        channelNumber: '24',
        callSign: 'CINEFX',
        category: 'Movies',
        slotIndex: 0,
        spanBlocks: 1,
        actualDurationLabel: '11m',
        timeSlot: INITIAL_SLOTS[0].key,
        durationMinutes: 30,
        description:
          'The legendary open-source animated short film remastered in crisp high frame rate 4K resolution.',
        viewsLabel: '19.5M views',
        publishedYear: '2024',
        ratingTag: 'TV-G',
      },
      {
        id: 'prog-cine-2',
        videoId: 'mN0zPOpADL4',
        title: 'Agent 327: Operation Barbershop — Animated Spy Thriller',
        channelName: 'Blender Open Cinema',
        channelNumber: '24',
        callSign: 'CINEFX',
        category: 'Movies',
        slotIndex: 1,
        spanBlocks: 1,
        actualDurationLabel: '15m',
        timeSlot: INITIAL_SLOTS[1].key,
        durationMinutes: 30,
        description:
          'Hendrik IJzerbroot investigates a clandestine underground laboratory hidden behind an Amsterdam barbershop.',
        viewsLabel: '12.1M views',
        publishedYear: '2025',
        ratingTag: 'TV-PG',
        isRecommended: true,
      },
      {
        id: 'prog-cine-3',
        videoId: 'WhWc3b3KhnY',
        title: 'Spring — Poetic Fantasy Open Movie Showcase',
        channelName: 'Blender Open Cinema',
        channelNumber: '24',
        callSign: 'CINEFX',
        category: 'Movies',
        slotIndex: 2,
        spanBlocks: 1,
        actualDurationLabel: '14m',
        timeSlot: INITIAL_SLOTS[2].key,
        durationMinutes: 30,
        description:
          'A shepherd girl and her dog confront ancient nature spirits in order to continue the cycle of seasons.',
        viewsLabel: '9.4M views',
        publishedYear: '2025',
        ratingTag: 'HD',
      },
      {
        id: 'prog-cine-4',
        videoId: 'aqz-KE-bpKQ',
        title: 'Tears of Steel — Sci-Fi Visual Effects Documentary & Film',
        channelName: 'Blender Open Cinema',
        channelNumber: '24',
        callSign: 'CINEFX',
        category: 'Movies',
        slotIndex: 3,
        spanBlocks: 2,
        actualDurationLabel: '44m',
        timeSlot: INITIAL_SLOTS[3].key,
        durationMinutes: 60,
        description:
          'Live-action and CG motion-tracking showcase filmed in Amsterdam with complete breakdown of compositing nodes.',
        viewsLabel: '8.2M views',
        publishedYear: '2025',
        ratingTag: 'TV-PG',
      },
      {
        id: 'prog-cine-5',
        videoId: 'mN0zPOpADL4',
        title: 'Charge — Cyberpunk Open Movie Short',
        channelName: 'Blender Open Cinema',
        channelNumber: '24',
        callSign: 'CINEFX',
        category: 'Movies',
        slotIndex: 5,
        spanBlocks: 1,
        actualDurationLabel: '12m',
        timeSlot: INITIAL_SLOTS[5].key,
        durationMinutes: 30,
        description:
          'High-voltage procedural textures and real-time EEVEE rendering techniques in action.',
        viewsLabel: '5.3M views',
        publishedYear: '2025',
        ratingTag: 'HD',
      },
    ],
  },
  {
    id: 'ch-32-game',
    channelNumber: '32',
    callSign: 'RETRO',
    name: 'Summoning Salt Speedruns',
    category: 'Gaming',
    handle: '@SummoningSalt',
    programs: [
      {
        id: 'prog-game-1',
        videoId: '4CgV0m_qdDQ',
        title: 'The History of Super Mario 64 World Records',
        channelName: 'Summoning Salt Speedruns',
        channelNumber: '32',
        callSign: 'RETRO',
        category: 'Gaming',
        slotIndex: 0,
        spanBlocks: 2,
        actualDurationLabel: '54m',
        timeSlot: INITIAL_SLOTS[0].key,
        durationMinutes: 60,
        description:
          'How frame-perfect backwards long jumps, parallel universes, and decades of competition pushed the 0-star record.',
        viewsLabel: '11.2M views',
        publishedYear: '2025',
        ratingTag: 'TV-G',
        isRecommended: true,
      },
      {
        id: 'prog-game-2',
        videoId: 'i1n9k_7-xJw',
        title: 'Mario Kart 64: The Quest for Ultra Shortcut Perfection',
        channelName: 'Summoning Salt Speedruns',
        channelNumber: '32',
        callSign: 'RETRO',
        category: 'Gaming',
        slotIndex: 2,
        spanBlocks: 2,
        actualDurationLabel: '58m',
        timeSlot: INITIAL_SLOTS[2].key,
        durationMinutes: 60,
        description:
          'Inside the physics glitches and lap-skip discoveries across Rainbow Road, Wario Stadium, and Frappe Snowland.',
        viewsLabel: '8.7M views',
        publishedYear: '2025',
        ratingTag: 'CC',
      },
      {
        id: 'prog-game-3',
        videoId: '4CgV0m_qdDQ',
        title: 'Mike Tyson’s Punch-Out!! — Blindfolded World Record History',
        channelName: 'Summoning Salt Speedruns',
        channelNumber: '32',
        callSign: 'RETRO',
        category: 'Gaming',
        slotIndex: 4,
        spanBlocks: 2,
        actualDurationLabel: '51m',
        timeSlot: INITIAL_SLOTS[4].key,
        durationMinutes: 60,
        description:
          'How runners memorized audio cues, frame buffers, and RNG patterns to defeat Tyson without seeing the screen.',
        viewsLabel: '7.9M views',
        publishedYear: '2025',
        ratingTag: 'TV-G',
      },
    ],
  },
];

/**
 * Extracts an 11-character YouTube Video ID from a full URL or raw ID string.
 */
export function extractYouTubeId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    if (url.hostname.includes('youtu.be')) {
      const id = url.pathname.replace('/', '').slice(0, 11);
      return /^[a-zA-Z0-9_-]{5,32}$/.test(id) ? id : null;
    }
    if (url.hostname.includes('youtube.com')) {
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{5,32}$/.test(v)) {
        return v;
      }
      const parts = url.pathname.split('/').filter(Boolean);
      const embedIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live');
      if (embedIdx !== -1 && parts[embedIdx + 1]) {
        const candidate = parts[embedIdx + 1];
        return /^[a-zA-Z0-9_-]{5,32}$/.test(candidate) ? candidate : null;
      }
    }
  } catch {
    // Not a URL
  }
  return /^[a-zA-Z0-9_-]{5,32}$/.test(trimmed) ? trimmed : null;
}
