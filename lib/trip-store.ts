"use client";

import { useCallback, useSyncExternalStore } from "react";
import { parseTrips, TRIPS_STORAGE_KEY, type Trip } from "./trips";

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
 * Gives the trip log saved in this browser and a function to replace it.
 * @returns The trips (empty during server rendering), a save function that returns false when storage is unavailable, and whether the log has been read in the browser yet.
 */
export function useTrips(): { trips: Trip[]; save: (trips: Trip[]) => boolean; ready: boolean } {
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
  return { trips, save, ready };
}
