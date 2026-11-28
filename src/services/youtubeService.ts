import {
  ContentCategory,
  EpgChannel,
  EpgProgram,
  getLiveTimeSlots,
  parseIsoDurationToBlocks,
} from '../data/guideData';

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';

function inferCategory(text: string): ContentCategory {
  const lower = text.toLowerCase();
  if (
    lower.includes('code') ||
    lower.includes('programming') ||
    lower.includes('developer') ||
    lower.includes('software') ||
    lower.includes('javascript') ||
    lower.includes('python') ||
    lower.includes('react')
  ) {
    return 'Coding';
  }
  if (
    lower.includes('game') ||
    lower.includes('gaming') ||
    lower.includes('speedrun') ||
    lower.includes('nintendo') ||
    lower.includes('playstation') ||
    lower.includes('xbox') ||
    lower.includes('minecraft') ||
    lower.includes('esports')
  ) {
    return 'Gaming';
  }
  if (
    lower.includes('science') ||
    lower.includes('physics') ||
    lower.includes('space') ||
    lower.includes('nasa') ||
    lower.includes('math') ||
    lower.includes('engineering') ||
    lower.includes('biology') ||
    lower.includes('history')
  ) {
    return 'Science';
  }
  if (
    lower.includes('music') ||
    lower.includes('lofi') ||
    lower.includes('beats') ||
    lower.includes('song') ||
    lower.includes('album') ||
    lower.includes('synth') ||
    lower.includes('guitar') ||
    lower.includes('piano')
  ) {
    return 'Music';
  }
  if (
    lower.includes('film') ||
    lower.includes('movie') ||
    lower.includes('cinema') ||
    lower.includes('animation') ||
    lower.includes('trailer') ||
    lower.includes('studio') ||
    lower.includes('short')
  ) {
    return 'Movies';
  }
  if (
    lower.includes('tech') ||
    lower.includes('hardware') ||
    lower.includes('review') ||
    lower.includes('apple') ||
    lower.includes('android') ||
    lower.includes('pc') ||
    lower.includes('gadget') ||
    lower.includes('ai')
  ) {
    return 'Tech';
  }
  return 'Lifestyle';
}

function makeCallSign(title: string, index: number): string {
  const cleaned = title.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length >= 4) {
    return cleaned.slice(0, 6);
  }
  return `YT${String(index + 2).padStart(2, '0')}`;
}

function formatPublishedLabel(isoDate?: string): string {
  if (!isoDate) return 'NEW UPLOAD';
  try {
    const d = new Date(isoDate);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  } catch {
    return 'RECENT';
  }
}

export interface ImportedYouTubeData {
  channels: EpgChannel[];
  recommendations: EpgProgram[];
}

/**
 * Fetches the authenticated user's real YouTube Subscriptions,
 * loads up to 6 recent uploaded videos per channel, queries their exact ISO 8601 video durations
 * via `videos?part=contentDetails`, and packs them across the 6 live 30-minute time blocks so
 * that <=30m videos take 1 block (30m), 31-60m videos take 2 blocks (60m), and >60m videos take 3 blocks (90m).
 */
export async function fetchUserYouTubeGuide(
  accessToken: string
): Promise<ImportedYouTubeData> {
  const liveSlots = getLiveTimeSlots();
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/json',
  };

  // 1. Fetch user's actual YouTube subscriptions
  const subsRes = await fetch(
    `${YOUTUBE_API_BASE}/subscriptions?part=snippet&mine=true&maxResults=12&order=relevance`,
    { headers }
  );

  if (!subsRes.ok) {
    const errBody = await subsRes.json().catch(() => ({}));
    const message =
      errBody?.error?.message ||
      `YouTube API request failed with status ${subsRes.status}`;
    throw new Error(message);
  }

  const subsData = await subsRes.json();
  const subItems: any[] = subsData.items || [];

  const subscribedChannelIds: string[] = subItems
    .map((item) => item?.snippet?.resourceId?.channelId)
    .filter(Boolean);

  const uploadsPlaylistByChannel: Record<string, string> = {};
  const customUrlByChannel: Record<string, string> = {};

  if (subscribedChannelIds.length > 0) {
    const chDetailsRes = await fetch(
      `${YOUTUBE_API_BASE}/channels?part=contentDetails,snippet&id=${subscribedChannelIds.join(
        ','
      )}`,
      { headers }
    );
    if (chDetailsRes.ok) {
      const chDetailsData = await chDetailsRes.json();
      for (const ch of chDetailsData.items || []) {
        const uploadsId = ch?.contentDetails?.relatedPlaylists?.uploads;
        if (ch.id && uploadsId) {
          uploadsPlaylistByChannel[ch.id] = uploadsId;
        }
        if (ch.id && ch?.snippet?.customUrl) {
          customUrlByChannel[ch.id] = ch.snippet.customUrl;
        }
      }
    }
  }

  // 2. For each subscribed channel, fetch up to 6 recent uploads
  const rawChannelPlaylistVideos: {
    sub: any;
    idx: number;
    vItems: any[];
  }[] = await Promise.all(
    subItems.map(async (sub, idx) => {
      const channelId: string = sub?.snippet?.resourceId?.channelId || `sub-${idx}`;
      const uploadsPlaylistId = uploadsPlaylistByChannel[channelId];
      if (!uploadsPlaylistId) {
        return { sub, idx, vItems: [] };
      }
      try {
        const plRes = await fetch(
          `${YOUTUBE_API_BASE}/playlistItems?part=snippet&playlistId=${uploadsPlaylistId}&maxResults=6`,
          { headers }
        );
        if (plRes.ok) {
          const plData = await plRes.json();
          return { sub, idx, vItems: plData.items || [] };
        }
      } catch {
        // Ignore playlist error
      }
      return { sub, idx, vItems: [] };
    })
  );

  // 3. Batch fetch exact video durations (`contentDetails.duration`) for all collected video IDs (in chunks of 50)
  const allVideoIds = Array.from(
    new Set(
      rawChannelPlaylistVideos
        .flatMap((entry) =>
          entry.vItems.map((v) => v?.snippet?.resourceId?.videoId)
        )
        .filter(Boolean)
    )
  );

  const isoDurationByVideoId: Record<string, string> = {};

  for (let i = 0; i < allVideoIds.length; i += 50) {
    const chunk = allVideoIds.slice(i, i + 50);
    try {
      const vidRes = await fetch(
        `${YOUTUBE_API_BASE}/videos?part=contentDetails&id=${chunk.join(',')}`,
        { headers }
      );
      if (vidRes.ok) {
        const vidData = await vidRes.json();
        for (const v of vidData.items || []) {
          if (v?.id && v?.contentDetails?.duration) {
            isoDurationByVideoId[v.id] = v.contentDetails.duration;
          }
        }
      }
    } catch {
      // Fallback to 30m block if duration fetch fails
    }
  }

  // 4. Construct each channel row and pack its videos sequentially across the 6 half-hour blocks (total 6 blocks)
  const importedChannels: EpgChannel[] = rawChannelPlaylistVideos.map(
    ({ sub, idx, vItems }) => {
      const channelId: string = sub?.snippet?.resourceId?.channelId || `sub-${idx}`;
      const title: string = sub?.snippet?.title || `Channel ${idx + 1}`;
      const description: string = sub?.snippet?.description || '';
      const channelNumber = String(idx + 2).padStart(2, '0');
      const callSign = makeCallSign(title, idx);
      const category = inferCategory(`${title} ${description}`);
      const handle =
        customUrlByChannel[channelId] ||
        `@${title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18) || 'youtube'}`;

      const programs: EpgProgram[] = [];
      let blockCursor = 0;
      let vIdx = 0;

      while (blockCursor < 6 && vItems.length > 0) {
        const vItem = vItems[vIdx % vItems.length];
        const vidId: string | undefined = vItem?.snippet?.resourceId?.videoId;
        if (!vidId) {
          vIdx++;
          if (vIdx > 12) break;
          continue;
        }

        const vidTitle = vItem?.snippet?.title || `${title} Broadcast`;
        const vidDesc =
          vItem?.snippet?.description?.slice(0, 200) ||
          `Upload from your subscribed channel ${title}.`;
        const publishedAt = vItem?.snippet?.publishedAt;

        const parsedDur = parseIsoDurationToBlocks(isoDurationByVideoId[vidId]);
        const remainingBlocks = 6 - blockCursor;
        const spanBlocks = Math.min(
          parsedDur.spanBlocks,
          remainingBlocks
        ) as 1 | 2 | 3;
        const durationMinutes = (spanBlocks * 30) as 30 | 60 | 90;
        const slotObj = liveSlots[blockCursor] || liveSlots[0];

        programs.push({
          id: `yt-sub-prog-${channelId}-${vidId}-slot-${blockCursor}`,
          videoId: vidId,
          title: vidTitle,
          channelName: title,
          channelNumber,
          callSign,
          category,
          slotIndex: blockCursor,
          spanBlocks,
          actualDurationLabel: parsedDur.actualDurationLabel,
          timeSlot: slotObj.key,
          durationMinutes,
          description: vidDesc,
          viewsLabel: formatPublishedLabel(publishedAt),
          publishedYear: publishedAt
            ? String(new Date(publishedAt).getFullYear())
            : '2026',
          ratingTag: blockCursor === 0 ? 'HD' : 'CC',
          isRecommended: blockCursor === 0,
        });

        blockCursor += spanBlocks;
        vIdx++;
      }

      if (programs.length === 0) {
        programs.push({
          id: `yt-sub-fallback-${channelId}`,
          videoId: 'jfKfPfyJRdk',
          title: `${title} — Subscriber Featured Broadcast`,
          channelName: title,
          channelNumber,
          callSign,
          category,
          slotIndex: 0,
          spanBlocks: 3,
          actualDurationLabel: '90m block',
          timeSlot: liveSlots[0].key,
          durationMinutes: 90,
          description:
            description.slice(0, 180) ||
            `Subscribed YouTube channel ${title}. Schedule any video into this station slot.`,
          viewsLabel: 'SUBSCRIBED',
          publishedYear: '2026',
          ratingTag: 'HD',
        });
        programs.push({
          id: `yt-sub-fallback-2-${channelId}`,
          videoId: 'UIwdCN4dV6w',
          title: `${title} — Encore Presentation`,
          channelName: title,
          channelNumber,
          callSign,
          category,
          slotIndex: 3,
          spanBlocks: 3,
          actualDurationLabel: '90m block',
          timeSlot: liveSlots[3].key,
          durationMinutes: 90,
          description: `Encore broadcast window for ${title}.`,
          viewsLabel: 'ENCORE',
          publishedYear: '2026',
          ratingTag: 'CC',
        });
      }

      return {
        id: `yt-ch-${channelId}`,
        channelNumber,
        callSign,
        name: title,
        category,
        handle,
        programs,
      };
    }
  );

  // 5. Build Recommendations with real durations and live time slots
  const recommendations: EpgProgram[] = [];

  for (const ch of importedChannels) {
    if (ch.programs[0]) {
      recommendations.push({
        ...ch.programs[0],
        isRecommended: true,
      });
    }
  }

  try {
    const popularRes = await fetch(
      `${YOUTUBE_API_BASE}/videos?part=snippet,contentDetails&chart=mostPopular&maxResults=9`,
      { headers }
    );
    if (popularRes.ok) {
      const popData = await popularRes.json();
      const popItems: any[] = popData.items || [];
      popItems.forEach((vItem, idx) => {
        const vidId = vItem?.id;
        const snippet = vItem?.snippet;
        if (!vidId || !snippet) return;
        const chTitle = snippet.channelTitle || 'YouTube Featured';
        const callSign = makeCallSign(chTitle, idx + 50);
        const channelNumber = String(50 + idx).padStart(2, '0');
        const category = inferCategory(`${snippet.title} ${snippet.description || ''}`);
        const parsedDur = parseIsoDurationToBlocks(vItem?.contentDetails?.duration);
        const slotObj = liveSlots[idx % liveSlots.length];

        recommendations.push({
          id: `yt-rec-${vidId}`,
          videoId: vidId,
          title: snippet.title,
          channelName: chTitle,
          channelNumber,
          callSign,
          category,
          slotIndex: slotObj.index,
          spanBlocks: parsedDur.spanBlocks,
          actualDurationLabel: parsedDur.actualDurationLabel,
          timeSlot: slotObj.key,
          durationMinutes: parsedDur.durationMinutes,
          description:
            (snippet.description || '').slice(0, 180) ||
            `Recommended YouTube feature from ${chTitle}.`,
          viewsLabel: formatPublishedLabel(snippet.publishedAt),
          publishedYear: snippet.publishedAt
            ? String(new Date(snippet.publishedAt).getFullYear())
            : '2026',
          ratingTag: 'HD',
          isRecommended: true,
        });
      });
    }
  } catch {
    // Keep subscription-based recommendations if popular chart fails
  }

  return {
    channels: importedChannels,
    recommendations,
  };
}
