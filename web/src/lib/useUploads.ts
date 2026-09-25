'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { hashBytes } from './extract';
import type { UploadItem } from './types';

/** A product is 3–8 images (§2.3); a batch carries several products. */
export const MAX_PER_PRODUCT = 8;
export const MAX_IMAGES = 24;
/** What the API accepts per file; anything else fails the whole request. */
const MAX_BYTES = 8 * 1024 * 1024;
const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

/** Decode a File into an <img> so we can read dimensions and sample pixels. */
function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('decode failed'));
    el.src = url;
  });
}

export function useUploads() {
  const [items, setItems] = useState<UploadItem[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  /** Decoded elements, kept out of state — they're only needed for pixel reads. */
  const elements = useRef(new Map<string, HTMLImageElement>());
  const urls = useRef(new Set<string>());
  /** Authoritative count during async adds, since state updates are batched. */
  const countRef = useRef(0);

  // Revoke every object URL on unmount so blobs aren't leaked.
  useEffect(() => {
    const live = urls.current;
    return () => { live.forEach((u) => URL.revokeObjectURL(u)); live.clear(); };
  }, []);

  const addFiles = useCallback(async (fileList: FileList | File[]) => {
    const images = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    const incoming = images.filter((f) => ACCEPTED_TYPES.has(f.type) && f.size <= MAX_BYTES);
    const unsupported = images.length - incoming.length;
    if (incoming.length === 0) {
      if (unsupported) setNotice('Use JPEG, PNG, WebP or GIF images of 8 MB or less.');
      return;
    }

    setNotice(null);
    let rejected = unsupported;

    const room = MAX_IMAGES - countRef.current;
    if (room <= 0) {
      setNotice(`This demo is capped at ${MAX_IMAGES} images. Remove some first.`);
      return;
    }
    const batch = incoming.slice(0, room);
    if (incoming.length > room) rejected = incoming.length - room;
    countRef.current += batch.length; // reserve slots before awaiting

    const next: UploadItem[] = [];
    for (const file of batch) {
      const url = URL.createObjectURL(file);
      try {
        const el = await loadImage(url);
        const bytes = new Uint8Array(await file.arrayBuffer());
        const item: UploadItem = {
          id: '', // assigned after ordering
          file, hash: hashBytes(bytes), url,
          width: el.naturalWidth, height: el.naturalHeight,
        };
        next.push(item);
        urls.current.add(url);
        elements.current.set(url, el);
      } catch {
        URL.revokeObjectURL(url);
        countRef.current--; // release the reserved slot
        rejected++;
      }
    }

    if (rejected > 0) {
      setNotice(`${rejected} file${rejected > 1 ? 's were' : ' was'} skipped — not JPEG, PNG, WebP or GIF, over 8 MB, unreadable, or past the ${MAX_IMAGES}-image cap.`);
    }
    setItems((prev) => renumber([...prev, ...next]));
  }, []);

  const remove = useCallback((id: string) => {
    setItems((prev) => {
      const gone = prev.find((i) => i.id === id);
      if (gone) {
        URL.revokeObjectURL(gone.url);
        urls.current.delete(gone.url);
        elements.current.delete(gone.url);
      }
      const next = renumber(prev.filter((i) => i.id !== id));
      countRef.current = next.length;
      return next;
    });
    setNotice(null);
  }, []);

  const clear = useCallback(() => {
    setItems((prev) => {
      prev.forEach((i) => { URL.revokeObjectURL(i.url); urls.current.delete(i.url); });
      elements.current.clear();
      countRef.current = 0;
      return [];
    });
    setNotice(null);
  }, []);

  /** Replace everything with a saved set's images, keeping their server ids.
   *  Not capped: a saved set can hold more than one upload's worth. */
  const load = useCallback(async (entries: ReadonlyArray<{ id: string; file: File }>) => {
    urls.current.forEach((u) => URL.revokeObjectURL(u));
    urls.current.clear();
    elements.current.clear();

    const list: UploadItem[] = [];
    for (const { id, file } of entries) {
      const url = URL.createObjectURL(file);
      try {
        const el = await loadImage(url);
        const bytes = new Uint8Array(await file.arrayBuffer());
        list.push({ id, file, hash: hashBytes(bytes), url, width: el.naturalWidth, height: el.naturalHeight });
        urls.current.add(url);
        elements.current.set(url, el);
      } catch {
        URL.revokeObjectURL(url);
      }
    }
    countRef.current = list.length;
    setItems(list);
    setNotice(null);
    return list;
  }, []);

  /** Show a saved set's images straight from the API. Nothing is downloaded
   *  or decoded up front: the browser fetches each image when it is shown and
   *  caches it, so opening a set of hundreds of images stays cheap. */
  const loadRemote = useCallback((entries: ReadonlyArray<{ id: string; filename: string; url: string }>) => {
    urls.current.forEach((u) => URL.revokeObjectURL(u));
    urls.current.clear();
    elements.current.clear();
    const list: UploadItem[] = entries.map(({ id, filename, url }) => ({
      id, url, remote: true,
      file: new File([], filename),
      hash: hashBytes(new TextEncoder().encode(id)),
      width: 0, height: 0,
    }));
    countRef.current = list.length;
    setItems(list);
    setNotice(null);
    return list;
  }, []);

  const elementFor = useCallback(
    (item: UploadItem) => elements.current.get(item.url) ?? null, []);

  return { items, notice, addFiles, remove, clear, load, loadRemote, elementFor };
}

/** Ids encode position, so they stay stable-looking after a removal. */
function renumber(list: UploadItem[]): UploadItem[] {
  return list.map((it, i) => ({ ...it, id: `img_${String(i + 1).padStart(3, '0')}` }));
}
