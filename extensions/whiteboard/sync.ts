// Keeps a page's drawing and the stored board the same: what changes here goes to the server, what others change comes
// in. Two edits of one element: Excalidraw's rule picks the same one on every page and on the server.
import { type Access, useAction } from "@earendil-works/pi-roam/v1/web";
import type { ExcalidrawElement, FileId, OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFileData, BinaryFiles, DataURL, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { type BoardKind, ELEMENT_MAX, type FilePart, PART_MAX, PER_CALL, type Row } from "./contract.ts";
import type { Engine } from "./excalidraw.d.ts";

/** How often a page writes while someone draws. */
const WRITE_MS = 80;
const RETRY_MS = 2_000;
/** An image can arrive after the element that shows it. */
const FILE_TRIES = 15;

type Known = { readonly version: number; readonly nonce: number };

/** Stored elements as Excalidraw takes them, the lowest first. */
export function elementsOf(engine: Engine, rows: readonly Row[]): OrderedExcalidrawElement[] {
  const elements = rows.map(({ data }) => JSON.parse(data) as OrderedExcalidrawElement);
  // Restoring gives new places to elements out of order, so the order comes first.
  elements.sort((a, b) => (a.index === b.index ? (a.id < b.id ? -1 : 1) : (a.index ?? "") < (b.index ?? "") ? -1 : 1));
  // The agent estimates how wide its words are: measured here, with the real font.
  const estimated = new Set(elements.filter(({ customData }) => customData?.estimated).map(({ id }) => id));
  const plain = engine.restoreElements(elements, null);
  const exact = estimated.size === 0 ? [] : engine.restoreElements(elements, null, { refreshDimensions: true });
  const measured = new Map(exact.map((element) => [element.id, element]));
  const stored = new Map(elements.map((element) => [element.id, element]));
  return plain.map((element) => {
    const one = estimated.has(element.id) ? (measured.get(element.id) ?? element) : element;
    // Restoring counts what it repairs as a new edit, such as a text someone has not typed in yet. A page that only
    // looks would then overwrite the person who types.
    const { version, versionNonce } = stored.get(element.id) ?? element;
    return { ...one, version, versionNonce };
  });
}

/** Nothing to see yet: a shape at the press that starts it. */
const empty = (element: ExcalidrawElement) => element.width === 0 && element.height === 0;

export function useSync(props: {
  readonly engine: Engine;
  readonly api: ExcalidrawImperativeAPI | undefined;
  readonly rows: readonly Row[];
  readonly read: Access<typeof BoardKind.contract, "read"> | undefined;
  readonly draw: Access<typeof BoardKind.contract, "draw"> | undefined;
}) {
  const { engine, api, rows, read, draw } = props;
  const writes = useAction(draw);
  const reads = useAction(read);
  /** What the server has of each element, as far as this page knows. */
  const known = useRef(new Map<string, Known>());
  const files = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const writing = useRef(false);

  const take = useEffectEvent(() => {
    if (!api) return;
    const fresh = rows.filter(({ id, version, nonce }) => {
      const old = known.current.get(id);
      return old?.version !== version || old.nonce !== nonce;
    });
    for (const { id, version, nonce } of fresh) known.current.set(id, { version, nonce });
    const local = new Map(api.getSceneElementsIncludingDeleted().map((element) => [element.id, element]));
    // What this page wrote itself comes back too.
    const others = fresh.filter(({ id, version, nonce }) => local.get(id)?.version !== version || local.get(id)?.versionNonce !== nonce);
    if (others.length > 0) {
      const remote = elementsOf(engine, others) as unknown as Parameters<Engine["reconcileElements"]>[1];
      api.updateScene({
        elements: engine.reconcileElements([...local.values()], remote, api.getAppState()),
        captureUpdate: engine.CaptureUpdateAction.NEVER,
      });
    }
    fetchFiles();
  });
  useLayoutEffect(take, [api, rows]);

  const fetchFiles = useEffectEvent(() => {
    if (!api || !read) return;
    const here = api.getFiles();
    for (const element of api.getSceneElements()) {
      if (element.type !== "image" || !element.fileId || here[element.fileId] || files.current.has(element.fileId)) continue;
      files.current.add(element.fileId);
      void fetchFile(element.fileId);
    }
  });
  const fetchFile = async (id: FileId) => {
    const part = async (at: number): Promise<FilePart | undefined> => {
      for (let tries = 0; tries < FILE_TRIES; tries++) {
        const result = await reads.overlap((ctx) => read!.file({ id, part: at }, ctx));
        if (result.kind === "done" && result.value) return result.value;
        await new Promise((next) => setTimeout(next, RETRY_MS));
      }
      return undefined;
    };
    const parts = [await part(0)];
    for (let at = 1; at < (parts[0]?.parts ?? 0); at++) parts.push(await part(at));
    if (parts.some((one) => one === undefined)) {
      files.current.delete(id);
      return;
    }
    const dataURL = parts.map((one) => one!.data).join("") as DataURL;
    api?.addFiles([{ id, dataURL, mimeType: parts[0]!.type as BinaryFileData["mimeType"], created: Date.now() }]);
  };

  const sendFiles = useEffectEvent((here: BinaryFiles) => {
    if (!draw || !api) return;
    for (const element of api.getSceneElements()) {
      const file = element.type === "image" && element.fileId ? here[element.fileId] : undefined;
      if (!file || files.current.has(file.id)) continue;
      files.current.add(file.id);
      const parts = Math.ceil(file.dataURL.length / PART_MAX);
      void (async () => {
        for (let part = 0; part < parts; part++) {
          const data = file.dataURL.slice(part * PART_MAX, (part + 1) * PART_MAX);
          const sent = await writes.overlap((ctx) => draw.putFile({ id: file.id, type: file.mimeType as FilePart["type"], part, parts, data }, ctx));
          if (sent.kind !== "done") {
            files.current.delete(file.id);
            return;
          }
        }
      })();
    }
  });

  const write = useEffectEvent(async () => {
    timer.current = undefined;
    if (!api || !draw || writing.current) return;
    const changed: { readonly id: string; readonly data: string; readonly now: Known }[] = [];
    let bytes = 0;
    let more = false;
    for (const element of api.getSceneElementsIncludingDeleted()) {
      const { id, version, versionNonce: nonce } = element;
      const old = known.current.get(id);
      if (old && (old.version > version || (old.version === version && old.nonce === nonce))) continue;
      if (!old && (element.isDeleted || empty(element))) continue;
      const data = JSON.stringify(element);
      if (data.length > ELEMENT_MAX) continue;
      if (changed.length === PER_CALL || (changed.length > 0 && bytes + data.length > PART_MAX)) {
        more = true;
        break;
      }
      bytes += data.length;
      changed.push({ id, data, now: { version, nonce } });
    }
    if (changed.length === 0) return;
    writing.current = true;
    const result = await writes.overlap((ctx) => draw.put({ elements: changed.map(({ data }) => data) }, ctx));
    writing.current = false;
    if (result.kind !== "done") {
      timer.current = setTimeout(write, RETRY_MS);
      return;
    }
    const won = new Set(result.value);
    for (const { id, now } of changed) {
      if (won.has(id)) known.current.set(id, now);
      // Someone else's edit won: taken in again below.
      else known.current.delete(id);
    }
    if (won.size < changed.length) take();
    if (more) void write();
    else schedule();
  });
  const schedule = useCallback(() => {
    timer.current ??= setTimeout(write, WRITE_MS);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const onChange = useCallback(
    (_elements: unknown, _state: unknown, here: BinaryFiles) => {
      schedule();
      sendFiles(here);
    },
    [schedule],
  );
  return { onChange, error: writes.error };
}
