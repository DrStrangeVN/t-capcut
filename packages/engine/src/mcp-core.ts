import fs from 'node:fs';
import path from 'node:path';
import { ASPECT_RATIO_DIMENSIONS, US_PER_SEC, createDefaultAudioState, createDefaultChromaKey, createDefaultColorGrade, createDefaultMask, createDefaultSpeed, createDefaultTextStyle, createDefaultTransform, exportSubtitlesToASS, exportSubtitlesToSRT, exportSubtitlesToVTT, exportToCapCutDraft, exportToFCPXML, exportToOTIO, } from '@t-capcut/schema';
import { AUDIO_BY_ID, AUDIO_MUSIC_CATALOG, AUDIO_SFX_CATALOG, BODY_EFFECTS_CATALOG, CAPCUT_FONTS_CATALOG, CLIP_ANIM_COMBO_CATALOG, CLIP_ANIM_IN_CATALOG, CLIP_ANIM_OUT_CATALOG, DEFAULT_BRAND_KITS, DEMO_SCENES_CATALOG, LUTS_CATALOG, LUT_BY_ID, STICKERS_CATALOG, STOCK_BY_ID, STOCK_MEDIA_CATALOG, SUB_TEMPLATES_CATALOG, TEMPLATE_BY_ID, TEXT_CATALOG, TEXT_TEMPLATES_CATALOG, TRANSITIONS_CATALOG, TRANSITION_BY_ID, VFX_BY_ID, VFX_CATALOG, VIDEO_TEMPLATES_CATALOG, applyBrandKitToProject, applyVideoTemplateToProject, buildAutoBeatMontageProject, buildComposedTextStyle, buildTextStyleFromPreset, insertSubTemplateAtPlayhead, } from '@t-capcut/presets';
import { detectBeats, detectScenes, detectSilence, detectViralHighlights, findFillerWordSpans, generateLocalTtsVoiceover, getAiCapabilities, runAppleVisionFaceTrack, runAppleVisionMatting, separateAudioStems, stabilizeVideoFfmpeg, transcribeMedia, upscaleVideoFfmpeg, } from './ai.js';
import { applyChatCutPlan, buildChatCutPlan } from './chatcut.js';
import { importCapCutTemplateFromUrl, scanAndSyncLocalCapCutVault } from './capcut-sync.js';
import { exportAnimatedGifOrWebp, exportCoverFrame, exportProject } from './exporter.js';
import { extractWaveformPeaks, generateThumbnailStrip, probeMedia } from './media.js';
import { auditTimelineRetention } from './retention-audit.js';
import { buildScriptToVideoProject } from './script-director.js';
import type {
  AnimatableProperty,
  AspectRatioPreset,
  CanvasBackgroundConfig,
  Clip,
  MediaAsset,
  Project,
  ShaderEffectInstance,
  StickerState,
  TextStyleState,
  TimelineMarker,
} from '@t-capcut/schema';
import type { AutoMontageStyle } from '@t-capcut/presets';
import type { ChatCutLlmConfig } from './chatcut.js';
import type { ProjectDatabase } from './db.js';

export interface McpJsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}
export interface McpToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}
export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: McpToolAnnotations;
}
export interface McpCallLogEntry {
  id: string;
  timestamp: number;
  client: string;
  method: string;
  toolName?: string;
  projectId?: string;
  ok: boolean;
  durationMs: number;
  summary: string;
}
export interface McpCoreOptions {
  db: ProjectDatabase;
  dataDir: string;
  projectRoot: string;
  presetsAssetsDir: string;
  onProjectMutated?: (projectId: string, project: Project, label: string, source: string) => void;
  onAssetRegistered?: (asset: MediaAsset) => void;
}

export const MCP_PROTOCOL_VERSIONS: string[] = ['2025-03-26', '2024-11-05'];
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
        description: 'Add one of the 32 offline Studio Stock videos (intros, countdowns, snow/sparks/lightleak screen overlays, animated green-screen Subscribe) onto the timeline with auto blendMode/ChromaKey.',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                presetId: { type: 'string', description: 'Stock preset ID (find via tcapcut_search_presets catalog="stock")' },
                startSec: { type: 'number', description: 'Start time in seconds (default: end of target track or 0 for overlays)' },
                durationSec: { type: 'number', description: 'Optional duration override in seconds' },
            },
            required: ['projectId', 'presetId'],
        },
        annotations: { title: 'Add Stock Media', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    {
        name: 'tcapcut_add_builtin_audio',
        description: 'Add any of the 45 built-in Music tracks (with BPM beat markers) or 100 Sound Effects (SFX) to the Audio track.',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                presetId: { type: 'string', description: 'Music or SFX preset ID (e.g. mus_beat_tiktok128, sfx_fast_whoosh)' },
                startSec: { type: 'number', description: 'Start time in seconds (default 0)' },
                durationSec: { type: 'number', description: 'Optional clip duration in seconds' },
                volume: { type: 'number', description: 'Volume 0..2 (default 0.75 for music, 0.9 for sfx)' },
                fadeInSec: { type: 'number' },
                fadeOutSec: { type: 'number' },
                addBeatMarkers: { type: 'boolean', description: 'Add music BPM beat markers to timeline (default true for music)' },
            },
            required: ['projectId', 'presetId'],
        },
        annotations: { title: 'Add Music / SFX', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    {
        name: 'tcapcut_add_text_clip',
        description: 'Add a styled Text, Word Art, Karaoke caption, or Composed Text Template (title + subtitle + accent bar) clip onto the Text Track.',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                text: { type: 'string', description: 'Main text content' },
                subtitleText: { type: 'string', description: 'Optional secondary subtitle line' },
                startSec: { type: 'number' },
                durationSec: { type: 'number' },
                presetId: { type: 'string', description: 'Optional text preset ID (catalog="text") or composed template ID (catalog="text_templates")' },
                karaokeEnabled: { type: 'boolean' },
                x: { type: 'number', description: 'Normalized X offset (-1..1, default 0)' },
                y: { type: 'number', description: 'Normalized Y offset (-1..1, e.g. 0.3 for bottom, -0.2 for top)' },
                glowColor: { type: 'string' },
                glowStrength: { type: 'number' },
            },
            required: ['projectId', 'text', 'startSec', 'durationSec'],
        },
        annotations: { title: 'Add Text / Caption', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    {
        name: 'tcapcut_add_sticker_clip',
        description: 'Add any of the 80 offline Stickers, Lottie animated graphics, Creator badges, or Particle overlays with custom In/Out/Loop animations.',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                presetId: { type: 'string', description: 'Sticker preset ID from catalog="stickers"' },
                startSec: { type: 'number' },
                durationSec: { type: 'number' },
                x: { type: 'number' },
                y: { type: 'number' },
                scale: { type: 'number' },
                animationIn: { type: 'string' },
                animationOut: { type: 'string' },
                animationLoop: { type: 'string' },
            },
            required: ['projectId', 'presetId', 'startSec', 'durationSec'],
        },
        annotations: { title: 'Add Sticker / Lottie', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    {
        name: 'tcapcut_update_clip',
        description: 'Update properties of an existing clip: timeline position/duration, transform (x/y/scale/rotation/opacity/blendMode), colorGrade, mask (shape/roundness/feather), chromaKey, speed, audio (volume/fade/denoise/voicePreset), animation (in/out/combo/motionBlur), or text styling.',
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
        description: 'Split a clip into two contiguous clips at splitSec (timeline time in seconds).',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                clipId: { type: 'string' },
                splitSec: { type: 'number', description: 'Timeline timestamp in seconds where the cut happens' },
            },
            required: ['projectId', 'clipId', 'splitSec'],
        },
        annotations: { title: 'Split Clip', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    {
        name: 'tcapcut_delete_clip',
        description: 'Delete a clip from the timeline. When ripple=true on the Main Track, closes the gap automatically.',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                clipId: { type: 'string' },
                ripple: { type: 'boolean', description: 'Close gap on track after deleting (default false)' },
            },
            required: ['projectId', 'clipId'],
        },
        annotations: { title: 'Delete Clip', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    {
        name: 'tcapcut_add_effect',
        description: 'Add any of the 80 GPU Video FX or 18 Body FX to a specific clip OR as a timed clip on the Effect Track.',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                shaderId: { type: 'string', description: 'VFX or Body FX id from catalog="vfx" or "body_fx"' },
                clipId: { type: 'string', description: 'Optional clip ID to attach directly; omit to place on Effect Track' },
                startSec: { type: 'number', description: 'Start time in seconds (when placing on Effect Track)' },
                durationSec: { type: 'number', description: 'Duration in seconds (when placing on Effect Track)' },
                intensity: { type: 'number', description: '0..1 (default 0.72)' },
                speed: { type: 'number', description: '0..3 (default 1.0)' },
                scale: { type: 'number', description: '0.2..3 (default 1.0)' },
                scope: { type: 'string', enum: ['clip', 'main', 'all'] },
            },
            required: ['projectId', 'shaderId'],
        },
        annotations: { title: 'Add VFX / Body FX', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    {
        name: 'tcapcut_apply_lut',
        description: 'Apply any of the 36 built-in cinematic 3D LUTs to a specific clip or all main-track visual clips.',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                lutId: { type: 'string', description: 'LUT ID from catalog="luts" (e.g. lut_kodak_2383, lut_tokyo_cyber)' },
                clipId: { type: 'string', description: 'Optional clip ID; omit to apply to all main-track video/image clips' },
                intensity: { type: 'number', description: '0..1 (default 0.85)' },
            },
            required: ['projectId', 'lutId'],
        },
        annotations: { title: 'Apply 3D LUT', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    {
        name: 'tcapcut_add_transition',
        description: 'Apply any of the 50 GPU Transitions onto the incoming edge of a clip.',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                clipId: { type: 'string' },
                transitionId: { type: 'string', description: 'Transition ID from catalog="transitions" (e.g. pull_in_blur, whip_left, dissolve)' },
                durationSec: { type: 'number', description: 'Duration in seconds (default 0.5)' },
            },
            required: ['projectId', 'clipId', 'transitionId'],
        },
        annotations: { title: 'Add GPU Transition', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    {
        name: 'tcapcut_add_keyframe',
        description: 'Add or update a Cubic-Bezier keyframe on a clip property (x, y, scaleX, scaleY, rotation, opacity, volume, blur, brightness, contrast, saturation, maskScale, maskRoundness, effectIntensity).',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                clipId: { type: 'string' },
                property: {
                    type: 'string',
                    enum: ['x', 'y', 'scaleX', 'scaleY', 'rotation', 'opacity', 'volume', 'blur', 'brightness', 'contrast', 'saturation', 'maskScale', 'maskRoundness', 'effectIntensity'],
                },
                localTimeSec: { type: 'number', description: 'Time offset relative to clip start (seconds)' },
                value: { type: 'number' },
                easing: { type: 'array', items: { type: 'number' }, description: 'Optional cubic bezier [x1,y1,x2,y2]' },
            },
            required: ['projectId', 'clipId', 'property', 'localTimeSec', 'value'],
        },
        annotations: { title: 'Add Keyframe', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    {
        name: 'tcapcut_add_marker',
        description: 'Add a labeled marker on the timeline at timeSec.',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                timeSec: { type: 'number' },
                label: { type: 'string' },
                color: { type: 'string' },
                kind: { type: 'string', enum: ['user', 'beat', 'scene', 'silence'] },
            },
            required: ['projectId', 'timeSec', 'label'],
        },
        annotations: { title: 'Add Timeline Marker', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    {
        name: 'tcapcut_apply_template',
        description: 'Build a complete multi-track CapCut timeline from any of the 72 built-in Templates, automatically binding project assets (or offline demo scenes if empty), music, SFX, LUTs, VFX, and optional text overrides.',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                templateId: { type: 'string', description: 'Template ID from catalog="templates"' },
                slotAssetIds: { type: 'array', items: { type: 'string' }, description: 'Optional asset IDs per slot; auto-fills from project or offline demo pack if omitted' },
                textOverrides: { type: 'object', description: 'Optional map of text index ("0","1") -> custom string' },
            },
            required: ['projectId', 'templateId'],
        },
        annotations: { title: 'Apply Full CapCut Template', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    {
        name: 'tcapcut_insert_sub_template',
        description: 'Insert one of the 24 non-destructive Sub-Template blocks (Intro, Outro, Lower-Third, Chapter Card, Flash Sale CTA, Before/After) at a specific timestamp WITHOUT clearing the existing timeline.',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                subTemplateId: { type: 'string', description: 'Sub-template ID from catalog="sub_templates"' },
                atSec: { type: 'number', description: 'Timeline insert time in seconds' },
                titleOverride: { type: 'string' },
                subtitleOverride: { type: 'string' },
            },
            required: ['projectId', 'subTemplateId', 'atSec'],
        },
        annotations: { title: 'Insert Sub-Template Block', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    {
        name: 'tcapcut_auto_beat_montage',
        description: 'Auto-generate a beat-synced montage timeline from project visual assets (or offline demos) + a music preset with matched transitions, animations, LUT, and beat markers.',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                style: { type: 'string', enum: ['velocity', 'vlog', 'cinematic', 'polaroid'] },
                musicPresetId: { type: 'string', description: 'Optional music preset ID (e.g. mus_vina_bounce134)' },
                assetIds: { type: 'array', items: { type: 'string' } },
                aspectRatio: { type: 'string', enum: ['9:16', '16:9', '1:1'] },
                beatsPerCut: { type: 'number' },
                titleText: { type: 'string' },
            },
            required: ['projectId', 'style'],
        },
        annotations: { title: 'Auto-Beat Montage Generator', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    {
        name: 'tcapcut_analyze_media_ai',
        description: 'Run on-device AI & DSP analysis (silence detection, scene cuts, BPM beats, offline Whisper/Apple Speech transcription, viral highlights, filler word removal, Apple Vision matting/face-track, stabilization, upscale, stem separation).',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                assetId: { type: 'string' },
                task: {
                    type: 'string',
                    enum: ['silence', 'scenes', 'beats', 'transcribe', 'highlights', 'remove-fillers', 'matting', 'face-track', 'stabilize', 'upscale', 'stem-separate'],
                },
                language: { type: 'string', description: 'Language code for transcription (default: vi)' },
            },
            required: ['projectId', 'assetId', 'task'],
        },
        annotations: { title: 'Run On-Device AI Analysis', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    {
        name: 'tcapcut_generate_tts_voiceover',
        description: 'Synthesize an offline Vietnamese or English AI voiceover clip using macOS speech engine and place it on the Audio Track (with auto subtitle caption option).',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                text: { type: 'string' },
                language: { type: 'string', enum: ['vi', 'en'] },
                startSec: { type: 'number' },
                addCaption: { type: 'boolean', description: 'Also place matching karaoke caption on Text Track (default true)' },
            },
            required: ['projectId', 'text'],
        },
        annotations: { title: 'Generate Offline TTS Voiceover', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    {
        name: 'tcapcut_chatcut_execute',
        description: 'Plan and apply natural-language T-ChatCut AI video editing instructions (Vietnamese or English) with dryRun preview and full Undo support.',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                prompt: { type: 'string' },
                dryRun: { type: 'boolean', description: 'If true, returns the edit plan without mutating the project' },
                selectedClipId: { type: 'string' },
            },
            required: ['projectId', 'prompt'],
        },
        annotations: { title: 'T-ChatCut Natural Language Edit', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    {
        name: 'tcapcut_export_timeline',
        description: 'Export/render a T-CapCut project to MP4 (VideoToolbox hardware / lossless-hybrid), Animated GIF, Animated WebP, Cover Thumbnail PNG, Audio-only, SRT subtitles, CapCut draft JSON, FCPXML, or OpenTimelineIO.',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                format: {
                    type: 'string',
                    enum: ['mp4-hardware', 'mp4-lossless', 'gif', 'webp', 'cover-frame', 'audio-only', 'subtitle-srt', 'capcut-draft', 'fcpxml', 'otio'],
                },
                outputPath: { type: 'string', description: 'Optional output file path (defaults into T-CapCut exports folder)' },
                coverTimeSec: { type: 'number', description: 'Timestamp in seconds for cover-frame export' },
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
    // === v7.0.0 Super-Workflow MCP Tools (8 new tools → 36 total) ===
    {
        name: 'tcapcut_quick_create_video',
        description: 'One-shot Quick Create: build a complete ready-to-export project from any of 84 built-in templates, local media paths (or auto stock fallback), inline text overrides, and optional Brand Kit.',
        inputSchema: {
            type: 'object',
            properties: {
                projectName: { type: 'string', description: 'Optional new project name' },
                projectId: { type: 'string', description: 'Optional existing project ID to populate (creates a new project if omitted)' },
                templateId: { type: 'string', description: 'Template ID from tcapcut_search_presets(catalog="templates")' },
                mediaPaths: { type: 'array', items: { type: 'string' }, description: 'Optional local video/image file paths to fill template slots (auto-fills built-in demo/stock if omitted)' },
                textOverrides: { type: 'array', items: { type: 'string' }, description: 'Optional array of replacement headlines for each text slot' },
                brandKitId: { type: 'string', description: 'Optional Brand Kit ID to style typography, captions, LUT, and watermark' },
            },
            required: ['templateId'],
        },
        annotations: { title: 'Quick Create from Template', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    {
        name: 'tcapcut_script_to_video',
        description: 'AI Script-to-Video Director: turn a Vietnamese or English script into a complete multi-track video with timed scenes, optional offline macOS TTS voiceovers, word-synced Karaoke captions, B-roll, transitions, LUT, and auto-ducked music.',
        inputSchema: {
            type: 'object',
            properties: {
                scriptText: { type: 'string', description: 'Full video script (supports [Scene] tags or line breaks)' },
                projectName: { type: 'string' },
                projectId: { type: 'string', description: 'Optional existing project ID (creates new project if omitted)' },
                aspectRatio: { type: 'string', enum: ['9:16', '16:9', '1:1', '4:3', '3:4'] },
                language: { type: 'string', enum: ['vi', 'en'] },
                generateVoiceover: { type: 'boolean', description: 'Generate offline macOS TTS voiceover per scene (default: false for fast dry build, true for full voiced timeline)' },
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
                autoFix: { type: 'boolean', description: 'When true, automatically applies the recommended retention fixes as an Undo-able snapshot' },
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
                projectId: { type: 'string', description: 'Required for action="apply"' },
                brandKitId: { type: 'string', description: 'Brand kit ID (for save/delete/apply)' },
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
        description: 'Non-destructively swap the video/image source of an existing clip (ideal for template slot replacement) while preserving duration, effects, LUT, keyframes, speed curves, and transitions.',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                clipId: { type: 'string', description: 'Target clip ID to swap media on' },
                filePath: { type: 'string', description: 'Absolute path to replacement local media file' },
                assetId: { type: 'string', description: 'Optional existing project assetId to swap in instead of filePath' },
                sourceStartSec: { type: 'number', description: 'Optional slip offset inside the replacement file (seconds)' },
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
        description: 'Remove a time range [startSec, endSec] from a track (default: main video track) and ripple-shift all subsequent clips left to eliminate dead air.',
        inputSchema: {
            type: 'object',
            properties: {
                projectId: { type: 'string' },
                startSec: { type: 'number' },
                endSec: { type: 'number' },
                trackId: { type: 'string', description: 'Optional target track ID (defaults to main video track)' },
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
                format: { type: 'string', enum: ['srt', 'vtt', 'ass'], description: 'Subtitle format (default: srt)' },
                outputPath: { type: 'string', description: 'Optional absolute path to write the subtitle file' },
            },
            required: ['projectId'],
        },
        annotations: { title: 'Export Subtitles (SRT/VTT)', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    {
        name: 'tcapcut_sync_capcut_vault',
        description: 'Scan the local macOS CapCut Desktop cache (512x512 HALD LUT PNGs -> .cube 3D LUTs, fonts, WordArts, drafts) OR import a public https://www.capcut.com/... template URL into a ready-to-edit VideoTemplatePreset.',
        inputSchema: {
            type: 'object',
            properties: {
                mode: { type: 'string', enum: ['scan_local', 'import_url'], description: 'scan_local (default) or import_url' },
                customDir: { type: 'string', description: 'Optional local CapCut cache folder to scan' },
                templateUrl: { type: 'string', description: 'Public https://www.capcut.com/... template URL (required when mode="import_url")' },
            },
        },
        annotations: { title: 'Sync Local CapCut Vault / Import URL', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
];
// Legacy v1 tool name aliases kept for 100% backwards compatibility
const LEGACY_TOOL_ALIASES: Record<string, string> = {
    list_projects: 'tcapcut_list_projects',
    get_timeline: 'tcapcut_get_timeline',
    import_media_to_timeline: 'tcapcut_import_media',
    add_text_caption: 'tcapcut_add_text_clip',
    chatcut_execute: 'tcapcut_chatcut_execute',
    analyze_media_ai: 'tcapcut_analyze_media_ai',
    export_timeline: 'tcapcut_export_timeline',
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
        description: 'Available Apple Vision, Apple Speech, Whisper, FFmpeg hardware encoders, and local studio paths.',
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
];
function summarizeProjectMarkdown(project: Project): string {
    const clips = Object.values(project.clips).sort((a, b) => a.timelineStartUs - b.timelineStartUs);
    const totalSec = clips.reduce((m, c) => Math.max(m, (c.timelineStartUs + c.durationUs) / US_PER_SEC), 0);
    const lines = [
        `# ${project.name} (\`${project.id}\`)`,
        `- Canvas: **${project.settings.width}×${project.settings.height}** (${project.settings.aspectRatio}) @ **${project.settings.fps}fps**`,
        `- Duration: **${totalSec.toFixed(2)}s** · Clips: **${clips.length}** · Assets: **${Object.keys(project.assets).length}** · Markers: **${project.markers.length}**`,
        '',
        '## Tracks & Clips',
    ];
    for (const track of project.tracks) {
        const tClips = clips.filter((c) => c.trackId === track.id);
        lines.push(`### ${track.name} (\`${track.id}\`, type=${track.type}, ${tClips.length} clips)`);
        for (const c of tClips.slice(0, 30)) {
            const s = (c.timelineStartUs / US_PER_SEC).toFixed(2);
            const e = ((c.timelineStartUs + c.durationUs) / US_PER_SEC).toFixed(2);
            const extra: string[] = [];
            if (c.text?.text)
                extra.push(`text="${c.text.text.slice(0, 32)}"`);
            if (c.colorGrade.lutId)
                extra.push(`lut=${c.colorGrade.lutId}`);
            if (c.transitionIn)
                extra.push(`trans=${c.transitionIn.type}`);
            if (c.effects.length > 0)
                extra.push(`fx=[${c.effects.map((x) => x.shaderId).join(',')}]`);
            if (c.animation?.in && c.animation.in !== 'none')
                extra.push(`in=${c.animation.in}`);
            lines.push(`- \`${c.id}\` [${s}s→${e}s] **${c.name}** (${c.kind})${extra.length ? ` — ${extra.join(', ')}` : ''}`);
        }
    }
    return lines.join('\n');
}
export class TCapCutMcpCore {
    opts: McpCoreOptions;
    logs: McpCallLogEntry[] = [];
    cacheDir: string;
    mediaDir: string;
    exportsDir: string;
    modelsDir: string;
    lutsDir: string;
    tempDir: string;
    constructor(opts: McpCoreOptions) {
        this.opts = opts;
        this.cacheDir = path.join(opts.dataDir, 'cache');
        this.mediaDir = path.join(opts.dataDir, 'media');
        this.exportsDir = path.join(opts.dataDir, 'exports');
        this.modelsDir = path.join(opts.dataDir, 'models');
        this.lutsDir = path.join(opts.dataDir, 'luts');
        this.tempDir = path.join(opts.dataDir, 'tmp');
    }
    getLogs(limit = 60): McpCallLogEntry[] {
        return this.logs.slice(-limit).reverse();
    }
    pushLog(entry: McpCallLogEntry): void {
        this.logs.push(entry);
        if (this.logs.length > 200)
            this.logs.splice(0, this.logs.length - 200);
    }
    commitProject(projectId: string, label: string, next: Project, client: string): Project {
        const saved = this.opts.db.applyProjectSnapshot(projectId, label, next);
        this.opts.onProjectMutated?.(projectId, saved, label, client);
        return saved;
    }
    async registerMediaFile(filePath: string, assetIdPrefix: string, displayName?: string): Promise<MediaAsset> {
        const assetId = `${assetIdPrefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const asset = await probeMedia(filePath, assetId);
        if (displayName)
            asset.name = displayName;
        const [stripPath, waveformPath] = await Promise.all([
            asset.kind !== 'audio' ? generateThumbnailStrip(asset, this.cacheDir).catch(() => null) : Promise.resolve(null),
            asset.hasAudio ? extractWaveformPeaks(asset, this.cacheDir).catch(() => null) : Promise.resolve(null),
        ]);
        asset.thumbnailStripPath = stripPath;
        asset.waveformPath = waveformPath;
        this.opts.onAssetRegistered?.(asset);
        return asset;
    }
    async handleRpc(req: McpJsonRpcRequest, clientLabel = 'mcp-client'): Promise<unknown> {
        const t0 = Date.now();
        const method = req.method;
        if (method === 'initialize') {
            const requested = typeof req.params?.protocolVersion === 'string' ? req.params.protocolVersion : '2025-03-26';
            const protocolVersion = MCP_PROTOCOL_VERSIONS.includes(requested)
                ? requested
                : '2024-11-05';
            this.pushLog({
                id: `mcp_${Date.now()}`,
                timestamp: Date.now(),
                client: clientLabel,
                method,
                ok: true,
                durationMs: Date.now() - t0,
                summary: `Connected (${protocolVersion})`,
            });
            return {
                protocolVersion,
                capabilities: {
                    tools: { listChanged: false },
                    resources: { subscribe: false, listChanged: false },
                    prompts: { listChanged: false },
                },
                serverInfo: {
                    name: 'tcapcut-mcp-server',
                    version: '8.0.0',
                },
                instructions: `You are connected to T-CapCut Studio v8.0 (${MCP_TOOLS_V2.length} MCP tools + CapCut Vault: ${LUTS_CATALOG.length} 3D LUTs, ${TEXT_CATALOG.length} Text/WordArt/Karaoke, ${STICKERS_CATALOG.length} Stickers, ${CAPCUT_FONTS_CATALOG.length} Fonts, ${VIDEO_TEMPLATES_CATALOG.length} Video Templates). Use tcapcut_quick_create_video, tcapcut_script_to_video, or tcapcut_sync_capcut_vault for 1-call video creation and CapCut sync, tcapcut_audit_timeline to score & auto-fix retention, tcapcut_manage_brand_kit for consistent styling, and tcapcut_replace_clip_media / tcapcut_batch_edit_texts for live edits.`,
            };
        }
        if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
            return {};
        }
        if (method === 'ping') {
            return {};
        }
        if (method === 'tools/list') {
            return { tools: MCP_TOOLS_V2 };
        }
        if (method === 'resources/list') {
            return { resources: MCP_RESOURCES };
        }
        if (method === 'resources/read') {
            const uri = String(req.params?.uri ?? '');
            const content = this.readResource(uri);
            return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(content, null, 2) }] };
        }
        if (method === 'prompts/list') {
            return { prompts: MCP_PROMPTS };
        }
        if (method === 'prompts/get') {
            const name = String(req.params?.name ?? '');
            const pArgs = (req.params?.arguments ?? {}) as Record<string, unknown>;
            return this.getPrompt(name, pArgs);
        }
        if (method === 'tools/call') {
            const params = req.params ?? {};
            const rawName = String(params.name ?? '');
            const toolName = LEGACY_TOOL_ALIASES[rawName] ?? rawName;
            const args = (params.arguments ?? {}) as Record<string, unknown>;
            const projectId = typeof args.projectId === 'string' ? args.projectId : undefined;
            try {
                const result = await this.callTool(toolName, args, clientLabel);
                const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
                this.pushLog({
                    id: `mcp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                    timestamp: Date.now(),
                    client: clientLabel,
                    method: 'tools/call',
                    toolName,
                    projectId,
                    ok: true,
                    durationMs: Date.now() - t0,
                    summary: `${toolName}${projectId ? ` (${projectId})` : ''}`,
                });
                return {
                    content: [{ type: 'text', text }],
                    structuredContent: typeof result === 'object' && result !== null ? result : undefined,
                };
            }
            catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                this.pushLog({
                    id: `mcp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                    timestamp: Date.now(),
                    client: clientLabel,
                    method: 'tools/call',
                    toolName,
                    projectId,
                    ok: false,
                    durationMs: Date.now() - t0,
                    summary: `ERROR ${toolName}: ${msg.slice(0, 120)}`,
                });
                return {
                    isError: true,
                    content: [{ type: 'text', text: `Error executing ${toolName}: ${msg}` }],
                };
            }
        }
        throw new Error(`Unsupported MCP method: ${method}`);
    }
    readResource(uri: string): unknown {
        if (uri === 'tcapcut://projects') {
            return { projects: this.opts.db.listProjects() };
        }
        if (uri === 'tcapcut://catalog/summary') {
            return {
                vfx: VFX_CATALOG.length,
                bodyFx: BODY_EFFECTS_CATALOG.length,
                transitions: TRANSITIONS_CATALOG.length,
                luts: LUTS_CATALOG.length,
                textPresets: TEXT_CATALOG.length,
                textTemplates: TEXT_TEMPLATES_CATALOG.length,
                stickers: STICKERS_CATALOG.length,
                fonts: CAPCUT_FONTS_CATALOG.length,
                music: AUDIO_MUSIC_CATALOG.length,
                sfx: AUDIO_SFX_CATALOG.length,
                stockMedia: STOCK_MEDIA_CATALOG.length,
                templates: VIDEO_TEMPLATES_CATALOG.length,
                subTemplates: SUB_TEMPLATES_CATALOG.length,
                animations: {
                    in: CLIP_ANIM_IN_CATALOG.length - 1,
                    out: CLIP_ANIM_OUT_CATALOG.length - 1,
                    combo: CLIP_ANIM_COMBO_CATALOG.length - 1,
                },
            };
        }
        if (uri === 'tcapcut://capabilities') {
            return getAiCapabilities(this.opts.projectRoot, this.modelsDir);
        }
        if (uri === 'tcapcut://brand-kits') {
            return { brandKits: this.opts.db.listBrandKits() };
        }
        if (uri === 'tcapcut://templates/featured') {
            return {
                total: VIDEO_TEMPLATES_CATALOG.length,
                featured: VIDEO_TEMPLATES_CATALOG.filter((t) => t.id.startsWith('tpl_v7_')).map((t) => ({
                    id: t.id,
                    name: t.name,
                    category: t.categoryLabel,
                    aspectRatio: t.aspectRatio,
                    slots: t.slots.length,
                    bpm: t.bpm,
                    desc: t.desc,
                })),
            };
        }
        const projMatch = uri.match(/^tcapcut:\/\/project\/(.+)$/);
        if (projMatch) {
            const p = this.opts.db.getProject(decodeURIComponent(projMatch[1]));
            if (!p)
                throw new Error(`Project not found: ${projMatch[1]}`);
            return p;
        }
        throw new Error(`Unknown MCP resource URI: ${uri}`);
    }
    getPrompt(name: string, args: Record<string, unknown>): { description: string; messages: Array<{ role: string; content: { type: string; text: string } }> } {
        if (name === 'create_viral_tiktok') {
            const topic = args.topic || 'Sản phẩm hot 2026';
            const style = args.style || 'velocity';
            return {
                description: 'Workflow to generate a viral 9:16 TikTok video in T-CapCut Studio',
                messages: [
                    {
                        role: 'user',
                        content: {
                            type: 'text',
                            text: `Create a new 9:16 T-CapCut project titled "${topic}". Search templates in category "${style}" via tcapcut_search_presets, apply the best template with tcapcut_apply_template using Vietnamese hook headline "${topic}", add a viral CTA sub-template at the end via tcapcut_insert_sub_template, and return the summary via tcapcut_get_project_summary.`,
                        },
                    },
                ],
            };
        }
        if (name === 'polish_podcast_interview') {
            const pid = args.projectId || 'proj_default';
            const speaker = args.speakerName || 'Host';
            return {
                description: 'Workflow to polish a talking-head or podcast edit',
                messages: [
                    {
                        role: 'user',
                        content: {
                            type: 'text',
                            text: `Inspect project ${pid} with tcapcut_get_project_summary. Run tcapcut_chatcut_execute with "cắt khoảng lặng, bỏ từ đệm, thêm phụ đề karaoke, chỉnh màu phim điện ảnh". Then insert a lower-third intro for "${speaker}" at 1.0s via tcapcut_insert_sub_template(subTemplateId="sub_lt_speaker").`,
                        },
                    },
                ],
            };
        }
        if (name === 'auto_beat_sync_edit') {
            const pid = args.projectId || 'proj_default';
            const style = args.style || 'velocity';
            return {
                description: 'Build an automatic beat-sync montage',
                messages: [
                    {
                        role: 'user',
                        content: {
                            type: 'text',
                            text: `Inspect project ${pid} via tcapcut_get_project_summary, pick a fitting music preset via tcapcut_search_presets(catalog="music"), and call tcapcut_auto_beat_montage with style="${style}".`,
                        },
                    },
                ],
            };
        }
        if (name === 'script_to_viral_short') {
            const script = args.script || '';
            const bk = args.brandKitId ? ` with brandKitId="${args.brandKitId}"` : '';
            return {
                description: 'Turn a script into a complete voiced & captioned short video',
                messages: [
                    {
                        role: 'user',
                        content: {
                            type: 'text',
                            text: `Call tcapcut_script_to_video with scriptText=${JSON.stringify(script)}, aspectRatio="9:16", generateVoiceover=true${bk}. Then run tcapcut_audit_timeline(autoFix=true) and report the resulting score and project summary.`,
                        },
                    },
                ],
            };
        }
        if (name === 'audit_and_polish_edit') {
            const pid = args.projectId || 'proj_default';
            return {
                description: 'Audit timeline retention score and auto-polish pacing/hooks/audio',
                messages: [
                    {
                        role: 'user',
                        content: {
                            type: 'text',
                            text: `Run tcapcut_audit_timeline(projectId="${pid}", autoFix=true), then inspect tcapcut_get_project_summary(projectId="${pid}") and list what improved.`,
                        },
                    },
                ],
            };
        }
        throw new Error(`Unknown MCP prompt: ${name}`);
    }
    requireProject(projectId: unknown): Project {
        const id = String(projectId ?? '').trim();
        if (!id)
            throw new Error('Missing projectId. Call tcapcut_list_projects first to get valid project IDs.');
        const project = this.opts.db.getProject(id);
        if (!project)
            throw new Error(`Project "${id}" not found. Call tcapcut_list_projects to list existing projects.`);
        return project;
    }
    async callTool(name: string, args: Record<string, unknown>, client: string): Promise<unknown> {
        if (name === 'tcapcut_list_projects') {
            const projects = this.opts.db.listProjects();
            if (args.response_format === 'markdown') {
                return projects.map((p) => `- **${p.name}** (\`${p.id}\`) · ${p.aspectRatio} · ${p.clipCount} clips`).join('\n') || 'No projects yet.';
            }
            return { total: projects.length, projects };
        }
        if (name === 'tcapcut_create_project') {
            const id = `proj_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
            const project = this.opts.db.createProject(id, String(args.name || 'Dự án AI MCP'));
            if (typeof args.aspectRatio === 'string' && args.aspectRatio in ASPECT_RATIO_DIMENSIONS) {
                const ar = args.aspectRatio as Exclude<AspectRatioPreset, 'custom'>;
                project.settings.aspectRatio = ar;
                project.settings.width = ASPECT_RATIO_DIMENSIONS[ar].width;
                project.settings.height = ASPECT_RATIO_DIMENSIONS[ar].height;
            }
            if (typeof args.fps === 'number' && args.fps >= 15 && args.fps <= 120) {
                project.settings.fps = args.fps;
            }
            const saved = this.commitProject(project.id, `MCP Create ${project.name}`, project, client);
            return { projectId: saved.id, name: saved.name, settings: saved.settings };
        }
        if (name === 'tcapcut_get_project_summary') {
            const project = this.requireProject(args.projectId);
            if (args.response_format === 'json') {
                const clips = Object.values(project.clips).map((c) => ({
                    id: c.id,
                    trackId: c.trackId,
                    kind: c.kind,
                    name: c.name,
                    startSec: Number((c.timelineStartUs / US_PER_SEC).toFixed(3)),
                    durationSec: Number((c.durationUs / US_PER_SEC).toFixed(3)),
                    text: c.text?.text,
                    lutId: c.colorGrade.lutId,
                    transition: c.transitionIn?.type ?? null,
                    effects: c.effects.map((e) => e.shaderId),
                }));
                return {
                    id: project.id,
                    name: project.name,
                    settings: project.settings,
                    trackCount: project.tracks.length,
                    clipCount: clips.length,
                    assetCount: Object.keys(project.assets).length,
                    markerCount: project.markers.length,
                    clips,
                };
            }
            return summarizeProjectMarkdown(project);
        }
        if (name === 'tcapcut_get_timeline') {
            const project = this.requireProject(args.projectId);
            const limit = Math.min(200, Math.max(1, Number(args.limit ?? 50)));
            const offset = Math.max(0, Number(args.offset ?? 0));
            const allClips = Object.values(project.clips).sort((a, b) => a.timelineStartUs - b.timelineStartUs);
            const page = allClips.slice(offset, offset + limit);
            return {
                project: {
                    ...project,
                    clips: Object.fromEntries(page.map((c) => [c.id, c])),
                },
                pagination: {
                    total_count: allClips.length,
                    count: page.length,
                    offset,
                    has_more: offset + page.length < allClips.length,
                    next_offset: offset + page.length < allClips.length ? offset + page.length : null,
                },
                history: this.opts.db.getHistory(project.id).slice(-15),
            };
        }
        if (name === 'tcapcut_set_project_settings') {
            const project = this.requireProject(args.projectId);
            if (args.aspectRatio && String(args.aspectRatio) in ASPECT_RATIO_DIMENSIONS) {
                const ar = String(args.aspectRatio) as Exclude<AspectRatioPreset, 'custom'>;
                project.settings.aspectRatio = ar;
                project.settings.width = ASPECT_RATIO_DIMENSIONS[ar].width;
                project.settings.height = ASPECT_RATIO_DIMENSIONS[ar].height;
            }
            if (typeof args.fps === 'number')
                project.settings.fps = args.fps;
            if (typeof args.loudnessTargetLufs === 'number')
                project.settings.loudnessTargetLufs = args.loudnessTargetLufs;
            if (args.canvasBackground && typeof args.canvasBackground === 'object') {
                project.settings.canvasBackground = args.canvasBackground as CanvasBackgroundConfig;
            }
            const saved = this.commitProject(project.id, 'MCP Update Settings', project, client);
            return { ok: true, settings: saved.settings };
        }
        if (name === 'tcapcut_search_presets') {
            const catalog = String(args.catalog ?? '');
            const q = String(args.query ?? '').toLowerCase().trim();
            const cat = String(args.category ?? '').toLowerCase().trim();
            const limit = Math.min(80, Math.max(1, Number(args.limit ?? 25)));
            const offset = Math.max(0, Number(args.offset ?? 0));
            let rows: Array<{ id: string; name: string; category?: string; desc?: string; extra?: Record<string, unknown> }> = [];
            if (catalog === 'vfx')
                rows = VFX_CATALOG.map((v) => ({ id: v.id, name: v.name, category: v.category, desc: v.desc }));
            else if (catalog === 'body_fx')
                rows = BODY_EFFECTS_CATALOG.map((v) => ({ id: v.id, name: v.name, category: v.category, desc: v.desc }));
            else if (catalog === 'transitions')
                rows = TRANSITIONS_CATALOG.map((t) => ({ id: t.id, name: t.name, category: t.category, desc: t.desc, extra: { transIndex: t.transIndex } }));
            else if (catalog === 'luts')
                rows = LUTS_CATALOG.map((l) => ({ id: l.id, name: l.title, category: l.category, desc: l.desc }));
            else if (catalog === 'text')
                rows = TEXT_CATALOG.map((t) => ({ id: t.id, name: t.name, category: t.category, desc: t.desc, extra: { sampleText: t.sampleText } }));
            else if (catalog === 'text_templates')
                rows = TEXT_TEMPLATES_CATALOG.map((t) => ({ id: t.id, name: t.name, category: t.category, desc: t.desc, extra: { titleText: t.titleText, subtitleText: t.subtitleText } }));
            else if (catalog === 'stickers')
                rows = STICKERS_CATALOG.map((s) => ({ id: s.id, name: s.name, category: s.category, desc: s.desc }));
            else if (catalog === 'fonts')
                rows = CAPCUT_FONTS_CATALOG.map((f) => ({ id: f.id, name: f.name, category: f.categoryLabel, desc: `Font ${f.family} (${f.filename})` }));
            else if (catalog === 'music')
                rows = AUDIO_MUSIC_CATALOG.map((a) => ({ id: a.id, name: a.name, category: a.category, desc: a.desc, extra: { bpm: a.bpm, durationSec: a.durationSec } }));
            else if (catalog === 'sfx')
                rows = AUDIO_SFX_CATALOG.map((a) => ({ id: a.id, name: a.name, category: a.category, desc: a.desc, extra: { durationSec: a.durationSec } }));
            else if (catalog === 'stock')
                rows = STOCK_MEDIA_CATALOG.map((s) => ({ id: s.id, name: s.name, category: s.category, desc: s.desc, extra: { aspectRatio: s.aspectRatio, blendMode: s.blendMode ?? null } }));
            else if (catalog === 'templates')
                rows = VIDEO_TEMPLATES_CATALOG.map((t) => ({ id: t.id, name: t.name, category: t.category, desc: t.desc, extra: { aspectRatio: t.aspectRatio, slots: t.slots.length, bpm: t.bpm } }));
            else if (catalog === 'sub_templates')
                rows = SUB_TEMPLATES_CATALOG.map((s) => ({ id: s.id, name: s.name, category: s.category, desc: s.desc, extra: { durationSec: s.durationSec } }));
            else if (catalog === 'animations') {
                rows = [
                    ...CLIP_ANIM_IN_CATALOG.filter((a) => a.id !== 'none').map((a) => ({ id: a.id, name: a.name, category: 'in', desc: a.desc })),
                    ...CLIP_ANIM_OUT_CATALOG.filter((a) => a.id !== 'none').map((a) => ({ id: a.id, name: a.name, category: 'out', desc: a.desc })),
                    ...CLIP_ANIM_COMBO_CATALOG.filter((a) => a.id !== 'none').map((a) => ({ id: a.id, name: a.name, category: 'combo', desc: a.desc })),
                ];
            }
            else {
                throw new Error(`Invalid catalog "${catalog}". Use one of: vfx, body_fx, transitions, luts, text, text_templates, stickers, music, sfx, stock, templates, sub_templates, animations.`);
            }
            if (cat)
                rows = rows.filter((r) => (r.category ?? '').toLowerCase() === cat);
            if (q)
                rows = rows.filter((r) => `${r.id} ${r.name} ${r.category ?? ''} ${r.desc ?? ''}`.toLowerCase().includes(q));
            const slice = rows.slice(offset, offset + limit);
            return {
                catalog,
                total_count: rows.length,
                count: slice.length,
                offset,
                has_more: offset + slice.length < rows.length,
                next_offset: offset + slice.length < rows.length ? offset + slice.length : null,
                items: slice,
            };
        }
        if (name === 'tcapcut_import_media') {
            const project = this.requireProject(args.projectId);
            const filePath = String(args.filePath ?? '');
            if (!filePath || !fs.existsSync(filePath)) {
                throw new Error(`File does not exist on disk: "${filePath}"`);
            }
            const asset = await this.registerMediaFile(filePath, 'asset');
            project.assets[asset.id] = asset;
            let clipId = null;
            if (args.addToTimeline !== false) {
                const desiredType = args.trackType || (asset.kind === 'audio' ? 'audio' : 'video');
                const track = (desiredType === 'video' ? project.tracks.find((t) => t.isMain) : project.tracks.find((t) => t.type === desiredType)) ??
                    project.tracks[0];
                const endUs = Object.values(project.clips)
                    .filter((c) => c.trackId === track.id)
                    .reduce((m, c) => Math.max(m, c.timelineStartUs + c.durationUs), 0);
                const startUs = typeof args.startSec === 'number' ? Math.round(args.startSec * US_PER_SEC) : endUs;
                clipId = `clip_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
                project.clips[clipId] = {
                    id: clipId,
                    trackId: track.id,
                    assetId: asset.id,
                    kind: asset.kind === 'audio' ? 'audio' : asset.kind === 'image' ? 'image' : 'video',
                    name: asset.name,
                    timelineStartUs: startUs,
                    durationUs: asset.durationUs,
                    sourceStartUs: 0,
                    sourceDurationUs: asset.durationUs,
                    locked: false,
                    disabled: false,
                    transform: createDefaultTransform(),
                    colorGrade: createDefaultColorGrade(),
                    chromaKey: createDefaultChromaKey(),
                    mask: createDefaultMask(),
                    speed: createDefaultSpeed(),
                    audio: createDefaultAudioState(),
                    keyframes: {},
                    effects: [],
                    aiMattingEnabled: false,
                    autoReframeEnabled: false,
                };
            }
            this.commitProject(project.id, `MCP Import ${asset.name}`, project, client);
            return { ok: true, assetId: asset.id, clipId, durationSec: asset.durationUs / US_PER_SEC, kind: asset.kind };
        }
        if (name === 'tcapcut_add_stock_media') {
            const project = this.requireProject(args.projectId);
            const preset = STOCK_BY_ID[String(args.presetId ?? '')];
            if (!preset)
                throw new Error(`Unknown stock presetId "${args.presetId}". Call tcapcut_search_presets(catalog="stock").`);
            const stockFile = path.join(this.opts.presetsAssetsDir, 'stock', preset.filename);
            if (!fs.existsSync(stockFile))
                throw new Error(`Stock file missing on disk: ${stockFile}`);
            const asset = await this.registerMediaFile(stockFile, `stock_${preset.id}`, preset.name);
            project.assets[asset.id] = asset;
            const isOverlay = preset.category === 'overlay';
            const targetTrack = (isOverlay ? project.tracks.find((t) => t.type === 'overlay') : project.tracks.find((t) => t.isMain)) ??
                project.tracks[0];
            const endUs = Object.values(project.clips)
                .filter((c) => c.trackId === targetTrack.id)
                .reduce((m, c) => Math.max(m, c.timelineStartUs + c.durationUs), 0);
            const startUs = typeof args.startSec === 'number' ? Math.round(args.startSec * US_PER_SEC) : isOverlay ? 0 : endUs;
            const durUs = typeof args.durationSec === 'number' ? Math.round(args.durationSec * US_PER_SEC) : asset.durationUs;
            const clipId = `stkclip_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
            const isGreenScreen = preset.id === 'stk_m_ovl_greenscreen';
            project.clips[clipId] = {
                id: clipId,
                trackId: targetTrack.id,
                assetId: asset.id,
                kind: 'video',
                name: preset.name,
                timelineStartUs: startUs,
                durationUs: durUs,
                sourceStartUs: 0,
                sourceDurationUs: Math.min(durUs, asset.durationUs),
                locked: false,
                disabled: false,
                transform: { ...createDefaultTransform(), blendMode: preset.blendMode ?? 'normal' },
                colorGrade: createDefaultColorGrade(),
                chromaKey: isGreenScreen ? { enabled: true, colorHex: '#00ff00', similarity: 0.34, smoothness: 0.12, spillSuppression: 0.4 } : createDefaultChromaKey(),
                mask: createDefaultMask(),
                speed: createDefaultSpeed(),
                audio: createDefaultAudioState(),
                keyframes: {},
                effects: [],
                aiMattingEnabled: false,
                autoReframeEnabled: false,
            };
            this.commitProject(project.id, `MCP Add Stock: ${preset.name}`, project, client);
            return { ok: true, clipId, assetId: asset.id, blendMode: preset.blendMode ?? 'normal', chromaKeyAutoEnabled: isGreenScreen };
        }
        if (name === 'tcapcut_add_builtin_audio') {
            const project = this.requireProject(args.projectId);
            const preset = AUDIO_BY_ID[String(args.presetId ?? '')];
            if (!preset)
                throw new Error(`Unknown audio presetId "${args.presetId}". Search via tcapcut_search_presets(catalog="music" or "sfx").`);
            const audioFile = path.join(this.opts.presetsAssetsDir, 'audio', preset.filename);
            if (!fs.existsSync(audioFile))
                throw new Error(`Audio file missing: ${audioFile}`);
            const asset = await this.registerMediaFile(audioFile, `aud_${preset.id}`, preset.name);
            asset.beatsUs = preset.beatsUs;
            project.assets[asset.id] = asset;
            const audioTrack = project.tracks.find((t) => t.type === 'audio') ?? project.tracks[project.tracks.length - 1];
            const startUs = Math.round(Number(args.startSec ?? 0) * US_PER_SEC);
            const durUs = typeof args.durationSec === 'number' ? Math.round(args.durationSec * US_PER_SEC) : asset.durationUs;
            const clipId = `audclip_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
            project.clips[clipId] = {
                id: clipId,
                trackId: audioTrack.id,
                assetId: asset.id,
                kind: 'audio',
                name: preset.name,
                timelineStartUs: startUs,
                durationUs: durUs,
                sourceStartUs: 0,
                sourceDurationUs: Math.min(durUs, asset.durationUs),
                locked: false,
                disabled: false,
                transform: createDefaultTransform(),
                colorGrade: createDefaultColorGrade(),
                chromaKey: createDefaultChromaKey(),
                mask: createDefaultMask(),
                speed: createDefaultSpeed(),
                audio: {
                    ...createDefaultAudioState(),
                    volume: typeof args.volume === 'number' ? args.volume : preset.kind === 'music' ? 0.72 : 0.9,
                    fadeInUs: typeof args.fadeInSec === 'number' ? Math.round(args.fadeInSec * US_PER_SEC) : 0,
                    fadeOutUs: typeof args.fadeOutSec === 'number' ? Math.round(args.fadeOutSec * US_PER_SEC) : preset.kind === 'music' ? 600_000 : 0,
                },
                keyframes: {},
                effects: [],
                aiMattingEnabled: false,
                autoReframeEnabled: false,
            };
            if (preset.kind === 'music' && args.addBeatMarkers !== false) {
                preset.beatsUs.slice(0, 60).forEach((bUs, bi) => {
                    if (bUs <= durUs) {
                        project.markers.push({ id: `mb_${clipId}_${bi}`, timeUs: startUs + bUs, label: `Beat ${bi + 1}`, color: '#FFD60A', kind: 'beat' });
                    }
                });
            }
            this.commitProject(project.id, `MCP Add Audio: ${preset.name}`, project, client);
            return { ok: true, clipId, assetId: asset.id, bpm: preset.bpm, durationSec: durUs / US_PER_SEC };
        }
        if (name === 'tcapcut_add_text_clip') {
            const project = this.requireProject(args.projectId);
            const textTrack = project.tracks.find((t) => t.type === 'text') ?? project.tracks[0];
            const text = String(args.text ?? 'T-CapCut Title');
            const startUs = Math.round(Number(args.startSec ?? 0) * US_PER_SEC);
            const durationUs = Math.round(Number(args.durationSec ?? 3) * US_PER_SEC);
            const presetId = args.presetId ? String(args.presetId) : null;
            let style = createDefaultTextStyle(text);
            let defaultY = 0.3;
            if (presetId) {
                const composed = TEXT_TEMPLATES_CATALOG.find((t) => t.id === presetId);
                const simple = TEXT_CATALOG.find((t) => t.id === presetId);
                if (composed) {
                    style = buildComposedTextStyle(composed, text, args.subtitleText ? String(args.subtitleText) : undefined);
                    defaultY = composed.defaultY;
                }
                else if (simple) {
                    style = buildTextStyleFromPreset(simple, text);
                    defaultY = simple.defaultY;
                }
            }
            if (args.subtitleText !== undefined)
                style.subtitleText = String(args.subtitleText);
            if (args.karaokeEnabled !== undefined)
                style.karaokeEnabled = Boolean(args.karaokeEnabled);
            if (args.glowColor)
                style.glowColor = String(args.glowColor);
            if (typeof args.glowStrength === 'number')
                style.glowStrength = args.glowStrength;
            const clipId = `txt_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
            project.clips[clipId] = {
                id: clipId,
                trackId: textTrack.id,
                assetId: null,
                kind: 'text',
                name: text.slice(0, 28),
                timelineStartUs: startUs,
                durationUs,
                sourceStartUs: 0,
                sourceDurationUs: durationUs,
                locked: false,
                disabled: false,
                transform: {
                    ...createDefaultTransform(),
                    x: typeof args.x === 'number' ? args.x : 0,
                    y: typeof args.y === 'number' ? args.y : defaultY,
                },
                colorGrade: createDefaultColorGrade(),
                chromaKey: createDefaultChromaKey(),
                mask: createDefaultMask(),
                speed: createDefaultSpeed(),
                audio: createDefaultAudioState(),
                keyframes: {},
                text: style,
                effects: [],
                aiMattingEnabled: false,
                autoReframeEnabled: false,
            };
            this.commitProject(project.id, `MCP Add Text: ${text.slice(0, 24)}`, project, client);
            return { ok: true, clipId, presetId };
        }
        if (name === 'tcapcut_add_sticker_clip') {
            const project = this.requireProject(args.projectId);
            const preset = STICKERS_CATALOG.find((s) => s.id === String(args.presetId ?? ''));
            if (!preset)
                throw new Error(`Unknown sticker presetId "${args.presetId}". Search via tcapcut_search_presets(catalog="stickers").`);
            const track = project.tracks.find((t) => t.type === 'text') ?? project.tracks.find((t) => t.type === 'overlay') ?? project.tracks[0];
            const startUs = Math.round(Number(args.startSec ?? 0) * US_PER_SEC);
            const durationUs = Math.round(Number(args.durationSec ?? 3) * US_PER_SEC);
            const clipId = `stk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
            const scale = typeof args.scale === 'number' ? args.scale : 1;
            project.clips[clipId] = {
                id: clipId,
                trackId: track.id,
                assetId: null,
                kind: 'sticker',
                name: preset.name,
                timelineStartUs: startUs,
                durationUs,
                sourceStartUs: 0,
                sourceDurationUs: durationUs,
                locked: false,
                disabled: false,
                transform: {
                    ...createDefaultTransform(),
                    x: typeof args.x === 'number' ? args.x : 0,
                    y: typeof args.y === 'number' ? args.y : 0,
                    scaleX: scale,
                    scaleY: scale,
                },
                colorGrade: createDefaultColorGrade(),
                chromaKey: createDefaultChromaKey(),
                mask: createDefaultMask(),
                speed: createDefaultSpeed(),
                audio: createDefaultAudioState(),
                keyframes: {},
                sticker: {
                    presetId: preset.presetId,
                    category: preset.category,
                    name: preset.name,
                    label: preset.label,
                    primaryColor: preset.primaryColor,
                    secondaryColor: preset.secondaryColor,
                    particleType: preset.particleType ?? null,
                    iconType: preset.iconType,
                    lottieJson: preset.lottieJson ?? null,
                    lottieDurationSec: preset.lottieDurationSec,
                    animationIn: (args.animationIn as StickerState['animationIn']) ?? 'pop',
                    animationOut: (args.animationOut as StickerState['animationOut']) ?? 'fade',
                    animationLoop: (args.animationLoop as StickerState['animationLoop']) ?? 'none',
                },
                effects: [],
                aiMattingEnabled: false,
                autoReframeEnabled: false,
            };
            this.commitProject(project.id, `MCP Add Sticker: ${preset.name}`, project, client);
            return { ok: true, clipId };
        }
        if (name === 'tcapcut_update_clip') {
            const project = this.requireProject(args.projectId);
            const clip = project.clips[String(args.clipId ?? '')];
            if (!clip)
                throw new Error(`Clip "${args.clipId}" not found. Inspect clips via tcapcut_get_project_summary.`);
            if (typeof args.startSec === 'number')
                clip.timelineStartUs = Math.max(0, Math.round(args.startSec * US_PER_SEC));
            if (typeof args.durationSec === 'number')
                clip.durationUs = Math.max(100_000, Math.round(args.durationSec * US_PER_SEC));
            if (typeof args.disabled === 'boolean')
                clip.disabled = args.disabled;
            if (args.transform && typeof args.transform === 'object')
                Object.assign(clip.transform, args.transform);
            if (args.colorGrade && typeof args.colorGrade === 'object')
                Object.assign(clip.colorGrade, args.colorGrade);
            if (args.mask && typeof args.mask === 'object')
                Object.assign(clip.mask, args.mask);
            if (args.chromaKey && typeof args.chromaKey === 'object')
                Object.assign(clip.chromaKey, args.chromaKey);
            if (args.speed && typeof args.speed === 'object')
                Object.assign(clip.speed, args.speed);
            if (args.audio && typeof args.audio === 'object')
                Object.assign(clip.audio, args.audio);
            if (args.animation && typeof args.animation === 'object')
                clip.animation = { ...(clip.animation ?? {}), ...args.animation };
            if (args.text && typeof args.text === 'object' && clip.text)
                Object.assign(clip.text, args.text);
            if (args.sticker && typeof args.sticker === 'object' && clip.sticker)
                Object.assign(clip.sticker, args.sticker);
            this.commitProject(project.id, `MCP Update Clip: ${clip.name}`, project, client);
            return { ok: true, clipId: clip.id, name: clip.name };
        }
        if (name === 'tcapcut_split_clip') {
            const project = this.requireProject(args.projectId);
            const clip = project.clips[String(args.clipId ?? '')];
            if (!clip)
                throw new Error(`Clip "${args.clipId}" not found.`);
            const splitUs = Math.round(Number(args.splitSec) * US_PER_SEC);
            if (splitUs <= clip.timelineStartUs + 80_000 || splitUs >= clip.timelineStartUs + clip.durationUs - 80_000) {
                throw new Error(`splitSec (${args.splitSec}s) must lie strictly inside clip bounds [${(clip.timelineStartUs / US_PER_SEC).toFixed(2)}s, ${((clip.timelineStartUs + clip.durationUs) / US_PER_SEC).toFixed(2)}s].`);
            }
            const leftDur = splitUs - clip.timelineStartUs;
            const rightDur = clip.durationUs - leftDur;
            const rightId = `${clip.id}_r_${Date.now().toString(36).slice(-4)}`;
            const rightClip = {
                ...JSON.parse(JSON.stringify(clip)),
                id: rightId,
                timelineStartUs: splitUs,
                durationUs: rightDur,
                sourceStartUs: clip.sourceStartUs + leftDur,
                sourceDurationUs: rightDur,
                transitionIn: null,
            };
            clip.durationUs = leftDur;
            clip.sourceDurationUs = leftDur;
            project.clips[rightId] = rightClip;
            this.commitProject(project.id, `MCP Split Clip: ${clip.name}`, project, client);
            return { ok: true, leftClipId: clip.id, rightClipId: rightId, splitSec: args.splitSec };
        }
        if (name === 'tcapcut_delete_clip') {
            const project = this.requireProject(args.projectId);
            const clipId = String(args.clipId ?? '');
            const clip = project.clips[clipId];
            if (!clip)
                throw new Error(`Clip "${clipId}" not found.`);
            delete project.clips[clipId];
            if (args.ripple) {
                for (const other of Object.values(project.clips)) {
                    if (other.trackId === clip.trackId && other.timelineStartUs > clip.timelineStartUs) {
                        other.timelineStartUs = Math.max(0, other.timelineStartUs - clip.durationUs);
                    }
                }
            }
            this.commitProject(project.id, `MCP Delete Clip: ${clip.name}`, project, client);
            return { ok: true, deletedClipId: clipId, ripple: Boolean(args.ripple) };
        }
        if (name === 'tcapcut_add_effect') {
            const project = this.requireProject(args.projectId);
            const shaderId = String(args.shaderId ?? '');
            const preset = VFX_BY_ID[shaderId] ?? BODY_EFFECTS_CATALOG.find((b) => b.id === shaderId);
            const fxName = preset?.name ?? shaderId;
            const fxInst: ShaderEffectInstance = {
                id: `fx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                name: fxName,
                shaderId,
                intensity: typeof args.intensity === 'number' ? args.intensity : 0.72,
                speed: typeof args.speed === 'number' ? args.speed : 1.0,
                scale: typeof args.scale === 'number' ? args.scale : 1.0,
                enabled: true,
                scope: (args.scope as ShaderEffectInstance['scope']) ?? 'all',
            };
            if (args.clipId) {
                const clip = project.clips[String(args.clipId)];
                if (!clip)
                    throw new Error(`Clip "${args.clipId}" not found.`);
                clip.effects.push(fxInst);
                this.commitProject(project.id, `MCP Add FX ${fxName}`, project, client);
                return { ok: true, clipId: clip.id, effectId: fxInst.id };
            }
            const effectTrack = project.tracks.find((t) => t.type === 'effect') ?? project.tracks[0];
            const startUs = Math.round(Number(args.startSec ?? 0) * US_PER_SEC);
            const durUs = Math.round(Number(args.durationSec ?? 3) * US_PER_SEC);
            const clipId = `fxclip_${Date.now()}`;
            project.clips[clipId] = {
                id: clipId,
                trackId: effectTrack.id,
                assetId: null,
                kind: 'effect',
                name: `FX: ${fxName}`,
                timelineStartUs: startUs,
                durationUs: durUs,
                sourceStartUs: 0,
                sourceDurationUs: durUs,
                locked: false,
                disabled: false,
                transform: createDefaultTransform(),
                colorGrade: createDefaultColorGrade(),
                chromaKey: createDefaultChromaKey(),
                mask: createDefaultMask(),
                speed: createDefaultSpeed(),
                audio: createDefaultAudioState(),
                keyframes: {},
                effects: [fxInst],
                aiMattingEnabled: false,
                autoReframeEnabled: false,
            };
            this.commitProject(project.id, `MCP Add Effect Track: ${fxName}`, project, client);
            return { ok: true, clipId, effectId: fxInst.id };
        }
        if (name === 'tcapcut_apply_lut') {
            const project = this.requireProject(args.projectId);
            const lutId = String(args.lutId ?? '');
            const lut = LUT_BY_ID[lutId];
            if (!lut)
                throw new Error(`Unknown lutId "${lutId}". Search via tcapcut_search_presets(catalog="luts").`);
            const intensity = typeof args.intensity === 'number' ? args.intensity : 0.85;
            const targets = args.clipId
                ? [project.clips[String(args.clipId)]].filter((c) => Boolean(c))
                : Object.values(project.clips).filter((c) => c.kind === 'video' || c.kind === 'image');
            if (targets.length === 0)
                throw new Error('No visual clips found to apply LUT.');
            for (const c of targets) {
                c.colorGrade.lutId = lut.id;
                c.colorGrade.lutName = lut.title;
                c.colorGrade.lutIntensity = intensity;
            }
            this.commitProject(project.id, `MCP Apply LUT: ${lut.title}`, project, client);
            return { ok: true, lutId: lut.id, appliedCount: targets.length };
        }
        if (name === 'tcapcut_add_transition') {
            const project = this.requireProject(args.projectId);
            const clip = project.clips[String(args.clipId ?? '')];
            if (!clip)
                throw new Error(`Clip "${args.clipId}" not found.`);
            const trans = TRANSITION_BY_ID[String(args.transitionId ?? '')];
            if (!trans)
                throw new Error(`Unknown transitionId "${args.transitionId}". Search via tcapcut_search_presets(catalog="transitions").`);
            clip.transitionIn = {
                id: `tr_${Date.now()}`,
                name: trans.name,
                type: trans.id,
                durationUs: typeof args.durationSec === 'number' ? Math.round(args.durationSec * US_PER_SEC) : trans.defaultDurationUs,
            };
            this.commitProject(project.id, `MCP Transition: ${trans.name}`, project, client);
            return { ok: true, clipId: clip.id, transition: clip.transitionIn };
        }
        if (name === 'tcapcut_add_keyframe') {
            const project = this.requireProject(args.projectId);
            const clip = project.clips[String(args.clipId ?? '')];
            if (!clip)
                throw new Error(`Clip "${args.clipId}" not found.`);
            const prop = String(args.property) as AnimatableProperty;
            const timeUs = Math.max(0, Math.round(Number(args.localTimeSec) * US_PER_SEC));
            const val = Number(args.value);
            const easing: [number, number, number, number] = Array.isArray(args.easing) && args.easing.length === 4
                ? [Number(args.easing[0]), Number(args.easing[1]), Number(args.easing[2]), Number(args.easing[3])]
                : [0.42, 0, 0.58, 1];
            const list = [...(clip.keyframes[prop] ?? [])].filter((k) => Math.abs(k.timeUs - timeUs) > 15_000);
            const kfId = `kf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
            list.push({ id: kfId, timeUs, value: val, easing });
            list.sort((a, b) => a.timeUs - b.timeUs);
            clip.keyframes[prop] = list;
            this.commitProject(project.id, `MCP Keyframe ${prop}`, project, client);
            return { ok: true, clipId: clip.id, property: prop, keyframeCount: list.length };
        }
        if (name === 'tcapcut_add_marker') {
            const project = this.requireProject(args.projectId);
            const marker: TimelineMarker = {
                id: `mk_${Date.now()}`,
                timeUs: Math.max(0, Math.round(Number(args.timeSec ?? 0) * US_PER_SEC)),
                label: String(args.label || 'Marker'),
                color: String(args.color || '#22d3ee'),
                kind: (args.kind as TimelineMarker['kind']) || 'user',
            };
            project.markers.push(marker);
            this.commitProject(project.id, `MCP Marker: ${marker.label}`, project, client);
            return { ok: true, marker };
        }
        if (name === 'tcapcut_apply_template') {
            const project = this.requireProject(args.projectId);
            const tpl = TEMPLATE_BY_ID[String(args.templateId ?? '')];
            if (!tpl)
                throw new Error(`Unknown templateId "${args.templateId}". Search via tcapcut_search_presets(catalog="templates").`);
            let visualAssets: MediaAsset[] = [];
            if (Array.isArray(args.slotAssetIds) && args.slotAssetIds.length > 0) {
                visualAssets = args.slotAssetIds
                    .map((aid) => project.assets[String(aid)])
                    .filter((a): a is MediaAsset => Boolean(a));
            }
            else {
                visualAssets = Object.values(project.assets).filter((a) => a.kind === 'video' || a.kind === 'image');
            }
            if (visualAssets.length === 0) {
                // Auto-load offline aesthetic demo scenes so AI agents can preview any template immediately!
                for (const scene of DEMO_SCENES_CATALOG.slice(0, Math.max(3, tpl.slots.length))) {
                    const demoPath = path.join(this.opts.presetsAssetsDir, 'demo', scene.filename);
                    if (fs.existsSync(demoPath)) {
                        visualAssets.push(await this.registerMediaFile(demoPath, `demo_${scene.id}`, scene.name));
                    }
                }
            }
            let musicAsset: MediaAsset | null = null;
            const musPreset = AUDIO_BY_ID[tpl.musicId];
            if (musPreset) {
                const musPath = path.join(this.opts.presetsAssetsDir, 'audio', musPreset.filename);
                if (fs.existsSync(musPath)) {
                    musicAsset = await this.registerMediaFile(musPath, `aud_${musPreset.id}`, musPreset.name);
                    musicAsset.beatsUs = musPreset.beatsUs;
                }
            }
            const sfxAssetsById: Record<string, MediaAsset> = {};
            for (const ev of tpl.sfxEvents ?? []) {
                const sp = AUDIO_BY_ID[ev.sfxId];
                if (sp && !sfxAssetsById[ev.sfxId]) {
                    const sfxPath = path.join(this.opts.presetsAssetsDir, 'audio', sp.filename);
                    if (fs.existsSync(sfxPath)) {
                        sfxAssetsById[ev.sfxId] = await this.registerMediaFile(sfxPath, `sfx_${sp.id}`, sp.name);
                    }
                }
            }
            const slotAssets = tpl.slots.map((_, i) => (visualAssets.length > 0 ? visualAssets[i % visualAssets.length] : null));
            const textOverrides: Record<number, string> = {};
            if (args.textOverrides && typeof args.textOverrides === 'object') {
                for (const [k, v] of Object.entries(args.textOverrides as Record<string, unknown>)) {
                    textOverrides[Number(k)] = String(v);
                }
            }
            const next = applyVideoTemplateToProject(project, tpl, slotAssets, musicAsset, { textOverrides, sfxAssetsById });
            const saved = this.commitProject(project.id, `MCP Apply Template: ${tpl.name}`, next, client);
            return { ok: true, projectId: saved.id, templateName: tpl.name, clipCount: Object.keys(saved.clips).length };
        }
        if (name === 'tcapcut_insert_sub_template') {
            const project = this.requireProject(args.projectId);
            const subId = String(args.subTemplateId ?? '');
            const block = SUB_TEMPLATES_CATALOG.find((s) => s.id === subId);
            if (!block)
                throw new Error(`Unknown subTemplateId "${subId}". Search via tcapcut_search_presets(catalog="sub_templates").`);
            let sfxAsset = null;
            if (block.sfxId && AUDIO_BY_ID[block.sfxId]) {
                const sp = AUDIO_BY_ID[block.sfxId];
                const sfxPath = path.join(this.opts.presetsAssetsDir, 'audio', sp.filename);
                if (fs.existsSync(sfxPath)) {
                    sfxAsset = await this.registerMediaFile(sfxPath, `sfx_${sp.id}`, sp.name);
                }
            }
            const { project: next, insertedClipIds } = insertSubTemplateAtPlayhead(project, subId, Math.round(Number(args.atSec ?? 0) * US_PER_SEC), {
                sfxAsset,
                titleOverride: args.titleOverride ? String(args.titleOverride) : undefined,
                subtitleOverride: args.subtitleOverride ? String(args.subtitleOverride) : undefined,
            });
            this.commitProject(project.id, `MCP Insert Block: ${block.name}`, next, client);
            return { ok: true, insertedClipIds, blockName: block.name };
        }
        if (name === 'tcapcut_auto_beat_montage') {
            const project = this.requireProject(args.projectId);
            const style = (args.style as AutoMontageStyle) || 'velocity';
            let assets: MediaAsset[] = [];
            if (Array.isArray(args.assetIds) && args.assetIds.length > 0) {
                assets = args.assetIds.map((id) => project.assets[String(id)]).filter((a): a is MediaAsset => Boolean(a));
            }
            else {
                assets = Object.values(project.assets).filter((a) => a.kind === 'video' || a.kind === 'image');
            }
            if (assets.length === 0) {
                for (const scene of DEMO_SCENES_CATALOG) {
                    const demoPath = path.join(this.opts.presetsAssetsDir, 'demo', scene.filename);
                    if (fs.existsSync(demoPath)) {
                        assets.push(await this.registerMediaFile(demoPath, `demo_${scene.id}`, scene.name));
                    }
                }
            }
            let musicAsset: MediaAsset | null = null;
            const musId = args.musicPresetId ? String(args.musicPresetId) : style === 'velocity' ? 'mus_vina_bounce134' : style === 'cinematic' ? 'mus_cine_orchestra' : 'mus_vlog_morning';
            const musPreset = AUDIO_BY_ID[musId];
            if (musPreset) {
                const musPath = path.join(this.opts.presetsAssetsDir, 'audio', musPreset.filename);
                if (fs.existsSync(musPath)) {
                    musicAsset = await this.registerMediaFile(musPath, `aud_${musPreset.id}`, musPreset.name);
                    musicAsset.beatsUs = musPreset.beatsUs;
                }
            }
            const next = buildAutoBeatMontageProject(project, {
                assets,
                musicAsset,
                style,
                aspectRatio: args.aspectRatio as Exclude<AspectRatioPreset, 'custom'> | undefined,
                beatsPerCut: typeof args.beatsPerCut === 'number' ? args.beatsPerCut : undefined,
                titleText: args.titleText ? String(args.titleText) : undefined,
            });
            const saved = this.commitProject(project.id, `MCP Auto-Beat Montage (${style})`, next, client);
            return { ok: true, projectId: saved.id, style, clipCount: Object.keys(saved.clips).length };
        }
        if (name === 'tcapcut_analyze_media_ai') {
            const project = this.requireProject(args.projectId);
            const asset = project.assets[String(args.assetId ?? '')];
            if (!asset)
                throw new Error(`Asset "${args.assetId}" not found in project.`);
            const task = String(args.task);
            const caps = getAiCapabilities(this.opts.projectRoot, this.modelsDir);
            if (task === 'silence')
                return { silences: await detectSilence(asset.sourcePath) };
            if (task === 'scenes')
                return { scenesUs: await detectScenes(asset.sourcePath) };
            if (task === 'beats')
                return { beatsUs: await detectBeats(asset.sourcePath, this.tempDir) };
            if (task === 'transcribe') {
                const res = await transcribeMedia(asset, this.tempDir, this.modelsDir, String(args.language || 'vi'), caps.visionBinaryPath);
                asset.transcript = res.segments;
                this.commitProject(project.id, 'MCP AI Transcribe', project, client);
                return res;
            }
            if (task === 'highlights')
                return { highlights: await detectViralHighlights(asset, this.tempDir) };
            if (task === 'remove-fillers') {
                const segs = asset.transcript ?? (await transcribeMedia(asset, this.tempDir, this.modelsDir, String(args.language || 'vi'), caps.visionBinaryPath)).segments;
                return { fillers: findFillerWordSpans(segs) };
            }
            if (task === 'matting') {
                if (!caps.visionBinaryPath)
                    throw new Error('Apple Vision helper binary not found.');
                const maskPath = await runAppleVisionMatting(asset, this.cacheDir, caps.visionBinaryPath);
                asset.mattingMaskPath = maskPath;
                this.commitProject(project.id, 'MCP AI Matting', project, client);
                return { ok: true, mattingMaskPath: maskPath };
            }
            if (task === 'face-track') {
                if (!caps.visionBinaryPath)
                    throw new Error('Apple Vision helper binary not found.');
                return { track: await runAppleVisionFaceTrack(asset, this.cacheDir, caps.visionBinaryPath) };
            }
            if (task === 'stabilize') {
                const out = await stabilizeVideoFfmpeg(asset, this.cacheDir);
                asset.stabilizedPath = out;
                this.commitProject(project.id, 'MCP Stabilize Video', project, client);
                return { ok: true, stabilizedPath: out };
            }
            if (task === 'upscale') {
                const out = await upscaleVideoFfmpeg(asset, this.cacheDir);
                asset.upscaledPath = out;
                this.commitProject(project.id, 'MCP Upscale Video', project, client);
                return { ok: true, upscaledPath: out };
            }
            if (task === 'stem-separate') {
                return await separateAudioStems(asset, this.cacheDir);
            }
            throw new Error(`Unsupported AI task "${task}".`);
        }
        if (name === 'tcapcut_generate_tts_voiceover') {
            const project = this.requireProject(args.projectId);
            const text = String(args.text ?? '').trim();
            if (!text)
                throw new Error('Missing voiceover text.');
            const lang = (args.language === 'en' ? 'en' : 'vi');
            const tts = await generateLocalTtsVoiceover(text, lang, this.mediaDir);
            const asset = await this.registerMediaFile(tts.audioPath, 'tts', `TTS: ${text.slice(0, 22)}`);
            project.assets[asset.id] = asset;
            const audioTrack = project.tracks.find((t) => t.type === 'audio') ?? project.tracks[project.tracks.length - 1];
            const startUs = Math.round(Number(args.startSec ?? 0) * US_PER_SEC);
            const clipId = `tts_${Date.now()}`;
            project.clips[clipId] = {
                id: clipId,
                trackId: audioTrack.id,
                assetId: asset.id,
                kind: 'audio',
                name: asset.name,
                timelineStartUs: startUs,
                durationUs: asset.durationUs,
                sourceStartUs: 0,
                sourceDurationUs: asset.durationUs,
                locked: false,
                disabled: false,
                transform: createDefaultTransform(),
                colorGrade: createDefaultColorGrade(),
                chromaKey: createDefaultChromaKey(),
                mask: createDefaultMask(),
                speed: createDefaultSpeed(),
                audio: createDefaultAudioState(),
                keyframes: {},
                effects: [],
                aiMattingEnabled: false,
                autoReframeEnabled: false,
            };
            if (args.addCaption !== false) {
                const textTrack = project.tracks.find((t) => t.type === 'text') ?? project.tracks[0];
                const capId = `tts_cap_${Date.now()}`;
                const style = createDefaultTextStyle(text);
                style.karaokeEnabled = true;
                style.words = tts.segment.words.map((w) => ({
                    text: w.text,
                    startUs: startUs + w.startUs,
                    endUs: startUs + w.endUs,
                }));
                project.clips[capId] = {
                    id: capId,
                    trackId: textTrack.id,
                    assetId: null,
                    kind: 'text',
                    name: text.slice(0, 24),
                    timelineStartUs: startUs,
                    durationUs: asset.durationUs,
                    sourceStartUs: 0,
                    sourceDurationUs: asset.durationUs,
                    locked: false,
                    disabled: false,
                    transform: { ...createDefaultTransform(), y: 0.34 },
                    colorGrade: createDefaultColorGrade(),
                    chromaKey: createDefaultChromaKey(),
                    mask: createDefaultMask(),
                    speed: createDefaultSpeed(),
                    audio: createDefaultAudioState(),
                    keyframes: {},
                    text: style,
                    effects: [],
                    aiMattingEnabled: false,
                    autoReframeEnabled: false,
                };
            }
            this.commitProject(project.id, 'MCP TTS Voiceover', project, client);
            return { ok: true, clipId, assetId: asset.id, durationSec: asset.durationUs / US_PER_SEC };
        }
        if (name === 'tcapcut_chatcut_execute') {
            const project = this.requireProject(args.projectId);
            const caps = getAiCapabilities(this.opts.projectRoot, this.modelsDir);
            const llmConfig = (args.llmConfig as ChatCutLlmConfig | undefined) ?? null;
            const plan = await buildChatCutPlan(project, String(args.prompt ?? ''), this.tempDir, this.modelsDir, {
                selectedClipId: args.selectedClipId ? String(args.selectedClipId) : null,
                visionBinPath: caps.visionBinaryPath,
                llmConfig,
            });
            if (args.dryRun)
                return { plan };
            const next = applyChatCutPlan(project, plan);
            const saved = this.commitProject(project.id, `MCP ChatCut: ${String(args.prompt ?? '').slice(0, 32)}`, next, client);
            return { ok: true, plan, clipCount: Object.keys(saved.clips).length };
        }
        if (name === 'tcapcut_export_timeline') {
            const project = this.requireProject(args.projectId);
            const format = String(args.format ?? 'mp4-hardware');
            if (format === 'capcut-draft')
                return exportToCapCutDraft(project);
            if (format === 'fcpxml')
                return { fcpxml: exportToFCPXML(project) };
            if (format === 'otio')
                return JSON.parse(exportToOTIO(project));
            if (format === 'subtitle-srt')
                return { srt: exportSubtitlesToSRT(Object.values(project.clips)) };
            const ext = format === 'gif' ? 'gif' :
                format === 'webp' ? 'webp' :
                    format === 'cover-frame' ? 'png' :
                        format === 'audio-only' ? 'm4a' : 'mp4';
            const outPath = (typeof args.outputPath === 'string' && args.outputPath.trim()) ||
                path.join(this.exportsDir, `${project.id}_mcp_${Date.now()}.${ext}`);
            if (format === 'gif' || format === 'webp') {
                return exportAnimatedGifOrWebp(project, {
                    format,
                    outputPath: outPath,
                    width: typeof args.width === 'number' ? args.width : 480,
                    fps: typeof args.fps === 'number' ? args.fps : 15,
                    lutsDir: this.lutsDir,
                    presetsAssetsDir: this.opts.presetsAssetsDir,
                    modelsDir: this.modelsDir,
                }, this.tempDir, this.opts.db);
            }
            if (format === 'cover-frame') {
                const tUs = Math.round(Number(args.coverTimeSec ?? 0.5) * US_PER_SEC);
                return exportCoverFrame(project, tUs, outPath, this.tempDir);
            }
            return exportProject(project, {
                mode: format === 'mp4-lossless' ? 'lossless-hybrid' : format === 'audio-only' ? 'audio-only' : 'hardware',
                outputPath: outPath,
                width: typeof args.width === 'number' ? args.width : undefined,
                height: typeof args.height === 'number' ? args.height : undefined,
                fps: typeof args.fps === 'number' ? args.fps : undefined,
                lutsDir: this.lutsDir,
                presetsAssetsDir: this.opts.presetsAssetsDir,
                modelsDir: this.modelsDir,
            }, this.tempDir, this.opts.db);
        }
        if (name === 'tcapcut_undo') {
            const project = this.requireProject(args.projectId);
            const res = this.opts.db.undo(project.id);
            this.opts.onProjectMutated?.(project.id, res.project, `MCP Undo (${res.undoneLabel ?? 'none'})`, client);
            return { ok: true, undoneLabel: res.undoneLabel };
        }
        if (name === 'tcapcut_redo') {
            const project = this.requireProject(args.projectId);
            const res = this.opts.db.redo(project.id);
            this.opts.onProjectMutated?.(project.id, res.project, `MCP Redo (${res.redoneLabel ?? 'none'})`, client);
            return { ok: true, redoneLabel: res.redoneLabel };
        }
        if (name === 'tcapcut_quick_create_video') {
            const tplId = String(args.templateId ?? '');
            const tpl = TEMPLATE_BY_ID[tplId];
            if (!tpl) {
                throw new Error(`Unknown templateId "${tplId}". Call tcapcut_search_presets(catalog="templates") to list all ${VIDEO_TEMPLATES_CATALOG.length} templates.`);
            }
            const pid = typeof args.projectId === 'string' && args.projectId.trim()
                ? args.projectId.trim()
                : `proj_qc_${Date.now()}`;
            let base = this.opts.db.getProject(pid);
            if (!base) {
                base = this.opts.db.createProject(pid, typeof args.projectName === 'string' && args.projectName.trim() ? args.projectName.trim() : tpl.name);
            }
            const slotAssets: MediaAsset[] = [];
            const mediaPaths = Array.isArray(args.mediaPaths) ? args.mediaPaths.map((x) => String(x)).filter(Boolean) : [];
            for (let i = 0; i < mediaPaths.length; i++) {
                if (fs.existsSync(mediaPaths[i])) {
                    const asset = await this.registerMediaFile(mediaPaths[i], `qc_${i}`);
                    slotAssets.push(asset);
                }
            }
            if (slotAssets.length === 0) {
                // Auto-load offline aesthetic demo scenes so it ALWAYS produces a playable multi-track edit
                for (const demo of DEMO_SCENES_CATALOG) {
                    const fp = path.join(this.opts.presetsAssetsDir, 'demo', demo.filename);
                    if (fs.existsSync(fp)) {
                        const stat = fs.statSync(fp);
                        const asset: MediaAsset = {
                            id: `demo_qc_${demo.id}`,
                            name: demo.name,
                            kind: 'video',
                            sourcePath: fp,
                            durationUs: Math.round(demo.durationSec * US_PER_SEC),
                            width: demo.width,
                            height: demo.height,
                            fps: 30,
                            hasAudio: false,
                            fileSizeBytes: stat.size,
                            createdAt: Date.now(),
                            proxyStatus: 'ready',
                        };
                        this.opts.onAssetRegistered?.(asset);
                        slotAssets.push(asset);
                    }
                }
            }
            let musicAsset: MediaAsset | null = null;
            const musPreset = AUDIO_BY_ID[tpl.musicId];
            if (musPreset) {
                const mp = path.join(this.opts.presetsAssetsDir, 'audio', musPreset.filename);
                if (fs.existsSync(mp)) {
                    const stat = fs.statSync(mp);
                    musicAsset = {
                        id: `mus_${musPreset.id}`,
                        name: musPreset.name,
                        kind: 'audio',
                        sourcePath: mp,
                        durationUs: Math.round(musPreset.durationSec * US_PER_SEC),
                        width: 0,
                        height: 0,
                        fps: 30,
                        hasAudio: true,
                        fileSizeBytes: stat.size,
                        createdAt: Date.now(),
                        proxyStatus: 'ready',
                        beatsUs: musPreset.beatsUs,
                    };
                    this.opts.onAssetRegistered?.(musicAsset);
                }
            }
            const textOverrides: Record<number, string> = {};
            if (Array.isArray(args.textOverrides)) {
                args.textOverrides.forEach((t, idx) => {
                    if (typeof t === 'string' && t.trim()) textOverrides[idx] = t.trim();
                });
            }
            let next = applyVideoTemplateToProject(base, tpl, slotAssets, musicAsset, { textOverrides });
            if (typeof args.projectName === 'string' && args.projectName.trim()) {
                next.name = args.projectName.trim();
            }
            if (typeof args.brandKitId === 'string' && args.brandKitId.trim()) {
                const kit = this.opts.db.getBrandKit(args.brandKitId.trim());
                if (kit) next = applyBrandKitToProject(next, kit).project;
            }
            const saved = this.commitProject(base.id, `MCP Quick Create: ${tpl.name}`, next, client);
            return {
                ok: true,
                projectId: saved.id,
                templateId: tpl.id,
                name: saved.name,
                clipCount: Object.keys(saved.clips).length,
                aspectRatio: saved.settings.aspectRatio,
            };
        }
        if (name === 'tcapcut_script_to_video') {
            const scriptText = String(args.scriptText ?? '').trim();
            if (!scriptText) throw new Error('scriptText is required.');
            const pid = typeof args.projectId === 'string' && args.projectId.trim()
                ? args.projectId.trim()
                : `proj_s2v_${Date.now()}`;
            let existing = this.opts.db.getProject(pid);
            if (!existing) {
                existing = this.opts.db.createProject(pid, typeof args.projectName === 'string' && args.projectName.trim() ? args.projectName.trim() : 'AI Script Video');
            }
            const brandKit = typeof args.brandKitId === 'string' && args.brandKitId.trim()
                ? this.opts.db.getBrandKit(args.brandKitId.trim())
                : null;
            const built = await buildScriptToVideoProject({
                projectId: existing.id,
                projectName: typeof args.projectName === 'string' ? args.projectName : existing.name,
                scriptText,
                aspectRatio: (args.aspectRatio as Exclude<AspectRatioPreset, 'custom'>) ?? '9:16',
                language: args.language === 'en' ? 'en' : 'vi',
                voiceName: typeof args.voiceName === 'string' ? args.voiceName : undefined,
                generateVoiceover: Boolean(args.generateVoiceover),
                lutId: args.lutId === null ? null : typeof args.lutId === 'string' ? args.lutId : undefined,
                musicId: args.musicId === null ? null : typeof args.musicId === 'string' ? args.musicId : undefined,
                brandKit,
                presetsAssetsDir: this.opts.presetsAssetsDir,
                mediaDir: this.mediaDir,
                onAssetRegistered: this.opts.onAssetRegistered,
            });
            const saved = this.commitProject(existing.id, `MCP Script-to-Video (${built.scenes.length} scenes)`, built.project, client);
            return {
                ok: true,
                projectId: saved.id,
                sceneCount: built.scenes.length,
                voiceoverCount: built.voiceoverCount,
                usedFallbackStock: built.usedFallbackStock,
                clipCount: Object.keys(saved.clips).length,
            };
        }
        if (name === 'tcapcut_audit_timeline') {
            const project = this.requireProject(args.projectId);
            const report = auditTimelineRetention(project);
            if (args.autoFix && report.recommendedPlan.ops.length > 0) {
                const fixed = applyChatCutPlan(project, report.recommendedPlan);
                const saved = this.commitProject(project.id, `MCP Retention Auto-Fix (${report.score}→)`, fixed, client);
                const afterReport = auditTimelineRetention(saved);
                return {
                    ok: true,
                    autoFixed: true,
                    scoreBefore: report.score,
                    scoreAfter: afterReport.score,
                    gradeAfter: afterReport.grade,
                    appliedOps: report.recommendedPlan.ops.length,
                    report: afterReport,
                };
            }
            return { ok: true, autoFixed: false, report };
        }
        if (name === 'tcapcut_manage_brand_kit') {
            const action = String(args.action ?? 'list');
            if (action === 'list') {
                return { brandKits: this.opts.db.listBrandKits() };
            }
            if (action === 'save') {
                const id = (typeof args.brandKitId === 'string' && args.brandKitId.trim()) || `bk_${Date.now()}`;
                const existing = this.opts.db.getBrandKit(id);
                const rec = this.opts.db.saveBrandKit({
                    id,
                    name: String(args.name ?? existing?.name ?? 'Custom Brand Kit'),
                    handleText: args.handleText !== undefined ? String(args.handleText) : existing?.handleText ?? '',
                    primaryColor: String(args.primaryColor ?? existing?.primaryColor ?? '#FFFFFF'),
                    secondaryColor: String(args.secondaryColor ?? existing?.secondaryColor ?? '#0F172A'),
                    accentColor: String(args.accentColor ?? existing?.accentColor ?? '#0A84FF'),
                    fontFamily: String(args.fontFamily ?? existing?.fontFamily ?? 'Inter, -apple-system, BlinkMacSystemFont, sans-serif'),
                    captionPreset: (args.captionPreset as TextStyleState['captionPreset' extends keyof TextStyleState ? never : 'karaokePreset']) ?? existing?.captionPreset ?? 'liquid-glass',
                    defaultLutId: args.defaultLutId !== undefined ? (args.defaultLutId === null ? null : String(args.defaultLutId)) : existing?.defaultLutId ?? null,
                    createdAt: existing?.createdAt ?? Date.now(),
                    updatedAt: Date.now(),
                });
                return { ok: true, brandKit: rec };
            }
            if (action === 'delete') {
                const id = String(args.brandKitId ?? '');
                if (!id) throw new Error('brandKitId is required for delete.');
                return { ok: true, deleted: this.opts.db.deleteBrandKit(id) };
            }
            if (action === 'apply') {
                const project = this.requireProject(args.projectId);
                const id = String(args.brandKitId ?? DEFAULT_BRAND_KITS[0].id);
                const kit = this.opts.db.getBrandKit(id);
                if (!kit) throw new Error(`Brand Kit not found: ${id}`);
                const applied = applyBrandKitToProject(project, kit);
                const saved = this.commitProject(project.id, `MCP Brand Kit: ${kit.name}`, applied.project, client);
                return { ok: true, projectId: saved.id, brandKitId: kit.id, updatedClips: applied.updatedClips, watermarkClipId: applied.watermarkClipId };
            }
            throw new Error(`Unsupported brand kit action: ${action}`);
        }
        if (name === 'tcapcut_replace_clip_media') {
            const project = this.requireProject(args.projectId);
            const clipId = String(args.clipId ?? '');
            const filePath = typeof args.filePath === 'string' ? args.filePath.trim() : '';
            const assetIdArg = typeof args.assetId === 'string' ? args.assetId.trim() : '';
            const next = JSON.parse(JSON.stringify(project)) as Project;
            const clip = next.clips[clipId];
            if (!clip) throw new Error(`Clip not found: ${clipId}`);
            let asset: MediaAsset | null = assetIdArg ? (next.assets[assetIdArg] ?? this.opts.db.findAssetById(assetIdArg) ?? null) : null;
            if (!asset) {
                if (!filePath || !fs.existsSync(filePath)) throw new Error(`Replacement file not found: ${filePath || '(empty)'}`);
                asset = await this.registerMediaFile(filePath, 'swap');
            }
            next.assets[asset.id] = asset;
            clip.assetId = asset.id;
            clip.kind = asset.kind === 'image' ? 'image' : asset.kind === 'audio' ? 'audio' : 'video';
            const slipUs = Math.max(0, Math.round(Number(args.sourceStartSec ?? 0) * US_PER_SEC));
            clip.sourceStartUs = asset.kind === 'image' ? 0 : Math.min(slipUs, Math.max(0, asset.durationUs - clip.durationUs));
            clip.sourceDurationUs = asset.kind === 'image' ? clip.durationUs : Math.min(clip.durationUs, Math.max(100_000, asset.durationUs - clip.sourceStartUs));
            const saved = this.commitProject(project.id, `MCP Swap Media: ${clip.name}`, next, client);
            return { ok: true, clipId, newAssetId: asset.id, assetName: asset.name, clipCount: Object.keys(saved.clips).length };
        }
        if (name === 'tcapcut_batch_edit_texts') {
            const project = this.requireProject(args.projectId);
            const edits = Array.isArray(args.edits) ? (args.edits as Array<Record<string, unknown>>) : [];
            const next = JSON.parse(JSON.stringify(project)) as Project;
            let updated = 0;
            for (const ed of edits) {
                const c = next.clips[String(ed.clipId ?? '')];
                if (!c || c.kind !== 'text' || !c.text) continue;
                if (typeof ed.text === 'string') {
                    c.text.text = ed.text;
                    c.name = ed.text.slice(0, 28) || c.name;
                    if (c.text.karaokeEnabled || (Array.isArray(c.text.words) && c.text.words.length > 0)) {
                        const rawWords = ed.text.trim().split(/\s+/).filter(Boolean);
                        const stepUs = Math.floor(c.durationUs / Math.max(1, rawWords.length));
                        c.text.words = rawWords.map((w: string, wi: number) => ({
                            text: w,
                            startUs: c.timelineStartUs + wi * stepUs,
                            endUs: c.timelineStartUs + Math.min(c.durationUs, (wi + 1) * stepUs),
                        }));
                    }
                }
                if (typeof ed.subtitleText === 'string') c.text.subtitleText = ed.subtitleText;
                if (typeof ed.color === 'string') c.text.color = ed.color;
                if (typeof ed.fontSize === 'number') c.text.fontSize = ed.fontSize;
                updated++;
            }
            const saved = this.commitProject(project.id, `MCP Batch Text Edit (${updated})`, next, client);
            return { ok: true, updated, projectId: saved.id };
        }
        if (name === 'tcapcut_ripple_delete_range') {
            const project = this.requireProject(args.projectId);
            const startUs = Math.max(0, Math.round(Number(args.startSec ?? 0) * US_PER_SEC));
            const endUs = Math.max(startUs, Math.round(Number(args.endSec ?? 0) * US_PER_SEC));
            const spanUs = endUs - startUs;
            if (spanUs < 50_000) throw new Error('Ripple delete range must be at least 0.05s.');
            const next = JSON.parse(JSON.stringify(project)) as Project;
            const targetTrackId =
                (typeof args.trackId === 'string' && args.trackId.trim()) ||
                next.tracks.find((t) => t.isMain)?.id ||
                next.tracks[0]?.id;
            let modified = 0;
            const shiftWords = (clip: Clip, deltaUs: number): void => {
                if (clip.text?.words && Array.isArray(clip.text.words)) {
                    clip.text.words = clip.text.words.map((w) => ({
                        ...w,
                        startUs: Math.max(0, w.startUs + deltaUs),
                        endUs: Math.max(50_000, w.endUs + deltaUs),
                    }));
                }
            };
            for (const c of Object.values(next.clips)) {
                if (c.trackId !== targetTrackId || c.locked) continue;
                const cStart = c.timelineStartUs;
                const cEnd = cStart + c.durationUs;
                const rate = c.speed?.mode === 'uniform' ? Math.max(0.1, c.speed.rate || 1) : 1;
                if (cEnd <= startUs) continue;
                if (cStart >= endUs) {
                    const nextStart = Math.max(0, cStart - spanUs);
                    shiftWords(c, nextStart - cStart);
                    c.timelineStartUs = nextStart;
                    modified++;
                } else if (cStart >= startUs && cEnd <= endUs) {
                    delete next.clips[c.id];
                    modified++;
                } else if (cStart < startUs && cEnd > endUs) {
                    const leftDur = startUs - cStart;
                    const rightDur = cEnd - endUs;
                    if (rightDur >= 50_000) {
                        const rightClip = {
                            ...JSON.parse(JSON.stringify(c)),
                            id: `${c.id}_rip_${Math.random().toString(36).slice(2, 6)}`,
                            timelineStartUs: startUs,
                            durationUs: rightDur,
                            sourceStartUs: c.sourceStartUs + Math.round((endUs - cStart) * rate),
                            sourceDurationUs: Math.max(50_000, Math.round(rightDur * rate)),
                        };
                        next.clips[rightClip.id] = rightClip;
                    }
                    if (leftDur < 50_000) {
                        delete next.clips[c.id];
                    } else {
                        c.durationUs = leftDur;
                        c.sourceDurationUs = Math.max(50_000, Math.round(leftDur * rate));
                    }
                    modified++;
                } else if (cStart < startUs && cEnd > startUs) {
                    const leftDur = startUs - cStart;
                    if (leftDur < 50_000) {
                        delete next.clips[c.id];
                    } else {
                        c.durationUs = leftDur;
                        c.sourceDurationUs = Math.max(50_000, Math.round(leftDur * rate));
                    }
                    modified++;
                } else if (cStart < endUs && cEnd > endUs) {
                    const trimmed = endUs - cStart;
                    const remDur = c.durationUs - trimmed;
                    if (remDur < 50_000) {
                        delete next.clips[c.id];
                    } else {
                        shiftWords(c, startUs - cStart);
                        c.timelineStartUs = startUs;
                        c.sourceStartUs += Math.round(trimmed * rate);
                        c.durationUs = remDur;
                        c.sourceDurationUs = Math.max(50_000, Math.round(remDur * rate));
                    }
                    modified++;
                }
            }
            const saved = this.commitProject(project.id, `MCP Ripple Delete ${(startUs / US_PER_SEC).toFixed(1)}s-${(endUs / US_PER_SEC).toFixed(1)}s`, next, client);
            return { ok: true, removedSec: Number((spanUs / US_PER_SEC).toFixed(2)), modifiedClips: modified, clipCount: Object.keys(saved.clips).length };
        }
        if (name === 'tcapcut_export_subtitles') {
            const project = this.requireProject(args.projectId);
            const fmt = args.format === 'vtt' ? 'vtt' : args.format === 'ass' ? 'ass' : 'srt';
            const content = fmt === 'vtt'
                ? exportSubtitlesToVTT(Object.values(project.clips))
                : fmt === 'ass'
                    ? exportSubtitlesToASS(Object.values(project.clips), project.settings.width, project.settings.height)
                    : exportSubtitlesToSRT(Object.values(project.clips));
            let savedPath = null;
            if (typeof args.outputPath === 'string' && args.outputPath.trim()) {
                fs.mkdirSync(path.dirname(args.outputPath.trim()), { recursive: true });
                fs.writeFileSync(args.outputPath.trim(), content, 'utf8');
                savedPath = args.outputPath.trim();
            }
            return { ok: true, format: fmt, savedPath, content };
        }
        if (name === 'tcapcut_sync_capcut_vault') {
            const mode = args.mode === 'import_url' ? 'import_url' : 'scan_local';
            if (mode === 'import_url') {
                const url = String(args.templateUrl ?? '').trim();
                if (!url) throw new Error('templateUrl is required when mode="import_url"');
                const imported = await importCapCutTemplateFromUrl(url);
                return { ok: true, mode, ...imported };
            }
            const res = scanAndSyncLocalCapCutVault({
                dataDir: this.opts.dataDir,
                customDir: typeof args.customDir === 'string' && args.customDir.trim() ? args.customDir.trim() : undefined,
            });
            return { ok: true, mode, ...res };
        }
        throw new Error(`Unknown MCP tool "${name}". Call tools/list to see all ${MCP_TOOLS_V2.length} available tools.`);
    }
}

