"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { timeoutSignal } from "./abort";
import { mergeTrips, parseTrips, rebaseTrips, TRIPS_STORAGE_KEY, type Trip } from "./trips";

/** Shared empty log, so React sees the same value until something is saved. */
const EMPTY: Trip[] = [];

/** Raw text and parsed log from the last read, so repeated reads return the same array. */
let cache: { text: string | null; trips: Trip[] } = { text: null, trips: EMPTY };

/** Most saves kept while waiting to learn whether the server stored them. */
const MAX_UNCONFIRMED = 32;

/**
 * Reads which account a trip log version belongs to.
 * @param tag ETag from the trips API, as "<account>:<content>" in quotes, possibly weak.
 * @returns The account part, without quotes.
 */
function owner(tag: string): string {
  const plain = tag.replace(/^W\//, "").replace(/^"/, "");
  return plain.slice(0, plain.indexOf(":"));
}

/** Components waiting for the log to change in this tab. */
const listeners = new Set<() => void>();

/**
 * Reads the trip log from localStorage, reusing the last parse when the text has not changed.
 * @returns The saved trips, newest first, or an empty list when nothing is saved or storage is blocked.
 */
function read(): Trip[] {
  let text: string | null = null;
  try {
    text = localStorage.getItem(TRIPS_STORAGE_KEY);
  } catch {
    return EMPTY;
  }
  if (text === cache.text) return cache.trips;
  cache = { text, trips: text ? (parseTrips(text)?.trips ?? EMPTY) : EMPTY };
  return cache.trips;
}

/**
 * Listens for changes to the log in this tab and in other tabs.
 * @param listener Called after every change.
 * @returns A function that stops listening.
 */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === TRIPS_STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * Gives the trip log saved in this browser and a function to replace it.
 * @returns The trips (empty during server rendering), a save function that returns false when storage is unavailable, and whether the log has been read in the browser yet.
 */
function useLocalTrips(): TripStore {
  const trips = useSyncExternalStore(subscribe, read, () => EMPTY);
  const ready = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const save = useCallback((next: Trip[]) => {
    try {
      localStorage.setItem(TRIPS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      return false;
    }
    for (const listener of listeners) listener();
    return true;
  }, []);
  return { trips, save, ready, syncFailed: false };
}

/**
 * Gives the signed-in user's trip log from their account. The first time it loads, trips saved in this browser are added to the account and then removed from the browser.
 * @param account Account tag of the signed-in visitor, from the page; the log loads only when it matches, and the hook does nothing when it is null.
 * @returns The trips, a save function that updates the log at once and saves it in the background, whether the log has loaded, and whether the last save or load failed.
 */
function useAccountTrips(account: string | null): TripStore {
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [syncFailed, setSyncFailed] = useState(false);
  const version = useRef<string | null>(null);
  const base = useRef<Trip[]>(EMPTY);
  const latest = useRef<Trip[]>(EMPTY);
  const queue = useRef(Promise.resolve());
  const pendingLocal = useRef<Trip[] | null>(null);
  const shown = useRef<Trip[] | null>(null);
  const unconfirmed = useRef<{ list: Trip[] }[]>([]);

  useLayoutEffect(() => {
    shown.current = trips;
  }, [trips]);

  const flush = useCallback(async () => {
    const put = (list: Trip[]) =>
      fetch("/api/trips", {
        method: "PUT",
        headers: { "Content-Type": "application/json", "If-Match": version.current! },
        body: JSON.stringify({ trips: list }),
        signal: AbortSignal.timeout(30_000),
      });
    const forgetLocal = () => {
      if (pendingLocal.current && read() === pendingLocal.current) {
        try {
          localStorage.removeItem(TRIPS_STORAGE_KEY);
        } catch {
          return;
        }
        for (const listener of listeners) listener();
      }
      pendingLocal.current = null;
    };
    let reloaded = false;
    try {
      while (latest.current !== base.current) {
        const list = latest.current;
        const attempt = { list };
        unconfirmed.current = [attempt, ...unconfirmed.current].slice(0, MAX_UNCONFIRMED);
        const res = await put(list);
        if (res.status >= 400 && res.status < 500) unconfirmed.current = unconfirmed.current.filter((sent) => sent !== attempt);
        if (res.status === 412 && !reloaded) {
          reloaded = true;
          const fresh = await fetch("/api/trips", { cache: "no-store", signal: AbortSignal.timeout(30_000) });
          const tag = fresh.headers.get("etag");
          const remote = fresh.ok ? ((await fresh.json()) as { trips: Trip[] }).trips : null;
          if (!tag || !Array.isArray(remote)) throw new Error("Could not reload trips");
          if (owner(tag) !== owner(version.current!)) throw new Error("Signed in as someone else");
          const merged = rebaseTrips(base.current, latest.current, remote, unconfirmed.current.map((sent) => sent.list));
          unconfirmed.current = [];
          version.current = tag;
          base.current = remote;
          latest.current = merged;
          setTrips(merged);
          continue;
        }
        const tag = res.headers.get("etag");
        if (!res.ok || !tag) throw new Error("Could not save trips");
        unconfirmed.current = [];
        reloaded = false;
        version.current = tag;
        base.current = list;
        forgetLocal();
      }
      setSyncFailed(false);
    } catch {
      setSyncFailed(true);
    }
  }, []);

  const save = useCallback(
    (next: Trip[]) => {
      if (!version.current) return false;
      const stale = shown.current && shown.current !== latest.current;
      latest.current = stale ? rebaseTrips(shown.current!, next, latest.current) : next;
      setTrips(latest.current);
      queue.current = queue.current.then(flush);
      return true;
    },
    [flush],
  );

  useEffect(() => {
    if (!account) return;
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch("/api/trips", {
          cache: "no-store",
          signal: timeoutSignal(30_000, controller.signal),
        });
        const tag = res.headers.get("etag");
        if (!res.ok || !tag) throw new Error("Could not load trips");
        if (owner(tag) !== account) throw new Error("Signed in as someone else");
        const remote = ((await res.json()) as { trips: Trip[] }).trips;
        if (controller.signal.aborted || !Array.isArray(remote)) throw new Error("Invalid log");
        version.current = tag;
        base.current = remote;
        latest.current = remote;
        const local = read();
        if (local.length) {
          pendingLocal.current = local;
          save(mergeTrips(remote, local));
        } else {
          setTrips(remote);
        }
      } catch {
        if (!controller.signal.aborted) setSyncFailed(true);
      }
    })();
    return () => controller.abort();
  }, [account, save]);

  return { trips: trips ?? EMPTY, save, ready: trips !== null, syncFailed };
}

/** A trip log and how to change it. */
export interface TripStore {
  /** Trips, newest first. */
  trips: Trip[];
  /** Replaces the whole log; returns false when it could not be saved at all. */
  save: (trips: Trip[]) => boolean;
  /** Whether the log has been read yet. */
  ready: boolean;
  /** Whether saving to or loading from the account failed, so changes may not have reached it. */
  syncFailed: boolean;
}

/**
 * Gives the trip log: from the user's account when signed in, otherwise from this browser.
 * @param account Account tag of the signed-in visitor, or null when signed out.
 * @returns The log and how to change it.
 */
export function useTrips(account: string | null): TripStore {
  const local = useLocalTrips();
  const remote = useAccountTrips(account);
  return account ? remote : local;
}
