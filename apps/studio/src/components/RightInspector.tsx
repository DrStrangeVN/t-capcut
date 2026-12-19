import React from 'react';
import { getScopeTracksAndClips } from '@t-capcut/schema';
import { useEditorStore } from '../store/useEditorStore';
import { INSPECTOR_TABS } from './inspector/InspectorShared';
import {
  CanvasBackgroundEmptyPanel,
  MultiFxStackCard,
  StickerInspectorCard,
  TextInspectorCard,
} from './inspector/TextStickerEffectPanels';
import { VideoTransformTab } from './inspector/VideoTransformTab';
import { ColorAdjustTab } from './inspector/ColorAdjustTab';
import { AnimationTab, SpeedTab, TrackingTab } from './inspector/SpeedAnimTrackTabs';
import { AudioDspTab } from './inspector/AudioDspTab';

interface RightInspectorProps {
  widthPx?: number;
}

export const RightInspector: React.FC<RightInspectorProps> = ({ widthPx = 348 }) => {
  const project = useEditorStore((s) => s.project);
  const nestedScopeId = useEditorStore((s) => s.nestedScopeId);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const inspectorTab = useEditorStore((s) => s.inspectorTab);
  const eyedropperActive = useEditorStore((s) => s.eyedropperActive);

  const setInspectorTab = useEditorStore((s) => s.setInspectorTab);
  const setEyedropperActive = useEditorStore((s) => s.setEyedropperActive);
  const previewSelectedClip = useEditorStore((s) => s.previewSelectedClip);
  const commitCurrentProject = useEditorStore((s) => s.commitCurrentProject);
  const updateSelectedClip = useEditorStore((s) => s.updateSelectedClip);
  const addKeyframeAtPlayhead = useEditorStore((s) => s.addKeyframeAtPlayhead);
  const applyClipColorAndFxToAll = useEditorStore((s) => s.applyClipColorAndFxToAll);
  const systemFonts = useEditorStore((s) => s.systemFonts);
  const setTextBehindSubject = useEditorStore((s) => s.setTextBehindSubject);
  const translateSelectedSubtitle = useEditorStore((s) => s.translateSelectedSubtitle);
  const autoColorMatchToPreviousClip = useEditorStore((s) => s.autoColorMatchToPreviousClip);
  const smartRemixSelectedMusic = useEditorStore((s) => s.smartRemixSelectedMusic);
  const runAiTask = useEditorStore((s) => s.runAiTask);
  const objectSegmentMode = useEditorStore((s) => s.objectSegmentMode);
  const setObjectSegmentMode = useEditorStore((s) => s.setObjectSegmentMode);
  const generateAiVoiceover = useEditorStore((s) => s.generateAiVoiceover);
  const playheadUs = useEditorStore((s) => s.playheadUs);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);
  const setCanvasBackground = useEditorStore((s) => s.setCanvasBackground);

  const scope = project ? getScopeTracksAndClips(project, nestedScopeId) : null;
  const clip = scope && selectedClipId ? scope.clips[selectedClipId] : null;

  return (
    <div className="nle-content-surface" style={{ width: widthPx, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden', flexShrink: 0 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 3, padding: 8, borderBottom: '1px solid var(--line)' }}>
        {INSPECTOR_TABS.map((t) => (
          <button
            key={t.id}
            className={`glass-btn ${inspectorTab === t.id ? 'glass-btn-active' : ''}`}
            style={{ padding: '5px 2px', fontSize: 9.5, flexDirection: 'column', gap: 2, minWidth: 0 }}
            onClick={() => setInspectorTab(t.id)}
          >
            {t.icon}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>{t.label}</span>
          </button>
        ))}
      </div>

      <div className="glass-scroll" style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {!clip ? (
          <CanvasBackgroundEmptyPanel project={project} setCanvasBackground={setCanvasBackground} />
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 230 }}>{clip.name}</span>
              <span className="mono" style={{ fontSize: 10, padding: '2px 7px', borderRadius: 6, background: 'var(--hover)' }}>
                {clip.kind.toUpperCase()}
              </span>
            </div>

            <TextInspectorCard
              clip={clip}
              previewSelectedClip={previewSelectedClip}
              commitCurrentProject={commitCurrentProject}
              updateSelectedClip={updateSelectedClip}
              systemFonts={systemFonts}
              setTextBehindSubject={setTextBehindSubject}
              translateSelectedSubtitle={translateSelectedSubtitle}
              generateAiVoiceover={generateAiVoiceover}
            />

            <StickerInspectorCard
              clip={clip}
              previewSelectedClip={previewSelectedClip}
              commitCurrentProject={commitCurrentProject}
              updateSelectedClip={updateSelectedClip}
            />

            <MultiFxStackCard
              clip={clip}
              previewSelectedClip={previewSelectedClip}
              commitCurrentProject={commitCurrentProject}
              updateSelectedClip={updateSelectedClip}
              applyClipColorAndFxToAll={applyClipColorAndFxToAll}
            />

            {inspectorTab === 'transform' && (
              <VideoTransformTab
                clip={clip}
                previewSelectedClip={previewSelectedClip}
                commitCurrentProject={commitCurrentProject}
                updateSelectedClip={updateSelectedClip}
                eyedropperActive={eyedropperActive}
                setEyedropperActive={setEyedropperActive}
                objectSegmentMode={objectSegmentMode}
                setObjectSegmentMode={setObjectSegmentMode}
                setStatusMessage={setStatusMessage}
                addKeyframeAtPlayhead={addKeyframeAtPlayhead}
                runAiTask={runAiTask}
              />
            )}

            {inspectorTab === 'color' && (
              <ColorAdjustTab
                clip={clip}
                previewSelectedClip={previewSelectedClip}
                commitCurrentProject={commitCurrentProject}
                updateSelectedClip={updateSelectedClip}
                applyClipColorAndFxToAll={applyClipColorAndFxToAll}
                autoColorMatchToPreviousClip={autoColorMatchToPreviousClip}
              />
            )}

            {inspectorTab === 'speed' && (
              <SpeedTab
                clip={clip}
                previewSelectedClip={previewSelectedClip}
                commitCurrentProject={commitCurrentProject}
                updateSelectedClip={updateSelectedClip}
              />
            )}

            {inspectorTab === 'animation' && (
              <AnimationTab
                clip={clip}
                previewSelectedClip={previewSelectedClip}
                commitCurrentProject={commitCurrentProject}
                updateSelectedClip={updateSelectedClip}
              />
            )}

            {inspectorTab === 'tracking' && (
              <TrackingTab
                clip={clip}
                updateSelectedClip={updateSelectedClip}
                playheadUs={playheadUs}
                runAiTask={runAiTask}
              />
            )}

            {inspectorTab === 'audio' && (
              <AudioDspTab
                clip={clip}
                previewSelectedClip={previewSelectedClip}
                commitCurrentProject={commitCurrentProject}
                updateSelectedClip={updateSelectedClip}
                smartRemixSelectedMusic={smartRemixSelectedMusic}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
};
