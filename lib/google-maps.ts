/** A point on the map, as the Maps JavaScript API returns it. */
export interface LatLng {
  /** Latitude in degrees. */
  lat(): number;
  /** Longitude in degrees. */
  lng(): number;
}

/** The area a map shows. */
export interface LatLngBounds {
  /** North-east corner. */
  getNorthEast(): LatLng;
  /** South-west corner. */
  getSouthWest(): LatLng;
  /** Expands the box to include a point. */
  extend(point: { lat: number; lng: number }): LatLngBounds;
}

/** Handle for removing an event listener. */
export interface MapsEventListener {
  /** Stops the listener. */
  remove(): void;
}

/** One point drawn by a map's data layer. */
export interface DataFeature {
  /** Reads a GeoJSON property of the feature. */
  getProperty(name: string): unknown;
}

/** Map click on a data layer feature. */
export interface DataMouseEvent {
  /** The feature that was clicked. */
  feature: DataFeature;
  /** Where the click landed. */
  latLng: LatLng;
}

/** The map's data layer, which draws GeoJSON features. */
export interface DataLayer {
  /** Adds GeoJSON features and returns them. */
  addGeoJson(geoJson: object): DataFeature[];
  /** Calls a function for every feature. */
  forEach(callback: (feature: DataFeature) => void): void;
  /** Removes one feature. */
  remove(feature: DataFeature): void;
  /** Sets how each feature is drawn. */
  setStyle(style: (feature: DataFeature) => object): void;
  /** Listens for clicks on features. */
  addListener(event: "click", handler: (event: DataMouseEvent) => void): MapsEventListener;
}

/** An interactive Google map. */
export interface GoogleMap {
  /** Area on screen, once the map has rendered. */
  getBounds(): LatLngBounds | undefined;
  /** Current zoom level. */
  getZoom(): number | undefined;
  /** Moves the map to a point. */
  setCenter(center: { lat: number; lng: number }): void;
  /** Changes the zoom level. */
  setZoom(zoom: number): void;
  /** Pans and zooms the map to show every point in the box. */
  fitBounds(bounds: LatLngBounds, padding?: number): void;
  /** Listens for a map event such as "idle". */
  addListener(event: string, handler: () => void): MapsEventListener;
  /** The data layer drawn on the map. */
  data: DataLayer;
}

/** A line drawn on a Google map. */
export interface Polyline {
  /** Attaches the line to a map, or removes it when passed null. */
  setMap(map: GoogleMap | null): void;
}

/** A popup anchored to a point on a map. */
export interface InfoWindow {
  /** Replaces what the popup shows. */
  setContent(content: Node): void;
  /** Moves the popup. */
  setPosition(position: LatLng): void;
  /** Shows the popup on a map. */
  open(options: { map: GoogleMap }): void;
  /** Hides the popup. */
  close(): void;
}

/** The parts of the Maps JavaScript API the site uses. */
export interface GoogleMapsApi {
  /** Creates a map in an element. */
  Map: new (element: HTMLElement, options: object) => GoogleMap;
  /** Creates a popup. */
  InfoWindow: new (options?: object) => InfoWindow;
  /** Creates a line on a map. */
  Polyline: new (options?: object) => Polyline;
  /** Creates an empty bounding box that can be expanded around points. */
  LatLngBounds: new () => LatLngBounds;
  /** Built-in marker shapes. */
  SymbolPath: { CIRCLE: number };
}

/** Name of the global callback the script calls once it has loaded. */
const READY_CALLBACK = "__busInfoMapsReady";

let loading: Promise<GoogleMapsApi> | null = null;

/**
 * Loads the Google Maps JavaScript API once per page, reusing the same script for later calls.
 * @param key Browser API key with the Maps JavaScript API enabled.
 * @param lang Language for map labels and controls.
 * @returns The API, or a rejection when the script fails to load.
 */
export function loadGoogleMaps(key: string, lang: string): Promise<GoogleMapsApi> {
  loading ??= new Promise<GoogleMapsApi>((resolve, reject) => {
    const win = window as unknown as Record<string, unknown>;
    win[READY_CALLBACK] = () => {
      const google = win.google as { maps: { importLibrary(name: string): Promise<object> } };
      Promise.all([google.maps.importLibrary("maps"), google.maps.importLibrary("core")]).then((libraries) => {
        const [maps, core] = libraries as [
          Pick<GoogleMapsApi, "Map" | "InfoWindow" | "Polyline">,
          Pick<GoogleMapsApi, "LatLngBounds" | "SymbolPath">,
        ];
        resolve({
          Map: maps.Map,
          InfoWindow: maps.InfoWindow,
          Polyline: maps.Polyline,
          LatLngBounds: core.LatLngBounds,
          SymbolPath: core.SymbolPath,
        });
      }, reject);
    };
    const params = new URLSearchParams({ key, v: "weekly", loading: "async", language: lang, callback: READY_CALLBACK });
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?${params}`;
    script.async = true;
    script.onerror = () => {
      script.remove();
      loading = null;
      reject(new Error("Google Maps failed to load"));
    };
    document.head.append(script);
  });
  return loading;
}

/**
 * Registers a function Google calls when the API key is rejected, for example when the Maps JavaScript API is not enabled for it.
 * @param handler Called on an authentication failure.
 */
export function onGoogleMapsAuthFailure(handler: () => void): void {
  (window as unknown as Record<string, unknown>).gm_authFailure = handler;
}
