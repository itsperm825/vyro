import {
  AlertTriangle,
  Eye,
  EyeOff,
  Lock,
  Music2,
  SlidersHorizontal,
  Unlock,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useState } from "react";
import { getPreviewBufferDimensions } from "../../lib/playbackEngine";
import { formatDurationShort, formatTimecode } from "../../lib/timebase";
import { isClipEffectivelyLocked } from "../../lib/timelineEngine";
import { useEditorStore } from "../../store/useEditorStore";
import type {
  AspectRatio,
  EditingProfile,
  FpsTimebase,
} from "../../types/editor";

type NoClipTab = "project" | "details";
type VideoSubTab = "basic" | "remove_bg" | "mask" | "retouch";

function DisabledTabButton({ label, reason }: { label: string; reason: string }) {
  return (
    <button
      type="button"
      disabled
      title={reason}
      className="flex-1 min-w-0 px-1 text-[10px] font-medium border-b-2 border-transparent text-zinc-600 cursor-not-allowed truncate"
    >
      {label}
    </button>
  );
}

export function InspectorPanel() {
  const inspectorTab = useEditorStore((s) => s.inspectorTab);
  const setInspectorTab = useEditorStore((s) => s.setInspectorTab);
  const mediaAssets = useEditorStore((s) => s.mediaAssets);
  const selectedMediaId = useEditorStore((s) => s.selectedMediaId);
  const clips = useEditorStore((s) => s.clips);
  const selectedClipIds = useEditorStore((s) => s.selectedClipIds);
  const tracks = useEditorStore((s) => s.tracks);

  const projectName = useEditorStore((s) => s.projectName);
  const currentProjectPath = useEditorStore((s) => s.currentProjectPath);
  const setProjectName = useEditorStore((s) => s.setProjectName);
  const aspectRatio = useEditorStore((s) => s.aspectRatio);
  const setAspectRatio = useEditorStore((s) => s.setAspectRatio);
  const fps = useEditorStore((s) => s.fps);
  const setFps = useEditorStore((s) => s.setFps);
  const editingProfile = useEditorStore((s) => s.editingProfile);
  const setEditingProfile = useEditorStore((s) => s.setEditingProfile);
  const lowMemoryMode = useEditorStore((s) => s.lowMemoryMode);
  const setLowMemoryMode = useEditorStore((s) => s.setLowMemoryMode);
  const inspectorPanelWidth = useEditorStore((s) => s.inspectorPanelWidth);
  const setActiveModal = useEditorStore((s) => s.setActiveModal);

  const toggleLockSelectedClips = useEditorStore((s) => s.toggleLockSelectedClips);
  const toggleEnableSelectedClips = useEditorStore(
    (s) => s.toggleEnableSelectedClips
  );
  const toggleMuteSelectedClips = useEditorStore((s) => s.toggleMuteSelectedClips);
  const setSelectedClipsVolume = useEditorStore((s) => s.setSelectedClipsVolume);
  const detachAudioFromSelectedClip = useEditorStore(
    (s) => s.detachAudioFromSelectedClip
  );

  const [videoSubTab, setVideoSubTab] = useState<VideoSubTab>("basic");
  const [modifyingSettings, setModifyingSettings] = useState(false);

  const selectedClip =
    selectedClipIds.length > 0
      ? clips.find((c) => c.id === selectedClipIds[0]) ?? null
      : null;
  const selectedMedia =
    mediaAssets.find(
      (a) => a.id === (selectedClip?.assetId ?? selectedMediaId)
    ) ?? null;
  const selectedClipTrack = selectedClip
    ? tracks.find((t) => t.id === selectedClip.trackId) ?? null
    : null;
  const selectedClipLocked = selectedClip
    ? isClipEffectivelyLocked(selectedClip, tracks)
    : false;
  const clipHasAudio = Boolean(
    selectedClip &&
      (selectedClip.mediaType === "audio" ||
        (selectedClip.mediaType === "video" && selectedMedia?.hasAudio))
  );
  const clipVolumePct = Math.round((selectedClip?.volume ?? 1) * 100);
  const fullResDims = getPreviewBufferDimensions(
    aspectRatio,
    editingProfile,
    "full"
  );

  // Reset subtab & settings editor cleanly when selection changes
  useEffect(() => {
    setVideoSubTab("basic");
    if (selectedClip) {
      setModifyingSettings(false);
    }
  }, [selectedClip?.id, selectedClip?.mediaType]);

  // No-clip state has strictly two primary tabs: Project | Details
  const noClipTab: NoClipTab =
    inspectorTab === "details" ? "details" : "project";

  const renderMediaPropertiesBlock = () => {
    if (!selectedMedia) return null;
    return (
      <div className="p-2.5 rounded bg-[#0c0f13] border border-zinc-800 space-y-1.5 text-[11px] font-mono">
        <div className="text-[10px] font-sans uppercase tracking-wider text-zinc-400 font-semibold">
          Media Properties
        </div>
        <div className="text-zinc-100 font-sans font-medium break-all">
          {selectedMedia.fileName}
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-zinc-500">Type</span>
          <span className="text-zinc-200 uppercase">
            {selectedMedia.mediaType}
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-zinc-500">Source Duration</span>
          <span className="text-zinc-200">
            {formatDurationShort(selectedMedia.durationSeconds)}
          </span>
        </div>
        {selectedMedia.width && selectedMedia.height && (
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">Resolution</span>
            <span className="text-zinc-200">
              {selectedMedia.width} × {selectedMedia.height}
            </span>
          </div>
        )}
        {selectedMedia.fpsNum && selectedMedia.fpsDen && (
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">Frame Rate</span>
            <span className="text-zinc-200">
              {(selectedMedia.fpsNum / selectedMedia.fpsDen).toFixed(2)} fps
            </span>
          </div>
        )}
        {selectedMedia.videoCodec && (
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">Video Codec</span>
            <span className="text-sky-300">{selectedMedia.videoCodec}</span>
          </div>
        )}
        {selectedMedia.audioCodec && (
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">Audio Codec</span>
            <span className="text-emerald-300">
              {selectedMedia.audioCodec}
              {selectedMedia.sampleRate ? ` • ${selectedMedia.sampleRate} Hz` : ""}
            </span>
          </div>
        )}
      </div>
    );
  };

  const renderClipTimingCard = (label: string) => {
    if (!selectedClip) return null;
    return (
      <div className="p-2.5 rounded bg-[#0c0f13] border border-sky-800/60 space-y-1.5 text-[11px] font-mono">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[10px] font-sans uppercase tracking-wider text-sky-300 font-semibold">
            {label} Clip{" "}
            {selectedClipIds.length > 1 ? `(+${selectedClipIds.length - 1})` : ""}
          </div>
          {selectedClipLocked && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-950/70 border border-amber-700/60 font-sans text-[10px] text-amber-200">
              <Lock className="w-2.5 h-2.5" /> Locked
            </span>
          )}
        </div>
        <div className="flex justify-between">
          <span className="text-zinc-500">Track</span>
          <span className="text-zinc-200">
            {selectedClipTrack?.name ?? selectedClip.trackId}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-zinc-500">Start</span>
          <span className="text-zinc-200">
            {formatTimecode(selectedClip.startTicks, fps)}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-zinc-500">End</span>
          <span className="text-zinc-200">
            {formatTimecode(
              selectedClip.startTicks + selectedClip.durationTicks,
              fps
            )}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-zinc-500">Duration</span>
          <span className="text-sky-300">
            {formatTimecode(selectedClip.durationTicks, fps)}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-zinc-500">Source In</span>
          <span className="text-zinc-200">
            {formatTimecode(selectedClip.sourceInTicks, fps)}
          </span>
        </div>

        <div className="pt-2 border-t border-zinc-800/80 flex items-center gap-1.5 font-sans">
          <button
            type="button"
            onClick={toggleLockSelectedClips}
            className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded border text-[11px] cursor-pointer ${
              selectedClip.locked
                ? "bg-amber-950/60 border-amber-700/60 text-amber-200"
                : "bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-300"
            }`}
          >
            {selectedClip.locked ? (
              <Unlock className="w-3 h-3" />
            ) : (
              <Lock className="w-3 h-3" />
            )}
            {selectedClip.locked ? "Unlock" : "Lock"}
          </button>

          <button
            type="button"
            disabled={selectedClipLocked}
            onClick={toggleEnableSelectedClips}
            className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-300 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            {selectedClip.enabled === false ? (
              <Eye className="w-3 h-3" />
            ) : (
              <EyeOff className="w-3 h-3" />
            )}
            {selectedClip.enabled === false ? "Enable" : "Disable"}
          </button>
        </div>

        {selectedClip.isVfr && (
          <div className="pt-1 font-sans text-[10px] text-amber-300 flex items-start gap-1">
            <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
            <span>
              VFR source detected; timeline stays locked to {fps} FPS canonical
              ticks.
            </span>
          </div>
        )}
      </div>
    );
  };

  const renderAudioControlsCard = () => {
    if (!selectedClip || !clipHasAudio) return null;
    return (
      <div className="p-2.5 rounded bg-[#0c0f13] border border-zinc-800 space-y-2 text-[11px]">
        <div className="flex items-center justify-between">
          <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">
            Audio
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={selectedClipLocked}
              onClick={toggleMuteSelectedClips}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
                selectedClip.muted
                  ? "bg-red-950/60 border-red-800/60 text-red-200"
                  : "bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-300"
              }`}
            >
              {selectedClip.muted ? (
                <VolumeX className="w-3 h-3" />
              ) : (
                <Volume2 className="w-3 h-3" />
              )}
              {selectedClip.muted ? "Muted" : "Mute"}
            </button>
            {clipVolumePct !== 100 && (
              <button
                type="button"
                disabled={selectedClipLocked}
                onClick={() => setSelectedClipsVolume(1)}
                className="text-[10px] text-sky-400 hover:text-sky-300 disabled:opacity-40 cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex justify-between text-[11px]">
            <span className="text-zinc-400">Volume</span>
            <span className="font-mono text-zinc-200">{clipVolumePct}%</span>
          </div>
          <input
            type="range"
            aria-label="Clip Volume"
            min={0}
            max={100}
            step={1}
            disabled={selectedClipLocked}
            value={clipVolumePct}
            onChange={(e) =>
              setSelectedClipsVolume(Number(e.target.value) / 100)
            }
            className="w-full accent-sky-500 disabled:opacity-40 cursor-pointer"
          />
        </div>

        {selectedClip.mediaType === "video" && selectedClipIds.length === 1 && (
          <button
            type="button"
            disabled={selectedClipLocked}
            onClick={() => detachAudioFromSelectedClip()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-2 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <Music2 className="w-3 h-3 text-emerald-400" />
            Detach Audio to Track
          </button>
        )}
      </div>
    );
  };

  return (
    <aside
      style={{ width: `${inspectorPanelWidth}px` }}
      className="shrink-0 bg-[#12161c] border-l border-zinc-800/90 flex flex-col min-h-0"
    >
      {/* Mutually Exclusive Primary Tab Bar */}
      <div className="h-9 shrink-0 border-b border-zinc-800/80 flex">
        {!selectedClip ? (
          <>
            <button
              type="button"
              onClick={() => setInspectorTab("project")}
              className={`flex-1 text-[11px] font-medium border-b-2 transition-colors cursor-pointer ${
                noClipTab === "project"
                  ? "border-sky-400 text-zinc-100 bg-zinc-900/40"
                  : "border-transparent text-zinc-500 hover:text-zinc-300"
              }`}
            >
              Project
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab("details")}
              className={`flex-1 text-[11px] font-medium border-b-2 transition-colors cursor-pointer ${
                noClipTab === "details"
                  ? "border-sky-400 text-zinc-100 bg-zinc-900/40"
                  : "border-transparent text-zinc-500 hover:text-zinc-300"
              }`}
            >
              Details
            </button>
          </>
        ) : selectedClip.mediaType === "video" ? (
          <>
            <button
              type="button"
              onClick={() => setInspectorTab("media")}
              className="flex-1 min-w-0 px-1 text-[10px] font-medium border-b-2 border-sky-400 text-zinc-100 bg-zinc-900/40 cursor-pointer truncate"
            >
              Video
            </button>
            <DisabledTabButton label="Speed" reason="Speed engine scheduled for Phase 3" />
            <DisabledTabButton label="Animation" reason="Animation engine scheduled for Phase 3" />
            <DisabledTabButton label="Adjust" reason="Color adjustment engine scheduled for Phase 3" />
            <DisabledTabButton label="AI Stylize" reason="Local AI Stylize scheduled for AI milestone" />
          </>
        ) : selectedClip.mediaType === "audio" ? (
          <>
            <button
              type="button"
              onClick={() => setInspectorTab("media")}
              className="flex-1 min-w-0 px-1 text-[11px] font-medium border-b-2 border-sky-400 text-zinc-100 bg-zinc-900/40 cursor-pointer truncate"
            >
              Audio
            </button>
            <DisabledTabButton label="Speed" reason="Audio speed & pitch engine scheduled for Phase 3" />
            <DisabledTabButton label="Voice Effects" reason="Voice effects scheduled for Phase 3" />
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setInspectorTab("media")}
              className="flex-1 min-w-0 px-1 text-[11px] font-medium border-b-2 border-sky-400 text-zinc-100 bg-zinc-900/40 cursor-pointer truncate"
            >
              Image
            </button>
            <DisabledTabButton label="Animation" reason="Animation engine scheduled for Phase 3" />
            <DisabledTabButton label="Adjust" reason="Color adjustment engine scheduled for Phase 3" />
          </>
        )}
      </div>

      {/* Video Subtabs (State 2 only) */}
      {selectedClip?.mediaType === "video" && (
        <div className="h-8 shrink-0 px-2 border-b border-zinc-800/70 bg-[#0e1116] flex items-center gap-1">
          <button
            type="button"
            onClick={() => setVideoSubTab("basic")}
            className={`flex-1 py-1 rounded text-[10px] font-medium cursor-pointer ${
              videoSubTab === "basic"
                ? "bg-zinc-800 text-zinc-100"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            Basic
          </button>
          {(
            [
              ["Remove BG", "Background removal scheduled for AI milestone"],
              ["Mask", "Video Mask engine scheduled for Phase 3"],
              ["Retouch", "Face Retouch scheduled for AI milestone"],
            ] as const
          ).map(([lbl, tip]) => (
            <button
              key={lbl}
              type="button"
              disabled
              title={tip}
              className="flex-1 py-1 rounded text-[10px] text-zinc-600 cursor-not-allowed truncate"
            >
              {lbl}
            </button>
          ))}
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
        {!selectedClip && noClipTab === "project" && (
          <div className="space-y-3 text-[11px]">
            <div className="p-2.5 rounded bg-[#0c0f13] border border-zinc-800 space-y-1.5">
              <div className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">
                Project Overview
              </div>
              <div className="text-zinc-100 font-medium truncate">
                {projectName}
              </div>
              <div className="font-mono text-[10px] text-zinc-500">
                {fullResDims.width} × {fullResDims.height} • {aspectRatio} •{" "}
                {fps} fps
              </div>
            </div>

            <div className="p-2.5 rounded bg-[#0c0f13] border border-zinc-800 space-y-1.5">
              <div className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">
                Project-Wide Tools
              </div>
              <p className="text-[10px] text-zinc-500 leading-relaxed">
                Global Auto Color, Color Consistency, Loudness Normalization,
                Voice Enhancement, and Smart Suggestions will be enabled once
                their processing engines are ready (Phase 3+).
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setInspectorTab("details");
                  setModifyingSettings(true);
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 px-3 py-1.5 text-[11px] text-zinc-200 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
                Modify Project Settings
              </button>
              <button
                type="button"
                onClick={() => setActiveModal("diagnostics")}
                className="w-full rounded bg-zinc-900/70 hover:bg-zinc-800 border border-zinc-800/80 px-3 py-1.5 text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                Open Hardware Diagnostics
              </button>
            </div>
          </div>
        )}

        {!selectedClip && noClipTab === "details" && (
          <div className="space-y-3 text-[11px]">
            <div className="p-2.5 rounded bg-[#0c0f13] border border-zinc-800 space-y-2">
              <div className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">
                Project Details
              </div>
              <div className="space-y-1.5 font-mono">
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500 font-sans">Project Name</span>
                  <span className="text-zinc-200 truncate text-right">
                    {projectName}
                  </span>
                </div>
                <div className="space-y-0.5">
                  <div className="text-zinc-500 font-sans">File Location</div>
                  <div className="text-[10px] text-zinc-300 break-all">
                    {currentProjectPath || "Unsaved (Local Memory)"}
                  </div>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500 font-sans">Aspect Ratio</span>
                  <span className="text-zinc-200">{aspectRatio}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500 font-sans">Resolution</span>
                  <span className="text-zinc-200">
                    {fullResDims.width} × {fullResDims.height}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500 font-sans">Frame Rate</span>
                  <span className="text-sky-300">{fps} fps</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500 font-sans">Color Space</span>
                  <span className="text-zinc-200">sRGB / Rec.709</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500 font-sans">Float Pipeline</span>
                  <span className="text-zinc-400">Off (8-bit Canvas)</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500 font-sans">Media Storage</span>
                  <span className="text-zinc-200">Reference Only</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500 font-sans">Layer Order</span>
                  <span className="text-zinc-200">Top Video First</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500 font-sans">Proxy Status</span>
                  <span className="text-zinc-400">Disabled (Phase 2)</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setModifyingSettings((v) => !v)}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 px-3 py-1.5 text-xs text-zinc-200 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
              {modifyingSettings ? "Done Modifying" : "Modify Project Settings"}
            </button>

            {modifyingSettings && (
              <div className="p-2.5 rounded bg-[#0c0f13] border border-sky-800/50 space-y-2.5">
                <div className="space-y-1">
                  <label className="block text-[10px] text-zinc-400">
                    Project Name
                  </label>
                  <input
                    type="text"
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    className="w-full bg-[#090c10] border border-zinc-800 focus:border-zinc-600 rounded px-2 py-1 text-xs text-zinc-200 outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="block text-[10px] text-zinc-400">
                      Aspect Ratio
                    </label>
                    <select
                      value={aspectRatio}
                      onChange={(e) =>
                        setAspectRatio(e.target.value as AspectRatio)
                      }
                      className="w-full bg-[#090c10] border border-zinc-800 rounded px-1.5 py-1 text-xs text-zinc-200 outline-none"
                    >
                      <option value="16:9">16:9</option>
                      <option value="9:16">9:16</option>
                      <option value="1:1">1:1</option>
                      <option value="4:5">4:5</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[10px] text-zinc-400">
                      Timebase
                    </label>
                    <select
                      value={fps}
                      onChange={(e) =>
                        setFps(Number(e.target.value) as FpsTimebase)
                      }
                      className="w-full bg-[#090c10] border border-zinc-800 rounded px-1.5 py-1 text-xs font-mono text-zinc-200 outline-none"
                    >
                      <option value={23.976}>23.976 fps</option>
                      <option value={24}>24 fps</option>
                      <option value={29.97}>29.97 fps</option>
                      <option value={30}>30 fps</option>
                      <option value={59.94}>59.94 fps</option>
                      <option value={60}>60 fps</option>
                    </select>
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="block text-[10px] text-zinc-400">
                    Editing Profile
                  </label>
                  <select
                    value={editingProfile}
                    onChange={(e) =>
                      setEditingProfile(e.target.value as EditingProfile)
                    }
                    className="w-full bg-[#090c10] border border-zinc-800 rounded px-1.5 py-1 text-xs text-zinc-200 outline-none"
                  >
                    <option value="performance">Performance (1080p)</option>
                    <option value="professional">Professional (4K Proxy)</option>
                    <option value="high_res">High Resolution (8K Proxy)</option>
                  </select>
                </div>
                <label className="flex items-center justify-between pt-1 cursor-pointer">
                  <span className="text-[11px] text-zinc-300">
                    Low Memory Mode
                  </span>
                  <input
                    type="checkbox"
                    checked={lowMemoryMode}
                    onChange={(e) => setLowMemoryMode(e.target.checked)}
                    className="accent-sky-500 w-3.5 h-3.5 cursor-pointer"
                  />
                </label>
              </div>
            )}
          </div>
        )}

        {selectedClip?.mediaType === "video" && (
          <>
            {renderClipTimingCard("Video")}
            {renderAudioControlsCard()}
            {renderMediaPropertiesBlock()}
          </>
        )}

        {selectedClip?.mediaType === "audio" && (
          <>
            {renderClipTimingCard("Audio")}
            {renderAudioControlsCard()}
            {renderMediaPropertiesBlock()}
          </>
        )}

        {selectedClip?.mediaType === "image" && (
          <>
            {renderClipTimingCard("Image")}
            {renderMediaPropertiesBlock()}
          </>
        )}
      </div>
    </aside>
  );
}
