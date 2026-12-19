import {
  AUDIO_MUSIC_CATALOG,
  AUDIO_SFX_CATALOG,
  BODY_EFFECTS_CATALOG,
  CAPCUT_FONTS_CATALOG,
  LUTS_CATALOG,
  STICKERS_CATALOG,
  STOCK_MEDIA_CATALOG,
  SUB_TEMPLATES_CATALOG,
  TEXT_CATALOG,
  TEXT_TEMPLATES_CATALOG,
  TRANSITIONS_CATALOG,
  VFX_CATALOG,
  VIDEO_TEMPLATES_CATALOG,
} from '@t-capcut/presets';
import type { McpToolDefinition } from './types.js';

export const MCP_PROTOCOL_VERSIONS: string[] = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

export const MCP_TOOLS_V2: McpToolDefinition[] = [
  {
    name: 'tcapcut_list_projects',
    description: 'List all T-CapCut projects stored in the local SQLite database with clip counts, aspect ratios, and update timestamps.',
    inputSchema: {
      type: 'object',
      properties: {
        response_format: { type: 'string', enum: ['json', 'markdown'], description: 'Output format (default: json)' },
      },
    },
    annotations: { title: 'List Projects', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'tcapcut_create_project',
    description: 'Create a new empty T-CapCut project with optional name and aspect ratio preset (e.g. 9:16 for TikTok/Reels, 16:9 for YouTube).',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Project display name' },
        aspectRatio: { type: 'string', enum: ['16:9', '9:16', '1:1', '4:3', '3:4', '2.35:1'], description: 'Canvas aspect ratio preset' },
        fps: { type: 'number', description: 'Frame rate (24, 30, or 60)' },
      },
      required: ['name'],
    },
    annotations: { title: 'Create Project', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_get_project_summary',
    description: 'Get a concise, context-efficient summary of a T-CapCut project: canvas settings, duration, tracks, clips (IDs, time ranges, text/effects), assets, and markers.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project ID (from tcapcut_list_projects)' },
        response_format: { type: 'string', enum: ['markdown', 'json'], description: 'markdown (concise) or json' },
      },
      required: ['projectId'],
    },
    annotations: { title: 'Get Project Summary', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'tcapcut_get_timeline',
    description: 'Return full tracks, paginated clips, assets, markers, settings, and Undo/Redo history for a project.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        limit: { type: 'number', description: 'Max clips to return (default 50, max 200)' },
        offset: { type: 'number', description: 'Pagination offset for clips (default 0)' },
      },
      required: ['projectId'],
    },
    annotations: { title: 'Get Timeline', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'tcapcut_set_project_settings',
    description: 'Update canvas aspect ratio, resolution, FPS, loudness target, or canvas background (black, blur, color, gradient).',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        aspectRatio: { type: 'string', enum: ['16:9', '9:16', '1:1', '4:3', '3:4', '2.35:1'] },
        fps: { type: 'number' },
        loudnessTargetLufs: { type: 'number' },
        canvasBackground: {
          type: 'object',
          properties: {
            mode: { type: 'string', enum: ['black', 'blur', 'color', 'gradient'] },
            blurAmount: { type: 'number' },
            color: { type: 'string' },
            gradient: { type: 'array', items: { type: 'string' } },
          },
        },
      },
      required: ['projectId'],
    },
    annotations: { title: 'Update Project Settings', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'tcapcut_search_presets',
    description: `Search T-CapCut offline built-in catalogs including the cloned CapCut Vault (${VFX_CATALOG.length} VFX, ${BODY_EFFECTS_CATALOG.length} Body FX, ${TRANSITIONS_CATALOG.length} Transitions, ${LUTS_CATALOG.length} 3D LUTs, ${TEXT_CATALOG.length} Text/WordArt/Karaoke styles, ${TEXT_TEMPLATES_CATALOG.length} Text Templates, ${STICKERS_CATALOG.length} Stickers/GIFs/Lottie, ${CAPCUT_FONTS_CATALOG.length} Fonts, ${AUDIO_MUSIC_CATALOG.length} Music, ${AUDIO_SFX_CATALOG.length} SFX, ${STOCK_MEDIA_CATALOG.length} Stock MP4, ${VIDEO_TEMPLATES_CATALOG.length} Video Templates, ${SUB_TEMPLATES_CATALOG.length} Sub-Templates, 48+ Animations) with pagination.`,
    inputSchema: {
      type: 'object',
      properties: {
        catalog: {
          type: 'string',
          enum: ['vfx', 'body_fx', 'transitions', 'luts', 'text', 'text_templates', 'stickers', 'fonts', 'music', 'sfx', 'stock', 'templates', 'sub_templates', 'animations'],
        },
        query: { type: 'string', description: 'Optional keyword filter (matches id, name, category, desc)' },
        category: { type: 'string', description: 'Optional category filter' },
        limit: { type: 'number', description: 'Max results (default 25, max 80)' },
        offset: { type: 'number', description: 'Offset for pagination (default 0)' },
      },
      required: ['catalog'],
    },
    annotations: { title: 'Search Offline Catalogs', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'tcapcut_import_media',
    description: 'Probe a local video, image, or audio file with ffprobe, register it in the project, and optionally add it to the Main, Overlay, or Audio track.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        filePath: { type: 'string', description: 'Absolute path to local media file on disk' },
        addToTimeline: { type: 'boolean', description: 'Append to track immediately (default: true)' },
        trackType: { type: 'string', enum: ['video', 'overlay', 'audio'], description: 'Target track type' },
        startSec: { type: 'number', description: 'Optional timeline start time in seconds (defaults to track end)' },
      },
      required: ['projectId', 'filePath'],
    },
    annotations: { title: 'Import Local Media', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'tcapcut_add_stock_media',
    description: 'Insert one of the 32 built-in offline Stock MP4 clips (backgrounds, light leaks, bokeh, snow, rain, green-screen CTA) onto Main or Overlay track.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        presetId: { type: 'string', description: 'Stock ID from tcapcut_search_presets(catalog="stock")' },
        startSec: { type: 'number' },
        durationSec: { type: 'number' },
      },
      required: ['projectId', 'presetId'],
    },
    annotations: { title: 'Add Built-in Stock Media', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_add_builtin_audio',
    description: 'Insert one of the 45 studio music tracks (with BPM beat markers) or 100 viral SFX onto the Audio Track.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        presetId: { type: 'string', description: 'Music or SFX preset ID from tcapcut_search_presets' },
        startSec: { type: 'number' },
        durationSec: { type: 'number' },
        volume: { type: 'number' },
        fadeInSec: { type: 'number' },
        fadeOutSec: { type: 'number' },
        addBeatMarkers: { type: 'boolean' },
      },
      required: ['projectId', 'presetId'],
    },
    annotations: { title: 'Add Built-in Music or SFX', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_add_text_clip',
    description: 'Add a styled Text, Karaoke caption, WordArt, Text Bubble, Title, Lower Third, or composed Text Template clip.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        text: { type: 'string' },
        subtitleText: { type: 'string' },
        presetId: { type: 'string' },
        startSec: { type: 'number' },
        durationSec: { type: 'number' },
        x: { type: 'number' },
        y: { type: 'number' },
        karaokeEnabled: { type: 'boolean' },
        glowColor: { type: 'string' },
        glowStrength: { type: 'number' },
      },
      required: ['projectId', 'text'],
    },
    annotations: { title: 'Add Text / Title / Karaoke Clip', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_add_sticker_clip',
    description: 'Add a built-in Creator badge, Particle overlay, Lottie vector animation, or CapCut animated GIF/PNG sticker to the timeline.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        presetId: { type: 'string' },
        startSec: { type: 'number' },
        durationSec: { type: 'number' },
        x: { type: 'number' },
        y: { type: 'number' },
        scale: { type: 'number' },
        animationIn: { type: 'string' },
        animationOut: { type: 'string' },
        animationLoop: { type: 'string' },
      },
      required: ['projectId', 'presetId'],
    },
    annotations: { title: 'Add Animated Sticker / Particle', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_update_clip',
    description: 'Modify any clip properties (timing, transform, colorGrade, mask, chromaKey, speed, audio, animation, text, sticker).',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        clipId: { type: 'string' },
        startSec: { type: 'number' },
        durationSec: { type: 'number' },
        disabled: { type: 'boolean' },
        transform: { type: 'object' },
        colorGrade: { type: 'object' },
        mask: { type: 'object' },
        chromaKey: { type: 'object' },
        speed: { type: 'object' },
        audio: { type: 'object' },
        animation: { type: 'object' },
        text: { type: 'object' },
        sticker: { type: 'object' },
      },
      required: ['projectId', 'clipId'],
    },
    annotations: { title: 'Update Clip Properties', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'tcapcut_split_clip',
    description: 'Split a clip into two sequential clips at a given timeline timestamp (seconds).',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        clipId: { type: 'string' },
        splitSec: { type: 'number' },
      },
      required: ['projectId', 'clipId', 'splitSec'],
    },
    annotations: { title: 'Split Clip', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_delete_clip',
    description: 'Delete a clip from the timeline with optional ripple shift.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        clipId: { type: 'string' },
        ripple: { type: 'boolean' },
      },
      required: ['projectId', 'clipId'],
    },
    annotations: { title: 'Delete Clip', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_add_effect',
    description: 'Attach one of the 80 WebGL2 VFX shaders or 18 Body Effects to a specific clip or as a spanning Effect Track clip.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        shaderId: { type: 'string' },
        clipId: { type: 'string' },
        startSec: { type: 'number' },
        durationSec: { type: 'number' },
        intensity: { type: 'number' },
        speed: { type: 'number' },
        scale: { type: 'number' },
        scope: { type: 'string', enum: ['clip', 'main', 'all'] },
      },
      required: ['projectId', 'shaderId'],
    },
    annotations: { title: 'Add VFX or Body Shader Effect', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_apply_lut',
    description: 'Apply one of the built-in or cloned CapCut 3D .cube LUT presets to a specific clip or all visual clips.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        lutId: { type: 'string' },
        clipId: { type: 'string' },
        intensity: { type: 'number' },
      },
      required: ['projectId', 'lutId'],
    },
    annotations: { title: 'Apply 3D LUT Color Grade', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'tcapcut_add_transition',
    description: 'Apply one of the 50 GPU GLSL transitions to the start of a clip.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        clipId: { type: 'string' },
        transitionId: { type: 'string' },
        durationSec: { type: 'number' },
      },
      required: ['projectId', 'clipId', 'transitionId'],
    },
    annotations: { title: 'Add GPU Transition', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'tcapcut_add_keyframe',
    description: 'Insert a Cubic Bezier keyframe point on any animatable clip property (x, y, scaleX, scaleY, rotation, opacity, volume, blur, brightness, contrast, saturation, maskScale, maskRoundness, effectIntensity).',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        clipId: { type: 'string' },
        property: { type: 'string' },
        localTimeSec: { type: 'number' },
        value: { type: 'number' },
        easing: { type: 'array', items: { type: 'number' } },
      },
      required: ['projectId', 'clipId', 'property', 'localTimeSec', 'value'],
    },
    annotations: { title: 'Add Bezier Keyframe', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_add_marker',
    description: 'Add a timeline marker (user, beat, scene, or silence) at a specified timestamp in seconds.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        timeSec: { type: 'number' },
        label: { type: 'string' },
        color: { type: 'string' },
        kind: { type: 'string', enum: ['user', 'beat', 'scene', 'silence'] },
      },
      required: ['projectId', 'timeSec'],
    },
    annotations: { title: 'Add Timeline Marker', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_apply_template',
    description: 'Populate a project from any built-in or cloned CapCut multi-layer Video Template with slots, transitions, LUT, music, SFX, and text.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        templateId: { type: 'string' },
        slotAssetIds: { type: 'array', items: { type: 'string' } },
        textOverrides: { type: 'object' },
      },
      required: ['projectId', 'templateId'],
    },
    annotations: { title: 'Apply Video Template', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_insert_sub_template',
    description: 'Insert a composable Sub-Template block (Intro, Lower Third, CTA, Flash Cut, Quote Card, Price Tag) at any timestamp.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        subTemplateId: { type: 'string' },
        atSec: { type: 'number' },
        titleOverride: { type: 'string' },
        subtitleOverride: { type: 'string' },
      },
      required: ['projectId', 'subTemplateId'],
    },
    annotations: { title: 'Insert Composable Block', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_auto_beat_montage',
    description: 'Automatically assemble a beat-synced montage from project visual assets with music, transitions, and animations.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        style: { type: 'string', enum: ['velocity', 'vlog', 'cinematic', 'polaroid', 'commercial', 'hypercut'] },
        assetIds: { type: 'array', items: { type: 'string' } },
        musicPresetId: { type: 'string' },
        aspectRatio: { type: 'string', enum: ['16:9', '9:16', '1:1', '4:3', '3:4', '2.35:1'] },
        beatsPerCut: { type: 'number' },
        titleText: { type: 'string' },
      },
      required: ['projectId'],
    },
    annotations: { title: 'Build Auto-Beat Montage', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_analyze_media_ai',
    description: 'Run on-device AI analysis on a project media asset: silence, scenes, beats, transcribe, highlights, remove-fillers, matting, face-track, active-speaker-track, stabilize, upscale, stem-separate.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        assetId: { type: 'string' },
        task: {
          type: 'string',
          enum: ['silence', 'scenes', 'beats', 'transcribe', 'highlights', 'remove-fillers', 'matting', 'face-track', 'active-speaker-track', 'stabilize', 'upscale', 'stem-separate'],
        },
        language: { type: 'string', description: 'Language code for transcription (default: vi)' },
      },
      required: ['projectId', 'assetId', 'task'],
    },
    annotations: { title: 'Run On-Device AI Analysis', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_generate_tts_voiceover',
    description: 'Synthesize a publication-grade Neural TTS voiceover (Edge-TTS Vietnamese HoaiMyNeural/NamMinhNeural, OpenAI BYOK, ElevenLabs BYOK, Kokoro/F5-TTS local, or offline macOS Say) with word-synced Karaoke caption.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        text: { type: 'string' },
        language: { type: 'string', enum: ['vi', 'en'] },
        provider: { type: 'string', enum: ['edge-tts', 'openai', 'elevenlabs', 'kokoro', 'f5-tts', 'macos-say', 'auto'] },
        voice: { type: 'string', description: 'Voice ID e.g. vi-VN-HoaiMyNeural, vi-VN-NamMinhNeural, coral, Linh' },
        rate: { type: 'string', description: 'Edge-TTS speaking rate e.g. +0%, +10%' },
        apiKey: { type: 'string', description: 'Optional BYOK API key for OpenAI / ElevenLabs' },
        endpoint: { type: 'string', description: 'Optional custom endpoint for Kokoro / F5-TTS / OpenAI' },
        startSec: { type: 'number' },
        addCaption: { type: 'boolean', description: 'Also place matching karaoke caption on Text Track (default true)' },
      },
      required: ['projectId', 'text'],
    },
    annotations: { title: 'Generate Neural TTS Voiceover', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'tcapcut_chatcut_execute',
    description: 'Plan and apply natural-language T-ChatCut AI video editing instructions (Vietnamese or English) with dryRun preview and full Undo support.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        prompt: { type: 'string' },
        dryRun: { type: 'boolean' },
        selectedClipId: { type: 'string' },
      },
      required: ['projectId', 'prompt'],
    },
    annotations: { title: 'T-ChatCut Natural Language Edit', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_export_timeline',
    description: 'Export/render a T-CapCut project to MP4 (auto WYSIWYG/hardware, mp4-wysiwyg, mp4-hardware, mp4-lossless), Animated GIF, Animated WebP, Cover Thumbnail PNG, Audio-only, SRT subtitles, CapCut draft JSON, FCPXML, or OpenTimelineIO.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        format: {
          type: 'string',
          enum: ['auto', 'mp4-wysiwyg', 'mp4-hardware', 'mp4-lossless', 'gif', 'webp', 'cover-frame', 'audio-only', 'subtitle-srt', 'capcut-draft', 'fcpxml', 'otio'],
        },
        outputPath: { type: 'string' },
        coverTimeSec: { type: 'number' },
        width: { type: 'number' },
        height: { type: 'number' },
        fps: { type: 'number' },
      },
      required: ['projectId', 'format'],
    },
    annotations: { title: 'Export Video / Project', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'tcapcut_undo',
    description: 'Undo the last timeline change in a project using SQLite WAL history.',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string' } }, required: ['projectId'] },
    annotations: { title: 'Undo Timeline', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_redo',
    description: 'Redo a previously undone timeline change in a project.',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string' } }, required: ['projectId'] },
    annotations: { title: 'Redo Timeline', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_quick_create_video',
    description: 'One-shot Quick Create: build a complete ready-to-export project from any built-in or cloned CapCut template, local media paths, inline text overrides, and optional Brand Kit.',
    inputSchema: {
      type: 'object',
      properties: {
        projectName: { type: 'string' },
        projectId: { type: 'string' },
        templateId: { type: 'string' },
        mediaPaths: { type: 'array', items: { type: 'string' } },
        textOverrides: { type: 'array', items: { type: 'string' } },
        brandKitId: { type: 'string' },
      },
      required: ['templateId'],
    },
    annotations: { title: 'Quick Create from Template', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'tcapcut_script_to_video',
    description: 'AI Script-to-Video Director: turn a Vietnamese or English script into a complete multi-track video with timed scenes, optional Neural TTS voiceovers, word-synced Karaoke captions, B-roll, transitions, LUT, and auto-ducked music.',
    inputSchema: {
      type: 'object',
      properties: {
        scriptText: { type: 'string' },
        projectName: { type: 'string' },
        projectId: { type: 'string' },
        aspectRatio: { type: 'string', enum: ['9:16', '16:9', '1:1', '4:3', '3:4'] },
        language: { type: 'string', enum: ['vi', 'en'] },
        generateVoiceover: { type: 'boolean' },
        ttsProvider: { type: 'string', enum: ['edge-tts', 'openai', 'elevenlabs', 'kokoro', 'f5-tts', 'macos-say', 'auto'] },
        voiceName: { type: 'string' },
        lutId: { type: 'string' },
        musicId: { type: 'string' },
        brandKitId: { type: 'string' },
      },
      required: ['scriptText'],
    },
    annotations: { title: 'AI Script to Video', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_audit_timeline',
    description: 'Run the AI Retention & Pacing Auditor on a project (returns 0-100 score, grade S-D, dead-air gaps, opening 3s hook check, ASL, caption coverage, audio balance, and optional one-click autoFix).',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        autoFix: { type: 'boolean' },
      },
      required: ['projectId'],
    },
    annotations: { title: 'Audit Timeline Retention', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_manage_brand_kit',
    description: 'List, save/create, delete, or apply a reusable Brand Kit (colors, font, caption preset, default LUT, handle watermark) to any project.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'save', 'delete', 'apply'] },
        projectId: { type: 'string' },
        brandKitId: { type: 'string' },
        name: { type: 'string' },
        handleText: { type: 'string' },
        primaryColor: { type: 'string' },
        secondaryColor: { type: 'string' },
        accentColor: { type: 'string' },
        fontFamily: { type: 'string' },
        captionPreset: { type: 'string' },
        defaultLutId: { type: 'string' },
      },
      required: ['action'],
    },
    annotations: { title: 'Manage Brand Kits', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_replace_clip_media',
    description: 'Non-destructively swap the video/image source of an existing clip while preserving duration, effects, LUT, keyframes, speed curves, and transitions.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        clipId: { type: 'string' },
        filePath: { type: 'string' },
        assetId: { type: 'string' },
        sourceStartSec: { type: 'number' },
      },
      required: ['projectId', 'clipId'],
    },
    annotations: { title: 'Replace Clip Media', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'tcapcut_batch_edit_texts',
    description: 'Update text content or styling across multiple text/subtitle clips in a single atomic Undo-able transaction.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        edits: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              clipId: { type: 'string' },
              text: { type: 'string' },
              subtitleText: { type: 'string' },
              color: { type: 'string' },
              fontSize: { type: 'number' },
            },
            required: ['clipId'],
          },
        },
      },
      required: ['projectId', 'edits'],
    },
    annotations: { title: 'Batch Edit Text Clips', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'tcapcut_ripple_delete_range',
    description: 'Remove a time range [startSec, endSec] from a track and ripple-shift all subsequent clips left to eliminate dead air.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        startSec: { type: 'number' },
        endSec: { type: 'number' },
        trackId: { type: 'string' },
      },
      required: ['projectId', 'startSec', 'endSec'],
    },
    annotations: { title: 'Ripple Delete Range', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'tcapcut_export_subtitles',
    description: 'Export all project text/caption clips directly to SRT, WebVTT (.vtt), or ASS Karaoke (.ass) text and optionally save to disk.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        format: { type: 'string', enum: ['srt', 'vtt', 'ass'] },
        outputPath: { type: 'string' },
      },
      required: ['projectId'],
    },
    annotations: { title: 'Export Subtitles (SRT/VTT/ASS)', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: 'tcapcut_sync_capcut_vault',
    description: 'Scan the local macOS CapCut Desktop cache OR import a public https://www.capcut.com/... template URL into a ready-to-edit VideoTemplatePreset.',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['scan_local', 'import_url'] },
        customDir: { type: 'string' },
        templateUrl: { type: 'string' },
      },
    },
    annotations: { title: 'Sync Local CapCut Vault / Import URL', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  // === v8.1 & v9.0 Flagship Parity + AI Workflow Tools (5 new tools → 42 total) ===
  {
    name: 'tcapcut_render_project',
    description: 'Render a project to final MP4 with 100% Studio Preview parity: auto-detects WebGL2 VFX, GLSL transitions, Lottie/GIF stickers, WordArt & Karaoke and invokes headless GPU WYSIWYG renderer (or hardware/lossless when clean).',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        mode: { type: 'string', enum: ['auto', 'wysiwyg-headless', 'hardware', 'lossless-hybrid'], description: 'Default: auto (picks wysiwyg-headless when GPU effects/stickers/karaoke are present)' },
        codec: { type: 'string', enum: ['h264', 'hevc', 'prores'] },
        tenBitHevc: { type: 'boolean' },
        width: { type: 'number' },
        height: { type: 'number' },
        fps: { type: 'number' },
        burnSubtitles: { type: 'boolean' },
        loudnorm: { type: 'boolean' },
        outputPath: { type: 'string' },
        async: { type: 'boolean', description: 'Run in background and return jobId immediately (recommended for remote Muse MCP); poll via tcapcut_get_job_status' },
      },
      required: ['projectId'],
    },
    annotations: { title: 'Render Project (Headless WYSIWYG Parity)', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'tcapcut_viral_clipper',
    description: 'Long-to-Shorts Viral Clipper (OpusClip Local): takes a long video (podcast/YouTube), runs word-level ASR, scores Virality Hooks (LLM or offline), applies Apple Vision Active Speaker 9:16 crop + CapCut Karaoke + B-roll, and generates/exports 5-10 vertical Shorts.',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['analyze', 'generate'], description: 'analyze (preview ranked viral clips) or generate (create Shorts projects + optional batch export)' },
        filePath: { type: 'string', description: 'Absolute path to long-form source video on disk (or pass projectId + assetId)' },
        projectId: { type: 'string' },
        assetId: { type: 'string' },
        language: { type: 'string', description: 'ASR language (default: vi)' },
        targetCount: { type: 'number', description: 'Number of Shorts to extract (default: 6, max: 12)' },
        minDurationSec: { type: 'number', description: 'Minimum clip length in seconds (default: 18)' },
        maxDurationSec: { type: 'number', description: 'Maximum clip length in seconds (default: 60)' },
        captionPresetId: { type: 'string', description: 'Karaoke style preset (default: krk_hormozi)' },
        addBroll: { type: 'boolean', description: 'Insert B-roll cutaway overlays (default: true)' },
        activeSpeakerTracking: { type: 'boolean', description: 'Enable Apple Vision Active Speaker 9:16 crop keyframes (default: true)' },
        musicId: { type: 'string' },
        brandKitId: { type: 'string' },
        autoExport: { type: 'boolean', description: 'Batch export every generated Short to MP4 (default: false)' },
        llmConfig: { type: 'object', description: 'Optional BYOK LLM config {provider, apiKey, model, endpoint} for Virality Hook scoring' },
        async: { type: 'boolean', description: 'Run in background and return jobId immediately (recommended for remote Muse MCP); poll via tcapcut_get_job_status' },
      },
    },
    annotations: { title: 'Long-to-Shorts Viral Clipper', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'tcapcut_batch_factory',
    description: 'Batch Video Factory: ingest CSV text or a JSON array of scripts/products, build each project via Template or Neural TTS Script-to-Video, align Karaoke captions, apply Brand Kit, run Retention Audit Auto-Fix, and optionally batch-export MP4s.',
    inputSchema: {
      type: 'object',
      properties: {
        csvText: { type: 'string', description: 'CSV rows with header (projectName,script,templateId,aspectRatio,ttsProvider,voice,brandKitId,autoExport)' },
        items: { type: 'array', items: { type: 'object' }, description: 'JSON array of BatchFactoryItemSpec objects' },
        defaults: { type: 'object', description: 'Shared defaults (brandKitId, ttsProvider, voiceName, captionPresetId, musicId, lutId, autoAuditFix, autoExport)' },
        async: { type: 'boolean', description: 'Run in background and return jobId immediately (recommended for remote Muse MCP); poll via tcapcut_get_job_status' },
      },
    },
    annotations: { title: 'Batch Video Factory (CSV/JSON)', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'tcapcut_generate_ai_media',
    description: 'Generative B-Roll & AI Media Bridge: generate image or video B-roll via local ComfyUI, Gemini Veo/Imagen 3, Kling, Runway, Flux, or offline procedural motion, then drop directly onto the project B-Roll track snapped to the beat.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Optional project to drop generated B-roll onto' },
        provider: { type: 'string', enum: ['comfyui', 'gemini-veo', 'flux', 'runway', 'kling', 'local-procedural'] },
        mediaType: { type: 'string', enum: ['image', 'video'] },
        prompt: { type: 'string' },
        negativePrompt: { type: 'string' },
        aspectRatio: { type: 'string', enum: ['9:16', '16:9', '1:1', '4:3', '3:4'] },
        durationSec: { type: 'number' },
        startSec: { type: 'number', description: 'Timeline start in seconds (auto-snapped to nearest beat if snapToBeat=true)' },
        snapToBeat: { type: 'boolean' },
        insertToTimeline: { type: 'boolean' },
        apiKey: { type: 'string' },
        endpoint: { type: 'string' },
        model: { type: 'string' },
        comfyWorkflowJson: { type: 'object' },
        async: { type: 'boolean', description: 'Run in background and return jobId immediately; poll via tcapcut_get_job_status' },
      },
      required: ['provider', 'mediaType', 'prompt'],
    },
    annotations: { title: 'Generate AI B-Roll Media', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'tcapcut_import_capcut_draft',
    description: 'Import a real CapCut Desktop draft_content.json (from file path or raw JSON) with full Keyframe Bezier curves (KFType*), Speed Ramps, Audio Effects, and Beat Markers fidelity.',
    inputSchema: {
      type: 'object',
      properties: {
        draftPath: { type: 'string', description: 'Absolute path to CapCut draft_content.json on disk' },
        draftJson: { type: 'object', description: 'Alternatively pass parsed CapCut draft_content.json object directly' },
        projectId: { type: 'string' },
      },
    },
    annotations: { title: 'Import CapCut Draft (Full Fidelity)', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'tcapcut_get_job_status',
    description: 'Check status, progress, and output of a background async MCP job (render, viral clipper, batch factory, AI media), or list recent async jobs if jobId is omitted.',
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', description: 'Optional async jobId returned when calling a long-running tool with async=true' },
        limit: { type: 'number', description: 'Max recent jobs to return when jobId is omitted (default 20)' },
      },
    },
    annotations: { title: 'Get Async MCP Job Status', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'tcapcut_cancel_job',
    description: 'Cancel a running background async MCP job by jobId.',
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', description: 'Async jobId to cancel' },
      },
      required: ['jobId'],
    },
    annotations: { title: 'Cancel Async MCP Job', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

export const LEGACY_TOOL_ALIASES: Record<string, string> = {
  list_projects: 'tcapcut_list_projects',
  get_timeline: 'tcapcut_get_timeline',
  import_media_to_timeline: 'tcapcut_import_media',
  add_text_caption: 'tcapcut_add_text_clip',
  chatcut_execute: 'tcapcut_chatcut_execute',
  analyze_media_ai: 'tcapcut_analyze_media_ai',
  export_timeline: 'tcapcut_export_timeline',
  render_project: 'tcapcut_render_project',
};

export const MCP_RESOURCES = [
  {
    uri: 'tcapcut://projects',
    name: 'T-CapCut Projects List',
    description: 'Live list of all projects in the local T-CapCut Studio SQLite database.',
    mimeType: 'application/json',
  },
  {
    uri: 'tcapcut://catalog/summary',
    name: 'T-CapCut Offline Asset & Preset Catalog Summary',
    description: 'Counts and categories for all offline VFX, Body FX, Transitions, 3D LUTs, Text, Stickers, Audio, Stock, Templates, and Sub-Templates.',
    mimeType: 'application/json',
  },
  {
    uri: 'tcapcut://capabilities',
    name: 'Local Hardware & On-Device AI Capabilities',
    description: 'Available Apple Vision, Apple Speech, Whisper CoreML, Neural TTS, Headless WYSIWYG Chromium, FFmpeg hardware encoders, and local studio paths.',
    mimeType: 'application/json',
  },
  {
    uri: 'tcapcut://brand-kits',
    name: 'Saved Brand Kits',
    description: 'Reusable typography, caption preset, color palette, LUT, and watermark handle presets stored in local SQLite.',
    mimeType: 'application/json',
  },
  {
    uri: 'tcapcut://templates/featured',
    name: 'Featured Quick-Create Video Templates',
    description: 'Curated high-conversion templates across TikTok Shop, Luxury Tour, AI Keynote, Podcast Split, Vlog, and Shorts.',
    mimeType: 'application/json',
  },
];

export const MCP_PROMPTS = [
  {
    name: 'create_viral_tiktok',
    description: 'Create a 9:16 vertical viral TikTok/Shorts video using a trending template, Vietnamese hook caption, LUT grade, and beat-synced audio.',
    arguments: [
      { name: 'topic', description: 'Video topic or product headline', required: true },
      { name: 'style', description: 'velocity | vlog | ecommerce | quotes', required: false },
    ],
  },
  {
    name: 'polish_podcast_interview',
    description: 'Auto-remove silences and filler words, add lower-third speaker intro, apply cinematic LUT, and generate synced karaoke captions.',
    arguments: [
      { name: 'projectId', description: 'Target project ID', required: true },
      { name: 'speakerName', description: 'Speaker name for Lower Third', required: false },
    ],
  },
  {
    name: 'auto_beat_sync_edit',
    description: 'Build an automatic beat-synced montage from existing project media with matched transitions and animations.',
    arguments: [
      { name: 'projectId', description: 'Target project ID', required: true },
      { name: 'style', description: 'velocity | vlog | cinematic | polaroid | commercial | hypercut', required: false },
    ],
  },
  {
    name: 'script_to_viral_short',
    description: 'Convert a raw Vietnamese or English script into a voiced, karaoke-captioned 9:16 video and audit its retention score.',
    arguments: [
      { name: 'script', description: 'Script text or bullet points', required: true },
      { name: 'brandKitId', description: 'Optional Brand Kit ID', required: false },
    ],
  },
  {
    name: 'audit_and_polish_edit',
    description: 'Run the AI Retention & Pacing Auditor on an existing project, apply recommended fixes, and export subtitles.',
    arguments: [
      { name: 'projectId', description: 'Target project ID', required: true },
    ],
  },
  {
    name: 'podcast_to_viral_shorts',
    description: 'Turn a long podcast/YouTube video into 5-10 vertical 9:16 Shorts with Active Speaker Tracking, Karaoke captions, and B-Roll.',
    arguments: [
      { name: 'filePath', description: 'Absolute path to source video', required: true },
      { name: 'targetCount', description: 'Number of Shorts (default 6)', required: false },
    ],
  },
];
