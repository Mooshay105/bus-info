"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { mergeTrips, parseTrips, TRIPS_STORAGE_KEY, type Trip } from "./trips";

/** Shared empty log, so React sees the same value until something is saved. */
const EMPTY: Trip[] = [];

/** Raw text and parsed log from the last read, so repeated reads return the same array. */
let cache: { text: string | null; trips: Trip[] } = { text: null, trips: EMPTY };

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
    if (event.key === TRIPS_STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * Replaces the signed-in user's trip log on the server.
 * @param trips The whole log.
 * @returns True when the server saved it.
 */
async function upload(trips: Trip[]): Promise<boolean> {
  try {
    const res = await fetch("/api/trips", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trips }),
    });
    return res.ok;
  } catch {
    return false;
  }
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
 * @param enabled Whether to load the account's log; when false the hook does nothing.
 * @returns The trips, a save function that updates the log at once and saves it in the background, whether the log has loaded, and whether the last save or load failed.
 */
function useAccountTrips(enabled: boolean): TripStore {
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [syncFailed, setSyncFailed] = useState(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/trips", { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const remote = ((await res.json()) as { trips: Trip[] }).trips;
        const local = read();
        if (!active) return;
        if (!local.length) {
          setTrips(remote);
          return;
        }
        const merged = mergeTrips(remote, local);
        setTrips(merged);
        if (await upload(merged)) {
          try {
            localStorage.removeItem(TRIPS_STORAGE_KEY);
          } catch {
            return;
          }
        } else if (active) setSyncFailed(true);
      } catch {
        if (active) {
          setTrips(read());
          setSyncFailed(true);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [enabled]);

  const save = useCallback((next: Trip[]) => {
    setTrips(next);
    queue.current = queue.current.then(async () => setSyncFailed(!(await upload(next))));
    return true;
  }, []);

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
 * @param signedIn Whether the visitor is signed in.
 * @returns The log and how to change it.
 */
export function useTrips(signedIn: boolean): TripStore {
  const local = useLocalTrips();
  const account = useAccountTrips(signedIn);
  return signedIn ? account : local;
}
