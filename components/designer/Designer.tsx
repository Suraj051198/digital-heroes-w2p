"use client";

import type Konva from "konva";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Group, Image as KImage, Layer, Rect, Stage, Text, Transformer } from "react-konva";
import { submitRevisionNow } from "@/app/dashboard/orders/[id]/actions";
import { attachArtwork, saveDesign } from "@/app/design/actions";
import { clampPosition, validatePrintArea } from "@/lib/design/constraints";
import {
  FONT_IDS,
  MM_TO_PT,
  type DesignDoc,
  type DesignElement,
  type FontId,
  type ImageElement,
  type TextElement,
} from "@/lib/design/schema";
import { fitText } from "@/lib/print/layout";
import { createClient } from "@/lib/supabase/client";
import { FONT_CSS, FONT_LABELS, loadDesignerFonts, measureTextPt } from "./fonts";

interface Props {
  designId: string;
  userId: string;
  initialDoc: DesignDoc;
  /** set when the customer is revising artwork after requesting proof changes */
  revision?: { orderId: string; orderNumber: string };
}

const PT_TO_MM = 1 / MM_TO_PT;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_ARTWORK_BYTES = 20 * 1024 * 1024;
const round2 = (n: number) => Math.round(n * 100) / 100;

export default function Designer({ designId, userId, initialDoc, revision }: Props) {
  const router = useRouter();
  const [doc, setDoc] = useState<DesignDoc>(initialDoc);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fontsReady, setFontsReady] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState("");
  const [saving, startSaving] = useTransition();
  const [uploading, setUploading] = useState(false);

  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const trRef = useRef<Konva.Transformer>(null);
  const [boxW, setBoxW] = useState(720);

  useEffect(() => {
    loadDesignerFonts().then(() => setFontsReady(true));
  }, []);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    setBoxW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // px per mm — keeps the whole product on screen
  const s = Math.max(0.5, Math.min((boxW - 8) / doc.widthMm, 620 / doc.heightMm));

  const selected = doc.elements.find((e) => e.id === selectedId) ?? null;

  const update = useCallback((id: string, patch: Partial<DesignElement>) => {
    setDoc((d) => ({ ...d, elements: d.elements.map((e) => (e.id === id ? ({ ...e, ...patch } as DesignElement) : e)) }));
    setDirty(true);
  }, []);

  const remove = useCallback((id: string) => {
    setDoc((d) => ({ ...d, elements: d.elements.filter((e) => e.id !== id) }));
    setSelectedId(null);
    setDirty(true);
  }, []);

  // attach the transformer to the selected node
  useEffect(() => {
    const tr = trRef.current;
    const stage = stageRef.current;
    if (!tr || !stage) return;
    const node = selectedId ? stage.findOne(`#${selectedId}`) : null;
    tr.nodes(node ? [node] : []);
    tr.getLayer()?.batchDraw();
  }, [selectedId, doc.elements.length, fontsReady]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if ((e.key === "Delete" || e.key === "Backspace") && selectedId) remove(selectedId);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId, remove]);

  // ---- adding things ------------------------------------------------------
  function addText() {
    const a = doc.printArea;
    const w = Math.min(60, a.w);
    const el: TextElement = {
      id: `t-${crypto.randomUUID().slice(0, 8)}`,
      type: "text",
      x: round2(a.x + (a.w - w) / 2),
      y: round2(a.y + (a.h - 10) / 2),
      w,
      h: Math.min(10, a.h),
      text: "Your text",
      font: "Inter-Bold",
      sizePt: 24,
      color: "#111111",
      align: "center",
      rotation: 0,
    };
    setDoc((d) => ({ ...d, elements: [...d.elements, el] }));
    setSelectedId(el.id);
    setDirty(true);
  }

  async function addImage(file: File) {
    setNotice("");
    if (!["image/png", "image/jpeg"].includes(file.type)) return setNotice("Use a PNG or JPG image.");
    if (file.size > MAX_UPLOAD_BYTES) return setNotice("Image is larger than 10 MB.");

    const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-60);
    const path = `${userId}/${crypto.randomUUID()}-${safe}`;
    const supabase = createClient();
    const { error } = await supabase.storage.from("uploads").upload(path, file, { contentType: file.type });
    if (error) return setNotice("Upload failed. Try again.");

    const dims = await new Promise<{ w: number; h: number }>((resolve) => {
      const img = new window.Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => resolve({ w: 1, h: 1 });
      img.src = URL.createObjectURL(file);
    });
    const a = doc.printArea;
    const ratio = dims.w / dims.h;
    let w = a.w / 2;
    let h = w / ratio;
    if (h > a.h / 2) {
      h = a.h / 2;
      w = h * ratio;
    }
    const el: ImageElement = {
      id: `i-${crypto.randomUUID().slice(0, 8)}`,
      type: "image",
      src: path,
      x: round2(a.x + (a.w - w) / 2),
      y: round2(a.y + (a.h - h) / 2),
      w: round2(w),
      h: round2(h),
      rotation: 0,
    };
    setDoc((d) => ({ ...d, elements: [...d.elements, el] }));
    setSelectedId(el.id);
    setDirty(true);
  }

  // ---- upload finished artwork instead of designing -----------------------
  async function uploadArtwork(file: File) {
    setNotice("");
    if (file.size > MAX_ARTWORK_BYTES) return setNotice("Files must be 20 MB or smaller.");
    if ((doc.elements.length > 0 || doc.artwork) && !window.confirm("Replace the current design with this file?")) return;
    setUploading(true);
    const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-60);
    const path = `${userId}/artwork/${crypto.randomUUID()}-${safe}`;
    const { error } = await createClient()
      .storage.from("uploads")
      .upload(path, file, { contentType: file.type || "application/octet-stream" });
    if (error) {
      setUploading(false);
      return setNotice("Upload failed. Try again.");
    }
    // the server checks the bytes, places the artwork and saves the design
    const res = await attachArtwork(designId, path, file.name);
    setUploading(false);
    if (!res.ok) return setNotice(res.error);
    setDoc(res.doc);
    setSelectedId(null);
    setDirty(false);
    setNotice(res.warning ?? "Artwork placed and saved ✓");
  }

  function removeArtwork() {
    setDoc((d) => ({ ...d, artwork: undefined }));
    setDirty(true);
  }

  function submitRevision() {
    if (!revision) return;
    setNotice("");
    startSaving(async () => {
      const saved = await saveDesign(designId, doc);
      if (!saved.ok) return setNotice(saved.error);
      setDirty(false);
      const res = await submitRevisionNow(revision.orderId);
      if (!res.ok) return setNotice(res.error);
      router.push(`/dashboard/orders/${revision.orderId}?msg=${encodeURIComponent(`Proof v${res.version} is ready for your approval.`)}`);
    });
  }

  // ---- save / continue ----------------------------------------------------
  function save(thenCheckout = false) {
    setNotice("");
    startSaving(async () => {
      const res = await saveDesign(designId, doc);
      if (!res.ok) return setNotice(res.error);
      setDirty(false);
      setNotice(thenCheckout ? "" : "Saved ✓");
      if (thenCheckout) router.push(`/design/${designId}/checkout`);
    });
  }

  const violations = useMemo(() => validatePrintArea(doc), [doc]);
  const { printArea: pa } = doc;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <div ref={wrapRef} className="min-w-0 overflow-hidden rounded-2xl border border-line bg-[#e9e7e1] p-2">
        {fontsReady && (
          <Stage
            ref={stageRef}
            width={doc.widthMm * s}
            height={doc.heightMm * s}
            style={{ margin: "0 auto", width: doc.widthMm * s }}
            onMouseDown={(e) => e.target === e.target.getStage() && setSelectedId(null)}
            onTouchStart={(e) => e.target === e.target.getStage() && setSelectedId(null)}
          >
            <Layer>
              <Rect
                width={doc.widthMm * s}
                height={doc.heightMm * s}
                fill={doc.background ?? "#ffffff"}
                shadowColor="#000"
                shadowBlur={12}
                shadowOpacity={0.15}
                onMouseDown={() => setSelectedId(null)}
              />
              {doc.artwork && (
                <Group listening={false}>
                  <Rect width={doc.widthMm * s} height={doc.heightMm * s} fill="#eceae4" />
                  <Text
                    width={doc.widthMm * s}
                    height={doc.heightMm * s}
                    align="center"
                    verticalAlign="middle"
                    padding={12}
                    text={`PDF artwork\n${doc.artwork.name}\n(placed edge to edge, see your proof)`}
                    fontFamily="Inter"
                    fontSize={Math.max(11, Math.min(18, (doc.widthMm * s) / 22))}
                    fill="#6b6b6b"
                  />
                </Group>
              )}
              {doc.elements.map((el) =>
                el.type === "text" ? (
                  <TextNode
                    key={el.id}
                    el={el}
                    s={s}
                    area={pa}
                    onSelect={() => setSelectedId(el.id)}
                    onChange={(p) => update(el.id, p)}
                    doc={doc}
                  />
                ) : (
                  <ImageNode
                    key={el.id}
                    el={el}
                    s={s}
                    area={pa}
                    onSelect={() => setSelectedId(el.id)}
                    onChange={(p) => update(el.id, p)}
                    doc={doc}
                  />
                ),
              )}
              {/* Print-area guide: never exported, content cannot leave it. */}
              <Rect
                x={pa.x * s}
                y={pa.y * s}
                width={pa.w * s}
                height={pa.h * s}
                stroke="#ff5a1f"
                strokeWidth={1}
                dash={[6, 4]}
                listening={false}
              />
              <Transformer
                ref={trRef}
                rotateEnabled
                rotationSnaps={[0, 90, 180, 270]}
                keepRatio={selected?.type === "image"}
                enabledAnchors={["top-left", "top-right", "bottom-left", "bottom-right", "middle-left", "middle-right"]}
                boundBoxFunc={(oldBox, newBox) => (newBox.width < 8 || newBox.height < 8 ? oldBox : newBox)}
              />
            </Layer>
          </Stage>
        )}
        <p className="mt-2 text-center text-xs text-steel">
          {doc.widthMm} × {doc.heightMm} mm · orange dashes = printable area · +{doc.bleedMm} mm bleed added on export
        </p>
      </div>

      <aside className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <button onClick={addText} className="rounded-full border border-line bg-white px-4 py-2 text-sm font-semibold hover:border-ink">
            + Text
          </button>
          <label className="cursor-pointer rounded-full border border-line bg-white px-4 py-2 text-sm font-semibold hover:border-ink">
            + Image
            <input
              type="file"
              accept="image/png,image/jpeg"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void addImage(f);
                e.target.value = "";
              }}
            />
          </label>
        </div>

        <div className="rounded-xl border border-line bg-white p-4">
          <p className="text-sm font-semibold">Have print-ready artwork?</p>
          <p className="mt-1 text-xs text-steel">PDF, AI (PDF compatible), SVG, PNG or JPG, up to 20 MB. Images are fitted inside the printable area.</p>
          <label
            className={`mt-3 inline-block cursor-pointer rounded-full border border-ink px-4 py-2 text-sm font-semibold ${uploading ? "pointer-events-none opacity-50" : ""}`}
          >
            {uploading ? "Checking file…" : "Upload finished file"}
            <input
              type="file"
              accept=".pdf,.ai,.svg,.png,.jpg,.jpeg,application/pdf,image/svg+xml,image/png,image/jpeg"
              className="sr-only"
              disabled={uploading}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void uploadArtwork(f);
                e.target.value = "";
              }}
            />
          </label>
          {doc.artwork && (
            <p className="mt-3 text-xs">
              Using <strong>{doc.artwork.name}</strong>.{" "}
              <button onClick={removeArtwork} className="font-semibold text-red-600 hover:underline">
                Remove
              </button>
            </p>
          )}
        </div>

        {selected ? (
          <Properties el={selected} onChange={(p) => update(selected.id, p)} onDelete={() => remove(selected.id)} />
        ) : (
          <p className="rounded-xl border border-dashed border-line p-4 text-sm text-steel">
            Click an element to edit it, or add text / an image. Drag, resize and rotate on the canvas. Nothing can leave the
            orange printable area.
          </p>
        )}

        {violations.length > 0 && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {violations[0].message}
          </p>
        )}
        {notice && <p className="text-sm text-steel">{notice}</p>}

        <div className="flex flex-col gap-2">
          <button
            onClick={() => save(false)}
            disabled={saving || !dirty}
            className="rounded-full border border-ink py-3 font-semibold disabled:opacity-40"
          >
            {saving ? "Saving…" : dirty ? "Save design" : "Saved"}
          </button>
          {revision ? (
            <button
              onClick={submitRevision}
              disabled={saving || violations.length > 0}
              className="rounded-full bg-accent py-3 font-semibold text-accent-ink disabled:opacity-50"
            >
              {saving ? "Creating proof…" : `Submit revised proof for ${revision.orderNumber} →`}
            </button>
          ) : (
            <button
              onClick={() => save(true)}
              disabled={saving || violations.length > 0}
              className="rounded-full bg-accent py-3 font-semibold text-accent-ink disabled:opacity-50"
            >
              Review &amp; checkout →
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------------ nodes */

interface NodeProps<T extends DesignElement> {
  el: T;
  s: number;
  area: DesignDoc["printArea"];
  doc: DesignDoc;
  onSelect: () => void;
  onChange: (patch: Partial<DesignElement>) => void;
}

/** Keep a drag/resize only if the result is fully inside the print area; otherwise snap back. */
function commitIfInside<T extends DesignElement>(
  doc: DesignDoc,
  el: T,
  patch: Partial<DesignElement>,
  node: Konva.Node,
  s: number,
  onChange: (p: Partial<DesignElement>) => void,
) {
  const next = { ...el, ...patch } as DesignElement;
  const ok = validatePrintArea({ ...doc, elements: [next] }).length === 0;
  if (ok) {
    onChange(patch);
  } else {
    node.setAttrs({ x: el.x * s, y: el.y * s, rotation: el.rotation, width: el.w * s, height: el.h * s });
  }
  node.scale({ x: 1, y: 1 });
  node.getLayer()?.batchDraw();
}

function readTransform(node: Konva.Node, el: DesignElement, s: number): Partial<DesignElement> {
  const w = round2((node.width() * node.scaleX()) / s);
  const h = round2((node.height() * node.scaleY()) / s);
  return { x: round2(node.x() / s), y: round2(node.y() / s), w, h, rotation: round2(node.rotation()) };
}

function TextNode({ el, s, area, doc, onSelect, onChange }: NodeProps<TextElement>) {
  const f = FONT_CSS[el.font];
  // Same fit rule as the print engine → what you see is what prints.
  let sizePt = el.sizePt;
  let trackingPt = 0;
  if (el.fit?.mode === "shrink") {
    const r = fitText({
      text: el.text || " ",
      measure: (t, sz) => measureTextPt(el.font, t, sz),
      boxWidthPt: el.w * MM_TO_PT,
      boxHeightPt: el.h * MM_TO_PT,
      minPt: el.fit.minPt,
      maxPt: el.fit.maxPt,
      minTrackingPt: el.fit.minTrackingPt,
    });
    sizePt = r.sizePt;
    trackingPt = r.trackingPt;
  }
  return (
    <Text
      id={el.id}
      x={el.x * s}
      y={el.y * s}
      width={el.w * s}
      height={el.h * s}
      rotation={el.rotation}
      text={el.text}
      fontFamily={f.family}
      fontStyle={f.weight}
      fontSize={sizePt * PT_TO_MM * s}
      letterSpacing={trackingPt * PT_TO_MM * s}
      fill={el.color}
      align={el.align}
      verticalAlign="middle"
      wrap="none"
      lineHeight={1}
      draggable
      onMouseDown={onSelect}
      onTouchStart={onSelect}
      dragBoundFunc={(pos) => {
        if (el.rotation % 360 !== 0) return pos;
        const c = clampPosition({ w: el.w, h: el.h }, { x: pos.x / s, y: pos.y / s }, area);
        return { x: c.x * s, y: c.y * s };
      }}
      onDragEnd={(e) =>
        commitIfInside(doc, el, { x: round2(e.target.x() / s), y: round2(e.target.y() / s) }, e.target, s, onChange)
      }
      onTransformEnd={(e) => commitIfInside(doc, el, readTransform(e.target, el, s), e.target, s, onChange)}
    />
  );
}

function ImageNode({ el, s, area, doc, onSelect, onChange }: NodeProps<ImageElement>) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    let alive = true;
    createClient()
      .storage.from("uploads")
      .createSignedUrl(el.src, 3600)
      .then(({ data }) => {
        if (!alive || !data?.signedUrl) return;
        const i = new window.Image();
        i.crossOrigin = "anonymous";
        i.onload = () => alive && setImg(i);
        i.src = data.signedUrl;
      });
    return () => {
      alive = false;
    };
  }, [el.src]);

  return (
    <Group>
      {img ? (
        <KImage
          id={el.id}
          image={img}
          x={el.x * s}
          y={el.y * s}
          width={el.w * s}
          height={el.h * s}
          rotation={el.rotation}
          draggable
          onMouseDown={onSelect}
          onTouchStart={onSelect}
          dragBoundFunc={(pos) => {
            if (el.rotation % 360 !== 0) return pos;
            const c = clampPosition({ w: el.w, h: el.h }, { x: pos.x / s, y: pos.y / s }, area);
            return { x: c.x * s, y: c.y * s };
          }}
          onDragEnd={(e) =>
            commitIfInside(doc, el, { x: round2(e.target.x() / s), y: round2(e.target.y() / s) }, e.target, s, onChange)
          }
          onTransformEnd={(e) => commitIfInside(doc, el, readTransform(e.target, el, s), e.target, s, onChange)}
        />
      ) : (
        <Rect id={el.id} x={el.x * s} y={el.y * s} width={el.w * s} height={el.h * s} fill="#ddd" onMouseDown={onSelect} />
      )}
    </Group>
  );
}

/* ------------------------------------------------------------- properties */

function Properties({
  el,
  onChange,
  onDelete,
}: {
  el: DesignElement;
  onChange: (p: Partial<DesignElement>) => void;
  onDelete: () => void;
}) {
  const field = "mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm";
  return (
    <div className="space-y-3 rounded-xl border border-line bg-white p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-lg">{el.type === "text" ? "Text" : "Image"}</h2>
        <button onClick={onDelete} className="text-sm text-red-600 hover:underline">
          Delete
        </button>
      </div>

      {el.type === "text" && (
        <>
          <label className="block text-sm">
            Text
            <textarea
              rows={2}
              maxLength={500}
              className={field}
              value={el.text}
              onChange={(e) => onChange({ text: e.target.value.replace(/\n/g, " ") })}
            />
          </label>
          <label className="block text-sm">
            Font
            <select className={field} value={el.font} onChange={(e) => onChange({ font: e.target.value as FontId })}>
              {FONT_IDS.map((f) => (
                <option key={f} value={f}>
                  {FONT_LABELS[f]}
                </option>
              ))}
            </select>
          </label>
          {el.fit?.mode === "shrink" ? (
            <p className="text-xs text-steel">
              Auto-fit is on: size adjusts between {el.fit.minPt}–{el.fit.maxPt} pt to fit the box.
            </p>
          ) : (
            <label className="block text-sm">
              Size (pt)
              <input
                type="number"
                min={4}
                max={400}
                className={field}
                value={el.sizePt}
                onChange={(e) => onChange({ sizePt: Math.max(1, Number(e.target.value)) })}
              />
            </label>
          )}
          <div className="flex items-end gap-3">
            <label className="text-sm">
              Colour
              <input
                type="color"
                className="mt-1 block h-10 w-14 rounded border border-line"
                value={el.color}
                onChange={(e) => onChange({ color: e.target.value })}
              />
            </label>
            <div className="flex gap-1" role="group" aria-label="Alignment">
              {(["left", "center", "right"] as const).map((a) => (
                <button
                  key={a}
                  aria-pressed={el.align === a}
                  onClick={() => onChange({ align: a })}
                  className={`rounded-lg border px-3 py-2 text-xs ${el.align === a ? "border-ink bg-ink text-paper" : "border-line"}`}
                >
                  {a}
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      <p className="text-xs text-steel">
        {el.w.toFixed(1)} × {el.h.toFixed(1)} mm · rotated {Math.round(el.rotation)}°
      </p>
    </div>
  );
}
