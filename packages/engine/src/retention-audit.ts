import {
  US_PER_SEC,
  type ChatCutDiffOp,
  type Project,
  type RetentionAuditIssue,
  type RetentionAuditReport,
} from '@t-capcut/schema';

/**
 * Deterministic AI Retention & Pacing Auditor (T-CapCut v7.0).
 * Inspects shot rhythm, opening 3s hook, dead-air gaps, caption coverage, audio ducking balance,
 * and visual transition variety — returning a 0-100 score + 1-click Auto-Fix ChatCutPlan.
 */
export function auditTimelineRetention(project: Project): RetentionAuditReport {
  const clips = Object.values(project.clips).filter((c) => !c.disabled);
  const mainTrack = project.tracks.find((t) => t.isMain) ?? project.tracks.find((t) => t.type === 'video');
  const mainVisuals = clips
    .filter((c) => (c.kind === 'video' || c.kind === 'image') && (!mainTrack || c.trackId === mainTrack.id))
    .sort((a, b) => a.timelineStartUs - b.timelineStartUs);

  const textClips = clips
    .filter((c) => c.kind === 'text' && c.id !== 'brand_kit_watermark' && c.text?.text?.trim())
    .sort((a, b) => a.timelineStartUs - b.timelineStartUs);

  const audioClips = clips.filter((c) => c.kind === 'audio');
  const isVoiceoverClip = (c: (typeof audioClips)[number]): boolean => {
    const trackName = project.tracks.find((t) => t.id === c.trackId)?.name?.toLowerCase() ?? '';
    const clipName = c.name.toLowerCase();
    return (
      c.audio.voicePreset !== 'none' ||
      /voiceover|tts|mic|ghi âm|thoại|narration/.test(clipName) ||
      /voiceover|thoại|mic/.test(trackName)
    );
  };
  const voiceoverAudioClips = audioClips.filter(isVoiceoverClip);
  const musicAudioClips = audioClips.filter((c) => !isVoiceoverClip(c));

  let totalEndUs = 0;
  for (const c of clips) {
    totalEndUs = Math.max(totalEndUs, c.timelineStartUs + c.durationUs);
  }
  const totalDurationSec = Number((totalEndUs / US_PER_SEC).toFixed(2));
  const isVertical = project.settings.height > project.settings.width;

  const issues: RetentionAuditIssue[] = [];
  const fixOps: ChatCutDiffOp[] = [];
  let score = 100;

  if (mainVisuals.length === 0) {
    return {
      projectId: project.id,
      score: 0,
      grade: 'D',
      metrics: {
        totalDurationSec: 0,
        videoClipCount: 0,
        avgShotLengthSec: 0,
        deadAirGapCount: 0,
        deadAirTotalSec: 0,
        captionCoveragePct: 0,
        transitionCount: 0,
        hasHookInFirst3s: false,
        hasMusicBed: audioClips.length > 0,
      },
      issues: [
        {
          id: 'issue_empty_timeline',
          severity: 'high',
          category: 'pacing',
          title: 'Timeline chưa có clip video/ảnh nào',
          detail: 'Hãy thêm video/ảnh hoặc dùng Quick Create Studio để dựng nhanh từ mẫu.',
          autoFixable: false,
        },
      ],
      recommendedPlan: {
        id: `audit_plan_${Date.now()}`,
        prompt: 'Retention Auto-Fix',
        summary: 'Timeline trống — hãy nhập media hoặc chọn mẫu Quick Create trước.',
        ops: [],
        estimatedTimeSavedSec: 0,
      },
    };
  }

  // 1. Opening 3s Hook Check
  const hasHookInFirst3s = textClips.some((c) => c.timelineStartUs < 3_000_000 && c.durationUs >= 800_000);
  if (!hasHookInFirst3s) {
    score -= 18;
    issues.push({
      id: 'issue_no_hook_3s',
      severity: 'high',
      category: 'hook',
      title: 'Thiếu tiêu đề Hook trong 3 giây đầu',
      detail: 'Người xem quyết định lướt qua trong 2.5 giây đầu. Nên thêm tiêu đề nổi bật ngay đầu clip.',
      timeUs: 150_000,
      durationUs: 2_600_000,
      autoFixable: true,
    });
    fixOps.push({
      op: 'add_hook_title',
      description: 'Chèn tiêu đề Hook 3 giây nổi bật ngay đầu timeline',
      timeUs: 150_000,
      durationUs: 2_600_000,
      payload: {
        text: project.name.toUpperCase().slice(0, 36) || 'XEM NGAY ĐIỂM ĐÁNG CHÚ Ý',
        presetId: 'krk_hormozi',
      },
    });
  }

  // 2. Dead-Air Gap Detection on Main Track
  let deadAirGapCount = 0;
  let deadAirTotalUs = 0;
  let prevEndUs = 0;
  for (const clip of mainVisuals) {
    const gapUs = clip.timelineStartUs - prevEndUs;
    if (gapUs > 400_000) {
      deadAirGapCount++;
      deadAirTotalUs += gapUs;
      issues.push({
        id: `issue_gap_${deadAirGapCount}`,
        severity: gapUs > 1_200_000 ? 'high' : 'medium',
        category: 'dead_air',
        title: `Khoảng trống đen ${(gapUs / US_PER_SEC).toFixed(1)}s tại ${(prevEndUs / US_PER_SEC).toFixed(1)}s`,
        detail: 'Khoảng trống đen trên track chính làm tụt tỷ lệ giữ chân. Có thể tự động ghép kín.',
        timeUs: prevEndUs,
        durationUs: gapUs,
        autoFixable: true,
      });
    }
    prevEndUs = Math.max(prevEndUs, clip.timelineStartUs + clip.durationUs);
  }
  if (deadAirGapCount > 0) {
    score -= Math.min(22, deadAirGapCount * 8);
    fixOps.push({
      op: 'close_gaps',
      description: `Tự động ghép kín ${deadAirGapCount} khoảng trống đen trên Main Track`,
      payload: { trackId: mainTrack?.id },
    });
  }

  // 3. Shot Rhythm / Average Shot Length (ASL)
  const totalVisualUs = mainVisuals.reduce((sum, c) => sum + c.durationUs, 0);
  const avgShotLengthSec = Number((totalVisualUs / mainVisuals.length / US_PER_SEC).toFixed(2));
  const maxRecommendedAsl = isVertical ? 4.8 : 7.5;
  if (avgShotLengthSec > maxRecommendedAsl) {
    score -= 14;
    const longest = [...mainVisuals].sort((a, b) => b.durationUs - a.durationUs)[0]!;
    issues.push({
      id: 'issue_slow_asl',
      severity: 'medium',
      category: 'pacing',
      title: `Nhịp cắt hơi chậm (ASL ${avgShotLengthSec}s > ${maxRecommendedAsl}s)`,
      detail: `Clip "${longest.name}" dài ${(longest.durationUs / US_PER_SEC).toFixed(1)}s. Nên thêm chuyển động Ken Burns hoặc cắt tách để giữ nhịp sinh động.`,
      targetClipId: longest.id,
      timeUs: longest.timelineStartUs,
      autoFixable: true,
    });
    fixOps.push({
      op: 'apply_animation',
      description: `Thêm chuyển động Ken Burns mượt cho clip dài "${longest.name}"`,
      targetClipId: longest.id,
      payload: { combo: 'ken_burns_in' },
    });
  }

  // 4. Transition Variety
  const transitionCount = mainVisuals.slice(1).filter((c) => Boolean(c.transitionIn && c.transitionIn.type !== 'none')).length;
  if (mainVisuals.length >= 2 && transitionCount === 0) {
    score -= 10;
    const second = mainVisuals[1]!;
    issues.push({
      id: 'issue_no_transitions',
      severity: 'low',
      category: 'visual_variety',
      title: 'Chưa có chuyển cảnh giữa các phân đoạn',
      detail: `Có ${mainVisuals.length} clip nhưng chưa gán chuyển cảnh mượt giữa các lần chuyển góc.`,
      targetClipId: second.id,
      timeUs: second.timelineStartUs,
      autoFixable: true,
    });
    for (const c of mainVisuals.slice(1, 5)) {
      fixOps.push({
        op: 'add_transition',
        description: `Thêm chuyển cảnh Whip / Dissolve vào đầu clip "${c.name}"`,
        targetClipId: c.id,
        payload: { transitionId: isVertical ? 'whip_left' : 'dissolve', durationUs: 350_000 },
      });
    }
  }

  // 5. Caption Coverage (interval-merged union so overlapping text layers don't double-count)
  const textIntervals = textClips
    .map((tc) => [tc.timelineStartUs, tc.timelineStartUs + tc.durationUs] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  let coveredTextUs = 0;
  let curStart = -1;
  let curEnd = -1;
  for (const [s, e] of textIntervals) {
    if (curEnd < 0) {
      curStart = s;
      curEnd = e;
    } else if (s <= curEnd) {
      curEnd = Math.max(curEnd, e);
    } else {
      coveredTextUs += curEnd - curStart;
      curStart = s;
      curEnd = e;
    }
  }
  if (curEnd >= 0) coveredTextUs += curEnd - curStart;
  const captionCoveragePct = totalEndUs > 0 ? Math.min(100, Math.round((coveredTextUs / totalEndUs) * 100)) : 0;
  if (captionCoveragePct < 35 && totalDurationSec >= 4) {
    score -= 12;
    issues.push({
      id: 'issue_low_captions',
      severity: 'medium',
      category: 'captions',
      title: `Độ phủ chữ / phụ đề thấp (${captionCoveragePct}%)`,
      detail: 'Hơn 60% người xem mạng xã hội xem không bật tiếng. Hãy bật phụ đề Karaoke hoặc chèn dòng nhấn mạnh.',
      autoFixable: textClips.length > 0,
    });
    if (textClips.length > 0) {
      fixOps.push({
        op: 'batch_restyle_captions',
        description: 'Đồng bộ toàn bộ phụ đề sang kiểu Karaoke dễ đọc có viền tương phản cao',
        payload: { karaokePreset: 'hormozi-pop', karaokeEnabled: true },
      });
    }
  }

  // 6. Audio Balance / Ducking Check (only flag non-voiceover music beds, never speech/TTS voiceovers)
  const hasMusicBed = musicAudioClips.length > 0;
  const loudMusicClips = musicAudioClips.filter((c) => !c.audio.muted && c.audio.volume > 0.65 && !c.audio.autoDucking);
  const hasVoiceTrack =
    voiceoverAudioClips.length > 0 ||
    mainVisuals.some((c) => c.kind === 'video' && !c.audio.muted && c.audio.volume > 0.4 && Boolean(project.assets[c.assetId ?? '']?.hasAudio));
  if (loudMusicClips.length > 0 && hasVoiceTrack) {
    score -= 10;
    issues.push({
      id: 'issue_loud_music',
      severity: 'medium',
      category: 'audio',
      title: 'Nhạc nền đang lớn hơn giọng nói (chưa bật Auto-Ducking)',
      detail: `${loudMusicClips.length} track nhạc có âm lượng > 65% dễ lấn tiếng thoại. Nên tự động hạ nền xuống 28% và bật Auto-Ducking.`,
      targetClipId: loudMusicClips[0]!.id,
      autoFixable: true,
    });
    fixOps.push({
      op: 'auto_duck_music',
      description: 'Tự động cân bằng nhạc nền (volume 0.28 + Auto-Ducking -14dB) tránh lấn giọng nói',
      payload: { volume: 0.28, duckAmountDb: -14 },
    });
  }

  const finalScore = Math.max(0, Math.min(100, score));
  const grade: RetentionAuditReport['grade'] =
    finalScore >= 90 ? 'S' : finalScore >= 80 ? 'A' : finalScore >= 68 ? 'B' : finalScore >= 50 ? 'C' : 'D';

  return {
    projectId: project.id,
    score: finalScore,
    grade,
    metrics: {
      totalDurationSec,
      videoClipCount: mainVisuals.length,
      avgShotLengthSec,
      deadAirGapCount,
      deadAirTotalSec: Number((deadAirTotalUs / US_PER_SEC).toFixed(2)),
      captionCoveragePct,
      transitionCount,
      hasHookInFirst3s,
      hasMusicBed,
    },
    issues,
    recommendedPlan: {
      id: `audit_fix_${Date.now()}`,
      prompt: 'Tự động tối ưu điểm giữ chân (AI Retention Auto-Fix)',
      summary:
        fixOps.length > 0
          ? `Điểm giữ chân hiện tại ${finalScore}/100 (${grade}). Đề xuất ${fixOps.length} bước tự động tối ưu để vượt mốc 90+.`
          : `Timeline đạt chuẩn giữ chân cao ${finalScore}/100 (${grade}) — sẵn sàng xuất bản!`,
      ops: fixOps,
      estimatedTimeSavedSec: fixOps.length * 18,
    },
  };
}
