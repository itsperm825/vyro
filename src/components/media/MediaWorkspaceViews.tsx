import {
  FolderOpen,
  FolderPlus,
  Palette,
  Plus,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { fetchSpaceEntries, revealProjectLocation } from "../../lib/tauri";
import { useEditorStore } from "../../store/useEditorStore";
import type { SpaceEntry } from "../../types/editor";

export function BrandAssetsView() {
  const brandAssets = useEditorStore((s) => s.assetRegistry.brandAssets);
  const addBrandAsset = useEditorStore((s) => s.addBrandAsset);
  const removeBrandAsset = useEditorStore((s) => s.removeBrandAsset);
  const [kind, setKind] = useState<"color" | "logo" | "font" | "media">("color");
  const [name, setName] = useState("");
  const [value, setValue] = useState("#0ea5e9");

  return (
    <div className="flex-1 overflow-y-auto p-2.5 space-y-3 text-[11px]">
      <div className="p-2.5 rounded bg-[#0c0f14] border border-zinc-800 space-y-2">
        <div className="font-semibold text-zinc-200 flex items-center gap-1.5">
          <Palette className="w-3.5 h-3.5 text-sky-400" />
          Add Local Brand Asset
        </div>
        <div className="grid grid-cols-3 gap-1">
          <select
            value={kind}
            onChange={(e) => {
              const k = e.target.value as "color" | "logo" | "font" | "media";
              setKind(k);
              setValue(k === "color" ? "#0ea5e9" : "");
            }}
            className="bg-[#090c10] border border-zinc-800 rounded px-1.5 py-1 text-zinc-200 outline-none"
          >
            <option value="color">Color</option>
            <option value="logo">Logo</option>
            <option value="font">Font</option>
            <option value="media">Media</option>
          </select>
          <input
            type="text"
            placeholder="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="col-span-2 bg-[#090c10] border border-zinc-800 rounded px-1.5 py-1 text-zinc-200 outline-none"
          />
        </div>
        <div className="flex gap-1">
          <input
            type={kind === "color" ? "color" : "text"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={
              kind === "color" ? "#0ea5e9" : "Local file path (D:\\...)"
            }
            className={
              kind === "color"
                ? "w-10 h-7 bg-[#090c10] border border-zinc-800 rounded cursor-pointer"
                : "flex-1 bg-[#090c10] border border-zinc-800 rounded px-1.5 py-1 text-zinc-200 outline-none"
            }
          />
          {kind === "color" && (
            <input
              type="text"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="flex-1 bg-[#090c10] border border-zinc-800 rounded px-1.5 py-1 font-mono text-zinc-200 outline-none"
            />
          )}
          <button
            type="button"
            onClick={() => {
              if (!name.trim() || !value.trim()) return;
              addBrandAsset({ kind, name: name.trim(), value: value.trim() });
              setName("");
            }}
            className="px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-500/40 text-sky-200 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {brandAssets.length === 0 ? (
        <div className="py-6 text-center text-zinc-500 border border-dashed border-zinc-800 rounded">
          No local brand assets saved yet.
        </div>
      ) : (
        <div className="space-y-1.5">
          {brandAssets.map((b) => (
            <div
              key={b.id}
              className="p-2 rounded bg-[#0c0f14] border border-zinc-800 flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                {b.kind === "color" ? (
                  <span
                    className="w-5 h-5 rounded border border-zinc-700 shrink-0"
                    style={{ backgroundColor: b.value }}
                  />
                ) : (
                  <span className="px-1 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-[9px] font-mono uppercase text-zinc-300 shrink-0">
                    {b.kind}
                  </span>
                )}
                <div className="min-w-0">
                  <div className="text-zinc-200 font-medium truncate">
                    {b.name}
                  </div>
                  <div className="text-[10px] font-mono text-zinc-500 truncate">
                    {b.value}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => removeBrandAsset(b.id)}
                className="p-1 rounded text-zinc-500 hover:text-red-300 cursor-pointer"
                aria-label={`Remove ${b.name}`}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function SpacesView({
  spaceKind,
}: {
  spaceKind: "projects" | "exports" | "collections" | "shared" | "backups";
}) {
  const collections = useEditorStore((s) => s.assetRegistry.collections);
  const createAssetCollection = useEditorStore((s) => s.createAssetCollection);
  const [entries, setEntries] = useState<SpaceEntry[]>([]);
  const [newCol, setNewCol] = useState("");

  useEffect(() => {
    if (spaceKind === "collections") return;
    let active = true;
    void fetchSpaceEntries(spaceKind).then((res) => {
      if (active) setEntries(res);
    });
    return () => {
      active = false;
    };
  }, [spaceKind]);

  if (spaceKind === "collections") {
    return (
      <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5 text-[11px]">
        <div className="flex gap-1">
          <input
            type="text"
            value={newCol}
            onChange={(e) => setNewCol(e.target.value)}
            placeholder="New collection name..."
            className="flex-1 bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1 text-zinc-200 outline-none"
          />
          <button
            type="button"
            onClick={() => {
              if (!newCol.trim()) return;
              createAssetCollection(newCol);
              setNewCol("");
            }}
            className="px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-500/40 text-sky-200 cursor-pointer"
          >
            Add
          </button>
        </div>
        {collections.length === 0 ? (
          <div className="py-6 text-center text-zinc-500 border border-dashed border-zinc-800 rounded">
            No local collections yet.
          </div>
        ) : (
          collections.map((c) => (
            <div
              key={c.id}
              className="p-2 rounded bg-[#0c0f14] border border-zinc-800 flex items-center justify-between"
            >
              <span className="text-zinc-200 font-medium">{c.name}</span>
              <span className="text-[10px] font-mono text-zinc-500">
                {c.assetIds.length} items
              </span>
            </div>
          ))
        )}
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-2.5 space-y-2 text-[11px]">
      <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
        Local Space: {spaceKind}
      </div>
      {entries.length === 0 ? (
        <div className="py-6 text-center text-zinc-500 border border-dashed border-zinc-800 rounded">
          No local files found in this space yet.
        </div>
      ) : (
        entries.map((entry) => (
          <div
            key={entry.filePath}
            className="p-2 rounded bg-[#0c0f14] border border-zinc-800 flex items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <div className="text-zinc-200 truncate" title={entry.name}>
                {entry.name}
              </div>
              <div className="text-[10px] font-mono text-zinc-500">
                {(entry.sizeBytes / 1024).toFixed(1)} KB
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                void revealProjectLocation(entry.filePath).catch(() => {})
              }
              title="Open file location"
              className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
            </button>
          </div>
        ))
      )}
    </div>
  );
}

export function StockVideoView({ category }: { category: string }) {
  const mediaAssets = useEditorStore((s) => s.mediaAssets);
  const assetMeta = useEditorStore((s) => s.assetRegistry.assetMeta);
  const importViaDialog = useEditorStore((s) => s.importViaDialog);
  const placeAssetOnTimeline = useEditorStore((s) => s.placeAssetOnTimeline);

  const items = mediaAssets.filter((a) => {
    if (a.mediaType !== "video") return false;
    const meta = assetMeta[a.id];
    if (meta?.libraryKind !== "stock_video") return false;
    return category === "All" || meta?.category === category;
  });

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="px-3 py-2 border-b border-zinc-800/70 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-zinc-200 truncate">
          Stock Video: {category}
        </span>
        <button
          type="button"
          onClick={() => void importViaDialog()}
          className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-500/40 text-[10px] font-medium text-sky-200 cursor-pointer"
        >
          <Plus className="w-3 h-3" /> Import
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-3 space-y-2 text-[11px]">
        {items.length === 0 ? (
          <div className="py-10 px-4 text-center space-y-2 border border-dashed border-zinc-800 rounded-lg bg-[#0d1015]">
            <div className="text-zinc-300 font-medium">
              No local stock videos in "{category}"
            </div>
            <p className="text-[11px] text-zinc-500 leading-relaxed max-w-[260px] mx-auto">
              Import properly licensed local footage and assign its category,
              source, and license metadata. Proprietary assets are not bundled.
            </p>
            <button
              type="button"
              onClick={() => void importViaDialog()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" /> Import Local Video
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
            {items.map((a) => (
              <div
                key={a.id}
                className="p-2 rounded bg-[#0c0f14] border border-zinc-800 hover:border-zinc-700 flex items-center justify-between gap-2"
              >
                <span className="text-zinc-200 truncate">{a.fileName}</span>
                <button
                  type="button"
                  onClick={() => placeAssetOnTimeline(a.id)}
                  className="p-1 rounded bg-sky-500/20 text-sky-300 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
